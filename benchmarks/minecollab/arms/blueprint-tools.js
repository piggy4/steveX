// Construction tasks hand every agent read-only blueprint queries (mindcraft !getBlueprint,
// !getBlueprintLevel, !checkBlueprint, !checkBlueprintLevel). They are part of the task environment,
// not agent capability, so arm B gets the same four queries, registered only in benchmark mode.
// The text is ported verbatim from mindcraft src/agent/tasks/construction_tasks.js (Blueprint class,
// checkBlueprint, checkLevelBlueprint) and, like there, reads the agent's own client world.
const { Vec3 } = require('vec3')

class Blueprint {
  constructor(blueprint) { this.data = blueprint }

  explain() {
    let explanation = ''
    for (const item of this.data.levels) {
      const coordinates = item.coordinates
      explanation += `Level ${item.level}: `
      explanation += `Start at coordinates X: ${coordinates[0]}, Y: ${coordinates[1]}, Z: ${coordinates[2]}`
    }
    return explanation
  }

  _getPlacementString(placement) {
    let s = '[\n'
    for (const row of placement) {
      s += '['
      for (let i = 0; i < row.length - 1; i++) s += `${row[i]}, `
      s += `${row[row.length - 1]}],\n`
    }
    return s + ']'
  }

  explainLevel(levelNum) {
    const levelData = this.data.levels[levelNum]
    let explanation = `Level ${levelData.level} `
    explanation += `starting at coordinates X: ${levelData.coordinates[0]}, Y: ${levelData.coordinates[1]}, Z: ${levelData.coordinates[2]}`
    explanation += `\n${this._getPlacementString(levelData.placement)}\n`
    return explanation
  }

  explainBlueprintDifference(bot) {
    let explanation = ''
    for (let i = 0; i < this.data.levels.length; i++) explanation += this.explainLevelDifference(bot, i) + '\n'
    return explanation
  }

  explainLevelDifference(bot, levelNum) {
    const { mismatches } = this.checkLevel(bot, levelNum)
    const levelData = this.data.levels[levelNum]
    if (mismatches.length === 0) return `Level ${levelData.level} is complete`
    let explanation = `Level ${levelData.level} `
    explanation += ' requires the following fixes:\n'
    for (const item of mismatches) {
      const [x, y, z] = item.coordinates
      if (item.actual === 'air') explanation += `Place ${item.expected} at coordinates X: ${x}, Y: ${y}, Z: ${z}\n`
      else if (item.expected === 'air') explanation += `Remove the ${item.actual} at coordinates X: ${x}, Y: ${y}, Z: ${z}\n`
      else explanation += `Replace the ${item.actual} with a ${item.expected} at coordinates X: ${x}, Y: ${y}, Z: ${z} \n`
    }
    return explanation
  }

  check(bot) {
    const mismatches = [], matches = []
    for (let i = 0; i < this.data.levels.length; i++) {
      const r = this.checkLevel(bot, i)
      mismatches.push(...r.mismatches)
      matches.push(...r.matches)
    }
    return { mismatches, matches }
  }

  checkLevel(bot, levelNum) {
    const levelData = this.data.levels[levelNum]
    const [sx, sy, sz] = levelData.coordinates
    const mismatches = [], matches = []
    levelData.placement.forEach((row, zOffset) => row.forEach((blockName, xOffset) => {
      const x = sx + xOffset, y = sy, z = sz + zOffset
      try {
        const block = bot.blockAt(new Vec3(x, y, z))
        const actual = block ? bot.registry.blocks[block.type].name : 'air'
        if (blockName === 'air' && actual === 'air') return
        const entry = { level: levelData.level, coordinates: [x, y, z], expected: blockName, actual }
        ;(actual !== blockName ? mismatches : matches).push(entry)
      } catch (err) {
        console.error(`Error getting block at (${x}, ${y}, ${z}):`, err)
      }
    }))
    return { mismatches, matches }
  }
}

/** steveX command definitions; the descriptions are mindcraft's own. */
function blueprintCommands(blueprintData) {
  const blueprint = new Blueprint(blueprintData)
  const levelArg = (args) => {
    if (!args.length) return { level: null }
    const n = Number(args[0])
    if (!Number.isInteger(n) || n < 0 || n >= blueprint.data.levels.length) {
      return { error: `levelNum must be an integer 0..${blueprint.data.levels.length - 1}` }
    }
    return { level: n }
  }
  const pad = s => '\n' + s + '\n'
  const wrap = fn => async (bot, args = []) => {
    if (args.length > 1) return { ok: false, errorCode: 'INVALID_ARGUMENTS', error: 'Expected at most one levelNum' }
    const { level, error } = levelArg(args)
    if (error) return { ok: false, errorCode: 'INVALID_ARGUMENTS', error }
    return { ok: true, output: pad(fn(bot, level)) }
  }
  return [
    { name: 'blueprint', usage: 'blueprint [levelNum]',
      description: 'Get the blueprint for the building. With levelNum: get the blueprint for that level',
      handler: wrap((bot, level) => level === null ? blueprint.explain() : blueprint.explainLevel(level)) },
    { name: 'checkblueprint', usage: 'checkblueprint [levelNum]',
      description: 'Check what blocks still need to be placed for the blueprint. With levelNum: check if the level is complete and what blocks still need to be placed for the blueprint',
      handler: wrap((bot, level) => {
        if (level === null) return blueprint.check(bot).mismatches.length === 0 ? 'Blueprint is correct' : blueprint.explainBlueprintDifference(bot)
        return blueprint.checkLevel(bot, level).mismatches.length === 0 ? `Level ${level} is correct` : blueprint.explainLevelDifference(bot, level)
      }) },
  ]
}

module.exports = { Blueprint, blueprintCommands }
