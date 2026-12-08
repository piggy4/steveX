const { Vec3 } = require('vec3')

// Versions whose throw and item physics match the model below (same Player.drop velocity, 40-tick pickup delay,
// gravity, drag and ground friction in the 1.19.4 and 1.21.11 sources) and that passed the live pickup check
// in scripts/drop-assist-live.js.
const supportedVersions = new Set(['1.19.4', '1.21.1', '1.21.11'])
const floors = new Set(['stone', 'smooth_stone', 'andesite', 'polished_andesite', 'cobblestone', 'dirt', 'grass_block'])
const air = new Set(['air', 'cave_air', 'void_air'])
const radius = 0.125
const drag = Math.fround(0.98)
const groundDrag = Math.fround(Math.fround(0.6) * drag)
const standingWidth = 0.6
const pickupWidth = standingWidth / 2 + radius + 1
const pickupMargin = 0.04

// Player.drop and ItemEntity.tick, Java 1.19.4 (unchanged through 1.21.11). Only the dry, flat-floor
// branch is modeled; unsupported cells invalidate a candidate.
function simulateThrow(origin, target, yaw, pitch, sample, cellSupported, allowSelfPickup = false) {
  const [jx, jy, jz] = sample
  let x = origin.x, y = origin.y + 1.62 - 0.3, z = origin.z
  let vx = -Math.sin(yaw) * Math.cos(pitch) * 0.3 + jx
  let vy = -Math.sin(pitch) * 0.3 + 0.1 + jy
  let vz = Math.cos(yaw) * Math.cos(pitch) * 0.3 + jz
  for (let tick = 1; tick <= 80; tick++) {
    vy -= 0.04
    x += vx; z += vz
    const grounded = y + vy < origin.y
    y = Math.max(origin.y, y + vy)
    for (let bx = Math.floor(x - radius); bx <= Math.floor(x + radius); bx++) {
      for (let bz = Math.floor(z - radius); bz <= Math.floor(z + radius); bz++) {
        for (let by = origin.y; by <= Math.floor(y + 2 * radius); by++) {
          if (!cellSupported(bx, by, bz)) return null
        }
      }
    }
    vx *= grounded ? groundDrag : drag
    vz *= grounded ? groundDrag : drag
    // The supported ordinary floors cancel vertical velocity on impact.
    // ItemEntity's bounce multiplier does not restore the pre-impact speed.
    vy = grounded ? 0 : vy * 0.98
    // Player.aiStep searches the player box inflated by (1, 0.5, 1).
    if (tick < 40) continue
    // If the sender can collect first or at the same time, server tick order
    // or an early pickup can invalidate the delivery.
    const senderClearance = Math.max(Math.abs(x - origin.x), Math.abs(z - origin.z)) - pickupWidth
    if (!allowSelfPickup && y < origin.y + 2.3 && senderClearance < pickupMargin) return null
    const recipientClearance = Math.min(target.y + 2.3 - y,
      pickupWidth - Math.abs(x - target.x), pickupWidth - Math.abs(z - target.z))
    if (recipientClearance >= pickupMargin) return {tick, margin:Math.min(senderClearance,recipientClearance)}
  }
  return null
}

const samples = [[0, 0, 0]]
for (let direction = 0; direction < 8; direction++) {
  const angle = direction * Math.PI / 4
  for (const vertical of [-0.1, 0, 0.1]) samples.push([Math.cos(angle) * 0.02, vertical, Math.sin(angle) * 0.02])
}

function assessThrow(bot, sender, target) {
  const origin = sender.position, destination = target.position
  const distance = origin.distanceTo(destination)
  if (distance > 6) return { reason: 'out_of_range', distance }
  if (!supportedVersions.has(bot.version) || !sender.onGround || bot.getControlState?.('sneak') ||
      (sender.eyeHeight !== undefined && Math.abs(sender.eyeHeight - 1.62) > 0.01) || !Number.isInteger(origin.y) ||
      Math.abs(destination.y - origin.y) > 0.05) return { reason: 'unavailable', distance }
  const cache = new Map()
  const cell = (x, y, z) => {
    const key = [x, y, z].join(',')
    if (!cache.has(key)) {
      const block = bot.blockAt(new Vec3(x, y, z))
      const floor = bot.blockAt(new Vec3(x, origin.y - 1, z))?.name
      const flat = floors.has(floor) || floor?.endsWith('_planks') === true
      cache.set(key, !flat ? 'unsupported' : air.has(block?.name) ? 'clear' :
        block?.boundingBox === 'block' ? 'blocked' : 'unsupported')
    }
    return cache.get(key)
  }
  const clear = (...pos) => cell(...pos) === 'clear'
  const yaw = Math.atan2(origin.x - destination.x, destination.z - origin.z)
  let best = null
  for (let degrees = -55; degrees <= 45; degrees += 5) {
    const pitch = degrees * Math.PI / 180
    const hits = samples.map(sample => simulateThrow(origin, destination, yaw, pitch, sample, clear))
    if (hits.some(tick => tick === null)) continue
    const latest = Math.max(...hits.map(hit => hit.tick))
    const margin = Math.min(...hits.map(hit => hit.margin))
    if (!best || margin > best.margin || (margin === best.margin && latest < best.latest)) {
      best = { yaw, pitch, latest, margin }
    }
  }
  if (best) return { aim: best, distance }
  // Counterfactual checks explain a rejection; they never authorize a throw.
  const admits = (check, maxPitch, allowSelfPickup) => {
    for (let degrees = -55; degrees <= maxPitch; degrees += 5) {
      const pitch = degrees * Math.PI / 180
      if (samples.every(sample => simulateThrow(origin, destination, yaw, pitch, sample, check, allowSelfPickup))) return true
    }
    return false
  }
  if (admits((...pos) => cell(...pos) !== 'unsupported', 45, false)) return { reason: 'blocked', distance }
  if (Math.max(Math.abs(origin.x - destination.x), Math.abs(origin.z - destination.z)) < pickupWidth &&
      admits(clear, 90, true)) return { reason: 'too_close', distance }
  return { reason: 'unavailable', distance }
}

const findThrowAim = (bot, sender, target) => assessThrow(bot, sender, target).aim ?? null
module.exports = { supportedVersions, simulateThrow, findThrowAim, assessThrow }
