const rule = "To deliver food, drop it so your team's server player can pick it up; the delivery counts only when that player picks up the food."
const strategy = 'Delivery strategy: When delivering food to a named player, prefer drop <itemName> [count] to <player>. If the throw is rejected as too close, move to a different standing position before retrying. If you can see that your dropped food is still on the ground and has not been delivered, consider recovering it before trying again.'
const anchor = "Craft food items and give them to your team's server to earn points."

function withDeliveryStrategy(goal) {
  let text = goal
  if (!text.includes(rule)) {
    text = text.includes(anchor) ? text.replace(anchor, anchor + ' ' + rule) : text + '\n\n' + rule
  }
  return text.includes(strategy) ? text : text + '\n\n' + strategy
}

module.exports = { withDeliveryStrategy, strategy, rule }
