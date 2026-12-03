// Referee-side task validators: same rules as mindcraft's, but reading server-side truth over RCON
// instead of an agent's own client view.
//   crafting/cooking: mindcraft checkItemForSingleAgent (+ Hell's Kitchen sticky per-agent progress)
//   construction:     mindcraft Blueprint.checkLevel (air/air cells skipped; score = matches / checked * 100)
const { parseDataGet } = require('./snbt')
const { isHellsKitchen } = require('./tasks')

const strip = id => String(id).replace(/^minecraft:/, '').toLowerCase()

/**
 * Server-side inventory of one player: { itemName: count }. Main, hotbar, armor and offhand slots.
 * Returns null while the player is not in the world (e.g. mindcraft restarting a crashed agent process):
 * an offline agent holds nothing that can count, and that is the agent's state, not an infrastructure fault.
 */
async function inventoryOf(rcon, name) {
  const reply = await rcon.command(`data get entity ${name} Inventory`)
  if (/no entity was found/i.test(reply)) return null
  const items = parseDataGet(reply)
  if (!Array.isArray(items)) throw new Error(`Cannot read inventory of ${name}: ${reply.slice(0, 160)}`)
  const counts = {}
  for (const item of items) {
    if (!item || !item.id) continue
    const key = strip(item.id)
    counts[key] = (counts[key] || 0) + Number(item.count ?? item.Count ?? 1)
  }
  return counts
}

/** { name: inventory | null } for every agent (null = not in the world). */
async function inventoriesOf(rcon, names) {
  const out = {}
  for (const name of names) out[name] = await inventoryOf(rcon, name)
  return out
}

/** mindcraft normalizeTargets/normalizeQuantities → { item: requiredCount }. */
function requiredQuantities(target, numberOfTarget) {
  const isQtyDict = typeof target === 'object' && target !== null && !Array.isArray(target) &&
    Object.values(target).every(v => typeof v === 'number')
  if (isQtyDict) return { ...target }
  let targets
  if (typeof target === 'string') targets = { [target]: 1 }
  else if (Array.isArray(target)) targets = Object.fromEntries(target.map(t => [t, 1]))
  else if (typeof target === 'object' && target !== null) targets = target
  else throw new Error('Invalid target format')
  if (numberOfTarget === undefined) return Object.fromEntries(Object.keys(targets).map(k => [k, 1]))
  if (typeof numberOfTarget === 'number') return Object.fromEntries(Object.keys(targets).map(k => [k, numberOfTarget]))
  if (typeof numberOfTarget === 'object' && numberOfTarget !== null) return { ...numberOfTarget }
  throw new Error('Invalid number_of_target format')
}

function missingFrom(inventory, required) {
  const missing = []
  for (const [item, need] of Object.entries(required)) {
    const have = inventory[item.toLowerCase()] || 0
    if (have < need) missing.push({ item: item.toLowerCase(), required: need, current: have })
  }
  return missing
}

/**
 * Item validator for techtree/cooking tasks. Mirrors native termination: the task is done as soon as
 * any one agent holds every target item. Hell's Kitchen: agent 0 must hold target[0] and agent 1
 * target[1]; as in mindcraft's progress file, an agent's completion stays true once reached.
 */
function itemValidator(task, names) {
  const hk = isHellsKitchen(task)
  const sticky = [false, false]
  return async rcon => {
    const inventories = {}, offline = []
    for (const name of names) {
      const inventory = await inventoryOf(rcon, name)
      if (inventory === null) offline.push(name)
      inventories[name] = inventory || {}
    }
    if (hk) {
      for (const i of [0, 1]) {
        if (!sticky[i] && missingFrom(inventories[names[i]], requiredQuantities(task.target[i])).length === 0) sticky[i] = true
      }
      const valid = sticky[0] && sticky[1]
      return { valid, score: valid ? 1 : 0, detail: { hellsKitchen: [...sticky], inventories, offline } }
    }
    const required = requiredQuantities(task.target, task.number_of_target)
    const perAgent = Object.fromEntries(names.map(n => [n, missingFrom(inventories[n], required)]))
    const holder = names.find(n => perAgent[n].length === 0) || null
    return { valid: Boolean(holder), score: holder ? 1 : 0, detail: { holder, missing: perAgent, inventories, offline } }
  }
}

/** Every cell of every blueprint level: { x, y, z, expected }. Same iteration as Blueprint.checkLevel. */
function blueprintCells(blueprint) {
  const cells = []
  for (const level of blueprint.levels) {
    const [bx, by, bz] = level.coordinates
    level.placement.forEach((row, dz) => row.forEach((block, dx) => {
      cells.push({ x: bx + dx, y: by, z: bz + dz, expected: block, level: level.level })
    }))
  }
  return cells
}

async function blockMatches(rcon, cell, block) {
  const reply = await rcon.command(`execute if block ${cell.x} ${cell.y} ${cell.z} minecraft:${block}`)
  if (/Test passed/i.test(reply)) return true
  if (/Test failed/i.test(reply)) return false
  throw new Error(`Unexpected reply for block test at ${cell.x} ${cell.y} ${cell.z}: ${reply.slice(0, 160)}`)
}

/**
 * Construction validator. An expected-air cell is skipped when the world also has air there and is a
 * mismatch otherwise; a non-air cell matches when the world has that block (any block state, like
 * mindcraft's name comparison).
 */
function constructionValidator(task) {
  const cells = blueprintCells(task.blueprint)
  return async rcon => {
    let matches = 0, mismatches = 0
    const wrong = []
    for (const cell of cells) {
      const isAir = cell.expected === 'air'
      const ok = await blockMatches(rcon, cell, isAir ? 'air' : cell.expected)
      if (isAir && ok) continue
      if (ok) matches++
      else { mismatches++; if (wrong.length < 50) wrong.push(cell) }
    }
    const checked = matches + mismatches
    const score = checked ? (matches / checked) * 100 : 0
    return { valid: mismatches === 0, score, detail: { matches, mismatches, checked, sampleMismatches: wrong } }
  }
}

function validatorFor(task, names) {
  if (task.type === 'construction') return constructionValidator(task)
  if (task.type === 'techtree' || task.type === 'cooking') return itemValidator(task, names)
  throw new Error(`No validator for task type ${task.type}`)
}

module.exports = { inventoriesOf, inventoryOf, requiredQuantities, itemValidator, constructionValidator, blueprintCells, validatorFor }
