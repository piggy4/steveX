// Live check: the 1.21.11 Fabric renderer observes a vanilla 1.21.1 (MineCollab) server through ViaProxy.
// node scripts/vision-viaproxy-live.js --live [--ask-model | --capture-timing | --rgb-only-smoke | --alternate-rgb]
// --ask-model sends the captured frame once to the configured planner model (configs/environments/app.json).
// Env: VISION_TEST_SERVER_JAR (default benchmarks/minecollab/server/server.jar), VISION_TEST_JAVA (JDK 21+ for the server),
// RENDERER_JAVA_HOME (JDK 21 for the Fabric client), VIAPROXY_JAR (default runs/vision-smoke-deps/ViaProxy-3.4.14.jar).
const fs=require('node:fs/promises'),path=require('node:path'),{spawn,execFile}=require('node:child_process')
const {AgentManager}=require('../src/agent/agent_manager')
const rgbSmoke=process.argv.includes('--rgb-only-smoke')
const alternateRgb=process.argv.includes('--alternate-rgb')
const root=path.resolve(__dirname,'..'),timingSmoke=alternateRgb||rgbSmoke||process.argv.includes('--capture-timing')
const directory=path.join(root,timingSmoke?'runs/vision-capture-timing-'+Date.now():'runs/vision-viaproxy')
const native=process.argv.includes('--native-1.21.11')
const SERVER_PORT=25591,PROXY_PORT=25592,RENDER_PORT=25550,VERSION=native?'1.21.11':'1.21.1'
const serverJar=process.env.VISION_TEST_SERVER_JAR||path.join(root,'benchmarks/minecollab/server/server.jar')
const java=process.env.VISION_TEST_JAVA||'java'
const rendererJavaHome=process.env.RENDERER_JAVA_HOME||'C:/Program Files/Eclipse Adoptium/jdk-21.0.8.9-hotspot'
const viaProxyJar=process.env.VIAPROXY_JAR||path.join(root,'runs/vision-smoke-deps/ViaProxy-3.4.14.jar')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const children=[],report={minecraft:VERSION,renderer:native?'1.21.11 direct':'1.21.11 via ViaProxy',checks:{}}
let manager,server,closing=false

function launch(name,exe,args,cwd,env=process.env){
  const child=spawn(exe,args,{cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']})
  const state={name,child,log:'',exited:false}
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{state.log+=b})
  child.on('error',error=>{state.error=error})
  child.on('exit',code=>{state.exited=true;state.exitCode=code})
  children.push(state);return state
}
async function until(check,label,ms=120000){const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await sleep(200)}throw Error('Timed out: '+label)}
async function logUntil(state,pattern,from=0,ms=120000){await until(()=>{if(state.error)throw state.error;if(pattern.test(state.log.slice(from)))return true;if(state.exited)throw Error(state.name+' exited '+state.exitCode+'\n'+state.log.slice(-1500));return false},state.name+' '+pattern,ms)}
async function command(text,pattern){
  const from=server.log.length,ack='STEVEX_ACK_'+require('node:crypto').randomUUID()
  server.child.stdin.write(text+'\nsay '+ack+'\n')
  await logUntil(server,new RegExp(ack),from)
  if(pattern&&!pattern.test(server.log.slice(from)))throw Error(`Unexpected response for ${text}: ${server.log.slice(from,from+400)}`)
}
function check(name,ok,detail){report.checks[name]={ok:!!ok,...(detail===undefined?{}:{detail})};console.log(ok?'PASS':'FAIL',name,detail===undefined?'':JSON.stringify(detail))}

async function askModel(png){
  const cfg=require(path.join(root,'configs/environments/app.json')).agents[0].llm
  const apiKey=cfg.apiKey||process.env[cfg.apiKeyEnv||'']
  if(!apiKey)throw Error('No planner API key configured')
  const response=await fetch(cfg.baseUrl,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+apiKey,...cfg.headers,
    ...(cfg.sessionHeader?{[cfg.sessionHeader]:require('node:crypto').randomUUID()}:{})},
    body:JSON.stringify({model:cfg.model,max_tokens:3000,messages:[{role:'user',content:[
      {type:'text',text:'This is a first-person Minecraft screenshot. In one short sentence, name the blocks and creatures directly ahead.'},
      {type:'image_url',image_url:{url:'data:image/png;base64,'+png.toString('base64')}}]}]})})
  const body=await response.json().catch(()=>null)
  return {status:response.status,answer:body?.choices?.[0]?.message?.content??null,usage:body?.usage?{prompt:body.usage.prompt_tokens,completion:body.usage.completion_tokens}:null}
}

