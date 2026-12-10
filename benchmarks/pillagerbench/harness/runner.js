// PillagerBench match runner: a persistent queue of matches, worked off by a single serial lane (PillagerBench's server
// folder and ports are fixed, and real-time results are load sensitive: one lane per machine, docs §3.6, §4).
//   item      { id, case, arm, repeat, rerun }; saved in <experiment>/queue.json
//   order     items are added in a seeded order: for each repeat, cases shuffled, and the two arms of a case adjacent in
//             a seeded random order, so arms alternate and time-of-day effects spread over both (§4 "执行顺序")
//   match     one `python main.py` run of PillagerBench with a generated Hydra config (match.yaml); 5 episodes
//   stopping  pause = finish the current match; abort = kill the run now (outcome 'aborted', not counted, back to front)
//   retries   infra_error is retried up to MAX_ATTEMPTS times within the same item
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { EventEmitter } = require('node:events')
const { apiKey } = require('../../minecollab/harness/config')
const { killTree, sleep } = require('../../minecollab/harness/server')
const { summarizeUsage } = require('../../minecollab/harness/usage')
const { listProcesses, killProcesses } = require('../../minecollab/harness/processes')
const { seededRandom, seedFor } = require('../../minecollab/harness/setup')
const { CASES, ARMS, caseOf, matchKey, matchSeed } = require('./catalog')
const { startTripwire } = require('./tripwire')
const store = require('./store')

const MAX_ATTEMPTS = 3

function shuffle(list, random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

function portFree(port) {
  return new Promise(resolve => {
    const s = net.createServer()
    s.once('error', () => resolve(false))
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)))
  })
}

class Runner extends EventEmitter {
  constructor(config, expName, { create = false, otherBusy = () => false } = {}) {
    super()
    this.config = config
    this.exp = store.openExperiment(config, expName, { create })
    this.otherBusy = otherBusy
    this.queueFile = path.join(this.exp.dir, 'queue.json')
    const saved = store.readJson(this.queueFile)
    this.queue = { nextId: saved?.nextId || 1, items: (saved?.items || []).map(i => ({ ...i, running: false })) }
    this.wanted = 'pause'
    this.status = 'paused'
    this.message = null
    this.current = null
    this.abortController = null
    this.loopPromise = null
    this.notices = []
    this.wakers = []
    this.tripwire = null
  }

