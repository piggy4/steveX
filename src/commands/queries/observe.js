const { withContract } = require('../command_contract')

module.exports = {
  name: 'observe',
  usage: 'observe',
  description: 'Capture a first-person image for the next planner request only.',
  handler: withContract('observe', function (bot, args, agent, options) {
    return agent.observeForPlanner(options)
  }),
}
