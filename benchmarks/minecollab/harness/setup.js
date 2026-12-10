// Referee task setup over RCON, ported from mindcraft Task.initBotTask / teleportBots and
// CookingTaskInitiator. Differences from native, all deliberate and identical for both arms:
//   - commands come from the referee (RCON), so agents never need OP;
//   - `~` positions become `execute positioned <anchor>` (same semantics), anchor = agent 0 at setup;
//   - Math.random becomes a seeded RNG, so a task gets the same layout in every arm;
//   - commands that fail on 1.21.1 (furnace/smoker coal via Count:64b, block id `bed`) are kept as-is,
//     matching the environment the paper's agents actually got; their replies are recorded.
const { blueprintCells } = require('./validators')
const { parseDataGet } = require('./snbt')
const { sleep } = require('./server')

const FAILURE = /unknown|incorrect|invalid|expected|error|no player was found|cannot|can't/i

/** mulberry32: small, fast, deterministic. */
function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedFor(text) {
  let h = 2166136261
  for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Runs commands and keeps every reply that looks like a failure. */
class CommandLog {
  constructor(rcon) { this.rcon = rcon; this.count = 0; this.failures = [] }
  async run(command) {
    this.count++
    const reply = await this.rcon.command(command)
    if (FAILURE.test(reply)) this.failures.push({ command, reply: reply.slice(0, 200) })
    return reply
  }
}

async function waitForPlayers(rcon, names, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const list = await rcon.command('list')
    const online = list.split(':').slice(1).join(':').split(',').map(s => s.trim()).filter(Boolean)
    const missing = names.filter(n => !online.includes(n))
    if (missing.length === 0) return
    if (Date.now() > deadline) throw new Error(`Agents not online: ${missing.join(', ')}`)
    await sleep(500)
  }
}

async function positionOf(rcon, name) {
  const pos = parseDataGet(await rcon.command(`data get entity ${name} Pos`))
  if (!Array.isArray(pos) || pos.length !== 3) throw new Error(`Cannot read position of ${name}`)
  return { x: pos[0], y: pos[1], z: pos[2] }
}

// ---- CookingTaskInitiator.init(), absolute coordinates ----
async function buildCookingWorld(log, anchor, random) {
  const at = `execute positioned ${anchor.x} ${anchor.y} ${anchor.z} run`
  for (const [dx, dz] of [[50, 50], [-50, 50], [-50, -50], [50, -50]]) await log.run(`${at} fill ~ ~-1 ~ ~${dx} ~-3 ~${dz} grass_block`)
  for (const [dx, dz] of [[50, 50], [-50, 50], [-50, -50], [50, -50]]) await log.run(`${at} fill ~ ~ ~ ~${dx} ~10 ~${dz} air`)

  const botX = Math.floor(anchor.x), botZ = Math.floor(anchor.z)
  const overlaps = (xMin, xMax, zMin, zMax, regions) =>
    regions.some(r => xMin < r.xMax && xMax > r.xMin && zMin < r.zMax && zMax > r.zMin)
  const findValidPosition = (width, depth, regions) => {
    const maxXStart = anchor.x + 25 - width, minXStart = anchor.x - 25
    const maxZStart = anchor.z + 25 - depth, minZStart = anchor.z - 25
    for (let attempts = 0; attempts < 10000; attempts++) {
      const xStart = Math.floor(minXStart + random() * (maxXStart - minXStart + 1))
      const zStart = Math.floor(minZStart + random() * (maxZStart - minZStart + 1))
      if (!overlaps(xStart, xStart + width - 1, zStart, zStart + depth - 1, regions)) return { xStart, zStart }
    }
    throw new Error('Failed to find non-overlapping position')
  }
  const regionsToPlace = [
    { type: 'wheat', width: 3, depth: 3 }, { type: 'beetroots', width: 3, depth: 3 },
    { type: 'mushrooms', width: 3, depth: 3 }, { type: 'potatoes', width: 3, depth: 3 },
    { type: 'carrots', width: 3, depth: 3 }, { type: 'sugar_cane', width: 3, depth: 3 },
    { type: 'sugar_cane', width: 3, depth: 3 }, { type: 'pumpkins', width: 5, depth: 1 },
    { type: 'house', width: 11, depth: 11 },
  ].map(r => ({ ...r, width: r.width + 4, depth: r.depth + 4 }))
  const occupied = [{ xMin: botX - 1, xMax: botX + 1, zMin: botZ - 1, zMax: botZ + 1 }]
  const pos = {}
  for (const region of regionsToPlace) {
    const { xStart, zStart } = findValidPosition(region.width, region.depth, occupied)
    occupied.push({ xMin: xStart, xMax: xStart + region.width - 1, zMin: zStart, zMax: zStart + region.depth - 1 })
    if (region.type === 'sugar_cane') (pos.sugar_cane ||= []).push({ xStart, zStart })
    else pos[region.type] = { xStart, zStart }
  }

  const y = Math.floor(anchor.y)
  const plantCrops = async ({ xStart, zStart }, crop, till) => {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      if (till) await log.run(`setblock ${xStart + i} ${y - 1} ${zStart + j} farmland`)
      await log.run(`setblock ${xStart + i} ${y} ${zStart + j} ${crop}`)
    }
  }
  await plantCrops(pos.wheat, 'wheat[age=7]', true)
  await plantCrops(pos.beetroots, 'beetroots[age=3]', true)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
    const x = pos.mushrooms.xStart + i, z = pos.mushrooms.zStart + j
    await log.run(`setblock ${x} ${y - 1} ${z} mycelium`)
    await log.run(`setblock ${x} ${y} ${z} ${(i + j) % 2 === 0 ? 'red_mushroom' : 'brown_mushroom'}`)
  }
  await plantCrops(pos.potatoes, 'potatoes[age=7]', true)
  await plantCrops(pos.carrots, 'carrots[age=7]', true)
  await plantCrops(pos.pumpkins, 'pumpkin', false)
  for (const patch of pos.sugar_cane) {
    const xc = patch.xStart + 1, zc = patch.zStart + 1
    await log.run(`setblock ${xc} ${y - 1} ${zc} water`)
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) await log.run(`setblock ${xc + dx} ${y} ${zc + dz} sugar_cane[age=15]`)
  }
  await buildHouse(log, pos.house.xStart, y, pos.house.zStart)

  const animals = ['chicken', 'cow', 'llama', 'mooshroom', 'pig', 'rabbit', 'sheep']
  const kill = async types => { for (const t of types) await log.run(`${at} kill @e[type=${t},distance=..200]`) }
  await kill(['item']); await kill(animals); await kill(['item'])
  for (const animal of animals) for (let i = 0; i < 8; i++) {
    const x = anchor.x - 25 + random() * 50, z = anchor.z - 25 + random() * 50
    await log.run(`summon ${animal} ${Math.floor(x)} ${anchor.y} ${Math.floor(z)}`)
  }
  return pos
}

