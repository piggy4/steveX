// MineCollab experiment console: a local web page (127.0.0.1 only) over the same runner the CLI uses.
// Runs in the process started by run-minecollab.bat; closing that window stops the experiment (running trials
// are cleaned up as leftovers next time). Read-only towards run data except through the runner.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { loadConfig, apiKey, saveLocalSection } = require('../harness/config')
const store = require('../harness/store')
const { Runner, normalizeLanes } = require('../harness/runner')
const { slotPorts, laneSlots, laneMemoryGB, memoryInfo } = require('../harness/slots')
const { loadTask } = require('../harness/tasks')
const { trialEvents, trialInput } = require('./adapter')
const { parseSequence } = require('./public/sequence')

const PUBLIC = path.join(__dirname, 'public')
const PB_PUBLIC = path.resolve(__dirname, '../../pillagerbench/console/public')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }

function createConsole(config) {
  let runner = new Runner(config, 'main', { create: true })
  // PillagerBench shares this console (benchmark switch in the page). Its failure to load must not break MineCollab.
  let pb = null
  try { pb = require('../../pillagerbench/console/api').createPbConsole({ otherBusy: () => runner.busy() }) }
  catch (error) { console.error('[console] PillagerBench 部分未加载：', error.message) }
  const secrets = []
  try { secrets.push(apiKey(config)) } catch {}
  if (config.server.rcon?.password) secrets.push(config.server.rcon.password)
  const redact = text => { let s = String(text ?? ''); for (const v of secrets) if (v && v.length >= 6) s = s.split(v).join('***'); return s }

  const durations = [] // seconds per finished queue item, for the ETA
  let itemStart = new Map()
  const watch = r => {
    r.on('change', () => {
      for (const lane of r.lanes.values()) {
        if (lane.current && !itemStart.has(lane.id + ':' + lane.current.itemId)) itemStart.set(lane.id + ':' + lane.current.itemId, Date.now())
      }
      for (const [key, t] of itemStart) {
        const [laneId, itemId] = key.split(':').map(Number)
        const lane = r.lanes.get(laneId)
        if (!lane?.current || lane.current.itemId !== itemId) { durations.push((Date.now() - t) / 1000); if (durations.length > 30) durations.shift(); itemStart.delete(key) }
      }
    })
  }
  watch(runner)

  // ── views ──
  function laneInfo() {
    const lanes = [...runner.lanes.values()]
    return lanes.map(l => ({ id: l.id, settings: l.pending && !l.pending.removed ? l.pending : l.settings, memoryGB: laneMemoryGB(l.settings, store.perceptionOf(runner.exp)),
      slots: laneSlots(l.id, l.settings.mode).map(k => ({ slot: k, ports: slotPorts(config, k) })) }))
  }
  function state() {
    const s = runner.state()
    const rows = store.taskRows(config, runner.exp)
    const counts = { none: 0, mindcraft: 0, stevex: 0, both: 0 }
    let cost = 0
    for (const row of rows) counts[row.status]++
    for (const v of store.trialsOf(runner.exp).values()) for (const arm of store.ARMS) for (const a of v[arm]) cost += a.record?.usage?.listCost || 0
    const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null
    const active = Math.max(1, s.lanes.filter(l => l.wanted === 'run' && l.settings.enabled).length)
    const mem = memoryInfo()
    return { ...s, counts, total: rows.length, cost, etaSec: avg ? avg * s.queue.length / active : null, avgItemSec: avg,
      memory: { totalGB: mem.totalGB, freeGB: mem.freeGB }, experiments: store.listExperiments(config), busy: runner.busy(),
      perception: store.perceptionOf(runner.exp),
      catalog: undefined }
  }
  function taskDetail(no) {
    const { entry, task } = store.taskByNo(config, no)
    const trials = store.trialsOf(runner.exp).get(no) || { mindcraft: [], stevex: [] }
    const attempts = Object.fromEntries(store.ARMS.map(arm => {
      const st = store.armState(trials[arm])
      return [arm, trials[arm].map(a => ({ dir: a.dir, attempt: a.attempt, counted: st.counted?.dir === a.dir, outcome: a.record?.outcome ?? null,
        success: a.record?.success ?? null, score: a.record?.score ?? null, elapsedSec: a.record?.elapsedSec ?? null, cost: a.record?.usage?.listCost ?? null,
        calls: a.record?.usage?.chatCalls ?? null, startedAt: a.record?.startedAt ?? null, run: a.record?.run ?? null, notes: a.record?.notes ?? [] }))]
    }))
    const { agentGoal, agentNames } = require('../harness/tasks')
    const names = agentNames(task.agent_count || 1)
    const agents = names.map((name, i) => ({ name, initialInventory: task.initial_inventory?.[String(i)] || {}, blocked: task.blocked_actions?.[String(i)] || [], goal: agentGoal(task, i, names) }))
    const { blueprint, initial_inventory, blocked_actions, goal, ...rest } = task
    return { entry, agents, task: rest, blueprint: blueprint || null, attempts }
  }
  function liveRootFor(dir) {
    for (const lane of runner.lanes.values()) for (const a of Object.values(lane.current?.arms || {})) if (a.dir === dir) return a.mindcraftRoot
    return null
  }
  function trialPath(dir) {
    if (!/^\d{3}-(mindcraft|stevex)-a\d+$/.test(dir || '')) throw new Error('无效的试次目录')
    return path.join(runner.exp.dir, 'trials', dir)
  }
  function selection(body) {
    const max = store.catalog(config).length
    const { segments, errors } = parseSequence(body.spec, max)
    const filters = body.filters || {}
    const rows = new Map(store.taskRows(config, runner.exp).map(r => [r.no, r]))
    const keep = no => {
      const r = rows.get(no)
      if (filters.type && filters.type !== 'all' && r.kind !== filters.type && r.type !== filters.type) return false
      if (filters.agents && filters.agents !== 'all' && r.agents !== Number(filters.agents)) return false
      const st = filters.status || 'all'
      if (st === 'none' && r.status !== 'none') return false
      if (st === 'unfinished' && r.status === 'both') return false
      if (st === 'mindcraft' && r.status !== 'mindcraft') return false
      if (st === 'stevex' && r.status !== 'stevex') return false
      if (st === 'both' && r.status !== 'both') return false
      return true
    }
    const fallbackLane = body.lane == null || body.lane === '' || body.lane === 'auto' ? null : Number(body.lane)
    const out = segments.map(s => ({ lane: s.lane ?? fallbackLane, nos: s.nos.filter(keep), text: s.text }))
    for (const s of out) if (s.lane != null && !runner.lanes.has(s.lane)) errors.push(`没有工位 ${s.lane}（现有 ${[...runner.lanes.keys()].join('、')}）`)
    return { segments: out, errors }
  }

  // ── actions ──
  const actions = {
    'POST /api/experiment': body => {
      if (runner.busy()) throw new Error('还有工位在运行，先暂停或中止所有工位再切换实验')
      const next = new Runner(loadConfig(), body.name, { create: Boolean(body.create), perception: body.create ? (body.vision ? 'vision-assisted' : 'text') : undefined })
      runner.removeAllListeners(); runner = next; watch(runner); durations.length = 0; itemStart = new Map()
      return { ok: true }
    },
    'POST /api/queue/preview': body => {
      const { segments, errors } = selection(body)
      return { errors, segments: segments.map(s => ({ lane: s.lane, count: s.nos.length, text: s.text })), total: segments.reduce((a, s) => a + s.nos.length, 0) }
    },
    'POST /api/queue/add': body => {
      const { segments, errors } = selection(body)
      if (errors.length) throw new Error(errors.join('；'))
      const total = { added: 0, alreadyQueued: 0, alreadyExecuted: 0 }
      for (const s of segments) { const r = runner.addToQueue(s.nos, { lane: s.lane, rerun: Boolean(body.rerun) }); for (const k in total) total[k] += r[k] }
      return total
    },
    'POST /api/queue/remove': body => { runner.removeItems(body.ids || []); return { ok: true } },
    'POST /api/queue/move': body => { runner.moveItem(body.id, body.delta); return { ok: true } },
    'POST /api/queue/clear': () => { runner.clearQueue(); return { ok: true } },
    'POST /api/queue/assign': body => { runner.assignItems(body.ids || [], body.lane == null || body.lane === 'auto' ? null : Number(body.lane)); return { ok: true } },
    'POST /api/run/start': body => {
      if (pb?.busy()) throw new Error('PillagerBench 正在运行。它是实时对抗，需要独占机器，请先暂停 PillagerBench')
      runner.start(body.lane ?? null, { acceptCodeChange: Boolean(body.acceptCodeChange) }); return { ok: true }
    },
    'POST /api/run/pause': body => { runner.pauseAfterCurrent(body.lane ?? null); return { ok: true } },
    'POST /api/run/abort': body => { runner.abort(body.lane ?? null); return { ok: true } },
    'POST /api/lanes': body => {
      const lanes = normalizeLanes(body.lanes)
      const need = lanes.filter(l => l.enabled).reduce((a, l) => a + laneMemoryGB(l, store.perceptionOf(runner.exp)), 0)
      const runningNow = [...runner.lanes.values()].filter(l => l.current).reduce((a, l) => a + laneMemoryGB(l.settings, store.perceptionOf(runner.exp)), 0)
      const available = memoryInfo().freeGB + runningNow
      const warning = need > available ? `所有启用工位估计需要 ${need.toFixed(1)} GB 内存，当前可用约 ${available.toFixed(1)} GB，可能内存不足` : null
      const local = loadConfig().console || {}
      const consoleSection = { ...local, lanes, machine: String(body.machine ?? local.machine ?? '').slice(0, 40) || null, slotPorts: body.slotPorts ?? local.slotPorts ?? {} }
      saveLocalSection('console', consoleSection)
      runner.config.console = consoleSection
      Object.assign(config, { console: consoleSection })
      runner.setLanes(lanes)
      return { ok: true, needGB: need, availableGB: available, warning }
    },
  }
  const queries = {
    'GET /api/state': () => state(),
    'GET /api/tasks': () => store.taskRows(config, runner.exp),
    'GET /api/task': q => taskDetail(Number(q.get('no'))),
    'GET /api/lanes': () => ({ lanes: laneInfo(), machine: runner.machine, slotPorts: config.console?.slotPorts || {}, memory: memoryInfo(),
      hostCpus: os.cpus().length }),
    'GET /api/summary': () => store.summarize(config, runner.exp),
    'GET /api/events': q => {
      const dir = trialPath(q.get('dir'))
      const { record, events } = trialEvents(dir, { liveMindcraftRoot: liveRootFor(q.get('dir')) })
      const since = Number(q.get('since') || 0)
      return { running: Boolean(record && !record.outcome), total: events.length,
        record: record && { arm: record.arm, outcome: record.outcome, success: record.success, score: record.score, elapsedSec: record.elapsedSec,
          timeoutSec: record.timeoutSec, startedAt: record.startedAt, goAt: record.goAt, agents: record.agents, usage: record.usage || null,
          run: record.run || null, notes: record.notes, inventoryTimeline: record.inventoryTimeline || null, finalDetail: record.type === 'construction' ? record.finalDetail : null },
        events: events.slice(since).map(e => ({ ...e, text: redact(e.text), cmd: e.cmd ? redact(e.cmd) : e.cmd })) }
    },
    'GET /api/input': q => ({ text: redact(trialInput(trialPath(q.get('dir')), q.get('ref'), { liveMindcraftRoot: liveRootFor(q.get('dir')) }) ?? '（找不到这次调用的输入）') }),
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1')
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
      res.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
    }
    try {
      const key = `${req.method} ${url.pathname}`
      const query = queries[key] || pb?.queries[key]
      const action = actions[key] || pb?.actions[key]
      if (query) return send(200, query(url.searchParams))
      if (action) {
        // Same-origin only: a page on another site cannot drive the runner.
        const origin = req.headers.origin
        if (origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) return send(403, { error: 'forbidden' })
        let raw = ''
        for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) throw new Error('请求太大') }
        return send(200, action(raw ? JSON.parse(raw) : {}))
      }
      if (req.method === 'GET') {
        const pbPage = url.pathname === '/pb' || url.pathname.startsWith('/pb/')
        const base = pbPage ? PB_PUBLIC : PUBLIC
        const rel = pbPage ? (url.pathname.replace(/^\/pb\/?/, '') || 'index.html') : url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
        const file = path.resolve(base, rel)
        if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return send(404, 'not found', 'text/plain; charset=utf-8')
        return send(200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream')
      }
      send(404, { error: 'not found' })
    } catch (error) {
      send(400, { error: error.message, code: error.code || null, changed: error.changed || null })
    }
  }

  return { handle, get runner() { return runner }, get pb() { return pb } }
}

/** Start the console. Resolves with { url, close } once listening; rejects with code EADDRINUSE if already running. */
function startConsole(config, { port = config.console?.port || 8096 } = {}) {
  const app = createConsole(config)
  const server = http.createServer((req, res) => { app.handle(req, res) })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}/`, app, server }))
  })
}

module.exports = { createConsole, startConsole }
