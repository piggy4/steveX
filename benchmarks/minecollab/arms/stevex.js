// Arm B: steveX as implemented (Brain single-command loop + default command catalog), one process,
// one agent per MineCollab agent with the same names as arm A. The referee sets up and judges the task;
// this arm only starts agents, delivers the task text at go, reports task status, and stops.
//
// Task delivery mirrors mindcraft's referee start exactly:
//   1. agent 0 sends task.conversation to the others (mindcraft: !startConversation(other, conversation));
//      steveX has no private conversation channel, so it is said in public chat through the command API;
//   2. every agent gets agentGoal(task, i) verbatim, via the planner API in continuous mode.
// Task blocked_actions only ever name !getCraftingPlan, which has no steveX counterpart (see docs §9.6).
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { apiKey } = require('../harness/config')
const { agentGoal } = require('../harness/tasks')
const { killTree, sleep } = require('../harness/server')
const { startVisionStack } = require('./vision-stack')

const API_KEY_ENV = 'STEVEX_BENCH_API_KEY'
// 'text' is steveX as benchmarked so far; vision modes add first-person images and remove text perception
// channels (docs/视觉能力测试限制方案.md). The mode is frozen per experiment (manifest.perception).
const PERCEPTIONS = new Set(['text', 'vision-assisted'])
const TERMINAL = new Set(['completed', 'cancelled', 'failed', 'budget_exhausted', 'blocked', 'paused', 'waiting_user'])

/**
 * Task budgets: steveX's interactive defaults (32 calls, stop after 3 consecutive failures) assume a user
 * who resumes the task. Neither arm has a call budget here (§4), so both limits are set to steveX's maxima;
 * the wall clock is enforced by the referee, the steveX deadline only backs it up.
 */
function taskLimits(task, timeoutSec) {
  return { maxCalls: 1000, maxConsecutiveFailures: 20, maxDurationMs: Math.min(3600000, (timeoutSec + 120) * 1000) }
}

function agentConfig(config, name, perception = 'text', captureMode = 'on-demand') {
  return {
    name,
    minecraft: { host: config.server.host, port: config.server.port, username: name, auth: 'offline', version: config.server.version },
    llm: { provider: 'OpenCode Go', apiKeyEnv: API_KEY_ENV, model: config.llm.model, baseUrl: config.llm.chatCompletionsUrl,
      sessionHeader: config.llm.sessionHeader, headers: { 'User-Agent': config.llm.userAgent }, timeoutMs: config.stevex.llmTimeoutMs },
    // Assisted `drop ... to <player>` is on, following upstream's default (dc196036); stated explicitly so a
    // future upstream default flip cannot silently change the arm. Upstream validated it on 1.19.4 only; the
    // version gate was widened to 1.21.1 after scripts/drop-assist-live.js passed on MineCollab's server.jar.
    // Vision mode keeps assisted throws but checks recipient visibility before aiming.
    brain: { allowAssistedDrop: true, ...(perception === 'text' ? {} : { vision: true, perception, captureMode }) },
  }
}

