const test = require('node:test')
const assert = require('node:assert/strict')
const { Vec3 } = require('vec3')
const { Brain } = require('../src/agent/brain')
const { SteveXAgent } = require('../src/agent/agent')
const { loadCommands } = require('../src/commands')
const perception = require('../src/agent/perception_profile')
const { selectEntity, visibleTarget } = require('../src/commands/entity_target')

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
  for (const hidden of ['nearby', 'findplayer']) {
    assert.ok(text.availableCommands.some(c => c.name === hidden), hidden)
    assert.equal(names.has(hidden), false, hidden)
    assert.equal(brain.pickCommand(`${hidden} oak_log`), null)
  }
  for (const kept of ['observe', 'pos', 'inventory', 'recipes', 'look', 'dig', 'goto', 'right', 'attack', 'interactentity', 'drop']) assert.ok(names.has(kept), kept)
  const state = await brain.gatherState()
  assert.match(state, /^attack <entityName\|crosshair> -- /m)
  assert.match(state, /^interactentity <entityName\|crosshair> \[normal\|at\]/m)
  assert.match(state, /to <player>/)
  assert.match(state, /^collect /m)
  assert.match(state, /^follow /m)
  assert.match(state, /^findblock tags \[filter\] -- /m)
  assert.match(state, /look block <blockName\|#tag> \[radius\]/)
  assert.doesNotMatch(state, /look at <|look block <x>|dig x y z|findblock <blockName/)
  assert.equal(perception.checkCall(ASSISTED, 'findblock', ['tags', 'logs']), null)
  assert.equal(perception.checkCall(ASSISTED, 'findblock', ['oak_log']).errorCode, 'PERCEPTION_RESTRICTED')
  assert.equal(brain.allowAssistedDrop, true)
  assert.equal(brain.pickCommand('drop bread 1 to Alex'), 'drop bread 1 to Alex')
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
  for (const input of ['findblock oak_log', 'attack 7', 'attack @crosshair', 'look at 1 2 3', 'look block 1 2 3', 'dig 1 2 3']) {
    const result = await agent._performCommand(input, { source: 'brain' })
    assert.equal(result.errorCode, 'PERCEPTION_RESTRICTED', input)
  }
  assert.deepEqual(calls, [])
  const hit = await agent._performCommand('attack crosshair', { source: 'brain' })
  assert.deepEqual(hit.target, { name: 'zombie' })
  assert.equal(hit.output, 'Hit zombie')
  assert.equal((await agent._performCommand('findblock oak_log', { source: 'manual' })).ok, true)
  assert.deepEqual(calls, ['attack crosshair', 'findblock'])
  const recorded = JSON.stringify(agent.timeline.entries)
  assert.match(recorded, /PERCEPTION_RESTRICTED/)
  assert.doesNotMatch(recorded, /"id":7|oak_log at/)
})

test('results keep only F3-level crosshair data and never describe unseen target cells', () => {
  const crosshair = { type: 'block', name: 'stone', position: { x: 1, y: 65, z: 0 }, hitPoint: { x: 1.5, y: 65.5, z: 0 }, face: 2, distance: 1.2 }
  const look = perception.sanitizeResult(ASSISTED, 'look', ['block', '2', '65', '0'], {
    ok: true, target: new Vec3(2, 65, 0), aimPoint: new Vec3(2.5, 65.3, 0.5), shapeSource: 'crop-selection-shape', shapeIndex: 0,
    raycastAvailable: true, crosshair, targetMatched: false, output: 'Turned toward wheat at 2 65 0; inspect crosshair before interacting' })
  assert.deepEqual(look.crosshair, { type: 'block', name: 'stone' })
  assert.equal(look.targetMatched, false)
  for (const field of ['aimPoint', 'shapeSource', 'shapeIndex']) assert.equal(field in look, false)
  assert.doesNotMatch(JSON.stringify(look), /wheat/)
  const entity = perception.sanitizeResult(ASSISTED, 'look', ['angle', '0', '0'], {
    ok: true, crosshair: { type: 'entity', id: 9, name: 'cow', position: { x: 0, y: 64, z: 2 }, hitPoint: {}, distance: 2 } })
  assert.deepEqual(entity.crosshair, { type: 'entity', name: 'cow' })
  const dig = perception.sanitizeResult(ASSISTED, 'dig', ['2', '65', '0'], {
    ok: false, errorCode: 'TARGET_OBSTRUCTED', mode: 'coordinates', phase: 'aim', target: { block: 'diamond_ore', position: { x: 2, y: 65, z: 0 } } })
  assert.deepEqual(dig.target, {})
  const dug = { ok: true, mode: 'coordinates', phase: 'dig', target: { block: 'stone', position: { x: 2, y: 65, z: 0 } } }
  assert.deepEqual(perception.sanitizeResult(ASSISTED, 'dig', ['2', '65', '0'], dug).target, { block: 'stone' })
  assert.deepEqual(perception.sanitizeResult('text', 'look', ['angle'], { crosshair }), { crosshair })
})

