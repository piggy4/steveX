// Perception modes for vision experiments (docs/视觉能力测试限制方案.md).
// 'text' is the unrestricted default. 'vision-assisted' removes text channels that report the
// surroundings, so what is around the agent must come from observe images; the crosshair reading
// stays at the level of the vanilla F3 "Targeted Block/Entity" lines.

const CROSSHAIR = '@crosshair'
const MODES = new Set(['text', 'vision-assisted'])
const RESERVED = new Set(['vision-strict'])

// Commands that report or act on targets the agent has not seen.
const HIDDEN = {
  'vision-assisted': new Set(['findblock', 'nearby', 'findplayer', 'collect', 'follow']),
}

// Brain-facing usage for commands that are narrowed rather than hidden.
const NARROWED = {
  attack: {
    usage: `attack ${CROSSHAIR}`,
    description: 'Attack the entity currently under the crosshair, within 3 blocks and unobstructed; no pathfinding/retries. hit=true only for server damage attributed to self; hit=null means unconfirmed, not a miss',
  },
  interactentity: {
    usage: `interactentity ${CROSSHAIR} [normal|at] [hand|off-hand]`,
    description: 'Right-click the entity currently under the crosshair within 4.5 blocks and unobstructed. normal default; at sends hit-position interaction; hand default or off-hand. No pathfinding/retries',
  },
}

function resolvePerception(config) {
  const mode = config?.brain?.perception ?? 'text'
  if (RESERVED.has(mode)) throw new Error(`brain.perception=${mode} is not implemented`)
  if (!MODES.has(mode)) throw new Error(`brain.perception must be one of: ${[...MODES].join(', ')}`)
  if (mode !== 'text' && config?.brain?.vision !== true) throw new Error(`brain.perception=${mode} requires brain.vision=true`)
  return mode
}

const isVision = mode => mode !== 'text'
const hidden = (mode, name) => HIDDEN[mode]?.has(name) === true

/** Brain catalog for a mode: hidden commands removed, narrowed commands relabelled. */
function catalogFor(mode, commands) {
  if (!isVision(mode)) return commands
  return commands.filter(c => !hidden(mode, c.name)).map(c => NARROWED[c.name] ? { ...c, ...NARROWED[c.name] } : c)
}

function restricted(error) {
  return { ok: false, errorCode: 'PERCEPTION_RESTRICTED', error, confirmed: false, changes: [] }
}

/** Execution-layer check for brain calls; returns a failure result or null. */
function checkCall(mode, name, args = []) {
  if (!isVision(mode)) return null
  if (hidden(mode, name)) return restricted(`${name} is unavailable in perception mode ${mode}`)
  if (NARROWED[name] && args[0] !== CROSSHAIR) return restricted(`${name} only accepts ${CROSSHAIR} in perception mode ${mode}`)
  if (name === 'drop' && args.some(a => a.toLowerCase() === 'to')) {
    // Assisted throws aim at a named player the agent may not have seen.
    const recipient = require('../commands/drop_input').splitDrop(args)?.recipient
    if (recipient) return restricted(`drop to <player> is unavailable in perception mode ${mode}`)
  }
  return null
}

/**
 * A model reply that the brain could not use because it names a command restricted in this mode.
 * Returns { command, result } with a PERCEPTION_RESTRICTED result, or null for any other unusable reply.
 */
function restrictedReply(mode, raw) {
  if (!isVision(mode) || typeof raw !== 'string') return null
  const lines = raw.trim().replace(/^```\w*\s*\n?/, '').replace(/\n?```$/, '').split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length !== 1) return null
  const [name, ...args] = lines[0].split(/\s+/)
  const result = checkCall(mode, name.toLowerCase(), args)
  return result ? { command: lines[0], result } : null
}

// F3 shows the targeted block's name and grid position, or the targeted entity's type.
function f3Crosshair(crosshair) {
  if (!crosshair) return crosshair ?? null
  if (crosshair.type === 'block') return { type: 'block', name: crosshair.name, position: crosshair.position }
  if (crosshair.type === 'entity') return { type: 'entity', name: crosshair.name }
  return null
}

const position = p => p && { x: p.x, y: p.y, z: p.z }

/**
 * Remove information about cells and entities the agent did not see from a brain-bound result.
 * Pure: returns a new object; the raw result stays available to debug events.
 */
function sanitizeResult(mode, name, args = [], result) {
  if (!isVision(mode) || !result || typeof result !== 'object') return result
  const out = { ...result }
  if ('crosshair' in out) out.crosshair = f3Crosshair(out.crosshair)
  if (name === 'look') {
    delete out.aimPoint; delete out.shapeSource; delete out.shapeIndex; delete out.block
    if (args[0] === 'block' && out.target) {
      out.target = position(out.target)
      if (out.ok) out.output = `Turned toward ${out.target.x} ${out.target.y} ${out.target.z}; inspect crosshair before interacting`
    }
  }
  if (name === 'dig' && out.mode === 'coordinates' && out.phase !== 'dig' && out.target) {
    // Preflight never saw the target; only the aimed ray (crosshair) may reveal it.
    out.target = { position: out.target.position }
  }
  if ((name === 'attack' || name === 'interactentity') && out.target) {
    out.target = { name: out.target.name }
    if (typeof out.output === 'string') out.output = out.output.replace(/ \(\d+\)/g, '')
  }
  return out
}

module.exports = { CROSSHAIR, resolvePerception, isVision, catalogFor, checkCall, restrictedReply, sanitizeResult, f3Crosshair }
