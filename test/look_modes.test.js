const test = require('node:test')
const assert = require('node:assert/strict')
const { handler } = require('../src/commands/actions/look')
const { loadCommands } = require('../src/commands')
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9, `${a} != ${b}`)
for (const [degrees, radians] of [[0,Math.PI],[90,Math.PI/2],[-90,3*Math.PI/2],[180,2*Math.PI]]) {
  test(`look angle Minecraft yaw ${degrees}`, async () => {
    const bot = { look: async (yaw,pitch)=>{near(yaw,radians);near(pitch,0)} }
    assert.equal((await handler(bot,['angle',String(degrees),'0'])).ok,true)
  })
}
test('look angle pitch is positive down and relative values use current view with clamping', async () => {
  const bot={entity:{yaw:Math.PI,pitch:-Math.PI/6},look:async(y,p)=>{bot.last=[y,p]}}
  await handler(bot,['angle','~90','~-60']);near(bot.last[0],Math.PI/2);near(bot.last[1],Math.PI/6)
  await handler(bot,['angle','~','~100']);near(bot.last[1],-Math.PI/2)
  await handler(bot,['angle','450','30']);near(bot.last[0],Math.PI/2);near(bot.last[1],-Math.PI/6)
})
test('block coordinates resolve relative to floored feet; named aim checks visibility before turning', async () => {
  const {Vec3}=require('vec3')
  const block=(x,z)=>({name:'stone',type:1,position:new Vec3(x,1,z),intersect:new Vec3(x,1,z),shapes:[[0,0,0,1,1,1]]})
  const behind=block(0,1), obstructed=block(0,-2), visible=block(1,-3), wall=block(0,-1)
  const bot={
    entity:{id:1,position:new Vec3(0.5,0,0.5),eyeHeight:1.62,yaw:0,pitch:0}, entities:{},
    registry:{blocksByName:{stone:{id:1}}},
    blockAt(p){assert.deepEqual(p,new Vec3(1,1,-3));return visible},
    findBlock({matching,maxDistance,useExtraInfo}){
      assert.equal(matching,1);assert.equal(maxDistance,6)
      return [behind,obstructed,visible].find(useExtraInfo)
    },
    world:{raycast:(_eye,dir)=>dir.x > 0.1 ? visible : wall},
    async lookAt(p){this.target=p},
  }
  assert.equal((await handler(bot,['block','~1','1','-3'])).ok,true)
  assert.deepEqual(bot.target,new Vec3(1.5,1.5,-2.5))
  assert.equal((await handler(bot,['block','stone'],null,{visibleTargetsOnly:true})).ok,true)
  assert.deepEqual(bot.target,new Vec3(1.5,1.5,-2.5))
  bot.target=null;bot.world.raycast=()=>wall
  assert.equal((await handler(bot,['block','stone'],null,{visibleTargetsOnly:true})).errorCode,'BLOCK_NOT_FOUND')
  assert.equal(bot.target,null)
  assert.equal((await handler(bot,['block','stone'])).ok,true)
  assert.deepEqual(bot.target,new Vec3(0.5,1.5,1.5))
  const {EventEmitter}=require('node:events')
  bot._client=new EventEmitter();bot.once=()=>{}
  require('../src/agent/block_tags').attachBlockTags(bot)
  bot._client.emit('tags',{tags:[{tagType:'minecraft:block',tags:[{tagName:'demo',entries:[1]}]}]})
  const findBlock=bot.findBlock
  bot.findBlock=({matching,...rest})=>{assert.deepEqual(matching,[1]);return findBlock({matching:1,...rest})}
  assert.equal((await handler(bot,['block','#demo'])).ok,true)
})
test('look rejects legacy formats and malformed relative values without any side effects', async () => {
  const bot=new Proxy({}, {get(){throw Error('must not access bot')}})
  for(const args of [['0','0'],['turn','90','0'],['angle','~NaN','0'],['angle','^1','0'],['angle','0','91'],['at','1','2','3'],['block','stone','17'],['block','#logs','4','2']]) {
    assert.equal((await handler(bot,args)).errorCode,'INVALID_ARGUMENTS')
  }
  assert.equal(loadCommands().commands.lookat,undefined)
})
