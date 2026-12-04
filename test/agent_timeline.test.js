const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentTimeline, pickupObservation } = require('../src/agent/timeline')
const { Brain } = require('../src/agent/brain')

test('timeline sequences API outcomes and pickups at the same timestamp and retains references', async () => {
  const timeline = new AgentTimeline()
  const brain = new Brain({timeline}, {}, {})
  const deltas = [{kind:'inventory',item:'bread',delta:1}]
  timeline.recordCommand('craft bread', {ok:true,confirmed:true,changes:deltas,output:'Verbose duplicate prose'}, 'call-a', 10)
  timeline.append('pickup',{item:'wheat',count:1},10)
  timeline.recordCommand('pos',{ok:true,output:'Position: 0 0 0'},'call-b',10)
  const rows = (await brain.gatherState()).split('\n').filter(line=>line.startsWith('{"seq":')).map(JSON.parse)
  assert.deepEqual(rows.map(row=>[row.seq,row.timestamp,row.kind]),[[1,10,'api_result'],[2,10,'pickup'],[3,10,'api_result']])
  assert.deepEqual(rows[0].result.changes,deltas)
  assert.equal(rows[0].result.message,undefined)
  assert.equal(rows[0].callId,'call-a')
  assert.equal(rows[2].result.message,'Position: 0 0 0')
})

test('pickup records only this player and uses the server packet quantity, not the cached stack size', () => {
  const bot = {entity:{id:1},entities:{2:{name:'item',getDroppedItem:()=>({name:'wheat',count:64})},3:{name:'experience_orb'}}}
  const own = {collectorEntityId:1,collectedEntityId:2}
  assert.deepEqual(pickupObservation(bot,{...own,pickupItemCount:3}),{entityId:2,item:'wheat',count:3,source:'server-collect-packet'})
  assert.equal(pickupObservation(bot,own).count,null)
  assert.equal(pickupObservation(bot,{...own,collectorEntityId:5}),null)
  assert.equal(pickupObservation(bot,{...own,collectedEntityId:3}),null)
})
