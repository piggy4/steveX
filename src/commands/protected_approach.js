async function runPathWithPolicy(bot, movements, goal, signal, {allowDig = false, allowPlace = false, preserveGoal = false} = {}) {
  signal?.throwIfAborted()
  const previous = { canDig: movements.canDig, allow1by1towers: movements.allow1by1towers, scafoldingBlocks: movements.scafoldingBlocks }
  if(preserveGoal)previous.exclusionAreasBreak=movements.exclusionAreasBreak
  const stop = () => bot.pathfinder.setGoal(null)
  try {
    movements.canDig = allowDig
    if(preserveGoal)movements.exclusionAreasBreak=[...(previous.exclusionAreasBreak??[]),({position:p})=>
      p?.x===goal.x&&p.z===goal.z&&(p.y===goal.y||p.y===goal.y+1)?100:0]
    if(!allowPlace) {
      movements.allow1by1towers = false
      movements.scafoldingBlocks = []
    }
    bot.pathfinder.setMovements(movements)
    signal?.addEventListener('abort', stop, { once: true })
    signal?.throwIfAborted()
    await bot.pathfinder.goto(goal)
    signal?.throwIfAborted()
  } finally {
    signal?.removeEventListener('abort', stop)
    // goto can resolve an empty path without clearing its goal. Clear it before
    // re-enabling digging, or physicsTick can resume that goal destructively.
    try { stop() }
    finally {
      Object.assign(movements, previous)
      bot.pathfinder.setMovements(movements)
    }
  }
}
async function protectedApproach(bot, movements, goal, signal) {
  await runPathWithPolicy(bot, movements, goal, signal)
  if (typeof goal.isEnd === 'function' && !goal.isEnd(bot.entity.position.floored())) throw Object.assign(new Error('No path reached the requested approach position'), { name: 'NoPath' })
}
module.exports = { protectedApproach, runPathWithPolicy }
