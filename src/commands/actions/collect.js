/**
 * collect — pick up nearest dropped item
 */
const { goals: pathfinderGoals } = require('mineflayer-pathfinder')
const { sleep } = require('../../agent/action_executor')
const { operation, position, counts, inventoryChanges, syncInventory } = require('../operation_result')
const { runPathWithPolicy } = require('../protected_approach')
const { exceptionFailure } = require('../command_contract')
const { visibleTarget } = require('../entity_target')

function pickupGoal(drop) {
  const {x,y,z} = drop
  const candidates = []
  // Pathfinder chooses which candidate is traversable. Include the node
  // above partial supports such as farmland, not just the item's own cell.
  for (let gx = Math.floor(x) - 1; gx <= Math.floor(x) + 1; gx++) {
    for (let gz = Math.floor(z) - 1; gz <= Math.floor(z) + 1; gz++) {
      if (Math.abs(gx + 0.5 - x) > 1.25 || Math.abs(gz + 0.5 - z) > 1.25) continue
      for (let gy = Math.floor(y); gy <= Math.ceil(y); gy++) {
        candidates.push(new pathfinderGoals.GoalBlock(gx, gy, gz))
      }
    }
  }
  return new pathfinderGoals.GoalCompositeAny(candidates)
}

module.exports = {
  name: 'collect',
  description: 'Approach the nearest drop, optionally filtered by exact item name, without digging or scaffolding. Success requires your own matching pickup and inventory gain; another stack of the same item counts. Changed items report delta and carriedAfter (total at inventory confirmation)',
  usage: 'collect [item <itemName>]',
  handler: operation('collect', async (bot, args, agent, { signal, visibleTargetsOnly } = {}) => {
    if (!agent.movements) return { ok: false, errorCode: 'PATHFINDER_NOT_READY', error: 'Pathfinder not ready' }

    const requested = args[1]?.toLowerCase().replace(/^minecraft:/, '')
    const drop = Object.values(bot.entities).filter(e => e.name === 'item' && e.position && (!requested || e.getDroppedItem?.()?.name === requested) &&
      (!visibleTargetsOnly || visibleTarget(bot, e)))
      .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0]
    if (!drop) return { ok: false, errorCode: 'NO_DROPPED_ITEMS', error: visibleTargetsOnly ? 'No matching visible drop; turn or move and observe again' : requested ? `No loaded dropped items named ${requested}` : 'No dropped items nearby' }
    await syncInventory(bot,{signal})
    const before = counts(bot), item = drop.getDroppedItem?.()
    const target = { position: position(drop.position), ...(item ? { item: item.name, count: item.count } : {}) }

    const collected = new Set()
    const onCollect = (collector, entity) => {
      if (collector !== bot.entity || entity?.name !== 'item') return
      const name = entity.getDroppedItem?.()?.name
      if (name && (!requested || name === requested)) collected.add(name)
    }
    bot.on('playerCollect', onCollect)
    try {
      try {
        await runPathWithPolicy(bot, agent.movements, pickupGoal(drop.position), signal)
      } catch (error) {
        const failed = exceptionFailure('collect', error, signal)
        if (!collected.size || failed.cancelled) return { ...failed, target }
      }
      for (let i = 0; i < 20 && !collected.size; i++) await sleep(100, signal)
      if (!collected.size) return { ok: false, errorCode: 'PICKUP_NOT_CONFIRMED', error: 'Reached drop area but pickup was not confirmed (inventory full, item moved or unavailable)', target }
      await syncInventory(bot,{signal})
      const after = counts(bot)
      const changes = inventoryChanges(before, after).map(change => ({...change, carriedAfter:after.get(change.item) ?? 0}))
      const matching = changes.filter(c => c.delta > 0 && collected.has(c.item))
      if (!matching.length) return { ok: false, errorCode: 'PICKUP_NOT_CONFIRMED', error: 'Pickup event received but inventory gain not confirmed', target, changes, evidence: ['server-collect-event'] }
      return { ok: true, confirmed: true, target, changes, evidence: ['server-collect-event','server-inventory-snapshot'], output: `Picked up: ${matching.map(c => `${c.item} x${c.delta}`).join(', ')}` }
    } finally { bot.removeListener('playerCollect', onCollect) }
  })
}
