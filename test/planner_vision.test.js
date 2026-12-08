const test = require('node:test')
const assert = require('node:assert/strict')
const { Brain } = require('../src/agent/brain')
const { SteveXAgent } = require('../src/agent/agent')
const { loadCommands } = require('../src/commands')

test('planner vision is opt-in and never changes the system message', async () => {
  const { commands, queryNames } = loadCommands()
  const off = new SteveXAgent({ brain: { vision: false } }, 'off', commands, { queryNames, renderService: {} })
  const missing = new SteveXAgent({ brain: { vision: true } }, 'missing', commands)
  const on = new SteveXAgent({ brain: { vision: true } }, 'on', commands, { queryNames, renderService: {} })
  for (const agent of [off, missing]) {
    assert.equal(Object.hasOwn(agent.commands, 'observe'), false)
    const brain = new Brain(agent, {}, { emit() {} }, { allowedCommands: ['observe', 'pos'] })
    assert.match(await brain.gatherState(), /pos/)
    assert.doesNotMatch(await brain.gatherState(), /Visual observation|First-person image captured|^observe --/mi)
    assert.equal(brain.pickCommand('observe'), null)
  }
  const events = []
  on.isOnline = () => true
  on.captureObservation = async options => {
    assert.equal(options.perspective, 'first-person')
    return { ok: true, observation: { frame: {}, observedAt: '2026-12-08T00:00:00Z' } }
  }
  on.renderService.readRgb = async () => Buffer.from('test-image-bytes')
  const brain = on.brainLoop = new Brain(on, { apiKey: 'test-only' }, { emit: (...args) => events.push(args) })
  assert.equal(brain.buildSystem(), new Brain(off, {}, { emit() {} }).buildSystem())
  assert.equal(brain.pickCommand('observe'), 'observe')
  assert.equal(on.takePlannerImage(null), null)
  const result = await on.commands.observe(null, [], on, {})
  assert.equal(result.ok, true)
  assert.match(result.output, /2026-12-08T00:00:00Z/)
  assert.doesNotMatch(JSON.stringify(result), /base64/)
  assert.equal(on.takePlannerImage({ revision: 0 }), null)
  let requests = 0
  brain.llm.chat = async messages => {
    const content = messages[1].content
    if (++requests % 2 === 1) {
      assert.match(content[1].image_url.url, /^data:image\/png;base64,/)
      assert.match(content[0].text, /2026-12-08T00:00:00Z/)
    } else {
      assert.equal(typeof content, 'string')
    }
    return 'pos'
  }
  await (await brain.requestDecision()).result
  await (await brain.requestDecision()).result
  assert.equal((await on.observeForPlanner()).ok, true)
  await (await brain.requestDecision()).result
  await (await brain.requestDecision()).result
  assert.equal(requests, 4)
  assert.match(JSON.stringify(events), /image omitted/)
  assert.doesNotMatch(JSON.stringify(events), /base64/)
  assert.equal((await on.observeForPlanner()).ok, true)
  on.captureObservation = async () => ({ ok: false, error: 'Capture timed out' })
  assert.equal((await on.observeForPlanner()).ok, false)
  assert.equal(on.takePlannerImage(null), null)
})