  get machine() { return this.config.minecollab.console?.machine || null }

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
    fs.writeFileSync(this.queueFile, JSON.stringify({ nextId: this.queue.nextId, items: this.queue.items.map(({ running, ...i }) => i) }, null, 2))
  }
  /** Matches for the selection, in the seeded interleaved order; skips queued and (unless rerun) executed ones. */
  plan({ cases, arms = ARMS, repeats, rerun = false }) {
    for (const no of cases) caseOf(no)
    for (const arm of arms) if (!ARMS.includes(arm)) throw new Error(`没有臂 ${arm}`)
    for (const r of repeats) if (!Number.isInteger(r) || r < 1 || r > this.config.match.repeats) throw new Error(`重复序号超出范围：${r}（1–${this.config.match.repeats}）`)
    const queued = new Set(this.queue.items.map(i => matchKey(i.case, i.arm, i.repeat)))
    const out = { items: [], alreadyQueued: 0, alreadyExecuted: 0 }
    for (const repeat of [...repeats].sort((a, b) => a - b)) {
      const random = seededRandom(seedFor(`${this.exp.manifest.seed}#order#${repeat}#${cases.join(',')}`))
      for (const no of shuffle(cases, random)) {
        for (const arm of shuffle(arms, random)) {
          if (queued.has(matchKey(no, arm, repeat))) { out.alreadyQueued++; continue }
          if (!rerun && store.isExecuted(this.exp, no, arm, repeat)) { out.alreadyExecuted++; continue }
          out.items.push({ case: no, arm, repeat, rerun })
        }
      }
    }
    return out
  }
  addToQueue(selection) {
    const { items, alreadyQueued, alreadyExecuted } = this.plan(selection)
    for (const item of items) this.queue.items.push({ id: this.queue.nextId++, ...item })
    this.saveQueue(); this.wake(); this.changed()
    return { added: items.length, alreadyQueued, alreadyExecuted }
  }
  editable(id) {
    const item = this.queue.items.find(i => i.id === id)
    if (!item) throw new Error(`队列里没有这一项（${id}）`)
    if (item.running) throw new Error(`${matchKey(item.case, item.arm, item.repeat)} 正在运行，不能修改`)
    return item
  }
  removeItems(ids) { for (const id of ids) this.editable(id); this.queue.items = this.queue.items.filter(i => !ids.includes(i.id)); this.saveQueue(); this.changed() }
  clearQueue() { this.queue.items = this.queue.items.filter(i => i.running); this.saveQueue(); this.changed() }
  moveItem(id, delta) {
    this.editable(id)
    const items = this.queue.items, i = items.findIndex(x => x.id === id)
    const j = delta === 'top' ? 0 : delta === 'bottom' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, i + delta))
    const [item] = items.splice(i, 1); items.splice(j, 0, item)
    this.saveQueue(); this.changed()
  }

  // ── control ──
  start({ acceptCodeChange = false } = {}) {
    if (this.otherBusy()) throw new Error('MineCollab 还有工位在运行。PillagerBench 是实时对抗，需要独占机器，请先暂停 MineCollab')
    const { changed } = store.codeChanges(this.config, this.exp)
    if (changed.length && store.matchAttempts(this.exp).length === 0) store.takeCurrentCode(this.config, this.exp)
    else if (changed.length) {
      if (!acceptCodeChange) { const e = new Error(`代码或数据与实验创建时不同：${changed.join(', ')}`); e.code = 'CODE_CHANGED'; e.changed = changed; throw e }
      store.acceptCodeChange(this.config, this.exp)
      this.notice(`已记录代码改动（${changed.join(', ')}），之后的比赛在新代码上运行`, 'warn')
    }
    this.wanted = 'run'; this.message = null
    if (!this.loopPromise) this.loopPromise = this.loop()
    this.wake(); this.changed()
  }
  pauseAfterCurrent() { this.wanted = 'pause'; this.wake(); this.changed() }
  abort() { this.wanted = 'pause'; this.abortController?.abort(); this.wake(); this.changed() }
  busy() { return Boolean(this.loopPromise) }

  async loop() {
    try {
      this.tripwire ||= await startTripwire(this.config.tripwirePort)
      this.cleanupLeftovers()
      await sleep(1000)
      while (this.wanted === 'run') {
        const item = this.queue.items.find(i => !i.running)
        if (!item) { this.status = 'idle'; this.changed(); await this.waitWake(); continue }
        item.running = true
        try { await this.runItem(item) } catch (error) {
          item.running = false
          this.current = null; this.abortController = null
          this.status = 'error'; this.message = error.message; this.wanted = 'pause'
          this.notice(error.message, 'error')
          return
        }
      }
      this.status = 'paused'
    } catch (error) {
      this.status = 'error'; this.message = error.message; this.notice(error.message, 'error')
    } finally {
      this.loopPromise = null
      this.changed()
    }
  }

  /**
   * Leftovers of an earlier match (e.g. the console window was closed mid-match). Only unambiguous matches: the
   * PillagerBench server.jar, its Mineflayer bridges, a `main.py -cd <our experiments>` run, the steveX team
   * controller, and steveX itself (start() already refuses while MineCollab runs, so no live steveX is ours to keep).
   */
  cleanupLeftovers() {
    const lower = s => String(s).toLowerCase().replace(/\//g, '\\')
    const pb = lower(this.config.pillagerbench.root)
    const jar = lower(path.join(this.config.pillagerbench.root, 'bench', 'mc_server', 'server.jar'))
    const runs = lower(store.experimentsRoot(this.config))
    let found = []
    try {
      found = listProcesses().filter(p => {
        if (p.pid === process.pid) return false
        const cmd = lower(p.cmd), name = p.name.toLowerCase()
        if (name === 'java.exe') return cmd.includes(jar)
        if (name === 'node.exe') return (cmd.includes(pb) && cmd.includes('mineflayer') && cmd.includes('index.js'))
          || cmd.includes('stevex-team.js') || cmd.includes('stevex-entry.js')
        if (name === 'python.exe') return cmd.includes('main.py') && cmd.includes(runs)
        return false
      })
    } catch (error) { this.notice(`无法列出进程，跳过残留清理：${error.message}`, 'warn'); return }
    if (!found.length) return
    killProcesses(found)
    this.notice(`清理了 ${found.length} 个上次遗留的进程（${found.map(p => `${p.name}#${p.pid}`).join(', ')}）`, 'warn')
  }

  async checkPorts() {
    const { pillagerbench: pb, arms, tripwirePort } = this.config
    const ports = [['Minecraft', pb.mcPort], ...Array.from({ length: pb.bridgeCount }, (_, i) => [`Mineflayer 桥 ${i + 1}`, pb.bridgePort + i]),
      ['steveX 网页', arms.B.webPort]]
    const busy = []
    for (const [name, port] of ports) if (!(await portFree(port))) busy.push(`${name} ${port}`)
    if (busy.length) throw new Error(`端口被占用：${busy.join('，')}。可能有上一场比赛残留的进程（java / node），请关闭后再开始`)
    return tripwirePort
  }

  async runItem(item) {
    const label = matchKey(item.case, item.arm, item.repeat)
    let record = null
    for (let tries = 1; tries <= MAX_ATTEMPTS; tries++) {
      if (this.abortController?.signal.aborted) break
      await this.checkPorts()
      record = await this.runMatch(item)
      this.emit('match', { item, record })
      if (record.outcome !== 'infra_error') break
      this.notice(`${label} 第 ${tries} 次出现基础设施错误：${String(record.error || '').split('\n')[0]}`, 'warn')
    }
    const aborted = record?.outcome === 'aborted'
    this.current = null; this.abortController = null
    if (aborted) {
      item.running = false
      this.queue.items = [item, ...this.queue.items.filter(i => i !== item)]
      this.notice(`${label} 已中止，未计入统计，已放回队首`, 'warn')
    } else {
      if (record?.outcome === 'infra_error') this.notice(`${label} 连续 ${MAX_ATTEMPTS} 次基础设施错误，已移出队列，仍为未执行（⚠）`, 'error')
      this.queue.items = this.queue.items.filter(i => i !== item)
    }
    this.saveQueue()
    try { store.summarize(this.config, this.exp) } catch (error) { this.notice(`生成 summary 失败：${error.message}`, 'error') }
    this.changed()
  }

  /** The Hydra config for one match: the paper's agent config (arm A) or the steveX team (arm B), one scenario entry. */
  matchConfig(item, dir, seed) {
    const { pillagerbench: pb, match, arms } = this.config
    const c = caseOf(item.case)
    const arm = arms[item.arm]
    return {
      defaults: item.arm === 'A' ? ['_self_', { agents: [arm.agentConfig] }] : ['_self_'],
      mc_port: pb.mcPort, server_port: pb.bridgePort, env_wait_ticks: 80,
      ...(item.arm === 'B' ? { agents: { stevex_team: { version: pb.serverVersion, web_port: arm.webPort } } } : {}),
      scenarios: [{ name: c.scenario, agent: arm.agent, opponents: [c.opponent], num_episodes: match.episodes, seed,
        labels: { case: item.case, arm: item.arm, repeat: item.repeat, experiment: this.exp.name },
        kwargs: { episode_timeout: match.episodeTimeoutSec } }],
      hydra: { job: { chdir: true }, run: { dir: dir.replace(/\\/g, '/') }, output_subdir: 'hydra' },
    }
  }

  async runMatch(item) {
    const { config, exp } = this
    const c = caseOf(item.case)
    const attempt = store.nextAttempt(exp, item.case, item.arm, item.repeat)
    const dir = store.matchDir(exp, item.case, item.arm, item.repeat, attempt)
    fs.mkdirSync(dir, { recursive: true })
    const seed = matchSeed(exp.manifest.seed, item.case, item.repeat)
    // JSON is valid YAML, so the Hydra config is written without a YAML library.
    fs.writeFileSync(path.join(dir, 'match.yaml'), JSON.stringify(this.matchConfig(item, dir, seed), null, 2))
    const tripwireFile = path.join(dir, 'tripwire.jsonl')
    this.tripwire.arm(tripwireFile)

    const llm = config.minecollab.llm
    const env = {
      ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1',
      STEVEX_PILLAGER_DELIVERY_STRATEGY: item.arm === 'B' && item.case === 6 ? '1' : '0',
      OPENAI_BASE_URL: this.tripwire.url, OPENAI_API_BASE: this.tripwire.url, DEEPSEEK_API_BASE: this.tripwire.url,
      OPENAI_API_KEY: 'tripwire-not-a-key', DEEPSEEK_API_KEY: 'tripwire-not-a-key', OPENROUTER_API_KEY: 'tripwire-not-a-key',
    }
    if (item.arm === 'A') {
      env.PILLAGER_LLM_API_KEY = apiKey(config.minecollab)
      env.PILLAGER_LLM_EXTRA = JSON.stringify({ baseUrl: llm.openaiBaseUrl, headers: { 'User-Agent': llm.userAgent },
        sessionHeader: llm.sessionHeader, usageLog: path.join(dir, 'llm-usage.jsonl'), label: 'A' })
    }

    this.abortController = new AbortController()
    const startedAt = new Date()
    this.current = { itemId: item.id, key: matchKey(item.case, item.arm, item.repeat), case: item.case, arm: item.arm, repeat: item.repeat,
      attempt, dir: path.basename(dir), short: c.short, startedAt: startedAt.toISOString() }
    this.status = 'running'
    this.changed()

    const log = fs.openSync(path.join(dir, 'run.log'), 'a')
    const child = spawn(config.pillagerbench.python, ['-W', 'ignore', 'main.py', '-cd', dir, '-cn', 'match'],
      { cwd: config.pillagerbench.root, env, stdio: ['ignore', log, log], windowsHide: true })
    const exited = new Promise(resolve => child.on('exit', code => resolve(code)))
    const abortSignal = this.abortController.signal
    const timeoutMs = config.match.matchTimeoutSec * 1000
    const reason = await Promise.race([
      exited.then(code => ({ kind: 'exit', code })),
      sleep(timeoutMs).then(() => ({ kind: 'timeout' })),
      new Promise(resolve => abortSignal.addEventListener('abort', () => resolve({ kind: 'abort' }), { once: true })),
    ])
    if (reason.kind !== 'exit') { killTree(child.pid); await Promise.race([exited, sleep(15000)]) }
    fs.closeSync(log)

    const episodes = store.readEpisodes(dir, c.scenario, config.match.episodes)
    const complete = episodes.length === config.match.episodes
    const outcome = reason.kind === 'abort' ? 'aborted'
      : reason.kind === 'timeout' ? 'infra_error'
      : complete ? 'completed'
      : reason.code !== 0 ? 'infra_error' : 'incomplete'
    const usageFile = item.arm === 'A' ? path.join(dir, 'llm-usage.jsonl') : path.join(dir, 'logs', 'scenario0', 'stevex', 'llm-usage.jsonl')
    const tripwire = this.tripwire.arm(null)
    const endedAt = new Date()
    const record = {
      schema: 'pillagerbench-match/1', case: item.case, scenario: c.scenario, opponent: c.opponent, arm: item.arm, agent: config.arms[item.arm].agent,
      repeat: item.repeat, attempt, seed, outcome,
      error: outcome === 'infra_error' ? (reason.kind === 'timeout' ? `比赛超过 ${config.match.matchTimeoutSec} 秒未结束` : `PillagerBench 退出码 ${reason.code}，完成 ${episodes.length}/${config.match.episodes} 局；见 run.log`) : null,
      startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), elapsedSec: Math.round((endedAt - startedAt) / 1000),
      episodes, usage: summarizeUsage(usageFile), usageLog: path.relative(dir, usageFile).replace(/\\/g, '/'),
      tripwire, tripwireTainted: tripwire.length > 0,
      deliveryStrategy: env.STEVEX_PILLAGER_DELIVERY_STRATEGY === '1',
      run: { machine: this.machine, code: exp.manifest.code },
    }
    if (record.tripwireTainted) this.notice(`${this.current.key}：有 ${tripwire.length} 次请求打到了 OpenAI 绊线（${tripwire[0].path}），该场结果需复核`, 'error')
    fs.writeFileSync(path.join(dir, 'match.json'), JSON.stringify(record, null, 2))
    return record
  }

  /** Live view of the running match: episodes finished and the latest score sample of the current episode. */
  live() {
    if (!this.current) return null
    const dir = path.join(this.exp.dir, 'matches', this.current.dir)
    const base = path.join(dir, 'logs', 'scenario0')
    let episode = null, finished = 0, sample = null
    for (let i = 0; i < this.config.match.episodes; i++) {
      if (!fs.existsSync(path.join(base, `episode${i}`))) break
      episode = i
      if (fs.existsSync(path.join(base, `episode${i}`, 'trial.json'))) finished = i + 1
    }
    if (episode != null) {
      try {
        const lines = fs.readFileSync(path.join(base, `episode${episode}`, 'rewards', 'score_curve.jsonl'), 'utf8').trim().split('\n')
        sample = JSON.parse(lines.at(-1))
      } catch {}
    }
    return { ...this.current, episode, finished, sample }
  }

  state() {
    return { benchmark: 'pillagerbench', experiment: this.exp.name, machine: this.machine, wanted: this.wanted, status: this.status, message: this.message,
      current: this.live(), queue: this.queue.items.map(({ id, case: no, arm, repeat, rerun, running }) => ({ id, case: no, arm, repeat, rerun, running,
        short: caseOf(no).short })), notices: this.notices.slice(-50) }
  }

  async close() { this.abort(); if (this.loopPromise) await this.loopPromise; await this.tripwire?.close() }
}

module.exports = { Runner, MAX_ATTEMPTS, CASES }
