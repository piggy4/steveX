// Live acceptance of assisted `drop ... to <player>` on a vanilla server, judged only by the server.
// For every stand: the sender gets one bread, both players are teleported (sender looking steeply down, the case
// that once made items land at the sender's feet), the sender runs `drop bread 1 to Receiver`, and after the
// pickup window the server's `clear ... 0` counts are read:
//   accepted throw  -> receiver holds the bread, sender does not, no item entity left
//   refused throw   -> sender still holds the bread, nothing was thrown
// Usage (no model calls):
//   node scripts/drop-assist-live.js --live                                   1.21.1, MineCollab's server.jar
//   DROP_TEST_VERSION=1.19.4 DROP_TEST_SERVER_JAR=<1.19.4 server.jar> node scripts/drop-assist-live.js --live
// Optional: DROP_TEST_JAVA (default `java` on PATH), DROP_TEST_PORT (default 25589), DROP_TEST_REPEATS (default 3).
const fs = require('node:fs/promises')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {setTimeout: sleep} = require('node:timers/promises')
const {Vec3} = require('vec3')
const mineflayer = require('mineflayer')
const {loadCommands} = require('../src/commands')
const {SteveXAgent} = require('../src/agent/agent')

const version = process.env.DROP_TEST_VERSION || '1.21.1'
const serverJar = path.resolve(process.env.DROP_TEST_SERVER_JAR || path.join(__dirname, '../benchmarks/minecollab/server/server.jar'))
const javaBin = process.env.DROP_TEST_JAVA || 'java'
const port = Number(process.env.DROP_TEST_PORT || 25589)
const repeats = Number(process.env.DROP_TEST_REPEATS || 3)
const Y = -60 // standing height on the default superflat (grass_block at -61)

// sender and receiver stands; `expect: 'throw'` cases must be accepted for the feature to be useful,
// the others may be accepted or refused but must never lose the item
const CASES = [
  {name:'east-2', from:[0.5, 0.5], to:[2.5, 0.5], floor:'grass_block', expect:'throw'},
  {name:'south-3', from:[0.5, 4.5], to:[0.5, 7.5], floor:'grass_block', expect:'throw'},
  {name:'west-4-stone', from:[10.5, 0.5], to:[6.5, 0.5], floor:'stone', expect:'throw'},
  {name:'diagonal-2', from:[-3.5, -3.5], to:[-1.5, -1.5], floor:'grass_block'},
  // the diagonal stand where the old predictor overestimated range (PillagerBench作物采集复跑.md)
  {name:'diagonal-near', from:[-1.5, -7.536925], to:[-0.5, -8.5], floor:'grass_block'},
  {name:'adjacent-1', from:[5.5, -5.5], to:[6.5, -5.5], floor:'grass_block'},
  {name:'wall', from:[0.5, -12.5], to:[3.5, -12.5], floor:'grass_block', wall:[2, -13, 2, -12], expect:'refuse'},
]

