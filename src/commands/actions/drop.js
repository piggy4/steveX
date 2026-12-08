const { dropAction } = require('../inventory_actions')
const { assistedUsage, description } = require('../drop_input')
module.exports = {
  name: 'drop',
  description: description + '. Optional to <player>: aim a throw at the named player within 6 blocks on supported flat terrain. Does not move or guarantee pickup',
  usage: assistedUsage,
  handler: dropAction('drop')
}
