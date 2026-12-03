const test = require('node:test')
const assert = require('node:assert/strict')
const { observeFinalScore } = require('../scripts/benchmark-score-window')

test('final scoring waits for the last drop without consuming another model call', async () => {
  let time = 3000
  const result=await observeFinalScore({score:0,lastDropAt:1000,deadline:10000,
    now:()=>time,wait:async ms=>{time+=ms},readScore:async deadline=>{
      assert.equal(deadline,10000)
      assert.equal(time,6000)
      return 11
    }})
  assert.deepEqual(result,{score:11,finalScoreObserved:true,dropObservationComplete:true})
})

test('a real score of zero at the deadline does not imply a complete observation window', async () => {
  let time = 9000
  const result=await observeFinalScore({score:0,lastDropAt:8500,deadline:10000,
    now:()=>time,wait:async ms=>{time+=ms},readScore:async deadline=>{
      assert.ok(time<deadline)
      return 0
    }})
  assert.deepEqual(result,{score:0,finalScoreObserved:true,dropObservationComplete:false})
})
