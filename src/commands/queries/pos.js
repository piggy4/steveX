/**
 * pos — show current position, dimension and orientation
 */
const { minecraftAngles, wrap } = require('../look_input')
module.exports = {
  name: 'pos',
  description: 'Show current position, dimension, yaw and pitch in Minecraft degrees. Read-only; does not turn or interrupt actions.',
  usage: 'pos',
  async handler(bot) {
    const pos = bot.entity.position
    const dim = bot.game.dimension || 'unknown'
    const format = value => {
      const rounded = Math.sign(value) * Math.round(Math.abs(value) * 10) / 10
      return (rounded === 0 ? 0 : rounded).toFixed(1)
    }
    const angles = minecraftAngles(bot.entity)
    const yaw = Number.isFinite(angles.yaw) ? wrap(Number(format(angles.yaw))) : null
    const pitch = Number.isFinite(angles.pitch) ? Number(format(angles.pitch)) : null
    const show = value => value === null ? 'unknown' : value.toFixed(1)
    return { ok: true, yaw, pitch, angleUnit: 'degrees',
      output: `Position: ${format(pos.x)} ${format(pos.y)} ${format(pos.z)} | Dimension: ${dim} | Yaw: ${show(yaw)} | Pitch: ${show(pitch)} (Minecraft degrees)` }
  }
}

module.exports.handler = require('../command_contract').withContract(module.exports.name, module.exports.handler)
