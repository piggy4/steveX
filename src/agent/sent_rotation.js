const trackers = new WeakMap()
const degrees = 180 / Math.PI
const tolerance = 0.16 // Mineflayer quantizes input to 0.15 degree steps.

function trackSentRotation(bot) {
  if (trackers.has(bot)) return trackers.get(bot)
  const client = bot._client
  if (!client?.write) return null
  const tracker = { last:null, listeners:new Set() }
  const write = client.write
  client.write = function(name, data) {
    const writable = this.serializer?.writable !== false
    const sent = write.call(this, name, data)
    if (writable && (name === 'look' || name === 'position_look') &&
        Number.isFinite(data?.yaw) && Number.isFinite(data.pitch)) {
      tracker.last = { yaw:data.yaw, pitch:data.pitch }
      for (const listener of tracker.listeners) listener()
    }
    return sent
  }
  client.prependListener?.('position', () => { tracker.last = null })
  trackers.set(bot, tracker)
  return tracker
}

function sentAngleMatches(tracker, yaw, pitch) {
  if (!tracker?.last) return false
  const yawError = ((tracker.last.yaw - (180 - yaw * degrees)) % 360 + 540) % 360 - 180
  return Math.abs(yawError) <= tolerance && Math.abs(tracker.last.pitch + pitch * degrees) <= tolerance
}

async function lookAndWaitForSentRotation(bot, yaw, pitch, signal, timeoutMs = 2000) {
  signal?.throwIfAborted()
  const tracker = trackSentRotation(bot)
  const unavailable = () => Object.assign(new Error('Could not send both throw angles before dropping; nothing was dropped'), {code:'DROP_AIM_NOT_SENT'})
  if (!tracker) throw unavailable()
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = error => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      tracker.listeners.delete(check)
      bot.removeListener('end', end)
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const check = () => { if (sentAngleMatches(tracker,yaw,pitch)) finish() }
    const end = () => finish(unavailable())
    const abort = () => finish(signal.reason)
    const timer = setTimeout(end,timeoutMs)
    tracker.listeners.add(check)
    bot.once('end',end)
    signal?.addEventListener('abort',abort,{once:true})
    Promise.resolve().then(() => {
      if (settled) return
      const turning = bot.look(yaw,pitch)
      check()
      return turning
    }).catch(finish)
  })
}

module.exports = { trackSentRotation, lookAndWaitForSentRotation }
