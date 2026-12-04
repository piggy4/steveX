/**
 * goto <x> <y> <z> — pathfind to coordinates
 */
const { goals: pathfinderGoals } = require('mineflayer-pathfinder')
const {Vec3} = require('vec3')
const { runPathWithPolicy } = require('../protected_approach')
const { exceptionFailure } = require('../command_contract')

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

function arrivalKind(bot, goal, feet) {
  if (!feet || bot.entity.onGround === false ||
      Math.floor(feet.x) !== goal.x || Math.floor(feet.z) !== goal.z) return null
  if (Math.abs(feet.y - goal.y) < 0.001) return 'exact'
  if (bot.entity.onGround !== true) return null
  for (const y of [goal.y - 1, goal.y]) {
    const block = bot.blockAt?.(new Vec3(goal.x, y, goal.z))
    for (const [x1,,z1,x2,top,z2] of block?.shapes ?? []) {
      if (top > 0 && top < 1 && Math.abs(feet.y - (y + top)) < 0.001 &&
          feet.x + 0.3 > goal.x + x1 && feet.x - 0.3 < goal.x + x2 &&
          feet.z + 0.3 > goal.z + z1 && feet.z - 0.3 < goal.z + z2) return 'partial_support'
    }
  }
  return null
}

const skill = {
  name: 'goto',
  description: 'Pathfind to a block position using absolute decimals or ~ offsets from feet at execution, floored to block coordinates. The target is the block cell where your feet should end up, not the position of a block you want to approach. No ^ local coordinates. A goal with no standing room returns DESTINATION_BLOCKED; choose another goal. Default: no digging or block placement. allow-dig permits digging en route, not in the goal feet or head cells. allow-place permits configured scaffolding from inventory for this action. Reports exact or partial-support arrival and last observed position',
  args,
  async handler(_b, args, agent, {signal} = {}) {
    const bot=agent?.bot||_b,base=bot.entity?.position
    const values=args.slice(0,3).map((token,i)=>require('../look_input').resolve(token,base?.[['x','y','z'][i]]))
    if(!values.every(v=>Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER))return {ok:false,errorCode:'STATE_UNAVAILABLE',error:'Resolved target unavailable or exceeds safe coordinate range'}
    const [x,y,z]=values
    if (!agent?.movements) return { ok: false, errorCode: 'PATHFINDER_NOT_READY', error: 'Pathfinder not ready' }
    const goal = new pathfinderGoals.GoalBlock(x, y, z)
    const target={x:goal.x,y:goal.y,z:goal.z}
    const lastPosition=()=>{
      const p=bot.entity?.position ?? base
      return p ? {x:p.x,y:p.y,z:p.z} : null
    }
    const allowDig=args.includes('allow-dig'),allowPlace=args.includes('allow-place')
    if(destinationBlocked(bot,goal.x,goal.y,goal.z))return {
      ok:false,errorCode:'DESTINATION_BLOCKED',error:'Destination collision boxes leave no standing room; choose another goal',
      target, position:lastPosition()
    }
    try {
      await runPathWithPolicy(bot, agent.movements, goal, signal, {allowDig,allowPlace,preserveGoal:allowDig})
    } catch (error) {
      return {...exceptionFailure('goto',error,signal),target,position:lastPosition()}
    }
    const actual=lastPosition()
    // Upstream goto can resolve on an empty path without reaching its goal.
    const arrival=arrivalKind(bot,goal,bot.entity?.position)
    if (!arrival) {
      return { ok: false, errorCode: 'PATH_NOT_REACHED', error: 'Pathfinder finished without reaching the target block', position: actual,
        target }
    }
    return { ok: true, output: `Arrived at ${goal.x} ${goal.y} ${goal.z}${arrival==='partial_support'?' on a partial-height support':''}`,
      arrival, position: actual, target }
  }
}

module.exports = {
  name: skill.name,
  description: skill.description,
  usage: 'goto <x> <y> <z> [allow-dig] [allow-place]',
  handler: skill.handler
}

module.exports.handler = require('../command_contract').withContract(module.exports.name, module.exports.handler)