async function main() {
  if (!process.argv.includes('--live')) throw Error('Pass --live to start an isolated Minecraft server')
  await fs.access(serverJar)
  const dir = await fs.mkdtemp(path.join(path.resolve(__dirname, '../runs'), `drop-assist-${version}-`))
  await fs.writeFile(path.join(dir, 'eula.txt'), 'eula=true\n')
  await fs.writeFile(path.join(dir, 'server.properties'), [`server-ip=127.0.0.1`, `server-port=${port}`, 'online-mode=false',
    'level-type=minecraft:flat', 'spawn-protection=0', 'view-distance=4', 'simulation-distance=4', 'difficulty=peaceful',
    'spawn-monsters=false', 'spawn-animals=false', 'generate-structures=false', ''].join('\n'))
  const server = spawn(javaBin, ['-Xmx1024M', '-jar', serverJar, 'nogui'], {cwd: dir, windowsHide: true})
  const closed = new Promise(resolve => server.once('close', resolve))
  let log = '', agent, receiver, spawnError
  server.on('error', e => { spawnError = e })
  for (const s of [server.stdout, server.stderr]) s.on('data', c => { log += c })
  const send = (...commands) => server.stdin.write(commands.join('\n') + '\n')
  async function wait(predicate, what = 'condition', ms = 60000) {
    for (let i = 0; i < ms / 100; i++) {
      if (spawnError) throw spawnError
      if (predicate()) return
      if (server.exitCode !== null) break
      await sleep(100)
    }
    throw Error(`timeout waiting for ${what}\n${log.slice(-1500)}`)
  }
  // server-side count of bread a player holds (`clear <p> <item> 0` only counts)
  async function count(player) {
    const offset = log.length
    send(`clear ${player} minecraft:bread 0`)
    const re = new RegExp(`(?:Found (\\d+) matching item(?:s|\\(s\\))? on player ${player}|No items were found on player ${player})`)
    await wait(() => re.test(log.slice(offset)), `count ${player}`, 10000)
    const m = re.exec(log.slice(offset))
    return m[1] ? Number(m[1]) : 0
  }
  async function items() {
    const offset = log.length
    send('execute store result score #n dropcheck if entity @e[type=item]', 'scoreboard players get #n dropcheck')
    const re = /#n has (\d+) \[dropcheck\]/
    await wait(() => re.test(log.slice(offset)), 'item count', 10000)
    return Number(re.exec(log.slice(offset))[1])
  }
  const results = []
  try {
    await wait(() => log.includes('Done ('), 'server start', 180000)
    const rules = version === '1.21.11'
      ? ['gamerule advance_time false', 'gamerule advance_weather false', 'gamerule random_tick_speed 0']
      : ['gamerule doDaylightCycle false', 'gamerule doWeatherCycle false', 'gamerule randomTickSpeed 0']
    send(...rules, 'scoreboard objectives add dropcheck dummy')
    const {commands, queryNames} = loadCommands()
    agent = new SteveXAgent({minecraft: {host: '127.0.0.1', port, username: 'Sender', version, auth: 'offline'}}, 'Sender', commands, {queryNames})
    agent.start()
    receiver = mineflayer.createBot({host: '127.0.0.1', port, username: 'Receiver', version, auth: 'offline'})
    receiver.on('error', e => { spawnError = e })
    await wait(() => agent.isOnline() && receiver.entity, 'both players online')
    const bot = agent.bot
    for (const c of CASES) {
      for (let r = 1; r <= repeats; r++) {
        const [fx, fz] = c.from, [tx, tz] = c.to
        send('kill @e[type=item]', 'clear Sender', 'clear Receiver')
        if (c.wall) send(`fill ${c.wall[0]} ${Y} ${c.wall[1]} ${c.wall[2]} ${Y + 1} ${c.wall[3]} stone`)
        // sender looks 35 degrees down before the command: the stale-pitch case the sent-rotation check covers
        send(`tp Receiver ${tx} ${Y} ${tz}`, `tp Sender ${fx} ${Y} ${fz} 0 35`, 'give Sender minecraft:bread 1')
        await wait(() => bot.entity.position.distanceTo(new Vec3(fx, Y, fz)) < 0.01 && bot.entity.onGround &&
          receiver.entity.position.distanceTo(new Vec3(tx, Y, tz)) < 0.01 &&
          bot.players.Receiver?.entity?.position.distanceTo(new Vec3(tx, Y, tz)) < 0.01 &&
          bot.inventory.items().some(i => i.name === 'bread'), `${c.name} setup`, 15000)
        if (c.floor === 'stone') {
          send('fill 6 -61 -2 11 -61 3 stone')
          await wait(() => bot.blockAt(new Vec3(Math.floor(fx), Y - 1, Math.floor(fz)))?.name === 'stone', 'stone floor fixture', 5000)
        }
        await sleep(500)
        const floor = bot.blockAt(new Vec3(Math.floor(fx), Y - 1, Math.floor(fz)))?.name
        if (floor !== c.floor) throw Error(`Unexpected floor in ${c.name}: ${floor}`)
        const res = await agent.executeCommand('drop bread 1 to Receiver', {signal: AbortSignal.timeout(15000)})
        await sleep(res.ok ? 5000 : 1000) // pickup delay is 40 ticks; the model accepts pickup by tick 80
        const got = await count('Receiver'), kept = await count('Sender'), left = await items()
        const thrown = res.ok === true
        const pass = thrown ? got === 1 && kept === 0 && left === 0 : kept === 1 && got === 0 && left === 0
        const row = {case: c.name, repeat: r, floor, result: thrown ? 'thrown' : res.errorCode,
          aim: res.throwAim ? `${res.throwAim.yaw.toFixed(1)}/${res.throwAim.pitch.toFixed(1)}` : null, receiver: got, sender: kept, items: left, pass}
        results.push(row)
        console.log(JSON.stringify(row))
        if (c.wall) send(`fill ${c.wall[0]} ${Y} ${c.wall[1]} ${c.wall[2]} ${Y + 1} ${c.wall[3]} air`)
      }
    }
  } finally {
    receiver?.end()
    agent?.bot?.end()
    if (!spawnError && server.exitCode === null) send('stop')
    await Promise.race([closed, sleep(15000, undefined, {ref: false})])
    if (server.exitCode === null) server.kill()
    await closed
    await fs.writeFile(path.join(dir, 'server.log'), log)
    await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify({version, serverJar: path.basename(serverJar), results}, null, 2))
    console.log('evidence', dir)
  }
  const failures = results.filter(r => !r.pass)
  for (const c of CASES.filter(c => c.expect)) {
    for (const r of results.filter(r => r.case === c.name)) {
      if ((c.expect === 'throw') !== (r.result === 'thrown')) failures.push({...r, why: `expected ${c.expect}`})
    }
  }
  const thrown = results.filter(r => r.result === 'thrown')
  console.log(`${version}: ${results.length} drops, ${thrown.length} thrown (${thrown.filter(r => r.pass).length} picked up by receiver), ` +
    `${results.length - thrown.length} refused (${results.filter(r => r.result !== 'thrown' && r.pass).length} kept), ${failures.length} failures`)
  if (failures.length) { console.log('FAIL', JSON.stringify(failures)); process.exitCode = 1 } else console.log('PASS')
}

main().catch(e => { console.error(e); process.exitCode = 1 })
