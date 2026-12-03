const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { lookAndWaitForSentRotation, trackSentRotation } = require('../src/agent/sent_rotation')

function fakeBot() {
  const bot = new EventEmitter()
  bot._client = new EventEmitter()
  bot._client.write = () => {}
  bot.look = async () => {}
  trackSentRotation(bot)
  return bot
}

test('look completion and a matching yaw alone are not sufficient for an assisted throw', async () => {
  const bot = fakeBot()
  let ready = false
  const pending = lookAndWaitForSentRotation(bot, Math.PI, Math.PI/4).then(() => { ready = true })
  bot._client.write('look', {yaw:0,pitch:40})
  bot._client.write('position', {yaw:0,pitch:-45})
  await Promise.resolve()
  assert.equal(ready,false)
  bot._client.write('position_look', {yaw:360,pitch:-44.95})
  await pending
  assert.equal(ready,true)
  assert.equal(bot.listenerCount('end'),0)
  await lookAndWaitForSentRotation(bot, Math.PI, Math.PI/4)
})

test('cancellation, correction and timeout cannot let an unsent rotation through', async () => {
  const bot = fakeBot()
  bot._client.write('look',{yaw:0,pitch:-45})
  bot._client.emit('position')
  await assert.rejects(lookAndWaitForSentRotation(bot,Math.PI,Math.PI/4,undefined,20),{code:'DROP_AIM_NOT_SENT'})
  const cancel = new AbortController()
  const pending = lookAndWaitForSentRotation(bot,Math.PI,Math.PI/4,cancel.signal)
  cancel.abort()
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(bot.listenerCount('end'),0)
})
