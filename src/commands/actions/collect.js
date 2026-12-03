/**
 * collect — pick up nearest dropped item
 */
const { goals: pathfinderGoals } = require('mineflayer-pathfinder')
const { sleep } = require('../../agent/action_executor')
const { operation, position, counts, inventoryChanges, syncInventory } = require('../operation_result')
const { runPathWithPolicy } = require('../protected_approach')
const { exceptionFailure } = require('../command_contract')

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
  description: 'Approach pickup range of the specified dropped-item entity id, or nearest drop when omitted, without digging or scaffolding; succeeds only on own pickup of that entity and inventory gain. No item selection/planning',
  usage: 'collect [entityId]',
  handler: operation('collect', async (bot, args, agent, { signal } = {}) => {
    if (!agent.movements) return { ok: false, errorCode: 'PATHFINDER_NOT_READY', error: 'Pathfinder not ready' }

    const drop = Object.values(bot.entities).filter(e => e.name === 'item' && e.position && (args[0] === undefined || e.id === Number(args[0])))
      .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position) || a.id - b.id)[0]
    if (!drop) return { ok: false, errorCode: 'NO_DROPPED_ITEMS', error: 'No dropped items nearby' }
    await syncInventory(bot,{signal})
    const before = counts(bot), item = drop.getDroppedItem?.()
    const target = { entityId: drop.id, position: position(drop.position), ...(item ? { item: item.name, count: item.count } : {}) }

    let collected = false
    const onCollect = (collector, item) => { if (collector?.id === bot.entity.id && item?.id === drop.id) collected = true }
    bot.on('playerCollect', onCollect)
    try {
      try {
        await runPathWithPolicy(bot, agent.movements, pickupGoal(drop.position), signal)
      } catch (error) {
        const failed = exceptionFailure('collect', error, signal)
        if (!collected || failed.cancelled) return { ...failed, target }
      }
      for (let i = 0; i < 20 && !collected; i++) await sleep(100, signal)
      if (!collected) return { ok: false, errorCode: 'PICKUP_NOT_CONFIRMED', error: 'Reached drop area but pickup was not confirmed (inventory full, item moved or unavailable)', target }
      await syncInventory(bot,{signal})
      const changes = inventoryChanges(before, counts(bot))
      if (!changes.some(c => c.delta > 0 && (!item || c.item === item.name))) return { ok: false, errorCode: 'PICKUP_NOT_CONFIRMED', error: 'Pickup event received but inventory gain not confirmed', target, changes, evidence: ['server-collect-event'] }
      return { ok: true, confirmed: true, target, changes, evidence: ['server-collect-event','server-inventory-snapshot'], output: `Picked up: ${changes.filter(c => c.delta > 0).map(c => `${c.item} x${c.delta}`).join(', ')}`, entityId: drop.id }
    } finally { bot.removeListener('playerCollect', onCollect) }
  })
}
