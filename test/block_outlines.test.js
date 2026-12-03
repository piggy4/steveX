const test=require('node:test')
const assert=require('node:assert/strict')
const minecraftData=require('minecraft-data')
const {vanillaOutline,outlineTable,supportedVersions}=require('../src/commands/block_outlines')
const {controlBaseShapes}=require('../src/commands/rightclick_helpers')
const {blockAim}=require('../src/commands/look_feedback')
const {Vec3}=require('vec3')

// 1.21.1 is MineCollab's server, 1.19.4 PillagerBench's.
const VERSIONS=['1.19.4','1.21.1','1.21.11']

test('an outline table ships for every supported version',()=>{
  assert.deepEqual(supportedVersions().sort(),[...VERSIONS].sort())
})

for(const version of VERSIONS){
  const registry=minecraftData(version),data=outlineTable(version)
  const block=(name,stateId=registry.blocksByName[name].minStateId)=>({name,stateId,position:new Vec3(0,0,0),shapes:[]})
  const grass=registry.blocksByName.short_grass?'short_grass':'grass'

  test(`${version}: exported block ranges match the Mineflayer registry and state references are valid`,()=>{
    assert.equal(data.minecraftVersion,version)
    assert.equal(Object.keys(data.blockRanges).length,registry.blocksArray.length)
    for(const [name,[min,max]] of Object.entries(data.blockRanges)){
      const block=registry.blocksByName[name]
      assert.deepEqual([min,max],[block.minStateId,block.maxStateId],name)
    }
    assert.equal(data.stateShapes.length,Math.max(...registry.blocksArray.map(b=>b.maxStateId))+1)
    assert.ok(data.stateShapes.every(i=>Number.isInteger(i)&&i>=-1&&i<data.shapes.length))
  })

  test(`${version}: outlines retain exact crop boxes and separate empty, unknown and other versions`,()=>{
    const ripe=block('sweet_berry_bush',registry.blocksByName.sweet_berry_bush.maxStateId)
    assert.deepEqual(vanillaOutline(ripe,version),[[0,0,0,1,1,1]])
    const carrot=block('carrots',registry.blocksByName.carrots.maxStateId)
    assert.equal(blockAim(carrot,version).shapeSource,'vanilla-outline-table')
    assert.equal(vanillaOutline(carrot,version)[0][4],9/16)
    // Crops with no collision box that only the outline table makes selectable.
    assert.equal(vanillaOutline(block('potatoes',registry.blocksByName.potatoes.maxStateId),version)[0][4],9/16)
    assert.deepEqual(vanillaOutline(block('sugar_cane'),version),[[2/16,0,2/16,14/16,1,14/16]])
    assert.deepEqual(vanillaOutline(block('brown_mushroom'),version),[[5/16,0,5/16,11/16,6/16,11/16]])
    assert.equal(vanillaOutline(block(grass),version),undefined)
    assert.deepEqual(vanillaOutline(block('air'),version),[])
    assert.deepEqual(controlBaseShapes({...block('air'),shapes:[[0,0,0,1,1,1]]},version),[])
    assert.equal(vanillaOutline({...ripe,name:'wheat'},version),undefined)
  })
}

test('versions without an exported table fall back to legacy shapes',()=>{
  const registry=minecraftData('1.20.4')
  const ripe={name:'sweet_berry_bush',stateId:registry.blocksByName.sweet_berry_bush.maxStateId,position:new Vec3(0,0,0),shapes:[]}
  assert.equal(outlineTable('1.20.4'),null)
  assert.equal(vanillaOutline(ripe,'1.20.4'),undefined)
  assert.equal(vanillaOutline(ripe,undefined),undefined)
  assert.equal(vanillaOutline(ripe,'../package'),undefined)
})