async function http(base, route, body) {
  const response = await fetch(base + route, { method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  let data = null
  try { data = await response.json() } catch {}
  return { status: response.status, data }
}

/** Retry transient start-up states (web panel not listening yet, bot not spawned yet). */
async function until(label, fn, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs
  let last
  for (;;) {
    try {
      last = await fn()
      if (last.data?.ok) return last.data
      if (!['AGENT_OFFLINE'].includes(last.data?.errorCode) && last.status !== 404) break
    } catch (error) { last = { error: error.message } }
    if (Date.now() > deadline) break
    await sleep(500)
  }
  throw new Error(`${label} failed: ${JSON.stringify(last).slice(0, 300)}`)
}

async function launch(config, { task, names, outDir, timeoutSec, perception = 'text', captureMode = config.stevex.captureMode ?? 'on-demand' }) {
  if (!PERCEPTIONS.has(perception)) throw new Error(`Unsupported steveX perception mode: ${perception}`)
  const root = config.stevex.root
  const blueprintFile = task.type === 'construction' ? path.join(outDir, 'blueprint.json') : null
  if (blueprintFile) fs.writeFileSync(blueprintFile, JSON.stringify(task.blueprint))
  const vision = perception === 'text' ? null
    : await startVisionStack(config, { outDir, namespace: ('minecollab-' + path.basename(outDir)).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) })
  const configFile = path.join(outDir, 'stevex-config.json') // no secrets: the key is passed by environment
  let child, log, exited, running = true
  try {
    const steveConfig = {
      agents: names.map(name => agentConfig(config, name, perception, captureMode)),
      renderer: vision ? vision.renderer : { enabled: false }, worldMap: { enabled: false },
      web: { host: '127.0.0.1', port: config.stevex.webPort },
    }
    fs.writeFileSync(configFile, JSON.stringify(steveConfig, null, 2))
    log = fs.openSync(path.join(outDir, 'stevex.log'), 'w')
    child = spawn(process.execPath, [path.join(__dirname, 'stevex-entry.js')], {
      cwd: outDir, stdio: ['ignore', log, log, 'ipc'],
      env: { ...process.env, [API_KEY_ENV]: apiKey(config), STEVEX_CONFIG: configFile, STEVEX_ROOT: root,
        STEVEX_BENCH_OUT: outDir, STEVEX_BENCH_LLM_URL: config.llm.chatCompletionsUrl,
        STEVEX_BENCH_SESSION_HEADER: config.llm.sessionHeader, ...(blueprintFile ? { STEVEX_BENCH_BLUEPRINT: blueprintFile } : {}) },
    })
    exited = new Promise(resolve => child.once('close', resolve))
    exited.then(() => { running = false })
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.on('error', reject)
    })
  } catch (error) { await vision?.stop(); throw error }
  finally { if (log !== undefined) fs.closeSync(log) }
  const status = new Map() // agent -> latest task status
  child.on('message', m => { if (m?.type === 'task') status.set(m.name, m) })

  const base = `http://127.0.0.1:${config.stevex.webPort}`
  const limits = taskLimits(task, timeoutSec)
  const delivered = []

  return {
    pid: child.pid, exited, usageLog: path.join(outDir, 'llm-usage.jsonl'),
    alive: () => running,
    /** Non-null once every agent's planner task has stopped on its own (nothing left to wait for). */
    stopped: () => {
      if (status.size < names.length) return null
      const ended = names.map(n => status.get(n)).filter(s => TERMINAL.has(s.status))
      return ended.length === names.length ? ended.map(s => `${s.name}:${s.status}/${s.reason}`).join(', ') : null
    },
    go: async () => {
      if (task.conversation && names.length > 1) {
        await until('conversation', () => http(base, `/api/agents/${names[0]}/command`, { command: `say ${task.conversation}` }))
        delivered.push({ agent: names[0], kind: 'conversation', text: task.conversation })
      }
      await Promise.all(names.map(async (name, i) => {
        const goal = agentGoal(task, i, names)
        if (!goal) return
        await until(`goal ${name}`, () => http(base, `/api/agents/${name}/planner/message`, { message: goal, mode: 'continuous', limits }))
        delivered.push({ agent: name, kind: 'goal', text: goal })
      }))
    },
    stop: async () => {
      if (running) {
        try { child.send({ type: 'shutdown' }) } catch {}
        const graceful = await Promise.race([exited.then(() => true), sleep(20000).then(() => false)])
        if (!graceful) killTree(child.pid)
        await exited
      }
      await vision?.stop()
      let final = null
      try { final = JSON.parse(fs.readFileSync(path.join(outDir, 'stevex-status.json'), 'utf8')) } catch {}
      return {
        delivered, limits, perception,
        agents: final?.map(a => ({ name: a.name, online: a.online, brainRunning: a.brain?.running ?? null,
          lastError: a.brain?.lastError ?? null, task: a.brain?.task ? { status: a.brain.task.status, reason: a.brain.task.reason,
            calls: a.brain.task.calls, steps: a.brain.task.steps, metrics: a.brain.task.metrics } : null })) ?? null,
      }
    },
  }
}

module.exports = { name: 'stevex', launch, taskLimits }