test('named selection ignores targets behind the player or a wall', () => {
  const self = { id: 1, position: new Vec3(0, 0, 0), yaw: 0, pitch: 0, eyeHeight: 1.62 }
  const front = { id: 2, name: 'cow', position: new Vec3(1, 0, -2), height: 2 }
  const behind = { id: 3, name: 'cow', position: new Vec3(0, 0, 1), height: 2 }
  const bot = { entity: self, entities: { 1: self, 2: front, 3: behind }, world: { raycast: () => null } }
  assert.equal(visibleTarget(bot, behind), false)
  assert.equal(selectEntity(bot, 'cow', { visibleOnly: true }), front)
  bot.world.raycast = () => ({})
  assert.equal(selectEntity(bot, 'cow', { visibleOnly: true }), undefined)
})

test('follow checks visibility when starting but keeps its goal when the player moves out of sight', async () => {
  const self = { id: 1, position: new Vec3(0, 0, 0), yaw: 0, pitch: 0 }
  const target = { id: 2, position: new Vec3(0, 0, -2), height: 2 }
  const goals = []
  const { EventEmitter } = require('node:events')
  const bot = Object.assign(new EventEmitter(), {
    entity: self, players: { Alex: { username: 'Alex', entity: target } },
    world: { raycast: () => null }, pathfinder: { setGoal: (...args) => goals.push(args) },
  })
  const { handler } = require('../src/commands/actions/follow')
  const options = { visibleTargetsOnly: true }
  assert.equal((await handler(bot, ['Alex'], {}, options)).ok, true)
  target.position = new Vec3(0, 0, 2)
  assert.equal(goals.length, 1)
  assert.equal(goals[0][1], true)
  assert.equal((await handler(bot, ['Alex'], {}, options)).errorCode, 'TARGET_NOT_VISIBLE')
  bot.emit('entityGone', target)
  assert.deepEqual(goals[1], [null])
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

test('text coordinate look block still rejects air or an unloaded cell', async () => {
  const look = loadCommands().commands.look
  const make = name => ({ version: '1.21.1', entity: { id: 1, position: new Vec3(0.5, 64, 0.5), eyeHeight: 1.62, height: 1.8, yaw: 0, pitch: 0 },
    entities: {}, world: { raycast: () => null }, looked: null,
    blockAt: () => name ? { name, position: new Vec3(0, 65, -3), stateId: 0, shapes: [] } : null,
    async lookAt(point) { this.looked = point } })
  for (const name of ['air', null]) {
    const bot = make(name)
    const text = await look(bot, ['block', '0', '65', '-3'], { perception: 'text' }, {})
    assert.equal(text.errorCode, name ? 'TARGET_IS_AIR' : 'BLOCK_UNAVAILABLE')
    assert.equal(bot.looked, null)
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
  const replies = ['findblock black_wool', 'not a command']
  brain.llm.chat = async () => replies.shift()
  await brain.tick()
  await brain.tick()
  const [restricted, malformed] = agent.timeline.entries.slice(-2)
  assert.equal(restricted.command, 'findblock black_wool')
  assert.equal(restricted.result.errorCode, 'PERCEPTION_RESTRICTED')
  assert.match(restricted.result.error, /findblock world search is unavailable in perception mode vision-assisted/)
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
