const { resolve, wrap, namedBlock, lookUsage, angleGuide, minecraftAngles } = require('../look_input')
const { Vec3 } = require('vec3')
const { crosshairFeedback, blockAim } = require('../look_feedback')
const { visiblePoint } = require('../entity_target')
const { raycastSelectableBlock } = require('../rightclick_helpers')
const { blockTag } = require('../../agent/block_tags')

const fail = (errorCode, error) => ({ok:false,errorCode,error})
const sameCell = (a,b) => a?.x === b.x && a?.y === b.y && a?.z === b.z
const isAir = block => ['air','cave_air','void_air'].includes(block.name)

async function turnToBlock(bot, block, aim) {
  await bot.lookAt(aim.point)
  const feedback = crosshairFeedback(bot), hit = feedback.crosshair
  return {ok:true,target:block.position,block:block.name,aimPoint:aim.point,shapeSource:aim.shapeSource,shapeIndex:aim.shapeIndex,
    ...feedback,targetMatched:feedback.raycastAvailable ? hit?.type === 'block' && sameCell(hit.position,block.position) : null,
    output:`Turned toward ${block.name}; inspect crosshair before interacting`}
}

function namedAim(bot, query, radius, visibleOnly) {
  const key = query.toLowerCase()
  let matching
  if (key.startsWith('#')) {
    const tag = key.slice(1).includes(':') ? key.slice(1) : 'minecraft:' + key.slice(1)
    const found = blockTag(bot, tag)
    if (!found.available) return fail('TAG_DATA_UNAVAILABLE', 'Server block tags have not been synchronized')
    if (!found.entries) return fail('UNKNOWN_BLOCK_TAG', `Unknown block tag: #${tag}`)
    matching = found.entries
  } else {
    matching = bot.registry.blocksByName[key.replace(/^minecraft:/, '')]?.id
    if (matching === undefined) return fail('UNKNOWN_BLOCK', `Unknown block: ${query}`)
  }
  if (visibleOnly && !bot.world?.raycast) return fail('INTERACTION_UNAVAILABLE', 'Visibility raycast unavailable')
  const aimFor = block => !isAir(block) && blockAim(block, bot.version, point => !visibleOnly ||
    visiblePoint(bot, point, (eye, direction, distance) =>
      sameCell(raycastSelectableBlock(bot, eye, direction, distance + 0.01)?.position, block.position)))
  const block = matching?.length === 0 ? null : bot.findBlock({matching,maxDistance:radius,useExtraInfo:b => Boolean(aimFor(b))})
  const aim = block && aimFor(block)
  return aim ? {block,aim} : fail('BLOCK_NOT_FOUND',
    visibleOnly ? 'No matching aimable block in view; turn or move and observe again' : 'No matching aimable block within radius')
}

module.exports = {
  name:'look',
  usage:lookUsage,
  description:'Turn only; no movement or click. '+angleGuide+' Block by name or #tag aims at one nearest matching selection shape, radius 1..16 (default 6). Coordinate block aiming uses integer grid coordinates or ~ offsets from floored feet. Check the first crosshair hit and targetMatched before interacting.',
  async handler(bot,args,agent,options={}) {
    if (args[0] === 'angle') {
      const current = minecraftAngles(bot.entity)
      const yaw = wrap(resolve(args[1], current.yaw))
      const pitch = Math.max(-90, Math.min(90, resolve(args[2], current.pitch)))
      if (![yaw,pitch].every(Number.isFinite)) return fail('STATE_UNAVAILABLE','Current rotation unavailable')
      await bot.look(Math.PI - yaw * Math.PI / 180, -pitch * Math.PI / 180, true)
      return {ok:true,yaw,pitch,angleUnit:'degrees',...crosshairFeedback(bot),output:`Look angle yaw=${yaw} pitch=${pitch} degrees (Minecraft)`}
    }
    if (namedBlock(args)) {
      const found = namedAim(bot,args[1],Number(args[2] ?? 6),options.visibleTargetsOnly)
      return found.ok === false ? found : turnToBlock(bot,found.block,found.aim)
    }
    const values = args.slice(1).map((t,i)=>resolve(t,Math.floor(bot.entity?.position?.[['x','y','z'][i]])))
    if (!values.every(Number.isSafeInteger)) return fail('INVALID_ARGUMENTS','Resolved target exceeds safe coordinate range')
    const target = new Vec3(...values), block = bot.blockAt(target)
    if (!block) return {...fail('BLOCK_UNAVAILABLE','Target block is not loaded'),target}
    if (isAir(block)) return {...fail('TARGET_IS_AIR','Aim at an existing support block, not the empty destination'),target,block:block.name}
    const aim = blockAim(block,bot.version)
    if (!aim) return {...fail('AIM_SHAPE_UNAVAILABLE','No supported selection shape for target'),target}
    return turnToBlock(bot,block,aim)
  }
}
module.exports.handler = require('../command_contract').withContract(module.exports.name,module.exports.handler)
