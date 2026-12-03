const data = require('../data/block-outlines-1.21.11.json')

function vanillaOutline(block, version) {
  if (version !== data.minecraftVersion || !Number.isInteger(block.stateId)) return undefined
  const range = Object.hasOwn(data.blockRanges, block.name) ? data.blockRanges[block.name] : undefined
  if (!range || block.stateId < range[0] || block.stateId > range[1]) return undefined
  // Undefined is not the same as a known empty outline.
  return data.shapes[data.stateShapes[block.stateId]]
}

module.exports = { vanillaOutline }
