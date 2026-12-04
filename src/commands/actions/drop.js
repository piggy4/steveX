const { dropAction } = require('../inventory_actions')
const { assistedUsage, description } = require('../drop_input')
module.exports = {
  name: 'drop',
  description: description + '. Optional to <player>: compute a throw for an exact nearby player on supported flat terrain in 1.19.4 or 1.21.1; no walking or guaranteed pickup',
  usage: assistedUsage,
  handler: dropAction('drop')
}
