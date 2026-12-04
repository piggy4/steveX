const test = require('node:test')
const assert = require('node:assert/strict')

const attack = require('../src/commands/actions/attack')
const fish = require('../src/commands/actions/fish')
const anvil = require('../src/commands/actions/anvil')
const furnace = require('../src/commands/actions/furnace')
const enchant = require('../src/commands/actions/enchant')
const moveslot = require('../src/commands/actions/moveslot')
const putaway = require('../src/commands/actions/putaway')
const stop = require('../src/commands/actions/stop')
const gamemode = require('../src/commands/queries/gamemode')
const oxygen = require('../src/commands/queries/oxygen')

test('removed debug queries are absent from the command catalog and dispatch table', () => {
  const { commands, list, queryNames } = require('../src/commands').loadCommands()
  for (const name of ['digtime', 'equipslot']) {
    assert.equal(Object.hasOwn(commands, name), false)
    assert.equal(list.some(command => command.name === name), false)
    assert.equal(queryNames.has(name), false)
  }
})
const goto = require('../src/commands/actions/goto')

test('goto rejects nonfinite coordinates before accessing the pathfinder', async () => {
  for (const coordinates of [['Infinity', '0', '0'], ['0', '-Infinity', '0'], ['0', '0', 'NaN'], ['1x', '0', '0']]) {
    assert.equal((await goto.handler({}, coordinates, {})).ok, false)
  }
  let goal
  const agent = { movements: {}, bot: { entity: { position: { x: -0.001, y: -59.5, z: 12.999 } },
    pathfinder: { setMovements(){}, setGoal(){}, goto: async value => { goal = value; agent.bot.entity.position.y = value.y } } } }
  const result = await goto.handler(agent.bot, ['-0.001', '-59.5', '12.999'], agent)
  assert.equal(result.ok, true)
  assert.deepEqual([goal.x, goal.y, goal.z], [-1, -60, 12])
})

test('goto never treats an upstream empty-path resolution as proof of arrival', async () => {
  let stopped = false
  const bot = { entity: { position: { x: 106.5, y: -57.4, z: 48.5 } },
    pathfinder: { setMovements(){}, goto: async () => {}, setGoal: goal => { assert.equal(goal, null); stopped = true } } }
  const result = await goto.handler(bot, ['106', '-60', '48'], { bot, movements: {} })
  assert.equal(result.ok, false)
  assert.match(result.error, /without reaching/)
  assert.equal(stopped, true)
  assert.deepEqual(result.target, { x: 106, y: -60, z: 48 })
})

test('goto disables digging by default and scopes allow-dig to one path, including cancellation', async () => {
  const movements = {canDig:true,allow1by1towers:true,scafoldingBlocks:[1],exclusionAreasBreak:[]}
  const original = {...movements}
  const observed = []
  let interrupt
  const bot={entity:{position:{x:1,y:64,z:1}},pathfinder:{
    setMovements(){},
    setGoal(goal){assert.equal(goal,null)},
    async goto(goal){
      const {exclusionAreasBreak,...policy}=movements
      observed.push(policy)
      if(movements.canDig){
        assert.equal(exclusionAreasBreak.at(-1)({position:goal}),100)
        assert.equal(exclusionAreasBreak.at(-1)({position:{...goal,x:goal.x-1}}),0)
      }
      interrupt?.abort()
    }
  }}
  const agent={bot,movements}
  assert.equal((await goto.handler(bot,['1','64','1'],agent)).ok,true)
  assert.deepEqual(movements,original)
  interrupt=new AbortController()
  assert.equal((await goto.handler(bot,['~','~','~','allow-dig'],agent,{signal:interrupt.signal})).errorCode,'CANCELLED')
  assert.deepEqual(movements,original)
  interrupt=null
  assert.equal((await goto.handler(bot,['1','64','1'],agent)).ok,true)
  assert.deepEqual(observed,[false,true,false].map(canDig=>({canDig,allow1by1towers:false,scafoldingBlocks:[]})))
  assert.equal((await goto.handler(bot,['1','64','1','true'],agent)).errorCode,'INVALID_ARGUMENTS')
  assert.equal((await goto.handler(bot,['1','64','1','allow-place','ALLOW-PLACE'],agent)).errorCode,'INVALID_ARGUMENTS')
  assert.equal((await goto.handler(bot,['1','64','1','allow-place'],agent)).ok,true)
  assert.deepEqual(observed.at(-1),{canDig:false,allow1by1towers:true,scafoldingBlocks:[1]})
  assert.equal((await goto.handler(bot,['1','64','1','allow-place','allow-dig'],agent)).ok,true)
  assert.deepEqual(observed.at(-1),{canDig:true,allow1by1towers:true,scafoldingBlocks:[1]})
  assert.deepEqual(movements,original)
})

