// Arm B child process: runs steveX the way src/main.js does (AgentManager + web panel), with
// benchmark-only additions that do not change agent behaviour:
//  - observers: raw LLM usage (fetch wrapper on the chat-completions URL only) and the event bus
//    (planner outputs, executed steps, task status) written as JSONL into the trial directory;
//  - construction only: the task-provided blueprint queries (see blueprint-tools.js);
//  - IPC: 'shutdown' runs main.js's graceful shutdown; task status changes are reported to the parent.
// steveX source is not modified. Started by arms/stevex.js with cwd = trial dir and STEVEX_CONFIG set.
const fs = require('node:fs')
const path = require('node:path')

const ROOT = process.env.STEVEX_ROOT
const OUT = process.env.STEVEX_BENCH_OUT
const LLM_URL = process.env.STEVEX_BENCH_LLM_URL
const SESSION_HEADER = (process.env.STEVEX_BENCH_SESSION_HEADER || '').toLowerCase()
const src = rel => path.join(ROOT, 'src', rel)

const append = (file, record) => {
  try { fs.appendFileSync(path.join(OUT, file), JSON.stringify({ at: new Date().toISOString(), ...record }) + '\n') } catch {}
}
const send = message => { try { process.send?.(message) } catch {} }

// ── Usage observer: same record shape as the patched mindcraft gpt.js (harness/usage.js reads both).
const taskAgent = new Map() // provider session id (= steveX task id) -> agent name
const realFetch = globalThis.fetch
globalThis.fetch = async function (url, init) {
  if (String(url) !== LLM_URL) return realFetch(url, init)
  const started = Date.now()
  let session = null
  {
    const headers = new Headers(init?.headers)
    session = SESSION_HEADER ? headers.get(SESSION_HEADER) : null
    const model = JSON.parse(init?.body || '{}').model || null
    const base = () => ({ kind: 'chat', model, label: taskAgent.get(session) || null, session })
    let response
    try { response = await realFetch(url, init) } catch (error) {
      append('llm-usage.jsonl', { ...base(), ok: false, ms: Date.now() - started, status: null, error: String(error.message).slice(0, 300) })
      throw error
    }
    response.clone().text().then(text => {
      let data = null
      try { data = JSON.parse(text) } catch {}
      append('llm-usage.jsonl', response.ok && data
        ? { ...base(), ok: true, ms: Date.now() - started, usage: data.usage ?? null, finish: data.choices?.[0]?.finish_reason ?? null }
        : { ...base(), ok: false, ms: Date.now() - started, status: response.status, error: text.slice(0, 300) })
    }).catch(error => append('llm-usage.jsonl', { ...base(), ok: false, ms: Date.now() - started, status: response.status, error: String(error.message).slice(0, 300) }))
    return response
  }
}

// ── Construction: task-provided blueprint queries, registered before any steveX module captures loadCommands.
if (process.env.STEVEX_BENCH_BLUEPRINT) {
  const tools = require('./blueprint-tools').blueprintCommands(JSON.parse(fs.readFileSync(process.env.STEVEX_BENCH_BLUEPRINT, 'utf8')))
  const catalog = require(src('commands/catalog.js'))
  catalog.categories.push({ id: 'task', title: 'Task-provided tools',
    note: 'Provided by the task environment. Read-only; reads your own loaded world.', names: tools.map(t => t.name).join(' ') })
  const index = require(src('commands/index.js'))
  const original = index.loadCommands
  index.loadCommands = function () {
    const loaded = original()
    for (const t of tools) {
      loaded.commands[t.name] = t.handler
      loaded.queryNames.add(t.name)
      loaded.list.push({ name: t.name, category: 'task', kind: 'query', description: t.description, usage: t.usage, llmDefaultVisible: true })
    }
    return loaded
  }
}

// ── Same startup as src/main.js.
const { loadConfig } = require(src('utils/config.js'))
const { AgentManager } = require(src('agent/agent_manager.js'))
const { startWebServer } = require(src('web/server.js'))

const manager = new AgentManager(loadConfig)
for (const name of manager.agentConfigs.keys()) manager.connectAgent(name)
console.log('[info][main] Starting SteveX agents:', [...manager.agentConfigs.keys()])
const server = startWebServer(manager)
server.once('listening', () => send({ type: 'web', listening: true }))

// ── Event observers.
const bus = manager.eventBus
bus.on('agent:llm:reasoning', e => append('llm-reasoning.jsonl', e))
bus.on('agent:planner:capture', e => append('events.jsonl', { type: 'planner_capture', ...e }))
const afterCommands = text => { const i = String(text || '').indexOf('\n\nWINDOW:'); return i >= 0 ? String(text).slice(i + 2) : text }
// The command catalog repeats in every prompt; keep it (and the system prompt) only on each task's first call.
bus.on('agent:llm:input', e => append('events.jsonl', { type: 'llm_input', name: e.name, requestId: e.requestId, taskId: e.taskId, step: e.step, trigger: e.trigger,
  ...(e.step === 1 ? { messages: e.messages } : { input: afterCommands(e.input) }) }))
const commandOf = new Map() // requestId -> proposed command, so executed steps can be logged with their command
bus.on('agent:llm:output', e => {
  commandOf.set(e.requestId, e.command)
  append('events.jsonl', { type: 'llm_output', name: e.name, requestId: e.requestId, taskId: e.taskId, output: e.output, command: e.command, usage: e.usage, modelMs: Math.round(e.modelMs) })
})
bus.on('agent:llm:error', e => append('events.jsonl', { type: 'llm_error', name: e.name, requestId: e.requestId, taskId: e.taskId, cancelled: e.cancelled, error: String(e.error).slice(0, 500) }))
bus.on('agent:step:done', e => {
  let result = null
  try { result = e.result === undefined ? null : JSON.parse(require(src('agent/command_feedback.js')).formatCommandResult(e.result)) } catch { result = String(e.result) }
  const command = commandOf.get(e.requestId) ?? null
  commandOf.delete(e.requestId)
  append('events.jsonl', { type: 'step', name: e.name, requestId: e.requestId, taskId: e.taskId, step: e.step, command, timings: e.timings, result, error: e.error, cancelled: e.cancelled, superseded: e.superseded })
})
const lastStatus = new Map()
bus.on('agent:task:update', e => {
  if (!e.task) return
  taskAgent.set(e.task.id, e.name)
  const key = `${e.task.id}|${e.task.status}|${e.task.reason}`
  if (lastStatus.get(e.name) === key) return
  lastStatus.set(e.name, key)
  append('events.jsonl', { type: 'task', name: e.name, taskId: e.task.id, status: e.task.status, reason: e.task.reason, calls: e.task.calls, steps: e.task.steps })
  send({ type: 'task', name: e.name, taskId: e.task.id, status: e.task.status, reason: e.task.reason })
})

// ── Shutdown: final brain/task snapshot, then main.js's graceful shutdown.
let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  try { fs.writeFileSync(path.join(OUT, 'stevex-status.json'), JSON.stringify(manager.getStatus(), null, 2)) } catch {}
  const deadline = setTimeout(() => { console.error('[main] Shutdown timed out while draining tasks'); process.exit(1) }, 10000)
  try { await manager.close() }
  finally {
    try { await server.closeResources() }
    finally { server.close(); server.closeAllConnections(); clearTimeout(deadline); process.disconnect?.() }
  }
}
process.on('message', m => { if (m?.type === 'shutdown') shutdown() })
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
