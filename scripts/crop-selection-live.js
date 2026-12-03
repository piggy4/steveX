const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {setTimeout: sleep} = require('node:timers/promises')
const {Vec3} = require('vec3')
const {loadCommands} = require('../src/commands')
const {SteveXAgent} = require('../src/agent/agent')
const {java,directory} = require('./bluemap-trial')

// Defaults reproduce the 1.21.11 BlueMap trial server. Other versions with an exported outline table:
// CROP_TEST_VERSION=1.21.1 CROP_TEST_SERVER_JAR=<vanilla server.jar> [CROP_TEST_JAVA=<java>] node scripts/crop-selection-live.js --live
const version = process.env.CROP_TEST_VERSION || '1.21.11'
const serverJar = process.env.CROP_TEST_SERVER_JAR || path.join(directory,'server/server-bootstrap.jar')
const javaBin = process.env.CROP_TEST_JAVA || java
// Gamerules were renamed to namespaced snake_case in 1.21.11.
const randomTickRule = version === '1.21.11' ? 'minecraft:random_tick_speed' : 'randomTickSpeed'

async function main() {
  if (!process.argv.includes('--live')) throw Error('Pass --live to start an isolated Minecraft server')
  const dir = await fs.mkdtemp(path.join(path.resolve(__dirname,'../runs'),'crop-selection-'))
  const port = Number(process.env.CROP_TEST_PORT || 25588)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid CROP_TEST_PORT')
  await fs.writeFile(path.join(dir,'eula.txt'),'eula=true\n')
  await fs.writeFile(path.join(dir,'server.properties'),
    `server-ip=127.0.0.1\nserver-port=${port}\nonline-mode=false\nlevel-type=minecraft:flat\nspawn-protection=0\nview-distance=3\nsimulation-distance=3\n`)
  const server=spawn(javaBin,['-Xmx1024M','-jar',serverJar,'nogui'],{cwd:dir,windowsHide:true})
  const closed=new Promise(resolve=>server.once('close',resolve))
  let log='',agent,spawnError
  server.on('error',error=>{spawnError=error})
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{log+=chunk})
  const send=(...commands)=>server.stdin.write(commands.join('\n')+'\n')
  const target=new Vec3(2,65,0)
  const support=target.offset(0,-1,0)
  async function wait(predicate){
    for(let i=0;i<600;i++) {
      if(spawnError)throw spawnError
      if(predicate())return
      if(server.exitCode!==null)break
      await sleep(100)
    }
    throw Error(log.slice(-1800))
  }
  async function prove(label,...conditions) {
    const offset=log.length
    send(`execute ${conditions.join(' ')} run say PASS-${label}`)
    await wait(()=>log.slice(offset).includes('PASS-'+label))
    console.log('PASS',label)
  }
  try {
    await wait(()=>log.includes('Done ('))
    const {commands,queryNames}=loadCommands()
    agent=new SteveXAgent({minecraft:{host:'127.0.0.1',port,username:'CropTest',version,auth:'offline'}},'CropTest',commands,{queryNames})
    agent.start()
    await wait(()=>agent.isOnline())
    const bot=agent.bot
    const call=command=>agent.executeCommand(command,{signal:AbortSignal.timeout(10000)})
    const ok=async command=>{const r=await call(command);assert.equal(r.ok,true,JSON.stringify(r));return r}
    const aim=async name=>{
      const result=await ok('look block 2 65 0')
      assert.equal(result.shapeSource,'vanilla-outline-table')
      assert.equal(result.crosshair?.name,name,JSON.stringify(result))
      assert.equal(result.targetMatched,true)
    }
    send(`gamerule ${randomTickRule} 0`,'fill -1 64 -1 4 64 2 stone','tp CropTest 0.5 65 0.5',
      'setblock 2 64 0 farmland[moisture=7]','setblock 2 65 0 wheat[age=0]')
    await wait(()=>bot.blockAt(target)?.name==='wheat'&&bot.entity.position.distanceTo(new Vec3(.5,65,.5))<.2)
    await aim('wheat')
    assert.equal((await ok('dig')).confirmed,true)
    await prove('wheat-crosshair','if block 2 65 0 air','if block 2 64 0 farmland')
    send('setblock 2 65 0 wheat[age=7]')
    await wait(()=>bot.blockAt(target)?.name==='wheat')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('wheat-coordinate','if block 2 65 0 air','if block 2 64 0 farmland')
    send('setblock 2 65 0 carrots[age=7]')
    await wait(()=>bot.blockAt(target)?.name==='carrots')
    await aim('carrots')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('carrot-coordinate','if block 2 65 0 air','if block 2 64 0 farmland')
    // Remaining no-collision crops of the MineCollab cooking world.
    send('setblock 2 65 0 potatoes[age=7]')
    await wait(()=>bot.blockAt(target)?.name==='potatoes')
    await aim('potatoes')
    assert.equal((await ok('dig')).confirmed,true)
    await prove('potato-crosshair','if block 2 65 0 air','if block 2 64 0 farmland')
    send('setblock 3 64 0 water','setblock 2 64 0 dirt','setblock 2 65 0 sugar_cane')
    await wait(()=>bot.blockAt(target)?.name==='sugar_cane'&&bot.blockAt(support)?.name==='dirt')
    await aim('sugar_cane')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('sugar-cane-coordinate','if block 2 65 0 air','if block 2 64 0 dirt')
    send('setblock 3 64 0 stone','setblock 2 64 0 mycelium','setblock 2 65 0 brown_mushroom')
    await wait(()=>bot.blockAt(target)?.name==='brown_mushroom'&&bot.blockAt(support)?.name==='mycelium')
    await aim('brown_mushroom')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('mushroom-coordinate','if block 2 65 0 air','if block 2 64 0 mycelium')
    send('setblock 2 64 0 dirt','setblock 2 65 0 sweet_berry_bush[age=3]')
    await wait(()=>Number(bot.blockAt(target)?.getProperties().age)===3&&bot.blockAt(support)?.name==='dirt')
    await aim('sweet_berry_bush')
    assert.equal((await ok('right click')).confirmed,true)
    await prove('berry-harvest','if block 2 65 0 sweet_berry_bush[age=1]',
      'positioned 2 65 0 if entity @e[type=item,nbt={Item:{id:"minecraft:sweet_berries"}},distance=..4]')
    send('fill 1 65 0 1 66 0 stone')
    await wait(()=>bot.blockAt(new Vec3(1,66,0))?.name==='stone')
    const blocked=await ok('look block 2 65 0')
    assert.equal(blocked.targetMatched,false)
    assert.equal(blocked.crosshair?.name,'stone')
    assert.equal((await call('dig 2 65 0')).errorCode,'TARGET_OBSTRUCTED')
    await prove('wall-reject','if block 2 65 0 sweet_berry_bush[age=1]','if block 1 65 0 stone','if block 1 66 0 stone')
    send('fill 1 65 0 1 66 0 air')
    await wait(()=>bot.blockAt(new Vec3(1,66,0))?.name==='air')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('berry-dig','if block 2 65 0 air','if block 2 64 0 dirt')

    send('setblock 2 65 0 dirt')
    await wait(()=>bot.blockAt(target)?.name==='dirt')
    assert.equal((await ok('look block 2 65 0')).targetMatched,true)
    assert.equal((await ok('dig')).confirmed,true)
    await prove('ordinary-crosshair-dig','if block 2 65 0 air','if block 2 64 0 dirt')
    send('setblock 2 65 0 stone','fill 1 65 0 1 66 0 stone')
    await wait(()=>bot.blockAt(target)?.name==='stone'&&bot.blockAt(new Vec3(1,66,0))?.name==='stone')
    assert.equal((await call('dig 2 65 0')).errorCode,'TARGET_OBSTRUCTED')
    await prove('ordinary-wall-reject','if block 2 65 0 stone','if block 1 66 0 stone')
    send('fill 1 65 0 1 66 0 air','item replace entity CropTest hotbar.0 with iron_pickaxe')
    await wait(()=>bot.blockAt(new Vec3(1,66,0))?.name==='air'&&bot.heldItem?.name==='iron_pickaxe')
    assert.equal((await ok('dig 2 65 0')).confirmed,true)
    await prove('ordinary-coordinate-dig','if block 2 65 0 air','if block 2 64 0 dirt')

    send('setblock 2 65 0 stone_button[face=floor,facing=north,powered=false]')
    await wait(()=>bot.blockAt(target)?.name==='stone_button')
    assert.equal((await ok('look block 2 65 0')).crosshair?.name,'stone_button')
    assert.equal((await ok('right click')).confirmed,true)
    await prove('button-right-click','if block 2 65 0 stone_button[powered=true]')

    send('setblock 2 65 0 chest','item replace block 2 65 0 container.0 with stick 2')
    await wait(()=>bot.blockAt(target)?.name==='chest')
    assert.equal((await ok('look block 2 65 0')).targetMatched,true)
    assert.equal((await ok('right click')).confirmed,true)
    const {window}=await ok('window')
    assert.deepEqual(window.openedFrom.position,{x:2,y:65,z:0})
    assert.equal(window.slots.find(s=>s.ref==='chest:1')?.count,2)
    await ok('close')
    await prove('chest-right-click','if block 2 65 0 chest')

    send('setblock 2 65 0 air','item replace entity CropTest hotbar.0 with cobblestone')
    await wait(()=>bot.blockAt(target)?.name==='air'&&bot.heldItem?.name==='cobblestone')
    assert.equal((await ok('look block 2 64 0')).targetMatched,true)
    assert.equal((await ok('right click')).confirmed,true)
    await prove('ordinary-placement','if block 2 65 0 cobblestone','if block 2 64 0 dirt')
  } finally {
    agent?.bot?.end()
    if(!spawnError&&server.exitCode===null)send('stop')
    await Promise.race([closed,sleep(10000,undefined,{ref:false})])
    if(!spawnError&&server.exitCode===null)server.kill()
    await closed
    await fs.writeFile(path.join(dir,'server.log'),log)
    console.log('Evidence:',dir)
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
