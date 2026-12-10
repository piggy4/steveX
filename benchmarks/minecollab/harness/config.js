// Benchmark configuration: config.json (committed) deep-merged with config.local.json (per machine,
// gitignored); relative paths resolve against benchmarks/minecollab. The API key is read from its source
// file (or MINECOLLAB_API_KEY) only when needed and is never written anywhere.
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const LOCAL = path.join(ROOT, 'config.local.json')

function merge(base, over) {
  const out = { ...base }
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v
  }
  return out
}

/** Configuration without secrets that live outside config files (RCON is read only if the secret exists). */
function loadConfig(file = path.join(ROOT, 'config.json')) {
  let config = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (fs.existsSync(LOCAL)) config = merge(config, JSON.parse(fs.readFileSync(LOCAL, 'utf8')))
  const abs = p => path.resolve(ROOT, p)
  config.root = ROOT
  config.server.dir = abs(config.server.dir)
  config.server.pristineWorlds = abs(config.server.pristineWorlds)
  config.server.serverDataZip = abs(config.server.serverDataZip)
  config.server.rconSecretFile = abs(config.server.rconSecret)
  config.server.rcon = fs.existsSync(config.server.rconSecretFile) ? JSON.parse(fs.readFileSync(config.server.rconSecretFile, 'utf8')) : null
  config.mindcraft.root = abs(config.mindcraft.root)
  config.mindcraft.patches = abs(config.mindcraft.patches)
  config.stevex.root = abs(config.stevex.root)
  config.tasks.root = abs(config.tasks.root)
  if (config.vision?.viaProxyJar) config.vision.viaProxyJar = abs(config.vision.viaProxyJar)
  return config
}

/** The provider key: MINECOLLAB_API_KEY, else the configured JSON file/path. Never log the return value. */
function apiKey(config) {
  if (process.env.MINECOLLAB_API_KEY) return process.env.MINECOLLAB_API_KEY
  const { file, path: keyPath } = config.llm.apiKeyFrom
  let value
  try { value = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), 'utf8')) } catch { value = null }
  for (const key of keyPath) value = value?.[key]
  if (typeof value !== 'string' || !value) throw new Error(`No API key: set MINECOLLAB_API_KEY or fill ${file} ${JSON.stringify(keyPath)}`)
  return value
}

/** Replace one top-level section of config.local.json (per machine, gitignored), keeping the others. */
function saveLocalSection(key, value) {
  let local = {}
  try { local = JSON.parse(fs.readFileSync(LOCAL, 'utf8')) } catch {}
  local[key] = value
  fs.writeFileSync(LOCAL, JSON.stringify(local, null, 2) + '\n')
}

module.exports = { ROOT, LOCAL, loadConfig, apiKey, saveLocalSection }
