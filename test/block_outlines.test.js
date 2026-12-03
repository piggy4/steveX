const test=require('node:test')
const assert=require('node:assert/strict')
const registry=require('minecraft-data')('1.21.11')
const data=require('../src/data/block-outlines-1.21.11.json')
const {vanillaOutline}=require('../src/commands/block_outlines')
const {controlBaseShapes}=require('../src/commands/rightclick_helpers')
const {blockAim}=require('../src/commands/look_feedback')
const {Vec3}=require('vec3')

test('exported block ranges match the Mineflayer registry and state references are valid',()=>{
  assert.equal(data.minecraftVersion,'1.21.11')
  assert.equal(Object.keys(data.blockRanges).length,registry.blocksArray.length)
  for(const [name,[min,max]] of Object.entries(data.blockRanges)){
    const block=registry.blocksByName[name]
    assert.deepEqual([min,max],[block.minStateId,block.maxStateId],name)
  }
  assert.equal(data.stateShapes.length,Math.max(...registry.blocksArray.map(b=>b.maxStateId))+1)
  assert.ok(data.stateShapes.every(i=>Number.isInteger(i)&&i>=-1&&i<data.shapes.length))
})

function block(name,stateId=registry.blocksByName[name].minStateId){
  return {name,stateId,position:new Vec3(0,0,0),shapes:[]}
}

test('1.21.11 outlines retain exact crop boxes and separate empty, unknown and other versions',()=>{
  const berry=registry.blocksByName.sweet_berry_bush
  const ripe=block('sweet_berry_bush',berry.maxStateId)
  assert.deepEqual(vanillaOutline(ripe,'1.21.11'),[[0,0,0,1,1,1]])
  const carrot=block('carrots',registry.blocksByName.carrots.maxStateId)
  assert.equal(blockAim(carrot,'1.21.11').shapeSource,'vanilla-outline-table')
  assert.equal(vanillaOutline(carrot,'1.21.11')[0][4],9/16)
  assert.equal(vanillaOutline(ripe,'1.19.4'),undefined)
  assert.equal(vanillaOutline(block('short_grass'),'1.21.11'),undefined)
  assert.deepEqual(vanillaOutline(block('air'),'1.21.11'),[])
  assert.deepEqual(controlBaseShapes({...block('air'),shapes:[[0,0,0,1,1,1]]},'1.21.11'),[])
  assert.equal(vanillaOutline({...ripe,name:'wheat'},'1.21.11'),undefined)
})
