const test = require('node:test')
const assert = require('node:assert/strict')
const { Brain } = require('../src/agent/brain')
const { SteveXAgent } = require('../src/agent/agent')
const { loadCommands } = require('../src/commands')

test('per-decision capture sends only a fresh image and fails closed', async () => {
  const { commands, queryNames } = loadCommands()
  const renderService = { readRgb: async (_, frame) => Buffer.from(frame.bytes) }
  const config = { brain: { vision: true, perception: 'vision-assisted', captureMode: 'per-decision' } }
  const agent = new SteveXAgent(config, 'vision', commands, { queryNames, renderService })
  agent.isOnline = () => true
  const events = [], requests = []
  const brain = agent.brainLoop = new Brain(agent, { apiKey: 'fixture' }, { emit: (type, data) => events.push({ type, data }) })
  const onDemand = new SteveXAgent({ brain: { vision: true, perception: 'vision-assisted' } }, 'vision', commands, { queryNames, renderService })
  assert.equal(brain.buildSystem(), new Brain(onDemand, {}, { emit() {} }).buildSystem())
  assert.deepEqual(brain.availableCommands, new Brain(onDemand, {}, { emit() {} }).availableCommands)
  let captures = 0
  agent.captureObservation = async ({ passive, timings, rgbOnly }) => {
    assert.equal(passive, true)
    assert.equal(rgbOnly, true)
    Object.assign(timings, { queueMs: 2, captureMs: 3 })
    if (++captures === 3) return { ok: false, error: 'Renderer unavailable' }
    return { ok: true, observation: { frame: { bytes: 'frame-' + captures }, observedAt: new Date(1760000000000 + captures).toISOString() } }
  }
  brain.llm.chat = async messages => { requests.push(messages); return 'pos' }
  for (let i = 1; i <= 2; i++) {
    const handle = await brain.requestDecision()
    await handle.result
    const parts = requests.at(-1)[1].content.filter(part => part.type === 'image_url')
    assert.deepEqual(parts.map(part => part.image_url.url), ['data:image/png;base64,' + Buffer.from('frame-' + i).toString('base64')])
    assert.ok(requests.at(-1)[1].content[0].text.endsWith(`First-person screenshot: timestamp=${1760000000000 + i} (Unix milliseconds).\n\nReply with ONE command:`))
    assert.equal(agent.takePlannerImage(), null)
    assert.ok(events.some(e => e.type === 'agent:planner:capture' && e.data.requestId === handle.requestId && e.data.queueMs === 2))
  }
  await assert.rejects(brain.requestDecision(), /Renderer unavailable/)
  assert.equal(requests.length, 2)
  assert.ok(events.some(e => e.type === 'agent:planner:capture' && !e.data.ok))
})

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
    assert.equal(options.rgbOnly, on.config.brain.rgbOnly !== false)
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
      assert.ok(content[0].text.endsWith(`First-person screenshot: timestamp=${Date.parse('2026-12-08T00:00:00Z')} (Unix milliseconds).\n\nReply with ONE command:`))
      assert.doesNotMatch(content[0].text, /pixels alone/)
    } else {
      assert.equal(typeof content, 'string')
      assert.ok(content.endsWith('Reply with ONE command:'))
      assert.doesNotMatch(content, /First-person screenshot: timestamp=/)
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

test('planner can explicitly retain full observations', async () => {
  const agent = new SteveXAgent({ brain: { vision: true, rgbOnly: false } }, 'full', {}, { renderService: {} })
  agent.captureObservation = async options => {
    assert.equal(options.rgbOnly, false)
    return { ok: false, error: 'fixture' }
  }
  assert.equal((await agent.observeForPlanner()).error, 'fixture')
})
