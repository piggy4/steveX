const test = require('node:test')
const assert = require('node:assert/strict')
const { Vec3 } = require('vec3')
const { Brain } = require('../src/agent/brain')
const { SteveXAgent } = require('../src/agent/agent')
const { loadCommands } = require('../src/commands')
const perception = require('../src/agent/perception_profile')
const { selectEntity } = require('../src/commands/entity_target')

const ASSISTED = 'vision-assisted'
const visionConfig = { brain: { vision: true, perception: ASSISTED } }

test('perception mode is validated and text is the default', () => {
  assert.equal(perception.resolvePerception({}), 'text')
  assert.equal(perception.resolvePerception(visionConfig), ASSISTED)
  assert.throws(() => perception.resolvePerception({ brain: { perception: ASSISTED } }), /requires brain.vision=true/)
  assert.throws(() => perception.resolvePerception({ brain: { vision: true, perception: 'vision-strict' } }), /not implemented/)
  assert.throws(() => perception.resolvePerception({ brain: { perception: 'xray' } }), /must be one of/)
  const { commands, queryNames } = loadCommands()
  assert.throws(() => new SteveXAgent(visionConfig, 'blind', commands, { queryNames }), /requires an enabled renderer/)
  assert.equal(new SteveXAgent(visionConfig, 'seeing', commands, { queryNames, renderService: {} }).perception, ASSISTED)
})

test('vision-assisted catalog hides search and self-targeting commands and narrows entity commands', async () => {
  const { commands, queryNames } = loadCommands()
  const text = new Brain(new SteveXAgent({}, 'text', commands, { queryNames }), {}, { emit() {} })
  const agent = new SteveXAgent(visionConfig, 'vision', commands, { queryNames, renderService: {} })
  const brain = new Brain(agent, {}, { emit() {} }, { allowAssistedDrop: true })
  const names = new Set(brain.availableCommands.map(c => c.name))
  for (const hidden of ['findblock', 'nearby', 'findplayer', 'collect', 'follow']) {
    assert.ok(text.availableCommands.some(c => c.name === hidden), hidden)
    assert.equal(names.has(hidden), false, hidden)
    assert.equal(brain.pickCommand(`${hidden} oak_log`), null)
  }
  for (const kept of ['observe', 'pos', 'inventory', 'recipes', 'look', 'dig', 'goto', 'right', 'attack', 'interactentity', 'drop']) assert.ok(names.has(kept), kept)
  const state = await brain.gatherState()
  assert.match(state, /^attack @crosshair -- /m)
  assert.match(state, /^interactentity @crosshair \[normal\|at\]/m)
  assert.doesNotMatch(state, /to <player>/)
  assert.equal(brain.allowAssistedDrop, false)
  assert.equal(brain.pickCommand('drop bread 1 to Alex'), null)
  assert.match(brain.buildSystem(), /PERCEPTION MODE vision-assisted/)
  assert.doesNotMatch(text.buildSystem(), /PERCEPTION MODE/)
})

test('execution layer rejects restricted brain calls but not manual calls', async () => {
  const calls = []
  const commands = {
    findblock: async () => { calls.push('findblock'); return { ok: true, output: 'oak_log at 1 2 3' } },
    attack: async (bot, args) => { calls.push('attack ' + args[0]); return { ok: true, target: { id: 7, name: 'zombie' }, output: 'Hit zombie (7)' } },
  }
  const agent = new SteveXAgent(visionConfig, 'gate', commands, { queryNames: new Set(['findblock', 'attack']), renderService: {} })
  agent.bot = {}; agent.connected = true
  for (const input of ['findblock oak_log', 'attack zombie', 'drop bread 1 to Alex']) {
    const result = await agent._performCommand(input, { source: 'brain' })
    assert.equal(result.errorCode, 'PERCEPTION_RESTRICTED', input)
  }
  assert.deepEqual(calls, [])
  const hit = await agent._performCommand('attack @crosshair', { source: 'brain' })
  assert.deepEqual(hit.target, { name: 'zombie' })
  assert.equal(hit.output, 'Hit zombie')
  assert.equal((await agent._performCommand('findblock oak_log', { source: 'manual' })).ok, true)
  assert.deepEqual(calls, ['attack @crosshair', 'findblock'])
  const recorded = JSON.stringify(agent.timeline.entries)
  assert.match(recorded, /PERCEPTION_RESTRICTED/)
  assert.doesNotMatch(recorded, /"id":7|oak_log at/)
})