test('goto reports blocked goals in every mode but leaves ambiguous shapes and no-path failures to the pathfinder', async()=>{
  let calls=0,height=1,noPath=false
  const bot={entity:{position:{x:1,y:64,z:1}},
    blockAt:({y})=>({shapes:y===64?[[0,0,0,1,height,1]]:[]}),
    pathfinder:{setGoal(){},setMovements(){},async goto(){
      calls++
      if(noPath)throw Object.assign(new Error('No path'),{name:'NoPath'})
    }}}
  const agent={bot,movements:{}}
  for(const flags of [[],['allow-dig'],['allow-place'],['allow-dig','allow-place']]){
    const result=await goto.handler(bot,['1.2','64.3','1.2',...flags],agent)
    assert.equal(result.errorCode,'DESTINATION_BLOCKED')
    assert.deepEqual(result.target,{x:1,y:64,z:1})
  }
  assert.equal(calls,0)
  height=.5
  assert.equal((await goto.handler(bot,['1','64','1'],agent)).ok,true)
  assert.equal((await goto.handler(bot,['1','64','1','allow-dig'],agent)).ok,true)
  noPath=true
  assert.equal((await goto.handler(bot,['1','64','1'],agent)).errorCode,'PATH_NOT_FOUND')
  assert.equal(calls,3)
})

test('goto distinguishes exact arrival from partial support and reports the last position on path failure', async () => {
  for(const [blockY,top,onGround,arrival] of [
    [-61,1,true,'exact'],[-61,1/16,true,'partial_support'],[-60,15/16,true,'partial_support'],
    [-62,1,true,undefined],[-60,1,true,undefined],[-61,1/16,false,undefined],[-61,1,false,undefined]
  ]){
    const bot={entity:{position:{x:0,y:-60,z:0},onGround},
      blockAt:({y})=>({shapes:y===blockY?[[0,0,0,1,top,1]]:[]}),
      pathfinder:{setGoal(){},setMovements(){},async goto(){bot.entity.position={x:1.5,y:blockY+top,z:1.5}}}}
    const result=await goto.handler(bot,['1','-60','1'],{bot,movements:{}})
    assert.equal(result.arrival,arrival)
    assert.equal(result.ok,!!arrival)
  }
  const bot={entity:{position:{x:0,y:-60,z:0}},
    pathfinder:{setGoal(){},setMovements(){},async goto(){
      bot.entity.position={x:0.7,y:-60,z:0.5}
      throw Object.assign(new Error('No path'),{name:'NoPath'})
    }}}
  const result=await goto.handler(bot,['1','-60','1'],{bot,movements:{}})
  assert.equal(result.errorCode,'PATH_NOT_FOUND')
  assert.deepEqual(result.position,{x:0.7,y:-60,z:0.5})
  assert.deepEqual(result.target,{x:1,y:-60,z:1})
})

test('attack requires an explicit target before game access', async () => {
  assert.equal((await attack.handler({},[])).errorCode,'INVALID_ARGUMENTS')
})

