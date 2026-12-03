const test=require('node:test')
const assert=require('node:assert/strict')
const {Vec3}=require('vec3')
const {blockAim}=require('../src/commands/look_feedback')
const {interactive}=require('../src/commands/rightclick_helpers')

function crop(name,age) {
  return {name,position:new Vec3(2,65,0),shapes:[],getProperties:()=>({age})}
}

test('wheat aim follows supported growth stages without inventing shapes for other plants',()=>{
  assert.equal(blockAim(crop('wheat',0)).point.y,65.0625)
  assert.equal(blockAim(crop('wheat','7')).point.y,65.5)
  assert.equal(blockAim(crop('wheat',8)),null)
  assert.equal(blockAim(crop('carrots',7)),null)
})

test('berry bush selection is distinct from mature right-click interaction',()=>{
  assert.equal(blockAim(crop('sweet_berry_bush','0')).point.y,65.25)
  assert.equal(blockAim(crop('sweet_berry_bush',3)).shapeSource,'crop-selection-shape')
  assert.equal(interactive(crop('sweet_berry_bush',1)),false)
  assert.equal(interactive(crop('sweet_berry_bush','2')),true)
})