test('results keep only F3-level crosshair data and never describe unseen target cells', () => {
  const crosshair = { type: 'block', name: 'stone', position: { x: 1, y: 65, z: 0 }, hitPoint: { x: 1.5, y: 65.5, z: 0 }, face: 2, distance: 1.2 }
  const look = perception.sanitizeResult(ASSISTED, 'look', ['block', '2', '65', '0'], {
    ok: true, target: new Vec3(2, 65, 0), aimPoint: new Vec3(2.5, 65.3, 0.5), shapeSource: 'crop-selection-shape', shapeIndex: 0,
    raycastAvailable: true, crosshair, targetMatched: false, output: 'Turned toward wheat at 2 65 0; inspect crosshair before interacting' })
  assert.deepEqual(look.crosshair, { type: 'block', name: 'stone', position: { x: 1, y: 65, z: 0 } })
  assert.equal(look.targetMatched, false)
  for (const field of ['aimPoint', 'shapeSource', 'shapeIndex']) assert.equal(field in look, false)
  assert.doesNotMatch(JSON.stringify(look), /wheat/)
  const entity = perception.sanitizeResult(ASSISTED, 'look', ['angle', '0', '0'], {
    ok: true, crosshair: { type: 'entity', id: 9, name: 'cow', position: { x: 0, y: 64, z: 2 }, hitPoint: {}, distance: 2 } })
  assert.deepEqual(entity.crosshair, { type: 'entity', name: 'cow' })
  const dig = perception.sanitizeResult(ASSISTED, 'dig', ['2', '65', '0'], {
    ok: false, errorCode: 'TARGET_OBSTRUCTED', mode: 'coordinates', phase: 'aim', target: { block: 'diamond_ore', position: { x: 2, y: 65, z: 0 } } })
  assert.deepEqual(dig.target, { position: { x: 2, y: 65, z: 0 } })
  const dug = { ok: true, mode: 'coordinates', phase: 'dig', target: { block: 'stone', position: { x: 2, y: 65, z: 0 } } }
  assert.deepEqual(perception.sanitizeResult(ASSISTED, 'dig', ['2', '65', '0'], dug), dug)
  assert.deepEqual(perception.sanitizeResult('text', 'look', ['angle'], { crosshair }), { crosshair })
})

test('@crosshair selects only the entity the pick ray hits', () => {
  const self = { id: 1, position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62, height: 1.8, yaw: 0, pitch: 0 }
  const ahead = { id: 2, name: 'cow', position: new Vec3(0.5, 64, -2), width: 0.9, height: 1.8 }
  const nearerElsewhere = { id: 3, name: 'cow', position: new Vec3(1.5, 64, 1.5), width: 0.9, height: 1.4 }
  const bot = { entity: self, entities: { 1: self, 2: ahead, 3: nearerElsewhere }, version: '1.21.1',
    world: { raycast: () => null } }
  assert.equal(selectEntity(bot, '@crosshair'), ahead)
  assert.equal(selectEntity(bot, 'cow'), nearerElsewhere)
  self.yaw = Math.PI / 2
  assert.equal(selectEntity(bot, '@crosshair'), undefined)
})

