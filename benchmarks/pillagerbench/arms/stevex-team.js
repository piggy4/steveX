// Arm B for PillagerBench: one steveX process per match (5 episodes), controlled by PillagerBench's
// agents/stevex_team.py over a line protocol (one JSON request per stdin line, one JSON reply per stdout line).
//
// steveX runs exactly as in MineCollab's arm B (arms/stevex-entry.js: AgentManager + web panel + observers that
// log LLM usage and Brain events; steveX source unchanged; same model, provider and headers from the MineCollab
// config). The Minecraft server restarts every episode, so bots are reconnected per episode; steveX keeps
// whatever it naturally keeps in the process (docs/benchmark/PillagerBench接入方案.md §3.5, §9-Q4).
//
// Requests ({id, op, ...}):
//   start   {mcHost, mcPort, version, names, webPort, outDir}  spawn steveX, wait until every bot is online
//   connect {names}                                           reconnect bots after a server restart
//   goals   {goals: {name: text}, timeoutSec}                 planner/message, continuous, benchmark limits
//   cancel  {names}                                           planner/control cancel (end of the episode)
//   status  {}                                                latest task status per agent (from IPC)
//   disconnect {names}                                        before the server stops
//   shutdown {}                                               graceful steveX shutdown, then exit
// Reply: {id, ok, ...} or {id, ok: false, error}. Diagnostics go to stderr, never stdout.
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { spawn } = require('node:child_process')
const { loadConfig, apiKey } = require('../../minecollab/harness/config')
const { killTree, sleep } = require('../../minecollab/harness/server')
const { taskLimits } = require('../../minecollab/arms/stevex')

const ENTRY = path.resolve(__dirname, '..', '..', 'minecollab', 'arms', 'stevex-entry.js')
const API_KEY_ENV = 'STEVEX_BENCH_API_KEY'
const log = (...args) => console.error('[stevex-team]', ...args)

const config = loadConfig()
let child = null
let base = null
let exited = null
const status = new Map() // agent -> latest task status message

