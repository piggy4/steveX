const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {createInterface} = require('node:readline/promises')
const {setTimeout: sleep} = require('node:timers/promises')
const {Vec3} = require('vec3')
const {SteveXAgent} = require('../../src/agent/agent')
const {loadCommands} = require('../../src/commands')
const {supply} = require('./supply_behavior')
const {DeepSeekClient} = require('../../src/llm/deepseek_client')

async function main() {
  if (!process.argv.includes('--live')) throw Error('Pass --live to run Minecraft and call DeepSeek')
  const {DEEPSEEK_API_KEY: apiKey} = process.env
  if (!apiKey) throw Error('Missing DEEPSEEK_API_KEY')
  const {java,directory} = require('../bluemap-trial')
  const client = new DeepSeekClient({apiKey,model:'deepseek-flash',timeoutMs:45000})
  const root = await fs.mkdtemp(path.resolve(__dirname,'../../runs/supply-live-'))
  const port = 25587
  await fs.copyFile(path.join(directory,'server/eula.txt'),path.join(root,'eula.txt'))
  await fs.writeFile(path.join(root,'server.properties'),`server-ip=127.0.0.1\nserver-port=${port}\nonline-mode=false\nlevel-type=minecraft:flat\nspawn-protection=0\nview-distance=3\nsimulation-distance=3\n`)
  const env = {...process.env}
  delete env.DEEPSEEK_API_KEY
  const server = spawn(java,['-Xmx1024M','-jar',path.join(directory,'server/server-bootstrap.jar'),'nogui'],{cwd:root,windowsHide:true,env})
  const stopped = new Promise(resolve => {server.once('close',resolve);server.once('error',resolve)})
  let log='',agent,modelCalls=0
  for (const stream of [server.stdout,server.stderr]) stream.on('data', data => {log+=data})
  const send = (...commands) => server.stdin.write(commands.join('\n')+'\n')
  async function wait(predicate) {
    for (let n=0;n<600;n++) {if(predicate())return; if(server.exitCode!==null)break;await sleep(100)}
    throw Error('Live fixture did not settle: '+log.slice(-800))
  }
  const input = process.argv.includes('--step') ? createInterface({input:process.stdin,output:process.stdout}) : null
  try {
    await wait(()=>log.includes('Done ('))
    const {commands,queryNames}=loadCommands()
    async function connect(){
      agent=new SteveXAgent({minecraft:{host:'127.0.0.1',port,username:'SupplyTest',version:'1.21.11',auth:'offline'}},'SupplyTest',commands,{queryNames})
      agent.start()
      await wait(()=>agent.isOnline())
      return agent.bot
    }
    let bot=await connect()
    send('fill -2 64 -2 4 64 3 stone','tp SupplyTest 0.5 65 0.5')
    await wait(()=>bot.entity.position.distanceTo(new Vec3(.5,65,.5))<.2)
    const file=path.join(root,'behavior.json')
    for (const scenario of ['seed','reuse','relocate','fresh-session']) {
      const behavior=scenario==='seed'?{version:1,item:'stick',dimension:'overworld',source:{x:2,y:65,z:0},marker:'gold_block'}:JSON.parse(await fs.readFile(file,'utf8'))
      const moved=scenario==='relocate'||scenario==='fresh-session', z=moved?2:0
      if(scenario==='fresh-session'){
        const previous=agent
        const left=new Promise(resolve=>bot.once('end',resolve))
        bot.end()
        await left
        bot=await connect()
        assert.notEqual(agent.sessionId,previous.sessionId)
      }
      const existing=bot.currentWindow
      if(existing)await agent.executeCommand('close')
      send('clear SupplyTest','setblock 2 65 0 air','setblock 2 65 2 air',
        'setblock 3 65 0 air','setblock 3 65 2 air',
        `setblock 2 65 ${z} chest`,`item replace block 2 65 ${z} container.0 with stick 5`,
        `setblock 3 65 ${z} gold_block`,...(moved?['setblock 0 65 2 chest','item replace block 0 65 2 container.0 with stick 5']:[]))
      await wait(()=>bot.blockAt(new Vec3(2,65,z))?.name==='chest'&&bot.blockAt(new Vec3(3,65,z))?.name==='gold_block'&&(!moved||(bot.blockAt(new Vec3(2,65,0))?.name==='air'&&bot.blockAt(new Vec3(0,65,2))?.name==='chest'))&&!bot.inventory.items().length)
      const trace=path.join(root,'trace.jsonl')
      const revise=async ({behavior,candidates,marker,signal})=>{
        assert.equal(scenario,'relocate','Only relocation may call DeepSeek')
        assert.equal(candidates.length,2)
        modelCalls++
        const facts={previousSource:behavior.source,item:behavior.item,marker,candidates:candidates.map((c,index)=>({index,position:c.position,block:c.block}))}
        const answer=await client.chat([
          {role:'system',content:'Select the observed chest immediately beside the marker on the same Y level (horizontal Manhattan distance 1). Return only JSON with an integer index.'},
          {role:'user',content:JSON.stringify(facts)}
        ],{signal})
        await fs.appendFile(trace,JSON.stringify({scenario,node:'revise',phase:'model',facts,answer})+'\n')
        try{return JSON.parse(answer).index}catch{return null}
      }
      const iterator=supply({execute:agent.executeCommand.bind(agent),currentWindow:()=>bot.currentWindow,revise,behavior,count:2,signal: input?undefined:AbortSignal.timeout(90000)})
      let state
      do {
        state=await iterator.next()
        if(!state.done){
          await fs.appendFile(trace,JSON.stringify({scenario,...state.value})+'\n')
          if(input){console.log(state.value);await input.question('Enter to advance: ')}
        }
      }while(!state.done)
      assert.equal(state.value.ok,true,JSON.stringify(state.value))
      const offset=log.length
      send(`data get block 2 65 ${z} Items`,'data get entity SupplyTest Inventory',...(moved?['data get block 0 65 2 Items']:[]))
      await wait(()=>/block data:.*count: 3.*minecraft:stick/.test(log.slice(offset))&&/entity data:.*count: 2.*minecraft:stick/.test(log.slice(offset)))
      if(moved)await wait(()=>/0, 65, 2 has the following block data:.*count: 5.*minecraft:stick/.test(log.slice(offset)))
      assert.equal(state.value.behavior.version,moved?2:1)
      assert.deepEqual(state.value.behavior.source,{x:2,y:65,z})
      assert.equal(modelCalls,moved?1:0)
      await fs.writeFile(file,JSON.stringify(state.value.behavior,null,2)+'\n')
      console.log(`PASS ${scenario}: version ${state.value.behavior.version}, ${modelCalls} total model calls; server confirmed chest=3, player=2`)
    }
  } finally {
    input?.close()
    agent?.bot?.end()
    if(server.exitCode===null){send('stop');await Promise.race([stopped,sleep(10000,undefined,{ref:false})]);if(server.exitCode===null)server.kill()}
    await stopped
    await fs.writeFile(path.join(root,'server.log'),log)
    console.log('Local evidence:',root)
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