async function probeRgb(png){
  const cfg=require(path.join(root,'configs/environments/app.json')).agents[0].llm
  const apiKey=cfg.apiKey||process.env[cfg.apiKeyEnv||'']
  if(!apiKey)return {skipped:'No planner API key configured'}
  const base=process.env.STEVEX_SMOKE_LLM_URL||cfg.baseUrl
  const response=await fetch(base,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+apiKey,...cfg.headers,
    ...(cfg.sessionHeader?{[cfg.sessionHeader]:require('node:crypto').randomUUID()}:{})},
    body:JSON.stringify({model:process.env.STEVEX_SMOKE_LLM_MODEL||cfg.model,max_tokens:2000,messages:[{role:'user',content:[
      {type:'text',text:'This is a first-person Minecraft screenshot. Which colored blocks are directly ahead? Reply only with each color separated by spaces.'},
      {type:'image_url',image_url:{url:'data:image/png;base64,'+png.toString('base64')}}]}]})})
  const body=await response.json().catch(()=>null),answer=(body?.choices?.[0]?.message?.content||'').toLowerCase()
  return {status:response.status,answer:answer.trim(),gold:/gold|yellow/.test(answer),emerald:/emerald|green/.test(answer)}
}

async function shutdown(){
  if(closing)return;closing=true
  await manager?.close().catch(()=>{})
  if(server&&!server.exited){server.child.stdin.write('stop\n');await until(()=>server.exited,'server stop',30000).catch(()=>server.child.kill())}
  for(const s of children){
    if(!s.exited){
      if(process.platform==='win32')await new Promise(r=>execFile('taskkill.exe',['/PID',String(s.child.pid),'/T','/F'],{windowsHide:true},()=>r()))
      else s.child.kill()
    }
    await fs.writeFile(path.join(directory,s.name+'.log'),s.log).catch(()=>{})
  }
  await fs.writeFile(path.join(directory,'results.json'),JSON.stringify(report,null,2))
}

