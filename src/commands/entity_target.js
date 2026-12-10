function visibleTarget(bot, entity) {
  const self = bot.entity
  if (!self?.position || !entity?.position || !bot.world?.raycast || entity === self ||
      !Number.isFinite(self.yaw) || !Number.isFinite(self.pitch)) return false
  if (entity.type === 'player' && bot.players?.[entity.username]?.gamemode === 3) return false
  return visiblePoint(bot, aimPoint(entity), (eye, direction, distance) => !bot.world.raycast(eye, direction, distance - 0.05))
}
function visiblePoint(bot, point, clearRay) {
  const self = bot.entity
  if (!self?.position || !Number.isFinite(self.yaw) || !Number.isFinite(self.pitch)) return false
  const eye = self.position.offset(0, self.eyeHeight ?? 1.62, 0)
  const delta = point.minus(eye)
  const distance = delta.norm()
  if (distance < 0.05) return true
  const { yaw, pitch } = self
  const forward = -delta.x * Math.sin(yaw) * Math.cos(pitch) + delta.y * Math.sin(pitch) - delta.z * Math.cos(yaw) * Math.cos(pitch)
  const side = delta.x * Math.cos(yaw) - delta.z * Math.sin(yaw)
  const up = delta.x * Math.sin(yaw) * Math.sin(pitch) + delta.y * Math.cos(pitch) + delta.z * Math.cos(yaw) * Math.sin(pitch)
  // Benchmark capture uses the default 70-degree vertical FOV at 16:9.
  const halfHeight = forward * Math.tan(35 * Math.PI / 180)
  return forward > 0 && Math.abs(side) <= halfHeight * 16 / 9 && Math.abs(up) <= halfHeight &&
    clearRay(eye, delta.scaled(1 / distance), distance)
}
function selectEntity(bot, token, { fromEyes = false, visibleOnly = false } = {}) {
  // @crosshair: the entity the vanilla pick ray hits first, as a player would target it.
  if (token === 'crosshair' || token === '@crosshair') {
    const { aimedBlock, aimedEntity } = require('./rightclick_helpers')
    if (!bot.entity?.position || !bot.world?.raycast) return undefined
    return aimedEntity(bot, aimedBlock(bot))?.entity
  }
  const origin=fromEyes?bot.entity.position.offset(0,bot.entity.eyeHeight||1.62,0):bot.entity.position
  const name = e => (e.username || e.name || '').toLowerCase()
  const matches = Object.values(bot.entities || {}).filter(e => e.id !== bot.entity.id && e.position &&
    (/^\d+$/.test(token) ? String(e.id) === token : name(e).includes(token.toLowerCase())) &&
    (!visibleOnly || (visibleTarget(bot, e) && !checkReach(bot, e, fromEyes ? 4.5 : 3))))
  matches.sort((a,b) => (name(b) === token.toLowerCase()) - (name(a) === token.toLowerCase()) ||
    origin.distanceTo(a.position) - origin.distanceTo(b.position) || a.id-b.id)
  return matches[0]
}
function aimPoint(entity) { return entity.position.offset(0, Math.min((entity.height || 1)/2, 1), 0) }
function checkReach(bot, entity, reach) {
  const eye = bot.entity.position.offset(0, bot.entity.eyeHeight || 1.62, 0), point = aimPoint(entity)
  const distance = eye.distanceTo(point)
  if (bot.entities[entity.id] !== entity) return {ok:false,errorCode:'TARGET_CHANGED',error:'Target disappeared'}
  if (distance > reach) return {ok:false,errorCode:'ENTITY_OUT_OF_REACH',error:`Target beyond ${reach} blocks; move closer`}
  if (!bot.world?.raycast) return {ok:false,errorCode:'INTERACTION_UNAVAILABLE',error:'Line-of-sight check unavailable'}
  if (distance > 0.05 && bot.world.raycast(eye,point.minus(eye).scaled(1/distance),distance-0.05))
    return {ok:false,errorCode:'ENTITY_OBSTRUCTED',error:'Target is obstructed'}
  return null
}
module.exports = {selectEntity,aimPoint,checkReach,visibleTarget,visiblePoint}
