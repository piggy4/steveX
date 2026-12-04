// Benchmark server lifecycle: restore a pristine world, start the 1.21.1 server, wait for RCON, stop it.
// Every trial starts from an untouched copy of its world so trials cannot leak state into each other.
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { connectRcon } = require('./rcon')

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function setLevelName(config, world) {
  const file = path.join(config.server.dir, 'server.properties')
  const text = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, text.replace(/^level-name=.*$/m, `level-name=${world}`))
}

/** Replace server/<world> with the pristine copy and point server.properties at it. */
function restoreWorld(config, world) {
  const source = path.join(config.server.pristineWorlds, world)
  if (!fs.existsSync(source)) throw new Error(`No pristine world ${source}`)
  const target = path.join(config.server.dir, world)
  fs.rmSync(target, { recursive: true, force: true })
  fs.cpSync(source, target, { recursive: true })
  setLevelName(config, world)
}

async function rconReachable(config) {
  try { const rcon = await connectRcon({ ...config.server.rcon, timeoutMs: 3000 }); rcon.close(); return true }
  catch { return false }
}

/**
 * Start the server and resolve once RCON answers. Refuses to start if one is already running,
 * because a second server would fail to bind and the test would silently use the stale one.
 */
async function startServer(config, { logFile, readyTimeoutMs = 180000, signal } = {}) {
  if (await rconReachable(config)) throw new Error('A benchmark server is already running; stop it first')
  const out = logFile ? fs.openSync(logFile, 'w') : 'ignore'
  const child = spawn('java', [...config.server.javaArgs, '-jar', 'server.jar', 'nogui'],
    { cwd: config.server.dir, stdio: ['ignore', out, out] })
  let exited = null
  child.on('exit', code => { exited = code })
  const deadline = Date.now() + readyTimeoutMs
  while (Date.now() < deadline) {
    if (exited !== null) throw new Error(`Server exited during startup (code ${exited})`)
    if (signal?.aborted) { killTree(child.pid); throw new Error('aborted') }
    if (await rconReachable(config)) return { child, stop: () => stopServer(config, child) }
    await sleep(1000)
  }
  killTree(child.pid)
  throw new Error('Server did not become ready in time')
}

function killTree(pid) {
  try { execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
}

async function stopServer(config, child, timeoutMs = 60000) {
  const done = new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve))
  try { const rcon = await connectRcon(config.server.rcon); await rcon.command('stop').catch(() => {}); rcon.close() } catch {}
  const timedOut = await Promise.race([done.then(() => false), sleep(timeoutMs).then(() => true)])
  if (timedOut) { killTree(child.pid); await done }
}

module.exports = { restoreWorld, startServer, stopServer, killTree, sleep }