async function http(route, body) {
  const response = await fetch(base + route, { method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  let data = null
  try { data = await response.json() } catch {}
  return { status: response.status, data }
}

/** Poll until `check` returns truthy or the deadline passes. */
async function waitFor(label, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last = null
  for (;;) {
    if (child && child.exitCode !== null) throw new Error(`steveX exited (${child.exitCode}) while waiting for ${label}`)
    try { last = await check(); if (last && last.done) return last } catch (error) { last = { error: error.message } }
    if (Date.now() > deadline) throw new Error(`${label} timed out: ${JSON.stringify(last).slice(0, 300)}`)
    await sleep(500)
  }
}

/** A bot counts as online when a side-effect-free query command succeeds. */
const online = name => waitFor(`${name} online`, async () => {
  const r = await http(`/api/agents/${name}/command`, { command: 'pos' })
  return r.data?.ok ? { done: true, pos: r.data.output } : r
}, 90000)

function agentConfig(name, mcHost, mcPort, version) {
  return {
    name,
    minecraft: { host: mcHost, port: mcPort, username: name, auth: 'offline', version },
    llm: { provider: 'OpenCode Go', apiKeyEnv: API_KEY_ENV, model: config.llm.model, baseUrl: config.llm.chatCompletionsUrl,
      sessionHeader: config.llm.sessionHeader, headers: { 'User-Agent': config.llm.userAgent }, timeoutMs: config.stevex.llmTimeoutMs },
    // Assisted `drop ... to <player>` is on, following upstream's default (dc196036); stated explicitly so a
    // future upstream default flip cannot silently change the arm.
    brain: { allowAssistedDrop: true },
  }
}

const ops = {
  async start({ mcHost = '127.0.0.1', mcPort, version = '1.19.4', names, webPort = 3120, outDir }) {
    if (child) throw new Error('already started')
    fs.mkdirSync(outDir, { recursive: true })
    const configFile = path.join(outDir, 'stevex-config.json') // no secrets: the key is passed by environment
    fs.writeFileSync(configFile, JSON.stringify({
      agents: names.map(name => agentConfig(name, mcHost, mcPort, version)),
      renderer: { enabled: false }, worldMap: { enabled: false }, web: { host: '127.0.0.1', port: webPort },
    }, null, 2))
    const logFd = fs.openSync(path.join(outDir, 'stevex.log'), 'a')
    child = spawn(process.execPath, [ENTRY], {
      cwd: outDir, stdio: ['ignore', logFd, logFd, 'ipc'],
      env: { ...process.env, [API_KEY_ENV]: apiKey(config), STEVEX_CONFIG: configFile, STEVEX_ROOT: config.stevex.root,
        STEVEX_BENCH_OUT: outDir, STEVEX_BENCH_LLM_URL: config.llm.chatCompletionsUrl, STEVEX_BENCH_SESSION_HEADER: config.llm.sessionHeader },
    })
    exited = new Promise(resolve => child.on('exit', code => resolve(code)))
    child.on('message', m => { if (m?.type === 'task') status.set(m.name, { ...m, at: Date.now() }) })
    base = `http://127.0.0.1:${webPort}`
    const positions = {}
    for (const name of names) positions[name] = (await online(name)).pos
    return { pid: child.pid, positions }
  },

  async connect({ names }) {
    const positions = {}
    for (const name of names) {
      const r = await http(`/api/agents/${name}/connect`, {})
      if (!r.data?.ok) throw new Error(`connect ${name}: ${JSON.stringify(r.data)}`)
    }
    for (const name of names) positions[name] = (await online(name)).pos
    return { positions }
  },

  async goals({ goals, timeoutSec = 120 }) {
    const limits = taskLimits(null, timeoutSec)
    const delivered = []
    await Promise.all(Object.entries(goals).map(async ([name, goal]) => {
      const message = process.env.STEVEX_PILLAGER_DELIVERY_STRATEGY === '1' ? require('./delivery-strategy').withDeliveryStrategy(goal) : goal
      const r = await waitFor(`goal ${name}`, async () => {
        const res = await http(`/api/agents/${name}/planner/message`, { message, mode: 'continuous', limits })
        return res.data?.ok ? { done: true, task: res.data.task } : res
      }, 20000)
      delivered.push({ agent: name, at: Date.now(), taskId: r.task?.id ?? null, chars: message.length })
    }))
    return { delivered, limits }
  },

  async cancel({ names }) {
    const results = {}
    for (const name of names) {
      const r = await http(`/api/agents/${name}/planner/control`, { operation: 'cancel' })
      // already ended or never started: nothing to cancel, record why
      results[name] = r.data?.ok ? 'cancelled' : (r.data?.errorCode || `http_${r.status}`)
    }
    return { results, tasks: Object.fromEntries(names.map(n => [n, status.get(n) || null])) }
  },

  async status() {
    return { tasks: Object.fromEntries(status) }
  },

  async disconnect({ names }) {
    for (const name of names) await http(`/api/agents/${name}/disconnect`, {})
    return {}
  },

  async shutdown() {
    if (child && child.exitCode === null) {
      try { child.send({ type: 'shutdown' }) } catch {}
      const graceful = await Promise.race([exited.then(() => true), sleep(20000).then(() => false)])
      if (!graceful) killTree(child.pid)
      await exited
    }
    return { exitCode: child ? child.exitCode : null }
  },
}

const reply = message => process.stdout.write(JSON.stringify(message) + '\n')
const rl = readline.createInterface({ input: process.stdin })
let queue = Promise.resolve() // requests run one at a time, in order
rl.on('line', line => {
  queue = queue.then(async () => {
    let request
    try { request = JSON.parse(line) } catch { return reply({ id: null, ok: false, error: 'invalid JSON' }) }
    const handler = ops[request.op]
    if (!handler) return reply({ id: request.id, ok: false, error: `unknown op ${request.op}` })
    try { reply({ id: request.id, ok: true, ...(await handler(request)) }) }
    catch (error) { log(request.op, 'failed:', error.message); reply({ id: request.id, ok: false, error: error.message }) }
    if (request.op === 'shutdown') process.exit(0)
  })
})
// Parent gone (stdin closed): never leave steveX running.
rl.on('close', () => { queue.then(() => ops.shutdown()).finally(() => process.exit(0)) })
