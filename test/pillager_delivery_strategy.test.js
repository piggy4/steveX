const test = require('node:test')
const assert = require('node:assert/strict')
const { withDeliveryStrategy, rule, strategy } = require('../benchmarks/pillagerbench/arms/delivery-strategy')

test('delivery guidance is a separate, idempotent task section', () => {
  const goal = "Craft food items and give them to your team's server to earn points."
  const configured = withDeliveryStrategy(goal)
  assert.equal(configured, goal + ' ' + rule + '\n\n' + strategy)
  assert.equal(withDeliveryStrategy(configured), configured)
})
