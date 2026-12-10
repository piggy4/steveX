// Experiment runner: a persistent queue of tasks, worked off by one or more lanes.
//   lane      runs one task at a time, both arms. parallel = two servers, the arms start together;
//             serial = one server, the arms run back to back in a seeded random order.
//   queue     items { id, no, arms, lane (null = any lane), rerun }; saved in <experiment>/queue.json.
//             A lane takes the first item pinned to it, else the first shared one.
//   stopping  pause = finish the current task, then stop taking new ones; abort = end the running trials now
//             (outcome 'aborted', not counted) and put the task back at the front of the queue.
//   retries   an arm's infra_error is retried up to MAX_ATTEMPTS times within the same item.
const fs = require('node:fs')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { runTrial } = require('./referee')
const { seededRandom, seedFor } = require('./setup')
const { slotConfig, laneSlots, prepareSlot, busyPorts } = require('./slots')
const store = require('./store')

const ARM_MODULES = { mindcraft: () => require('../arms/mindcraft'), stevex: () => require('../arms/stevex') }
const MAX_ATTEMPTS = 3
const DEFAULT_LANE = { mode: 'serial', xmxGB: 3, enabled: true }

function shuffle(list, random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** Lane settings as stored in config.local.json → console.lanes (index + 1 = lane id). */
function normalizeLanes(list) {
  const lanes = (Array.isArray(list) && list.length ? list : [DEFAULT_LANE]).map(l => ({
    mode: l.mode === 'parallel' ? 'parallel' : 'serial',
    xmxGB: Math.min(8, Math.max(2, Math.round(Number(l.xmxGB) || 3))),
    enabled: l.enabled !== false,
  }))
  return lanes.slice(0, 8)
}

class Runner extends EventEmitter {
  constructor(config, expName, { create = false, perception } = {}) {
    super()
    this.config = config
    this.exp = store.openExperiment(config, expName, { create, perception })
    this.queueFile = path.join(this.exp.dir, 'queue.json')
    const saved = store.readJson(this.queueFile)
    this.queue = { nextId: saved?.nextId || 1, items: (saved?.items || []).map(i => ({ ...i, runningOn: null })) }
    this.lanes = new Map()
    this.notices = []
    this.wakers = []
    this.setLanes(config.console?.lanes, { initial: true })
  }

  get machine() { return this.config.console?.machine || null }

  // ── notifications ──
  changed() { this.emit('change') }
  notice(text, level = 'info') {
    this.notices.push({ at: new Date().toISOString(), level, text })
    if (this.notices.length > 200) this.notices.shift()
    this.emit('notice', text, level)
    this.changed()
  }
  wake() { const w = this.wakers; this.wakers = []; for (const f of w) f() }
  waitWake() { return new Promise(resolve => this.wakers.push(resolve)) }

  // ── queue ──
  saveQueue() {
    fs.writeFileSync(this.queueFile, JSON.stringify({ nextId: this.queue.nextId, items: this.queue.items.map(({ runningOn, ...i }) => i) }, null, 2))
  }
  /** Add tasks (catalog numbers). Skips tasks already queued and, unless rerun, arms that already executed. */
  addToQueue(nos, { lane = null, rerun = false } = {}) {
    if (lane != null && !this.lanes.has(lane)) throw new Error(`没有工位 ${lane}`)
    const catalogSize = store.catalog(this.config).length
    const queued = new Set(this.queue.items.map(i => i.no))
    const trials = store.trialsOf(this.exp)
    const result = { added: 0, alreadyQueued: 0, alreadyExecuted: 0 }
    for (const no of nos) {
      if (!Number.isInteger(no) || no < 1 || no > catalogSize) throw new Error(`任务编号超出范围：${no}`)
      if (queued.has(no)) { result.alreadyQueued++; continue }
      // Vision experiments test steveX's perception mode only; mindcraft has no counterpart, so it is not re-run there.
      const eligible = store.perceptionOf(this.exp) === 'text' ? store.ARMS : ['stevex']
      const arms = rerun ? [...eligible] : eligible.filter(arm => !store.armState(trials.get(no)?.[arm]).executed)
      if (!arms.length) { result.alreadyExecuted++; continue }
      this.queue.items.push({ id: this.queue.nextId++, no, arms, lane, rerun })
      queued.add(no)
      result.added++
    }
    this.saveQueue(); this.wake(); this.changed()
    return result
  }
  editable(id) {
    const item = this.queue.items.find(i => i.id === id)
    if (!item) throw new Error(`队列里没有这一项（${id}）`)
    if (item.runningOn) throw new Error(`#${item.no} 正在运行，不能修改`)
    return item
  }
  removeItems(ids) {
    for (const id of ids) this.editable(id)
    this.queue.items = this.queue.items.filter(i => !ids.includes(i.id))
    this.saveQueue(); this.changed()
  }
  clearQueue() {
    this.queue.items = this.queue.items.filter(i => i.runningOn)
    this.saveQueue(); this.changed()
  }
  moveItem(id, delta) {
    this.editable(id)
    const items = this.queue.items, i = items.findIndex(x => x.id === id)
    const j = delta === 'top' ? 0 : delta === 'bottom' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, i + delta))
    const [item] = items.splice(i, 1)
    items.splice(j, 0, item)
    this.saveQueue(); this.changed()
  }
  assignItems(ids, lane) {
    if (lane != null && !this.lanes.has(lane)) throw new Error(`没有工位 ${lane}`)
    for (const id of ids) this.editable(id).lane = lane
    this.saveQueue(); this.wake(); this.changed()
  }
  take(laneId) {
    const item = this.queue.items.find(i => !i.runningOn && i.lane === laneId) || this.queue.items.find(i => !i.runningOn && i.lane == null)
    if (item) item.runningOn = laneId
    return item || null
  }

  // ── lanes ──
  /** Apply lane settings; lanes that are running pick up their change after the current task. */
  setLanes(list, { initial = false } = {}) {
    const wanted = normalizeLanes(list)
    for (let id = 1; id <= Math.max(wanted.length, this.lanes.size); id++) {
      const settings = wanted[id - 1] || null
      let lane = this.lanes.get(id)
      if (!lane) {
        if (!settings) continue
        lane = { id, settings, pending: null, removed: false, wanted: 'pause', status: 'paused', message: null, current: null, abort: null, loop: null }
        this.lanes.set(id, lane)
        continue
      }
      if (lane.loop) lane.pending = settings || { removed: true }
      else if (settings) lane.settings = settings
      else this.lanes.delete(id)
    }
    if (!initial) {
      // Tasks pinned to a lane that no longer exists or is switched off go back to the shared queue.
      let moved = 0
      for (const item of this.queue.items) {
        if (item.lane == null || item.runningOn) continue
        const lane = this.lanes.get(item.lane)
        const settings = lane?.pending && !lane.pending.removed ? lane.pending : lane?.settings
        if (!lane || lane.pending?.removed || !settings.enabled) { item.lane = null; moved++ }
      }
      if (moved) { this.saveQueue(); this.notice(`${moved} 个指定工位的任务因工位被删除或停用，已退回共享队列`, 'warn') }
      this.wake()
      this.changed()
    }
  }
  applyPending(lane) {
    if (!lane.pending) return
    if (lane.pending.removed) { lane.removed = true; this.lanes.delete(lane.id) } else lane.settings = lane.pending
    lane.pending = null
  }
  targets(laneId) {
    if (laneId == null) return [...this.lanes.values()]
    const lane = this.lanes.get(laneId)
    if (!lane) throw new Error(`没有工位 ${laneId}`)
    return [lane]
  }

  /** Start lanes (all, or one). Refuses when the code differs from the manifest unless the change is accepted. */
  start(laneId = null, { acceptCodeChange = false } = {}) {
    const { changed } = store.codeChanges(this.config, this.exp)
    if (changed.length && store.trialsOf(this.exp).size === 0) {
      // Nothing has run yet: the freeze starts with the first trial, so just take the current code.
      this.exp.manifest.code = store.codeHashes(this.config)
      fs.writeFileSync(path.join(this.exp.dir, 'manifest.json'), JSON.stringify(this.exp.manifest, null, 2))
    } else if (changed.length) {
      if (!acceptCodeChange) { const e = new Error(`代码或数据与实验创建时不同：${changed.join(', ')}`); e.code = 'CODE_CHANGED'; e.changed = changed; throw e }
      store.acceptCodeChange(this.config, this.exp)
      this.notice(`已记录代码改动（${changed.join(', ')}），之后的试次在新代码上运行`, 'warn')
    }
    for (const lane of this.targets(laneId)) {
      if (!lane.settings.enabled) continue
      lane.wanted = 'run'
      lane.message = null
      if (!lane.loop) lane.loop = this.loop(lane)
    }
    this.wake(); this.changed()
  }
  pauseAfterCurrent(laneId = null) {
    for (const lane of this.targets(laneId)) lane.wanted = 'pause'
    this.wake(); this.changed()
  }
  abort(laneId = null) {
    for (const lane of this.targets(laneId)) { lane.wanted = 'pause'; lane.abort?.abort() }
    this.wake(); this.changed()
  }
  busy() { return [...this.lanes.values()].some(l => l.loop) }
  running() { return [...this.lanes.values()].filter(l => l.current).length }

  async loop(lane) {
    try {
      while (lane.wanted === 'run' && !lane.removed) {
        this.applyPending(lane)
        if (lane.removed || !lane.settings.enabled) break
        const item = this.take(lane.id)
        if (!item) { lane.status = 'idle'; this.changed(); await this.waitWake(); continue }
        try { await this.runItem(lane, item) } catch (error) {
          item.runningOn = null
          lane.current = null; lane.abort = null
          lane.status = 'error'; lane.message = error.message; lane.wanted = 'pause'
          this.notice(`工位 ${lane.id}：${error.message}`, 'error')
          return
        }
      }
      lane.status = 'paused'
    } finally {
      this.applyPending(lane)
      lane.loop = null
      this.changed()
      this.emit('lane-stopped', lane.id)
    }
  }

  async runItem(lane, item) {
    const { config, exp } = this
    const ran = new Set()
    const arms = item.arms.filter(arm => item.rerun || !store.isExecuted(exp, item.no, arm))
    if (!arms.length) { this.dropItem(item); return }
    const { mode, xmxGB } = lane.settings
    const slots = laneSlots(lane.id, mode)
    for (const k of slots) prepareSlot(config, k, { xmxGB })
    const busy = busyPorts(config, slots)
    if (busy.length) throw new Error(`端口被占用：${busy.map(b => `槽位${b.slot} ${b.name} ${b.port}`).join('，')}。请关闭占用它们的程序，或在工位设置里换端口`)

    const { entry, task, taskPath } = store.taskByNo(config, item.no)
    lane.status = 'running'
    lane.abort = new AbortController()
    lane.current = { itemId: item.id, no: item.no, taskId: entry.taskId, type: entry.type, mode, startedAt: new Date().toISOString(), arms: {} }
    const order = mode === 'serial' && arms.length > 1 ? shuffle(arms, seededRandom(seedFor(`${exp.manifest.seed}#${item.no}`))) : arms
    const run = { lane: lane.id, laneMode: mode, concurrentLanes: this.running(), machine: this.machine, order }
    this.changed()

    const one = async (arm, k) => { const r = await this.runArm(lane, item, task, taskPath, arm, k, run); if (r && !['infra_error', 'aborted'].includes(r.outcome)) ran.add(arm) }
    if (mode === 'parallel') await Promise.all(order.map((arm, i) => one(arm, slots[Math.min(i, slots.length - 1)])))
    else for (const arm of order) { if (lane.abort.signal.aborted) break; await one(arm, slots[0]) }

    const aborted = lane.abort.signal.aborted
    lane.current = null; lane.abort = null
    const remaining = item.arms.filter(arm => !ran.has(arm) && (item.rerun || !store.isExecuted(exp, item.no, arm)))
    if (aborted && remaining.length) {
      item.arms = remaining; item.runningOn = null
      this.queue.items = [item, ...this.queue.items.filter(i => i !== item)]
      this.saveQueue()
      this.notice(`工位 ${lane.id}：#${item.no} 已中止，未计入统计，已放回队首`, 'warn')
    } else {
      const failed = remaining.filter(arm => !aborted)
      if (failed.length) this.notice(`#${item.no} 的 ${failed.join('、')} 连续 ${MAX_ATTEMPTS} 次基础设施错误，已移出队列，该臂仍为未执行（⚠）`, 'error')
      this.dropItem(item)
    }
    try { store.summarize(config, exp) } catch (error) { this.notice(`生成 summary 失败：${error.message}`, 'error') }
    this.changed()
  }

  dropItem(item) {
    this.queue.items = this.queue.items.filter(i => i !== item)
    this.saveQueue(); this.changed()
  }

  async runArm(lane, item, task, taskPath, arm, k, run) {
    const { config, exp } = this
    let record = null
    for (let tries = 1; tries <= MAX_ATTEMPTS; tries++) {
      if (lane.abort?.signal.aborted) return record
      const attempt = store.nextAttempt(exp, item.no, arm)
      const dir = store.trialDirName(item.no, arm, attempt)
      const slot = slotConfig(config, k, { xmxGB: lane.settings.xmxGB })
      lane.current.arms[arm] = { arm, dir, slot: k, attempt, mindcraftRoot: arm === 'mindcraft' ? slot.mindcraft.root : null, startedAt: new Date().toISOString(), outcome: null }
      this.changed()
      const perception = arm === 'stevex' ? store.perceptionOf(exp) : undefined
      const captureMode = perception && perception !== 'text' ? exp.manifest.config?.stevex?.captureMode ?? 'on-demand' : undefined
      record = await runTrial(slot, { arm: ARM_MODULES[arm](), task, taskPath, outDir: path.join(exp.dir, 'trials', dir), trial: 0,
        signal: lane.abort.signal, run: { ...run, no: item.no, slot: k, attempt, ...(perception ? { perception } : {}), ...(captureMode ? { captureMode } : {}) },
        ...(perception ? { launchOptions: { perception, captureMode } } : {}) })
      Object.assign(lane.current.arms[arm], { outcome: record.outcome, success: record.success, elapsedSec: record.elapsedSec })
      this.emit('trial', { lane: lane.id, no: item.no, arm, record })
      this.changed()
      if (record.outcome !== 'infra_error') return record
      this.notice(`#${item.no} ${arm} 第 ${tries} 次出现基础设施错误：${String(record.error || '').split('\n')[0]}`, 'warn')
    }
    return record
  }

  state() {
    return {
      experiment: this.exp.name,
      machine: this.machine,
      lanes: [...this.lanes.values()].map(l => ({ id: l.id, settings: l.settings, pending: l.pending, wanted: l.wanted, status: l.status,
        message: l.message, current: l.current, slots: laneSlots(l.id, l.settings.mode) })),
      queue: this.queue.items.map(({ id, no, arms, lane, rerun, runningOn }) => ({ id, no, arms, lane, rerun, runningOn })),
      notices: this.notices.slice(-50),
    }
  }
}

module.exports = { Runner, normalizeLanes, MAX_ATTEMPTS }