async function main(){
  if(!process.argv.includes('--live'))throw Error('Pass --live to start an isolated server, ViaProxy and the Fabric renderer')
  if(!timingSmoke)await fs.rm(path.join(directory,'server'),{recursive:true,force:true})
  await fs.mkdir(path.join(directory,'server'),{recursive:true})
  await fs.mkdir(path.join(directory,'viaproxy'),{recursive:true})
  await fs.writeFile(path.join(directory,'server/eula.txt'),'eula=true\n')
  await fs.writeFile(path.join(directory,'server/server.properties'),[`server-ip=127.0.0.1`,`server-port=${SERVER_PORT}`,'online-mode=false',
    'level-type=minecraft:flat','spawn-protection=0','view-distance=4','simulation-distance=4','difficulty=peaceful','gamemode=survival',
    'enable-rcon=false','pause-when-empty-seconds=-1','generate-structures=false'].join('\n')+'\n')
  process.on('SIGINT',shutdown)
  const serverCp=process.env.STEVEX_SERVER_CP
  server=launch('minecraft',java,serverCp?['-Xmx1536M','-cp',serverCp,'net.minecraft.server.Main','nogui']:['-Xmx1536M','-jar',serverJar,'nogui'],path.join(directory,'server'))
  await logUntil(server,/Done \(/,0,180000)
  if(!native){
    const proxy=launch('viaproxy',java,['-jar',viaProxyJar,'cli','--bind-address',`127.0.0.1:${PROXY_PORT}`,
    '--target-address',`127.0.0.1:${SERVER_PORT}`,'--target-version',VERSION,'--auth-method','NONE'],path.join(directory,'viaproxy'))
    await logUntil(proxy,/Binding proxy server/,0,60000)
  }

  const agentName='Vision-A',username='VisionA'
  const config={web:{host:'127.0.0.1',port:8093},worldMap:{enabled:false},
    renderer:{enabled:true,protocolProxy:!native,url:`ws://127.0.0.1:${RENDER_PORT}`,memoryNamespace:'vision-viaproxy-'+Date.now(),
      outputDir:path.join(directory,'observations'),gameDir:'fabric/renderer/run-renderer'},
    agents:[{name:agentName,minecraft:{host:'127.0.0.1',port:SERVER_PORT,version:VERSION,username,auth:'offline'},
      brain:{enabled:false,vision:true,perception:'vision-assisted',
        captureMode:process.argv.includes('--planner-smoke')?'per-decision':'on-demand'}}]}
  if(alternateRgb){
    const source=config.agents[0]
    config.agents.push({...source,name:'Vision-B',minecraft:{...source.minecraft,username:'VisionB'}})
  }
  manager=new AgentManager(()=>config)
  manager.connectAgent(agentName)
  await until(()=>manager.agents.get(agentName)?.isOnline(),'agent online',60000)
  const agent=manager.agents.get(agentName),bot=agent.bot
  if(alternateRgb){
    manager.connectAgent('Vision-B')
    await until(()=>manager.agents.get('Vision-B')?.isOnline(),'second agent online',60000)
  }

  launch('renderer','powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/run-renderer.ps1'),
    '-Server',`127.0.0.1:${native?SERVER_PORT:PROXY_PORT}`,'-Port',String(RENDER_PORT)],root,{...process.env,JAVA_HOME:rendererJavaHome})
  await logUntil(server,/SteveXRenderer joined the game/,0,600000)
  check(native?'renderer-joined-directly':'renderer-joined-through-viaproxy',true)
  await command('op SteveXRenderer',/Made SteveXRenderer|already/)
  await command('gamemode spectator SteveXRenderer')
  await until(()=>manager.renderService.renderer.isConnected(),'Fabric bridge',120000)
  await until(async()=>Boolean((await manager.renderService.status()).state?.spectator),'spectator confirmed by client',60000)

  // Fixed scene north of the agent: a gold block, a lapis block and a cow without AI.
  await command('time set noon');await command('weather clear')
  await command(`tp ${username} 0.5 -60 0.5 180 0`)
  await command('setblock -1 -60 -3 gold_block');await command('setblock 1 -60 -3 lapis_block')
  await command('summon cow 0.5 -60 -2 {NoAI:1b,Rotation:[90f,0f]}')
  await until(()=>bot.blockAt(new (require('vec3').Vec3)(1,-60,-3))?.name==='lapis_block'&&Object.values(bot.entities).some(e=>e.name==='cow'),'scene loaded',30000)
  await sleep(1500)

  if(alternateRgb){
    const second=manager.agents.get('Vision-B')
    await command('tp VisionB 8.5 -60 0.5 90 0')
    await command('setblock 6 -60 0 emerald_block')
    await command('setblock 4 -60 -2 gold_block')
    await until(()=>Math.abs(second.bot.entity.position.x-8.5)<0.1&&
      second.bot.blockAt(new (require('vec3').Vec3)(6,-60,0))?.name==='emerald_block','second scene loaded')
    const service=manager.renderService
    const capture=service.capture.bind(service)
    let latest
    service.capture=async (...args)=>{ latest=await capture(...args); return latest }
    const rows=[]
    for(const [i, current] of [agent,agent,agent,second,agent,second,agent,second,agent,second,second,second].entries()){
      const timings={}
      latest=null
      const result=await current.observeForPlanner({passive:true,timings})
      const image=current.takePlannerImage(current.brainLoop?.task)
      if(!result.ok||!image||!latest)throw Error(result.error||'Missing planner image')
      const png=Buffer.from(image.url.split(',')[1],'base64')
      const filename=String(i).padStart(2,'0')+'-'+current.name+'.png'
      await fs.writeFile(path.join(directory,filename),png)
      const reused=i>0&&rows[i-1].agent===current.name
      const row={agent:current.name,expectedReuse:reused,frameId:latest.frameId,
        targetUuid:latest.targetUuid,cameraUuid:latest.cameraUuid,camera:latest.camera,
        observedAt:result.observedAt,width:latest.width,height:latest.height,filename,...timings}
      const probe=await probeRgb(png)
      row.probe=probe
      if(!probe.skipped){
        row.visualMatches=current===agent?probe.gold:probe.emerald
        row.viewMatches=current===agent?!probe.emerald:!probe.gold
      }
      rows.push(row)
      report.captureTimings=rows
      check('alternate-rgb-'+i,latest.rgbOnly&&row.bindingReused===reused&&row.writeMs===0&&
        row.cameraUuid===row.targetUuid&&row.targetUuid===(current.bot.entity.uuid||current.bot.player?.uuid)&&
        Math.abs(row.camera.position[0]-(current===agent?0.5:8.5))<0.5&&
        (probe.skipped||row.visualMatches&&row.viewMatches))
      console.log('FRAME',JSON.stringify(row))
      await sleep(500)
    }
    check('all-frames-fresh',new Set(rows.map(row=>row.frameId)).size===rows.length)
    report.passed=Object.values(report.checks).every(c=>c.ok)
    if(!report.passed)process.exitCode=1
    return
  }


  if(rgbSmoke){
    const rows=[]
    const task=agent.brainLoop?.task
    for(let i=0;i<3;i++){
      const fullTiming={},rgbTiming={}
      const full=await agent.captureObservation({passive:true,timings:fullTiming})
      const rgb=await agent.observeForPlanner({passive:true,timings:rgbTiming})
      const image=agent.takePlannerImage(task)
      const png=image&&Buffer.from(image.url.split(',')[1],'base64')
      if(!full.ok||!rgb.ok||!png)throw Error(full.error||rgb.error||'Missing planner image')
      rows.push({full:fullTiming,rgb:rgbTiming,observedAt:rgb.observedAt,pngBytes:png.length,
        dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)]})
      report.captureTimings=rows
      check('rgb-only-pair-'+i,rgbTiming.writeMs===0&&full.observation.sources.includes('depth')&&
        rows[i].dimensions.join(',')===[full.observation.frame.width,full.observation.frame.height].join(',')&&
        (i===0||rows[i].observedAt!==rows[i-1].observedAt),rows[i])
      await sleep(750)
    }
    const files=await fs.readdir(path.join(directory,'observations',config.renderer.memoryNamespace,agentName))
    check('only-full-captures-written-by-bridge',files.length===3*rows.length,files.length)
    report.passed=Object.values(report.checks).every(c=>c.ok)
    if(!report.passed)process.exitCode=1
    return
  }

  if(timingSmoke){
    const rows=[]
    for(const perspective of ['first-person','first-person','first-person','first-person','first-person','third-person-back','first-person','first-person']){
      const timings={}
      const frame=await manager.renderService.capture(agent,undefined,perspective,timings)
      const row={perspective,frameId:frame.frameId,width:frame.width,height:frame.height,...timings}
      rows.push(row)
      report.captureTimings=rows
      console.log('CAPTURE',JSON.stringify(row))
      await sleep(750)
    }
    check('fresh-aligned-frames',new Set(rows.map(row=>row.frameId)).size===rows.length)
    check('binding-reuse',rows.map(row=>row.bindingReused).join(',')==='false,true,true,true,true,false,false,true')
    check('fabric-stage-timing',rows.every(row=>Number.isFinite(row.cameraReadyMs)&&Number.isFinite(row.fabricCaptureMs)))
    report.passed=Object.values(report.checks).every(c=>c.ok)
    if(!report.passed)process.exitCode=1
    return
  }

  const capture=await agent.observeForPlanner({})
  check('observe-captures-first-person-frame',capture.ok,capture.ok?capture.output:capture.error)
  const frame=agent.takePlannerImage(agent.brainLoop?.task)
  if(frame){
    const png=Buffer.from(frame.url.split(',')[1],'base64')
    await fs.writeFile(path.join(directory,'first-person.png'),png)
    check('frame-is-png',png.subarray(1,4).toString()==='PNG',{bytes:png.length})
    if(process.argv.includes('--ask-model')){
      const answer=await askModel(png)
      report.model=answer
      check('model-describes-frame',answer.status===200&&/gold|yellow/i.test(answer.answer||'')&&/cow/i.test(answer.answer||''),answer)
    }
  }

  // The renderer spectates the agent: its player entity must not capture the agent's own crosshair.
  const brainCall=input=>agent._performCommand(input,{source:'brain'})
  // Right after a capture the renderer spectates this agent from its eye position; facing empty sky south,
  // the crosshair must not report the renderer (vanilla never picks spectators).
  check('renderer-listed-as-spectator',bot.players?.SteveXRenderer?.gamemode===3,bot.players?.SteveXRenderer?.gamemode)
  for(const yaw of [0,90,-90]){
    await agent.observeForPlanner({});agent.takePlannerImage(agent.brainLoop?.task)
    const sky=await brainCall(`look angle ${yaw} -30`)
    check(`crosshair-skips-renderer-yaw-${yaw}`,sky.ok&&sky.crosshair?.type!=='entity',sky.crosshair)
  }
  await brainCall('look angle 180 20')
  const looked=await brainCall('look angle ~ ~')
  check('crosshair-hits-cow-not-renderer',looked.crosshair?.type==='entity'&&looked.crosshair?.name==='cow',looked.crosshair)
  const hit=await brainCall('attack crosshair')
  check('attack-crosshair-targets-cow',hit.target?.name==='cow'&&!('id' in (hit.target||{})),{ok:hit.ok,target:hit.target,errorCode:hit.errorCode})
  check('findblock-restricted',(await brainCall('findblock gold_block')).errorCode==='PERCEPTION_RESTRICTED')
  const tags=await brainCall('findblock tags logs')
  check('findblock-tag-directory-available',tags.ok&&tags.mode==='tags',tags)
  await command('kill @e[type=minecraft:cow]')
  await until(()=>!Object.values(bot.entities).some(entity=>entity.name==='cow'),'cow removed')
  const hidden=await brainCall('look block 0 -63 -6')
  check('coordinate-aim-restricted',hidden.errorCode==='PERCEPTION_RESTRICTED',hidden)
  await command('setblock 0 -60 -3 minecraft:chest')
  await command('setblock 0 -59 -1 minecraft:stone')
  const {Vec3}=require('vec3')
  const wall=new Vec3(0,-59,-1), chestPos=new Vec3(0,-60,-3)
  await until(()=>bot.blockAt(wall)?.name==='stone'&&bot.blockAt(chestPos)?.name==='chest','chest and wall loaded')
  await brainCall('look angle 180 10')
  const blocked=await brainCall('look block chest 6')
  check('look-block-rejects-wall',blocked.errorCode==='BLOCK_NOT_FOUND',blocked)
  await command('setblock 0 -59 -1 minecraft:air')
  await until(()=>bot.blockAt(wall)?.name==='air','wall removed')
  const chest=await brainCall('look block chest 6')
  check('look-block-aims-at-chest',chest.ok&&chest.targetMatched,chest)
  const opened=await brainCall('right click')
  check('aimed-right-click-opens-chest',opened.ok&&Boolean(bot.currentWindow),opened)
  await brainCall('close')
  await brainCall('look angle 0 0')
  const behind=await brainCall('look block chest 6')
  check('look-block-rejects-target-behind-camera',behind.errorCode==='BLOCK_NOT_FOUND',behind)
  if(process.argv.includes('--planner-smoke')){
    const {Brain}=require('../src/agent/brain')
    const key=process.env.DEEPSEEK_API_KEY
    if(!key)throw Error('Missing DEEPSEEK_API_KEY')
    const bus=manager.eventBus,captures=new Map(),inputs=new Map()
    bus.on('agent:planner:capture',e=>captures.set(e.requestId,e))
    bus.on('agent:llm:input',e=>inputs.set(e.requestId,e))
    const brain=agent.brainLoop=new Brain(agent,{apiKey:key,model:'deepseek-flash'},bus,
      {goal:'First use pos to check your position and view angles. Then turn north and slightly down with look angle 180 10.'})
    const rows=[]
    for(let i=0;i<2;i++){
      const handle=await brain.requestDecision({trigger:'vision_smoke'})
      const decision=await handle.result
      const capture=captures.get(handle.requestId), input=inputs.get(handle.requestId)
      const images=input.messages.flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(p=>p.type==='image_url').length
      const result=decision.command ? await brain.submitDecision(decision).result : null
      rows.push({requestId:handle.requestId,command:decision.command,images,capture,modelMs:handle.snapshot().modelMs,ok:result?.ok})
      check('planner-fresh-frame-'+(i+1),images===1&&capture?.ok&&rows[i-1]?.capture.observedAt!==capture.observedAt&&result?.ok,rows[i])
    }
    await fs.writeFile(path.join(directory,'per-decision-smoke.json'),JSON.stringify(rows,null,2))
    check('planner-short-goal',rows[0].command==='pos'&&/^look angle (?:180|-180) 10$/.test(rows[1].command??''),rows.map(r=>r.command))
  }
  report.passed=Object.values(report.checks).every(c=>c.ok)
  if(!report.passed)process.exitCode=1
}
main().catch(error=>{console.error(error);report.error=error.message;report.passed=false;process.exitCode=1}).finally(async()=>{await shutdown();console.log('Evidence:',directory,'passed:',report.passed)})
