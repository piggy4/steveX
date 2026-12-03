const fs = require('fs')
const path = require('path')

// One frozen vanilla outline table per exact game version: src/data/block-outlines-<version>.json.
const DATA_DIR = path.join(__dirname, '..', 'data')
const PREFIX = 'block-outlines-'
const tables = new Map()

function supportedVersions() {
  return fs.readdirSync(DATA_DIR)
    .filter(f => f.startsWith(PREFIX) && f.endsWith('.json'))
    .map(f => f.slice(PREFIX.length, -'.json'.length))
}

function outlineTable(version) {
  if (typeof version !== 'string' || !/^[\w.-]+$/.test(version)) return null
  if (!tables.has(version)) {
    const file = path.join(DATA_DIR, `${PREFIX}${version}.json`)
    const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    // A table is only usable for the exact version it was exported from.
    tables.set(version, data && data.minecraftVersion === version ? data : null)
  }
  return tables.get(version)
}

function vanillaOutline(block, version) {
  const data = outlineTable(version)
  if (!data || !Number.isInteger(block.stateId)) return undefined
  const range = Object.hasOwn(data.blockRanges, block.name) ? data.blockRanges[block.name] : undefined
  if (!range || block.stateId < range[0] || block.stateId > range[1]) return undefined
  // Undefined is not the same as a known empty outline.
  return data.shapes[data.stateShapes[block.stateId]]
}

module.exports = { vanillaOutline, outlineTable, supportedVersions }