async function buildHouse(log, startX, startY, startZ) {
  const width = 10, depth = 10, height = 5
  for (let x = startX; x <= startX + depth; x++) for (let y = startY; y <= startY + height; y++) for (let z = startZ; z <= startZ + width; z++) {
    if (y === startY) {
      if (!(x === startX + depth - 1 && z === startZ + Math.floor(width / 2))) await log.run(`setblock ${x} ${y} ${z} stone_bricks`)
      continue
    }
    if (x === startX || x === startX + depth || z === startZ || z === startZ + width || y === startY + height) {
      const isWindow = ((x === startX || x === startX + depth) && (z === startZ + 3 || z === startZ + width - 3) && (y === startY + 2 || y === startY + 3)) ||
        ((z === startZ || z === startZ + width) && (x === startX + 3 || x === startX + depth - 3) && (y === startY + 2 || y === startY + 3))
      const isDoor = x === startX + depth && z === startZ + Math.floor(width / 2) && (y === startY + 1 || y === startY + 2)
      if (!isWindow && !isDoor) await log.run(`setblock ${x} ${y} ${z} stone_bricks`)
    }
  }
  const doorZ = startZ + Math.floor(width / 2)
  await log.run(`setblock ${startX + depth - 1} ${startY} ${doorZ} stone_brick_stairs[facing=west]`)
  await log.run(`setblock ${startX + depth} ${startY} ${doorZ} air`)
  for (let i = 0; i < 3; i++) for (let x = startX + i; x <= startX + depth - i; x++) for (let z = startZ + i; z <= startZ + width - i; z++) {
    if (x === startX + i || x === startX + depth - i || z === startZ + i || z === startZ + width - i) await log.run(`setblock ${x} ${startY + height + i} ${z} cobblestone`)
  }
  await log.run(`setblock ${startX + 4} ${startY + 1} ${startZ + 3} crafting_table`)
  await log.run(`setblock ${startX + 4} ${startY + 1} ${startZ + 5} furnace`)
  await log.run(`data merge block ${startX + 4} ${startY + 1} ${startZ + 5} {Items:[{Slot:1b,id:"minecraft:coal",Count:64b}]}`)
  await log.run(`setblock ${startX + 4} ${startY + 1} ${startZ + 7} smoker`)
  await log.run(`data merge block ${startX + 4} ${startY + 1} ${startZ + 7} {Items:[{Slot:1b,id:"minecraft:coal",Count:64b}]}`)
  await log.run(`setblock ${startX + depth - 3} ${startY + 1} ${startZ + 2} bed`)
}

/**
 * Prepare one trial once every agent is online. Order follows initBotTask: clear → give →
 * cooking world (agent 0's spot) → teleport (+ construction clean-out). Returns a setup record.
 */
async function setupTrial(rcon, task, names, { seed }) {
  const log = new CommandLog(rcon)
  const random = seededRandom(seed)
  await waitForPlayers(rcon, names)
  const anchor = await positionOf(rcon, names[0])
  for (const name of names) await log.run(`clear ${name}`)
  const gives = []
  for (const [i, name] of names.entries()) {
    const inventory = task.initial_inventory?.[String(i)] || {}
    for (const [item, count] of Object.entries(inventory)) {
      const reply = await log.run(`give ${name} ${item.toLowerCase()} ${count}`)
      gives.push({ agent: name, item: item.toLowerCase(), count, ok: !FAILURE.test(reply) })
    }
  }
  let cooking = null
  if (task.type === 'cooking') cooking = await buildCookingWorld(log, anchor, random)

  if (task.type === 'construction') {
    const [x, y, z] = task.blueprint.levels[0].coordinates
    // Spectators excluded: a vision trial's renderer is a spectator player and must not be moved.
    await log.run(`tp @a[gamemode=!spectator] ${x} ${y} ${z}`)
    for (const cell of blueprintCells(task.blueprint)) if (cell.expected) await log.run(`setblock ${cell.x} ${cell.y} ${cell.z} air`)
  } else {
    const offset = () => Math.floor(random() * 11) - 5 // mindcraft getRandomOffset(5)
    for (const name of names) {
      await log.run(`tp ${name} ${Math.floor(anchor.x + offset())} ${anchor.y + 3} ${Math.floor(anchor.z + offset())}`)
    }
  }
  return { seed, anchor, gives, failedGives: gives.filter(g => !g.ok), cooking, commands: log.count, commandFailures: log.failures }
}

module.exports = { setupTrial, waitForPlayers, positionOf, seededRandom, seedFor, buildCookingWorld }
