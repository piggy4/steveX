const { counts } = require('./operation_result')
const {vanillaOutline}=require('./block_outlines')
function placementCounts(bot) {
  const totals=counts(bot),offhand=bot.inventory?.slots?.[45]
  if(offhand)totals.set(offhand.name,(totals.get(offhand.name)||0)+offhand.count)
  return totals
}
const windows = new Set('chest trapped_chest ender_chest barrel hopper dispenser dropper furnace blast_furnace smoker crafting_table enchanting_table anvil chipped_anvil damaged_anvil brewing_stand beacon grindstone cartography_table smithing_table loom stonecutter'.split(' '))
function opensWindow(block) { return windows.has(block.name)||block.name==='crafter'||block.name.endsWith('shulker_box') }
function interactive(block) {
  if(block.name==='sweet_berry_bush')return Number(block.getProperties().age)>=2
  return opensWindow(block)||/(?:_door|_trapdoor|_fence_gate|_button|_bed)$/.test(block.name)||['lever','bell','note_block','repeater','comparator','daylight_detector','respawn_anchor','lectern','jukebox','chiseled_bookshelf','decorated_pot','composter','cake'].includes(block.name)
}
function airUse(bot,item) {
  return !!item && (!!bot.registry.foodsByName?.[item.name]||['bow','crossbow','shield','trident','fishing_rod','ender_pearl','snowball','egg','potion','splash_potion','lingering_potion','spyglass','glass_bottle','bucket','writable_book','written_book'].includes(item.name)||item.name.endsWith('_bucket'))
}
function blockClick(bot,block,hand) {
  if(!bot.supportFeature('blockPlaceHasInsideBlock'))throw Error('Precise block click requires the modern block-place protocol')
  if(!block.intersect||!Number.isInteger(block.face))throw Error('Aimed block hit point unavailable')
  const delta=block.intersect.minus(block.position)
  bot._client.write('block_place',{location:block.position,direction:block.face,hand:hand==='off-hand'?1:0,cursorX:delta.x,cursorY:delta.y,cursorZ:delta.z,insideBlock:false,sequence:0,worldBorderHit:false})
}
// Collision data omits controls with no collision. Select only their small
// mounting base, not an invented full-cube hitbox or the whole lever handle.
function controlBaseShapes(block, version) {
  const outline=vanillaOutline(block,version)
  if(outline!==undefined)return outline
  const crop=cropSelectionShape(block)
  if(crop)return crop
  const button=block.name.endsWith('_button')
  if(block.name!=='lever'&&!button)return block.shapes
  const p=block.getProperties(),depth=button?(p.powered?1:2):3
  let box
  if(p.face==='floor'||p.face==='ceiling'){
    const alongX=p.facing==='east'||p.facing==='west',a=button?6:4
    box=alongX?[a,0,5,16-a,depth,11]:[5,0,a,11,depth,16-a]
    if(p.face==='ceiling'){box[1]=16-depth;box[4]=16}
  }else{
    const low=button?6:4,high=16-low
    if(p.facing==='north')box=[5,low,16-depth,11,high,16]
    else if(p.facing==='south')box=[5,low,0,11,high,depth]
    else if(p.facing==='west')box=[16-depth,low,5,16,high,11]
    else box=[0,low,5,depth,high,11]
  }
  return [box.map(n=>n/16)]
}
function cropSelectionShape(block) {
  if(block.name!=='wheat'&&block.name!=='sweet_berry_bush')return null
  const age=Number(block.getProperties?.().age)
  if(!Number.isInteger(age)||age<0)return null
  if(block.name==='wheat')return age<=7?[[0,0,0,1,(age+1)/8,1]]:null
  if(age===0)return [[3/16,0,3/16,13/16,8/16,13/16]]
  if(age<=3)return [[1/16,0,1/16,15/16,1,15/16]]
  return null
}
function aimedBlock(bot) {
  if(!bot.world?.raycast)return bot.blockAtCursor(4.5)
  const self=bot.entity,eye=self.position.offset(0,self.eyeHeight??self.height,0),{Vec3}=require('vec3')
  const direction=new Vec3(-Math.sin(self.yaw)*Math.cos(self.pitch),Math.sin(self.pitch),-Math.cos(self.yaw)*Math.cos(self.pitch))
  return raycastSelectableBlock(bot,eye,direction,4.5)
}
function raycastSelectableBlock(bot,eye,direction,distance) {
  return bot.world.raycast(eye,direction,distance,(block,ray)=>{
    const hit=ray.intersect(controlBaseShapes(block,bot.version)||[],block.position)
    if(!hit)return false
    block.face=hit.face;block.intersect=hit.pos;return true
  })
}
// Forward-only ray/box distance like vanilla AABB.clip: null when the box is behind the eye or missed;
// 0 when the eye is inside the box (vanilla then picks that entity at distance 0).
function rayBoxDistance(origin,direction,box) {
  let near=-Infinity,far=Infinity
  for(const [axis,i] of [['x',0],['y',1],['z',2]]){
    const o=origin[axis],d=direction[axis],lo=box[i],hi=box[i+3]
    if(Math.abs(d)<1e-12){ if(o<lo||o>hi)return null; continue }
    let t1=(lo-o)/d,t2=(hi-o)/d
    if(t1>t2)[t1,t2]=[t2,t1]
    near=Math.max(near,t1);far=Math.min(far,t2)
    if(near>far)return null
  }
  if(far<0)return null
  return Math.max(near,0)
}
function aimedEntity(bot,block) {
  const self=bot.entity,eye=self.position.offset(0,self.eyeHeight??self.height,0)
  const {Vec3}=require('vec3'),direction=new Vec3(-Math.sin(self.yaw)*Math.cos(self.pitch),Math.sin(self.pitch),-Math.cos(self.yaw)*Math.cos(self.pitch))
  const limit=Math.min(4.5,block?.intersect?.distanceTo(eye)??4.5)
  let selected=null,distance=limit
  for(const e of Object.values(bot.entities||{})){
    if(e.id===self.id||!e.position||!Number.isFinite(e.width)||!Number.isFinite(e.height)||['item','experience_orb','arrow','spectral_arrow','snowball','egg','potion','firework_rocket'].includes(e.name))continue
    // Vanilla picking never selects spectators, e.g. a renderer spectating this agent from its eye position.
    if(e.type==='player'&&bot.players?.[e.username]?.gamemode===3)continue
    const half=e.width/2,p=e.position
    const t=rayBoxDistance(eye,direction,[p.x-half,p.y,p.z-half,p.x+half,p.y+e.height,p.z+half])
    if(t!==null&&t<distance){distance=t;selected={entity:e,point:eye.plus(direction.scaled(t))}}
  }
  return selected
}
module.exports={placementCounts,opensWindow,interactive,airUse,blockClick,aimedEntity,aimedBlock,controlBaseShapes,cropSelectionShape,raycastSelectableBlock}
