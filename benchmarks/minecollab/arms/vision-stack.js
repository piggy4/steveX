// Vision stack for arm B in vision perception modes (docs/视觉能力测试限制方案.md §11–12).
// The Fabric renderer is a 1.21.11 client; it reaches the trial's 1.21.1 server through ViaProxy, joins as
// SteveXRenderer, is made operator + spectator over RCON, and serves first-person captures to steveX.
//
// Several renderers can run at once, one per server slot. Gradle only builds: `rendererLaunchSpec` compiles the
// mod and writes the exact java command of runRenderer. Each slot then starts its own client with java directly,
// with its own game directory (runs/benchmark/renderer-slots/<slot>), WebSocket port and ViaProxy port.
// Locks: a short machine-wide one around the Gradle build, and one per slot for the client.
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { connectRcon } = require('../harness/rcon')
const { killTree, sleep } = require('../harness/server')

const RENDERER = 'SteveXRenderer'
const modRoot = config => path.join(config.stevex.root, 'vendor/stevex-template-1.21.11')
const slotDir = (config, slot) => path.join(config.stevex.root, 'runs/benchmark/renderer-slots', String(slot))

function alive(pid) { try { process.kill(pid, 0); return true } catch { return false } }

/** Exclusive lock file owned by this process; a lock left by a dead process is taken over. */
function tryLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    const fd = fs.openSync(file, 'wx'); fs.writeSync(fd, String(process.pid)); fs.closeSync(fd)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const owner = Number(fs.readFileSync(file, 'utf8'))
    if (owner && owner !== process.pid && alive(owner)) return null
    fs.writeFileSync(file, String(process.pid))
  }
  return () => { try { if (fs.readFileSync(file, 'utf8') === String(process.pid)) fs.unlinkSync(file) } catch {} }
}

async function waitLock(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const release = tryLock(file)
    if (release) return release
    if (Date.now() > deadline) throw new Error(`Timed out waiting for lock ${file}`)
    await sleep(1000)
  }
}

let built = null // one build per harness process; later trials reuse the spec
/** Compile the renderer mod once and return its launch spec ({ java, jvmArgs, mainClass, args }). */
function rendererSpec(config, logFile) {
  built ??= (async () => {
    const root = modRoot(config)
    const release = await waitLock(path.join(root, 'build/.minecollab-build.lock'), 600000)
    try {
      const javaHome = config.vision.rendererJavaHome
      const java = javaHome ? path.join(javaHome, 'bin/java.exe') : 'java'
      // gradlew.bat breaks on paths containing "(", so the wrapper main class is started directly.
      const result = spawnSync(java, ['-classpath', path.join(root, 'gradle/wrapper/gradle-wrapper.jar'),
        'org.gradle.wrapper.GradleWrapperMain', 'rendererLaunchSpec', '--console=plain', '-q'],
      { cwd: root, env: { ...process.env, ...(javaHome ? { JAVA_HOME: javaHome } : {}) }, encoding: 'utf8', timeout: 600000, windowsHide: true })
      fs.writeFileSync(logFile, (result.stdout || '') + (result.stderr || ''))
      if (result.status !== 0) throw new Error(`Renderer build failed (code ${result.status}); see ${logFile}`)
      return JSON.parse(fs.readFileSync(path.join(root, 'build/renderer-launch.json'), 'utf8'))
    } finally { release() }
  })()
  built.catch(() => { built = null })
  return built
}

/** The runRenderer command with this slot's server, port and flags. */
function rendererCommand(spec, { server, renderPort }) {
  const own = ['-Dstevex.ws.port=', '-Dstevex.render.hidden=', '-Dstevex.render.onDemand=']
  const jvmArgs = spec.jvmArgs.filter(a => !own.some(p => a.startsWith(p)))
  // -Dminecollab.bench=true lets the console recognise a leftover client as ours.
  jvmArgs.push(`-Dstevex.ws.port=${renderPort}`, '-Dstevex.render.hidden=true', '-Dstevex.render.onDemand=true', '-Dminecollab.bench=true')
  const args = [...spec.args]
  const at = args.indexOf('--quickPlayMultiplayer')
  if (at < 0) throw new Error('Renderer launch spec has no --quickPlayMultiplayer')
  args[at + 1] = server
  return { java: spec.java, args: [...jvmArgs, spec.mainClass, ...args] }
}

