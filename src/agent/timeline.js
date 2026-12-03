const { formatCommandResult } = require('./command_feedback')

class AgentTimeline {
  constructor() {
    this.sequence = 0
    this.entries = []
  }

  append(kind, fields, timestamp = Date.now()) {
    const entry = { seq: ++this.sequence, timestamp, kind, ...fields }
    this.entries.push(entry)
    if (this.entries.length > 10) this.entries.shift()
    return entry
  }

  recordCommand(command, result, callId = null, timestamp) {
    return this.append('api_result', { command, ...(callId ? {callId} : {}), result: compactResult(result) }, timestamp)
  }

  since(sequence) { return this.entries.filter(entry => entry.seq > sequence) }
}

function compactResult(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return { message:value } }
  }
  if (!value || typeof value !== 'object') return { message:String(value ?? '') }
  const result = JSON.parse(formatCommandResult(value))
  // Confirmed deltas are the compact outcome. Keep query content and failure
  // context unless the existing formatter can prove the output is redundant.
  if (value.ok && value.confirmed && value.changes?.length) delete result.message
  return result
}

function pickupObservation(bot, packet) {
  if (packet.collectorEntityId !== bot.entity?.id) return null
  const entity = bot.entities?.[packet.collectedEntityId]
  if (entity?.name !== 'item') return null
  const item = entity.getDroppedItem?.()
  const count = packet.pickupItemCount
  return {
    entityId:packet.collectedEntityId, item:item?.name ?? null,
    count:Number.isInteger(count) && count > 0 ? count : null,
    source:'server-collect-packet'
  }
}

module.exports = { AgentTimeline, pickupObservation }
