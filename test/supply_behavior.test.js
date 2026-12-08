const test = require('node:test')
const assert = require('node:assert/strict')
const {supply} = require('../src/agent/supply_behavior')

function fixture({relocated=false, replaceAtWithdraw=false, wrongSource=false, marked=false, chooseDecoy=false}={}) {
  const source = {x:2,y:65,z:0}, replacement = {...source,z:2}
  const behavior = {source,item:'stick',dimension:'overworld',version:1}
  const decoy = {x:0,y:65,z:2}, marker = {x:3,y:65,z:2}
  if(marked)behavior.marker='gold_block'
  let instance = {}, revisions = 0
  const commands = []
  const task = supply({
    behavior,count:2,currentWindow:()=>instance,
    revise:async ({candidates,marker:observed})=>{
      revisions++
      assert.deepEqual(candidates[0].position,replacement)
      if(marked)assert.deepEqual(observed,marker)
      return chooseDecoy?1:0
    },
    execute:async (command, options)=>{
      commands.push(command)
      if(command==='pos') return {ok:true,output:'Position: 0.5 65.0 0.5 | Dimension: overworld'}
      if(relocated && command==='look block 2 65 0') return {ok:false,errorCode:'TARGET_IS_AIR'}
      if(command.startsWith('look')) return {ok:true,targetMatched:true,crosshair:{name:'chest'}}
      if(command.startsWith('findblock gold_block')) return {ok:true,blocks:[{position:marker}]}
      if(command.startsWith('findblock')) return {ok:true,blocks:marked?[{position:replacement},{position:decoy}]:[{position:replacement}]}
      if(command==='right click') return {ok:true,confirmed:true}
      if(command==='window') return {ok:true,window:{
        openedFrom:{name:'chest',dimension:'overworld',position:relocated||wrongSource?replacement:source},
        slots:[{ref:'chest:1',name:'stick',count:5}]
      }}
      assert.equal(command,'transfer withdraw chest:1 2')
      if(replaceAtWithdraw)instance={}
      return options.checkWindow() ?? {ok:true,confirmed:true,changes:[{
        ref:'chest:1',before:{name:'stick',count:5},after:{name:'stick',count:3}
      }]}
    }
  })
  return {behavior,commands,task,revisions:()=>revisions,replacement}
}
async function finish(task) {
  let state
  do {state=await task.next()}while(!state.done)
  return state.value
}
test('supply can stop before dispatch and reuse a known source without a model',async ()=>{
  const f=fixture()
  assert.deepEqual((await f.task.next()).value,{phase:'before',node:'dimension',command:'pos'})
  assert.deepEqual(f.commands,[])
  assert.deepEqual(await finish(f.task),{ok:true,behavior:f.behavior})
  assert.equal(f.revisions(),0)
})
test('supply revises only the source after the confirmed withdrawal',async ()=>{
  const f=fixture({relocated:true})
  const result=await finish(f.task)
  assert.deepEqual(result,{ok:true,behavior:{...f.behavior,source:f.replacement,version:2}})
  assert.equal(f.revisions(),1)
})
test('supply neither writes the wrong window nor commits an interrupted revision',async ()=>{
  const wrong=fixture({wrongSource:true})
  assert.equal((await finish(wrong.task)).reason,'UNEXPECTED_CONTAINER')
  assert.ok(!wrong.commands.some(c=>c.startsWith('transfer')))
  const stale=fixture({relocated:true,replaceAtWithdraw:true})
  assert.deepEqual(await finish(stale.task),{ok:false,reason:'WITHDRAWAL_NOT_CONFIRMED',behavior:stale.behavior})
})
test('a model-selected decoy cannot be opened or written through the revision branch',async ()=>{
  const f=fixture({relocated:true,marked:true,chooseDecoy:true})
  assert.deepEqual(await finish(f.task),{ok:false,reason:'REPLACEMENT_MARKER_MISMATCH',behavior:f.behavior})
  assert.equal(f.revisions(),1)
  assert.ok(!f.commands.includes('right click'))
})