/** Per-slot game directory seeded from the shared run-renderer settings (options, mod config). */
function prepareGameDir(config, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const options = path.join(dir, 'options.txt')
  if (!fs.existsSync(options)) fs.copyFileSync(path.join(config.stevex.root, 'configs/render-options.txt'), options)
  const sharedConfig = path.join(modRoot(config), 'run-renderer/config')
  if (!fs.existsSync(path.join(dir, 'config')) && fs.existsSync(sharedConfig)) fs.cpSync(sharedConfig, path.join(dir, 'config'), { recursive: true })
}

function startLogged(command, args, { cwd, env, logFile }) {
  const out = fs.openSync(logFile, 'w')
  let child
  try { child = spawn(command, args, { cwd, env, stdio: ['ignore', out, out], windowsHide: true }) }
  finally { fs.closeSync(out) }
  const state = { child, exited: null }
  child.on('exit', code => { state.exited = code ?? -1 })
  child.on('error', () => { state.exited = -1 })
  return state
}

async function waitFor(label, check, { timeoutMs, processes = [] }) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    for (const p of processes) if (p.state.exited !== null) throw new Error(`${p.name} exited (code ${p.state.exited}) before ${label}; see ${p.log}`)
    if (await check()) return
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`)
    await sleep(1000)
  }
}

const tail = file => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }

/** Start ViaProxy + renderer for the slot's running server. Returns { renderer (steveX config), stop() }. */
async function startVisionStack(config, { outDir, namespace }) {
  if (!config.vision) throw new Error('config.vision is missing')
  // slotConfig() fills both ports per slot; tools that run on the base config get slot 0's.
  const slot = config.slot ?? 0
  const vision = { ...config.vision, proxyPort: config.vision.proxyPort ?? config.server.port + (config.vision.proxyPortOffset ?? 100),
    renderPort: config.vision.renderPort }
  if (!fs.existsSync(vision.viaProxyJar)) throw new Error(`ViaProxy not found: ${vision.viaProxyJar} (see docs/视觉能力测试限制方案.md)`)
  const gameDir = slotDir(config, slot)
  const release = tryLock(path.join(gameDir, '.minecollab-renderer.lock'))
  if (!release) throw new Error(`Renderer slot ${slot} is in use by another benchmark process`)
  const started = []
  const stop = async () => {
    for (const p of started.reverse()) if (p.state.exited === null) killTree(p.state.child.pid)
    release()
  }
  try {
    const spec = await rendererSpec(config, path.join(outDir, 'renderer-build.log'))
    prepareGameDir(config, gameDir)

    const proxyLog = path.join(outDir, 'viaproxy.log'), proxyDir = path.join(outDir, 'viaproxy')
    fs.mkdirSync(proxyDir, { recursive: true })
    const proxy = { name: 'ViaProxy', log: proxyLog, state: startLogged('java', ['-Dminecollab.bench=true', '-Xmx512M', '-jar', vision.viaProxyJar, 'cli',
      '--bind-address', `127.0.0.1:${vision.proxyPort}`, '--target-address', `127.0.0.1:${config.server.port}`,
      '--target-version', config.server.version, '--auth-method', 'NONE'], { cwd: proxyDir, env: process.env, logFile: proxyLog }) }
    started.push(proxy)
    await waitFor('ViaProxy', () => /Binding proxy server/.test(tail(proxyLog)), { timeoutMs: 60000, processes: [proxy] })

    const rendererLog = path.join(outDir, 'renderer.log')
    const command = rendererCommand(spec, { server: `127.0.0.1:${vision.proxyPort}`, renderPort: vision.renderPort })
    const renderer = { name: 'renderer', log: rendererLog, state: startLogged(command.java, command.args, { cwd: gameDir, env: process.env, logFile: rendererLog }) }
    started.push(renderer)

    const rcon = await connectRcon(config.server.rcon)
    try {
      await waitFor(`${RENDERER} to join`, async () => {
        const list = await rcon.command('list')
        return list.split(':').slice(1).join(':').split(',').map(s => s.trim()).includes(RENDERER)
      }, { timeoutMs: vision.joinTimeoutMs || 600000, processes: [proxy, renderer] })
      for (const cmd of [`op ${RENDERER}`, `gamemode spectator ${RENDERER}`]) {
        const reply = await rcon.command(cmd)
        if (/Unknown|Incorrect|No player/i.test(reply)) throw new Error(`${cmd} failed: ${reply}`)
      }
    } finally { rcon.close() }
    return {
      renderer: { enabled: true, protocolProxy: true, url: `ws://127.0.0.1:${vision.renderPort}`, memoryNamespace: namespace,
        outputDir: path.join(outDir, 'observations'), captureTimeoutMs: 60000 },
      stop,
    }
  } catch (error) {
    await stop()
    throw error
  }
}

module.exports = { startVisionStack, rendererCommand, RENDERER, slotDir }
