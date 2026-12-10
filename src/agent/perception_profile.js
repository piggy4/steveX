// Perception modes for vision experiments (docs/视觉能力测试限制方案.md).
// 'text' is the unrestricted default. 'vision-assisted' removes text channels that report the
// surroundings, so what is around the agent must come from observe images; the crosshair reading
// stays at the level of the vanilla F3 "Targeted Block/Entity" lines.

const CROSSHAIR = 'crosshair'
const MODES = new Set(['text', 'vision-assisted'])
const RESERVED = new Set(['vision-strict'])

// Commands that report or act on targets the agent has not seen.
const HIDDEN = {
  'vision-assisted': new Set(['findblock', 'nearby', 'findplayer']),
}

// Brain-facing usage for commands that are narrowed rather than hidden.
const NARROWED = {
  look: { usage: 'look angle <yaw> <pitch> | look block <blockName|#tag> [radius]', description: 'Turn only. ' + require('../commands/look_input').angleGuide + ' Block mode aims at one initially visible matching selection shape; radius 1..16, default 6. Coordinate aiming is unavailable. Check crosshair before interacting.' },
  findblock: { usage: 'findblock tags [filter]', description: 'List up to 50 server block tag names; optional name filter. Does not search the world.' },
  dig: { usage: 'dig [stop]', description: 'Dig the block under the crosshair without approaching, or cancel with dig stop.' },
  attack: {
    usage: 'attack <entityName|crosshair>',
    description: 'Attack a visible named entity or the crosshair target within 3 blocks. No numeric entity IDs, pathfinding or retries. hit=null means unconfirmed.',
  },
  interactentity: {
    usage: 'interactentity <entityName|crosshair> [normal|at] [hand|off-hand]',
    description: 'Interact with a visible named entity or the crosshair target within 4.5 blocks. No numeric entity IDs. normal and hand are defaults.',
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
  return commands.filter(c => c.name === 'findblock' || !hidden(mode, c.name)).map(c => {
    if (Object.hasOwn(NARROWED, c.name)) return { ...c, ...NARROWED[c.name] }
    const note = {
      collect: ' Only initially visible drops are candidates.',
      follow: ' Target must be visible when starting; follow may continue out of sight.',
      drop: ' Assisted throws require a visible recipient when starting.',
      goto: ' Coordinate navigation is allowed; use known waypoints.',
    }[c.name]
    return note ? { ...c, description: c.description + note } : c
  })
}

function restricted(error) {
  return { ok: false, errorCode: 'PERCEPTION_RESTRICTED', error, confirmed: false, changes: [] }
}

/** Execution-layer check for brain calls; returns a failure result or null. */
function checkCall(mode, name, args = []) {
  if (!isVision(mode)) return null
  if (hidden(mode, name) && !(name === 'findblock' && args[0]?.toLowerCase() === 'tags')) return restricted(`${name} world search is unavailable in perception mode ${mode}`)
  if (name === 'look' && (/^at$/i.test(args[0]) || (/^block$/i.test(args[0]) && !require('../commands/look_input').namedBlock(args))))
    return restricted('Use look angle or look block <blockName|#tag> [radius]; coordinate aiming is unavailable')
  if (name === 'dig' && args.length && args[0].toLowerCase() !== 'stop') return restricted('Use dig on the crosshair target or dig stop; coordinate digging is unavailable')
  if (['attack', 'interactentity'].includes(name) && /^(?:[+-]?\d+|@crosshair)$/i.test(args[0]))
    return restricted(`Use ${name} <entityName|${CROSSHAIR}>; entity IDs and @crosshair are unavailable`)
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
  if (crosshair.type === 'block') return { type: 'block', name: crosshair.name }
  if (crosshair.type === 'entity') return { type: 'entity', name: crosshair.name }
  return null
}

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
      delete out.target
      if (out.ok) out.output = 'Turned toward a visible matching block; inspect crosshair before interacting'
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
  if (['collect', 'dig', 'right'].includes(name) && out.target) {
    const { position, id, ...target } = out.target
    out.target = target
  }
  return out
}

module.exports = { CROSSHAIR, resolvePerception, isVision, catalogFor, checkCall, restrictedReply, sanitizeResult, f3Crosshair }