test('gamemode supports modern string values and legacy numeric values', async () => {
  assert.equal((await gamemode.handler({ game: { gameMode: 'survival' } })).output, 'Game mode: survival')
  assert.equal((await gamemode.handler({ game: { gameMode: 1 } })).output, 'Game mode: creative')
})

test('oxygen reports the normalized body reading without guessing another scale', async () => {
  const result = await oxygen.handler({ version: '1.21.11', oxygenLevel: 20 })
  assert.equal(result.output, 'Oxygen: 20/20')
  assert.equal((await oxygen.handler({ oxygenLevel: null })).oxygen, null)
})

test('basic actions reject nonfinite angles/coordinates and partial duration strings', async () => {
  const bot = { look() { throw Error('must not run') }, lookAt() { throw Error('must not run') }, setControlState() { throw Error('must not run') } }
  const look = require('../src/commands/actions/look')
  const lookat = look
  const move = require('../src/commands/actions/move')
  for (const args of [['Infinity', '0'], ['0', '2'], ['NaN', '0']]) assert.equal((await look.handler(bot, args)).ok, false)
  assert.equal((await lookat.handler(bot, ['at', '0', 'Infinity', '0'])).ok, false)
  for (const duration of ['100abc', '1.5', '0', '-1', '30001']) assert.equal((await move.handler(bot, ['forward', duration])).ok, false)
})

test('nearby applies a radius, sorts nearest first, and matches player usernames', async () => {
  const { Vec3 } = require('vec3')
  const nearby = require('../src/commands/queries/nearby')
  const body = { position: new Vec3(0, 64, 0) }
  const agent = { bot: { entity: body, entities: {
    0: body, 1: { name: 'turtle', type: 'animal', position: new Vec3(80, 64, 0) },
    2: { name: 'player', username: 'Observer', type: 'player', position: new Vec3(5, 64, 0) },
    3: { name: 'chicken', type: 'animal', position: new Vec3(2, 64, 0) }
  } } }
  const result = await nearby.handler(agent.bot, [], agent)
  assert.deepEqual(result.entities.map(e => e.name), ['chicken', 'Observer'])
  assert.equal((await nearby.handler(agent.bot, ['observer', '10'], agent)).entities.length, 1)
  assert.equal((await nearby.handler(agent.bot, ['all', '100abc'], agent)).ok, false)
  assert.equal((await nearby.handler(agent.bot, ['all', '1'], agent)).entities.length, 0)
})

test('commands reject missing prerequisites without calling Mineflayer', async () => {
  assert.equal((await fish.handler({ heldItem: null })).errorCode, 'NO_FISHING_ROD')

  const grassBot = { blockAtCursor: () => ({ name: 'grass_block' }) }
  assert.equal((await anvil.handler(grassBot)).errorCode, 'INVALID_ARGUMENTS')
  assert.equal((await furnace.handler(grassBot)).errorCode, 'INVALID_ARGUMENTS')
  assert.equal((await enchant.handler(grassBot)).errorCode, 'INVALID_ARGUMENTS')

  const emptyInventoryBot = { inventory: { slots: [] } }
  assert.equal((await moveslot.handler(emptyInventoryBot, ['inventory:9','inventory:10'])).errorCode, 'INVENTORY_SYNC_UNAVAILABLE')
  assert.equal((await putaway.handler(emptyInventoryBot, ['inventory:9'])).errorCode, 'INVENTORY_SYNC_UNAVAILABLE')
})

test('stop clears an active follow loop', async () => {
  let stopped = false
  const bot = {
    _followInterval: setInterval(() => {}, 1000),
    pathfinder: { stop: () => { stopped = true } }
  }

  const result = await stop.handler(bot)

  assert.equal(result.ok, true)
  assert.equal(bot._followInterval, null)
  assert.equal(stopped, true)
})
