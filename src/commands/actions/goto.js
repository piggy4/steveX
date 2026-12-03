/**
 * goto <x> <y> <z> — pathfind to coordinates
 */
const { goals: pathfinderGoals } = require('mineflayer-pathfinder')
const {Vec3} = require('vec3')
const { runPathWithPolicy } = require('../protected_approach')

const args = {
  x: { required: true },
  y: { required: true },
  z: { required: true }
}

function destinationBlocked(bot,x,y,z) {
  const intervals=[]
  // Only count boxes that intersect a standing player's width at every
  // possible horizontal center in the goal cell. Defer ambiguous shapes.
  for(let dy=-1;dy<=2;dy++) {
    const block=bot.blockAt?.(new Vec3(x,y+dy,z))
    for(const [minX,minY,minZ,maxX,maxY,maxZ] of block?.shapes??[]) {
      if(minX<.3&&minZ<.3&&maxX>.7&&maxZ>.7)
        intervals.push([dy+minY-1.8,dy+maxY])
    }
  }
  intervals.sort((a,b)=>a[0]-b[0])
  let covered=0
  for(const [from,to] of intervals) {
    if(from>=covered)break
    covered=Math.max(covered,to)
    if(covered>=1)return true
  }
  return false
}

const skill = {
  name: 'goto',
  description: 'Pathfind to a block position using absolute decimals or ~ offsets from feet at execution, floored to block coordinates. No ^ local coordinates. Default: no digging or block placement. allow-dig permits digging en route, not in the goal feet or head cells, and rejects destinations with no standing room. allow-place permits configured scaffolding from inventory for this action. Completion checks actual arrival',
  args,
  async handler(_b, args, agent, {signal} = {}) {
    const bot=agent?.bot||_b,base=bot.entity?.position
    const values=args.slice(0,3).map((token,i)=>require('../look_input').resolve(token,base?.[['x','y','z'][i]]))
    if(!values.every(v=>Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER))return {ok:false,errorCode:'STATE_UNAVAILABLE',error:'Resolved target unavailable or exceeds safe coordinate range'}
    const [x,y,z]=values
    if (!agent?.movements) return { ok: false, errorCode: 'PATHFINDER_NOT_READY', error: 'Pathfinder not ready' }
    const goal = new pathfinderGoals.GoalBlock(x, y, z)
    const allowDig=args.includes('allow-dig'),allowPlace=args.includes('allow-place')
    if(allowDig&&destinationBlocked(bot,x,y,z))return {
      ok:false,errorCode:'DESTINATION_BLOCKED',error:'Destination collision boxes leave no standing room; choose another goal',
      target:{x,y,z}
    }
    await runPathWithPolicy(bot, agent.movements, goal, signal, {allowDig,allowPlace,preserveGoal:allowDig})
    const position = bot.entity.position
    const actual = { x: position.x, y: position.y, z: position.z }
    // Upstream goto can resolve on an empty path without reaching its goal.
    if (!goal.isEnd({ x: Math.floor(position.x), y: Math.floor(position.y), z: Math.floor(position.z) })) {
      return { ok: false, errorCode: 'PATH_NOT_REACHED', error: 'Pathfinder finished without reaching the target block', position: actual,
        target: { x: goal.x, y: goal.y, z: goal.z } }
    }
    return { ok: true, output: `Arrived at ${goal.x} ${goal.y} ${goal.z}`, position: actual,
      target: { x: goal.x, y: goal.y, z: goal.z } }
  }
}

module.exports = {
  name: skill.name,
  description: skill.description,
  usage: 'goto <x> <y> <z> [allow-dig] [allow-place]',
  handler: skill.handler
}

module.exports.handler = require('../command_contract').withContract(module.exports.name, module.exports.handler)
