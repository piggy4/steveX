const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const valid = t => typeof t === 'string' && (t === '~' || number.test(t.startsWith('~') ? t.slice(1) : t)) && Number.isFinite(Number(t.startsWith('~') ? t.slice(1) || 0 : t))
const namedBlock = args => args.length <= 3 && /^#?(?:[a-z0-9_.-]+:)?[a-z_][a-z0-9_./-]*$/i.test(args[1] ?? '')
const lookUsage = 'look angle <yaw> <pitch> | look block <blockName|#tag> [radius] | look block <x> <y> <z>'
const angleGuide = 'Minecraft degrees: yaw 0 south (+Z), 90 west (-X), -90 east (+X), +/-180 north (-Z); pitch 0 level, -90 up, 90 down. Prefix a value with ~ for a relative turn; bare ~ leaves that axis unchanged. Query current angles with pos.'
function validateLook(args) {
  if (!Array.isArray(args) || !['angle','block'].includes(args[0])) return 'Expected ' + lookUsage
  if (args[0] === 'block' && namedBlock(args))
    return args[2] === undefined || (/^\d+$/.test(args[2]) && Number(args[2]) >= 1 && Number(args[2]) <= 16) ? null : 'Aim radius must be an integer in 1..16 blocks'
  if (args.length !== (args[0] === 'angle' ? 3 : 4)) return 'Expected ' + lookUsage
  if (!args.slice(1).every(valid)) return 'Use finite decimal numbers or ~ offsets; ^ is unsupported'
  if (args[0].toLowerCase() === 'angle' && !args[2].startsWith('~') && Math.abs(Number(args[2])) > 90) return 'Absolute pitch must be -90..90 degrees'
  if (args.slice(1).some(t => Math.abs(Number(t.replace('~','') || 0)) > Number.MAX_SAFE_INTEGER)) return 'Value exceeds safe numeric range'
  if (args[0].toLowerCase()==='block' && !args.slice(1).every(t=>Number.isSafeInteger(Number(t.replace('~','')||0)))) return 'Block coordinates and offsets must be safe integers'
  return null
}
const resolve = (t, base) => t.startsWith('~') ? base + Number(t.slice(1) || 0) : Number(t)
const wrap = d => ((d + 180) % 360 + 360) % 360 - 180
const minecraftAngles = entity => ({
  yaw: wrap(180 - entity?.yaw * 180 / Math.PI),
  pitch: -entity?.pitch * 180 / Math.PI
})
module.exports = { validateLook, namedBlock, lookUsage, angleGuide, minecraftAngles, resolve, wrap }
