// Server slots: one Minecraft server + everything a trial binds (ports, server dir, mindcraft working copy).
// Slot 0 is the configured single-server setup unchanged. Slot k ≥ 1 gets
//   server dir   server-slots/<k>/   (copy of server/ without worlds; worlds are restored per trial anyway)
//   ports        server.port + k, rcon.port + k, mindserver + k, stevex web + 10·k (unless overridden)
//   mindcraft    mindcraft-slots/<k>/ (code copy, node_modules linked): mindcraft writes bots/<name>/ next to
//                its own code, so two mindcraft runs from one folder would overwrite each other's bot files.
// Lanes: lane L (1-based) owns slots 2(L-1) and 2(L-1)+1; a serial lane uses only the first. Fixed numbering
// keeps a lane's ports and folders stable whatever the other lanes do.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const MINDCRAFT_SKIP = new Set(['node_modules', '.git', 'bots'])
const GB = 1024 ** 3

function slotPorts(config, k) {
  const over = config.console?.slotPorts?.[k] || {}
  return {
    server: over.server ?? config.server.port + k,
    rcon: over.rcon ?? config.server.rcon.port + k,
    mindserver: over.mindserver ?? config.mindcraft.mindserverPort + k,
    stevexWeb: over.stevexWeb ?? config.stevex.webPort + 10 * k,
    // Vision trials only: ViaProxy in front of the slot's server, and the renderer's WebSocket.
    ...(config.vision ? { viaProxy: over.viaProxy ?? config.server.port + (config.vision.proxyPortOffset ?? 100) + k,
      renderer: over.renderer ?? config.vision.renderPort + k } : {}),
  }
}

function slotPaths(config, k) {
  if (k === 0) return { serverDir: config.server.dir, mindcraftRoot: config.mindcraft.root }
  return { serverDir: path.join(config.root, 'server-slots', String(k)), mindcraftRoot: path.join(config.root, 'mindcraft-slots', String(k)) }
}

/** Config seen by one trial running on slot k, with that lane's server memory. */
function slotConfig(config, k, { xmxGB } = {}) {
  const ports = slotPorts(config, k)
  const { serverDir, mindcraftRoot } = slotPaths(config, k)
  let javaArgs = config.server.javaArgs.filter(a => !a.startsWith('-Dminecollab.slot='))
  if (xmxGB) javaArgs = javaArgs.map(a => a.startsWith('-Xmx') ? `-Xmx${xmxGB}G` : a)
  javaArgs.push(`-Dminecollab.slot=${k}`)
  return {
    ...config, slot: k,
    server: { ...config.server, dir: serverDir, port: ports.server, javaArgs, rcon: { ...config.server.rcon, port: ports.rcon } },
    mindcraft: { ...config.mindcraft, root: mindcraftRoot, mindserverPort: ports.mindserver },
    stevex: { ...config.stevex, webPort: ports.stevexWeb },
    ...(config.vision ? { vision: { ...config.vision, proxyPort: ports.viaProxy, renderPort: ports.renderer } } : {}),
  }
}

function laneSlots(laneId, mode) {
  const first = 2 * (laneId - 1)
  return mode === 'parallel' ? [first, first + 1] : [first]
}

function setProperties(file, values) {
  let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`^${key.replace('.', '\\.')}=.*$`, 'm')
    text = re.test(text) ? text.replace(re, `${key}=${value}`) : text.trimEnd() + `\n${key}=${value}\n`
  }
  fs.writeFileSync(file, text)
}

const isWorld = dir => fs.existsSync(path.join(dir, 'level.dat'))

