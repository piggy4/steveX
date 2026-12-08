const test = require('node:test')
const assert = require('node:assert/strict')
const { Vec3 } = require('vec3')
const { validateArguments } = require('../src/commands/command_contract')
const { assessThrow, findThrowAim, simulateThrow } = require('../src/commands/drop_trajectory')
const { Brain } = require('../src/agent/brain')

test('drop accepts an optional final recipient after item or slot and count', () => {
  for (const input of ['bread', 'bread to Target', 'bread 1 to Target', 'slot inventory:2 to Target', 'slot hotbar:1 2 to Target']) {
    assert.equal(validateArguments('drop', input.split(' ')), null, input)
  }
  for (const input of ['bread to', 'bread to Target 1', 'bread 0 to Target', 'slot 10 to Target', 'bread 1 to @a']) {
    assert.equal(validateArguments('drop', input.split(' ')).ok, false, input)
  }
})

test('throw search chooses an angle on supported terrain and rejects obstacles and unverified versions', () => {
  const origin = { onGround:true, position:new Vec3(0.5, 0, 0.5) }
  const target = { position:new Vec3(2.5, 0, 0.5) }
  const bot = {version:'1.19.4', blockAt:p=>({name:p.y < 0 ? 'stone' : 'air'})}
  const selected = findThrowAim(bot, origin, target)
  assert.ok(selected)
  assert.equal(selected.yaw, -Math.PI / 2)
  assert.deepEqual(findThrowAim(bot, origin, target), selected)
  assert.deepEqual(findThrowAim({...bot,version:'1.21.1'}, origin, target), selected)
  assert.deepEqual(findThrowAim({...bot,version:'1.21.11'}, origin, target), selected)
  assert.equal(findThrowAim({...bot,version:'1.20.1'}, origin, target), null)
  assert.equal(findThrowAim({...bot,version:'1.20.1'}, origin, target), null)
  assert.equal(findThrowAim({...bot,blockAt:p=>({name:p.y < 0 || p.x === 1 ? 'stone' : 'air'})}, origin, target), null)
  assert.equal(findThrowAim({...bot,blockAt:()=>null}, origin, target), null)
})

test('Brain enables assisted drop by default and permits an explicit baseline opt-out', () => {
  for (const options of [{}, {allowAssistedDrop:true}, {allowAssistedDrop:false}]) {
    const enabled = options.allowAssistedDrop !== false
    const brain = new Brain({}, {}, {}, {...options, allowedCommands:['drop']})
    assert.equal(brain.table.includes('[to <player>]'), enabled)
    assert.equal(brain.pickCommand('drop bread'), 'drop bread')
    assert.equal(brain.pickCommand('drop bread 1 to Target'), enabled ? 'drop bread 1 to Target' : null)
  }
})

test('a steep throw at the reproduced diagonal stand rejects possible self-pickup', () => {
  const from = new Vec3(-1.5,-60,-7.536925328308871)
  const to = new Vec3(-0.5,-60,-8.5)
  const yaw = Math.atan2(from.x-to.x,to.z-from.z)
  assert.equal(simulateThrow(from,to,yaw,40*Math.PI/180,[0,-0.07,0],()=>true),null)
})

test('assisted throw rejects the reproduced overlapping pickup position', () => {
  const bot = {version:'1.21.11', blockAt:p=>({name:p.y < -60 ? 'stone' : 'air'})}
  const sender = {onGround:true, position:new Vec3(-0.6844,-60,-8.4969)}
  const target = {position:new Vec3(-0.5,-60,-8.5)}
  assert.equal(findThrowAim(bot, sender, target), null)
  assert.equal(assessThrow(bot, sender, target).reason, 'too_close')
})

test('throw diagnostics distinguish distance, a known obstruction and unknown terrain', () => {
  const sender = {onGround:true, position:new Vec3(0.5,0,0.5)}
  const target = {position:new Vec3(2.5,0,0.5)}
  const wall = {version:'1.21.11', blockAt:p=>p.y < 0 || p.x === 1
    ? {name:'stone', boundingBox:'block'} : {name:'air', boundingBox:'empty'}}
  assert.deepEqual(assessThrow(wall, sender, {position:new Vec3(7.5,0,0.5)}), {reason:'out_of_range', distance:7})
  assert.deepEqual(assessThrow(wall, sender, target), {reason:'blocked', distance:2})
  assert.deepEqual(assessThrow({...wall,blockAt:()=>null}, sender, target), {reason:'unavailable', distance:2})
})
