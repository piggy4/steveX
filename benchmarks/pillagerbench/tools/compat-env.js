// P0 compatibility environment: a PillagerBench Minecraft server (its own server.jar and world) plus one
// steveX process with one agent, so steveX commands can be run directly (no LLM) against that version.
//
//   node compat-env.js up [world] [agent]   start server + steveX and stay in the foreground (Ctrl+C stops both)
//   node compat-env.js rcon <command...>     run a server command
//   node compat-env.js cmd <command...>      run a steveX command for the agent, print the JSON result
//
// Everything runs under benchmarks/pillagerbench/work/compat (gitignored). The RCON password is random per
// `up` and kept only in that directory. steveX is started through the MineCollab arm entry (observers only,
// steveX source unchanged); its LLM settings are placeholders because nothing here calls the model.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { connectRcon } = require('../../minecollab/harness/rcon')
const { killTree, sleep } = require('../../minecollab/harness/server')

const ROOT = path.resolve(__dirname, '..')
const WORK = path.join(ROOT, 'work', 'compat')
const PB = process.env.PILLAGERBENCH_ROOT || path.resolve(ROOT, '..', '..', '..', 'PillagerBench-main', 'PillagerBench-main')
const STEVEX_ROOT = path.resolve(ROOT, '..', '..')
const ENTRY = path.resolve(ROOT, '..', 'minecollab', 'arms', 'stevex-entry.js')
const MC_PORT = 49180, RCON_PORT = 49181, WEB_PORT = 3110
const VERSION = process.env.COMPAT_VERSION || '1.19.4'
const STATE = path.join(WORK, 'state.json')

const readState = () => JSON.parse(fs.readFileSync(STATE, 'utf8'))

async function rcon(command) {
  const { rconPassword } = readState()
  const client = await connectRcon({ port: RCON_PORT, password: rconPassword, timeoutMs: 15000 })
  try { return await client.command(command) } finally { client.close() }
}

async function cmd(command) {
  const { agent } = readState()
  const started = Date.now()
  const response = await fetch(`http://127.0.0.1:${WEB_PORT}/api/agents/${agent}/command`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }) })
  const data = await response.json().catch(() => null)
  return { ms: Date.now() - started, status: response.status, ...data }
}

function prepare(world, agent) {
  fs.rmSync(path.join(WORK, 'server'), { recursive: true, force: true })
  const dir = path.join(WORK, 'server')
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(PB, 'bench', 'mc_server', 'server.jar'), path.join(dir, 'server.jar'))
  fs.cpSync(path.join(PB, 'bench', 'mc_server', world), path.join(dir, world), { recursive: true })
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  const rconPassword = crypto.randomBytes(18).toString('base64url')
  fs.writeFileSync(path.join(dir, 'server.properties'), [
    `level-name=${world}`, 'online-mode=false', `server-port=${MC_PORT}`, 'enable-rcon=true',
    `rcon.port=${RCON_PORT}`, `rcon.password=${rconPassword}`, 'gamemode=survival', 'difficulty=peaceful',
    'spawn-protection=0', 'spawn-monsters=false', 'max-tick-time=60000', 'enable-command-block=true', 'motd=compat',
  ].join('\n') + '\n')
  fs.writeFileSync(STATE, JSON.stringify({ world, agent, rconPassword }))
  return dir
}

async function up(world = 'Dash and Dine', agent = 'Ryn') {
  fs.mkdirSync(WORK, { recursive: true })
  const dir = prepare(world, agent)
  const server = spawn('java', ['-Xms1G', '-Xmx2G', '-jar', 'server.jar', 'nogui'],
    { cwd: dir, stdio: ['ignore', fs.openSync(path.join(WORK, 'server.log'), 'w'), fs.openSync(path.join(WORK, 'server.log'), 'a')] })
  let stevex = null
  const stopAll = async () => {
    if (stevex) { try { stevex.send({ type: 'shutdown' }) } catch {} ; await sleep(3000); killTree(stevex.pid) }
    try { await rcon('stop') } catch {}
    await sleep(5000); killTree(server.pid)
    process.exit(0)
  }
  process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll)

  const deadline = Date.now() + 180000
  for (;;) {
    if (server.exitCode !== null) throw new Error(`server exited (${server.exitCode}); see work/compat/server.log`)
    try { await rcon('list'); break } catch {}
    if (Date.now() > deadline) { killTree(server.pid); throw new Error('server not ready') }
    await sleep(1000)
  }
  console.log(`[compat] server ${VERSION} ready on ${MC_PORT} (world: ${world})`)

  const out = path.join(WORK, 'stevex'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true })
  const configFile = path.join(out, 'stevex-config.json')
  fs.writeFileSync(configFile, JSON.stringify({
    agents: [{ name: agent, minecraft: { host: '127.0.0.1', port: MC_PORT, username: agent, auth: 'offline', version: VERSION },
      llm: { provider: 'none', apiKeyEnv: 'COMPAT_NO_KEY', model: 'none', baseUrl: 'http://127.0.0.1:9/none' } }],
    renderer: { enabled: false }, worldMap: { enabled: false }, web: { host: '127.0.0.1', port: WEB_PORT },
  }, null, 2))
  stevex = spawn(process.execPath, [ENTRY], { cwd: out, stdio: ['ignore', fs.openSync(path.join(out, 'stevex.log'), 'w'), fs.openSync(path.join(out, 'stevex.log'), 'a'), 'ipc'],
    env: { ...process.env, COMPAT_NO_KEY: 'none', STEVEX_CONFIG: configFile, STEVEX_ROOT, STEVEX_BENCH_OUT: out, STEVEX_BENCH_LLM_URL: 'http://127.0.0.1:9/none' } })
  stevex.on('exit', code => console.log(`[compat] steveX exited (${code}); see work/compat/stevex/stevex.log`))
  for (let i = 0; i < 120; i++) {
    try { const r = await cmd('pos'); if (r.ok) { console.log(`[compat] ${agent} online: ${String(r.output).slice(0, 120)}`); break } } catch {}
    await sleep(1000)
  }
  console.log('[compat] ready')
  await new Promise(() => {})
}

const [, , action, ...rest] = process.argv
;(async () => {
  if (action === 'up') return up(rest[0], rest[1])
  if (action === 'rcon') return console.log(await rcon(rest.join(' ')))
  if (action === 'cmd') return console.log(JSON.stringify(await cmd(rest.join(' ')), null, 1))
  console.error('usage: compat-env.js up [world] [agent] | rcon <command> | cmd <command>'); process.exit(2)
})().catch(error => { console.error(error.message); process.exit(1) })