test('vision look block at an air or unloaded cell looks at the point without naming the cell', async () => {
  const look = loadCommands().commands.look
  const make = name => ({ version: '1.21.1', entity: { id: 1, position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62, height: 1.8, yaw: 0, pitch: 0 },
    entities: {}, world: { raycast: () => null }, looked: null,
    blockAt: () => name ? { name, position: new Vec3(0, 65, -3), stateId: 0, shapes: [] } : null,
    async lookAt(point) { this.looked = point } })
  for (const name of ['air', null]) {
    const bot = make(name)
    const vision = await look(bot, ['block', '0', '65', '-3'], { perception: ASSISTED }, {})
    assert.equal(vision.ok, true)
    assert.deepEqual([bot.looked.x, bot.looked.y, bot.looked.z], [0.5, 65.5, -2.5])
    assert.equal(vision.targetMatched, false)
    assert.doesNotMatch(JSON.stringify(vision), /TARGET_IS_AIR|BLOCK_UNAVAILABLE|"air"/)
    const text = await look(make(name), ['block', '0', '65', '-3'], { perception: 'text' }, {})
    assert.equal(text.errorCode, name ? 'TARGET_IS_AIR' : 'BLOCK_UNAVAILABLE')
  }
})

test('crosshair entity picking skips spectators such as the renderer spectating this agent', () => {
  const self = { id: 1, position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62, height: 1.8, yaw: 0, pitch: 0 }
  // The renderer spectates from the agent's own eye position, so the ray starts inside its box.
  const renderer = { id: 5, type: 'player', name: 'player', username: 'SteveXRenderer', position: new Vec3(0.5, 64, 0.5), width: 0.6, height: 1.8 }
  const cow = { id: 2, type: 'mob', name: 'cow', position: new Vec3(0.5, 64, -2), width: 0.9, height: 1.8 }
  const bot = { entity: self, entities: { 1: self, 2: cow, 5: renderer }, version: '1.21.1', world: { raycast: () => null },
    players: { SteveXRenderer: { username: 'SteveXRenderer', gamemode: 3, entity: renderer } } }
  assert.equal(selectEntity(bot, '@crosshair'), cow)
  bot.players.SteveXRenderer.gamemode = 0
  assert.equal(selectEntity(bot, '@crosshair'), renderer)
})

test('a reply naming a hidden command is recorded with its perception reason, not as malformed', async t => {
  const agent = new SteveXAgent(visionConfig, 'reason', { pos: async () => ({ ok: true, output: 'position' }) },
    { queryNames: new Set(['pos']), renderService: {} })
  agent.bot = { version: '1.21.1' }; agent.connected = true
  const brain = new Brain(agent, { apiKey: 'fixture-only' }, { emit() {} }, { allowedCommands: ['pos', 'collect', 'nearby'] })
  agent.brainLoop = brain
  t.after(() => { brain.stop(); agent.commandRuntime.close(); agent.executor.close() })
  brain.running = true
  const replies = ['collect black_wool', 'not a command']
  brain.llm.chat = async () => replies.shift()
  await brain.tick()
  await brain.tick()
  const [restricted, malformed] = agent.timeline.entries.slice(-2)
  assert.equal(restricted.command, 'collect black_wool')
  assert.equal(restricted.result.errorCode, 'PERCEPTION_RESTRICTED')
  assert.match(restricted.result.error, /collect is unavailable in perception mode vision-assisted/)
  assert.equal(malformed.command, '(no valid command)')
})

test('crosshair entity picking ignores entities behind the eye and keeps vanilla inside-box picks', () => {
  const self = { id: 1, position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62, height: 1.8, yaw: 0, pitch: 0 }
  // yaw 0 faces north (-z): a cow 2 blocks south is behind the agent on the same line.
  const behind = { id: 2, type: 'mob', name: 'cow', position: new Vec3(0.5, 64, 2.5), width: 0.9, height: 1.8 }
  const bot = { entity: self, entities: { 1: self, 2: behind }, version: '1.21.1', world: { raycast: () => null }, players: {} }
  assert.equal(selectEntity(bot, '@crosshair'), undefined)
  self.yaw = Math.PI // face south
  assert.equal(selectEntity(bot, '@crosshair'), behind)
  const inside = { id: 3, type: 'mob', name: 'pig', position: new Vec3(0.5, 64.5, 0.5), width: 0.9, height: 1.8 }
  bot.entities[3] = inside
  assert.equal(selectEntity(bot, '@crosshair'), inside)
})