function prepareServer(config, slot) {
  const base = config.server.dir, dir = slot.server.dir
  if (!fs.existsSync(path.join(dir, 'server.jar'))) {
    fs.mkdirSync(dir, { recursive: true })
    for (const e of fs.readdirSync(base, { withFileTypes: true })) {
      const p = path.join(base, e.name)
      if (e.name === 'logs' || (e.isDirectory() && isWorld(p))) continue
      fs.cpSync(p, path.join(dir, e.name), { recursive: true })
    }
  }
  setProperties(path.join(dir, 'server.properties'), {
    'enable-rcon': 'true', 'rcon.port': slot.server.rcon.port, 'rcon.password': slot.server.rcon.password,
    'server-ip': '127.0.0.1', 'server-port': slot.server.port, 'spawn-protection': 0,
  })
}

/** Hash of the files that make up mindcraft's behaviour (same set as the experiment's code freeze). */
function mindcraftHash(root) {
  return require('./store').hashPaths(root, ['src', 'main.js', 'settings.js', 'package.json', 'profiles'])
}

function prepareMindcraft(config, slot) {
  const src = config.mindcraft.root, dst = slot.mindcraft.root
  fs.mkdirSync(dst, { recursive: true })
  if (!fs.existsSync(path.join(dst, 'main.js')) || mindcraftHash(src) !== mindcraftHash(dst)) {
    // Replace only real files/dirs; node_modules is a link to the original and is never recursed into.
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      if (MINDCRAFT_SKIP.has(e.name)) continue
      fs.rmSync(path.join(dst, e.name), { recursive: true, force: true })
      fs.cpSync(path.join(src, e.name), path.join(dst, e.name), { recursive: true })
    }
    if (mindcraftHash(src) !== mindcraftHash(dst)) throw new Error(`mindcraft copy for slot ${slot.slot} differs from ${src}`)
  }
  // bots/: the code templates only (execTemplate.js, lintTemplate.js…), never other bots' state.
  fs.mkdirSync(path.join(dst, 'bots'), { recursive: true })
  for (const e of fs.readdirSync(path.join(src, 'bots'), { withFileTypes: true })) {
    if (e.isFile()) fs.copyFileSync(path.join(src, 'bots', e.name), path.join(dst, 'bots', e.name))
  }
  const link = path.join(dst, 'node_modules')
  if (!fs.existsSync(link)) fs.symlinkSync(path.join(src, 'node_modules'), link, 'junction')
}

/** Make slot k ready to host a trial (idempotent; slot 0 needs nothing beyond the normal setup). */
function prepareSlot(config, k, opts) {
  const slot = slotConfig(config, k, opts)
  if (k > 0) { prepareServer(config, slot); prepareMindcraft(config, slot) }
  return slot
}

function listeningPorts() {
  const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' })
  const ports = new Set()
  for (const m of out.matchAll(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING/gm)) ports.add(Number(m[1]))
  return ports
}

/** Ports of the given slots that something is already listening on: [{ slot, name, port }]. */
function busyPorts(config, slots) {
  const listening = listeningPorts()
  const busy = []
  for (const k of slots) for (const [name, port] of Object.entries(slotPorts(config, k))) if (listening.has(port)) busy.push({ slot: k, name, port })
  return busy
}

/**
 * Rough resident memory of one lane, in GB: each server ≈ its -Xmx (measured), plus the agent processes.
 * Vision experiments run only arm B, so one server at a time, plus its 1.21.11 renderer client and ViaProxy.
 */
function laneMemoryGB(lane, perception = 'text') {
  const xmx = Number(lane.xmxGB) || 3
  const mindcraft = 1.5, stevex = 0.5 // up to 5 mindcraft agent processes; one steveX process
  if (perception !== 'text') return xmx + stevex + 1.5 + 0.3 // renderer client, ViaProxy
  return lane.mode === 'parallel' ? 2 * xmx + mindcraft + stevex : xmx + mindcraft
}

function memoryInfo() { return { totalGB: os.totalmem() / GB, freeGB: os.freemem() / GB } }

module.exports = { slotPorts, slotPaths, slotConfig, laneSlots, prepareSlot, busyPorts, laneMemoryGB, memoryInfo, setProperties, mindcraftHash }
