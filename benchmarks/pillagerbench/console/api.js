// PillagerBench part of the experiment console, mounted by benchmarks/minecollab/console/server.js under /api/pb/.
// Same conventions as the MineCollab console: read-only towards run data except through the runner; secrets
// (the provider key) are redacted from everything returned to the page.
const fs = require('node:fs')
const path = require('node:path')
const { apiKey } = require('../../minecollab/harness/config')
const { parseSequence } = require('../../minecollab/console/public/sequence')
const { stevexEvents, trialInput } = require('../../minecollab/console/adapter')
const { matchLiveEvents } = require('./live_log')
const store = require('../harness/store')
const { Runner } = require('../harness/runner')
const { CASES, ARMS, caseOf, MATCH_DIR } = require('../harness/catalog')

const DEFAULT_EXPERIMENT = 'main'

function createPbConsole({ otherBusy = () => false } = {}) {
  const config = store.loadConfig()
  let runner = null
  let runnerError = null
  const listeners = []
  const open = (name, create) => {
    const next = new Runner(config, name, { create, otherBusy })
    for (const [event, fn] of listeners) next.on(event, fn)
    return next
  }
  try { runner = open(DEFAULT_EXPERIMENT, true) } catch (error) { runnerError = error.message }
  const secrets = []
  try { secrets.push(apiKey(config.minecollab)) } catch {}
  const redact = text => { let s = String(text ?? ''); for (const v of secrets) if (v && v.length >= 6) s = s.split(v).join('***'); return s }
  const need = () => { if (!runner) throw new Error(runnerError || 'PillagerBench 实验未打开'); return runner }

  const matchPath = dir => {
    if (!MATCH_DIR.test(dir || '')) throw new Error('无效的比赛目录')
    return path.join(need().exp.dir, 'matches', dir)
  }
  const numbers = (spec, max, label) => {
    const { segments, errors } = parseSequence(spec, max)
    if (segments.some(s => s.lane != null)) errors.push(`${label}里不能用 @ 指定工位（PillagerBench 只有一个串行工位）`)
    if (errors.length) throw new Error(errors.join('；'))
    return [...new Set(segments.flatMap(s => s.nos))]
  }
  const selection = body => ({
    cases: numbers(body.cases, CASES.length, '编号'),
    repeats: numbers(body.repeats, config.match.repeats, '重复'),
    arms: (body.arms && body.arms.length ? body.arms : ARMS).filter(a => ARMS.includes(a)),
    rerun: Boolean(body.rerun),
  })

  /** Per-episode detail of one match attempt: score curve (downsampled), audit, B-arm goal delivery and events. */
  function matchDetail(dir) {
    const root = matchPath(dir)
    const record = store.readJson(path.join(root, 'match.json'))
    const m = MATCH_DIR.exec(dir)
    const c = caseOf(Number(m[1]))
    const episodes = []
    for (let i = 0; i < config.match.episodes; i++) {
      const base = path.join(root, 'logs', 'scenario0', `episode${i}`)
      if (!fs.existsSync(base)) break
      const trial = store.readJson(path.join(base, 'trial.json'))
      let curve = []
      try {
        curve = fs.readFileSync(path.join(base, 'rewards', 'score_curve.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
          .filter(s => s.t <= (config.match.episodeTimeoutSec + 5) * 1000)
          .map(s => ({ t: Math.round(s.t / 100) / 10, red: s.scores?.Scores?.red_team ?? null, blue: s.scores?.Scores?.blue_team ?? null,
            legacyRed: s.scores?.LegacyScores?.red_team ?? null, legacyBlue: s.scores?.LegacyScores?.blue_team ?? null }))
      } catch {}
      const team = store.readJson(path.join(base, 'stevex_team.json'))
      episodes.push({ episode: i, result: trial ? store.episodeResult(trial, c.scenario) : null, curve, audit: trial?.audit || null,
        startedAt: trial?.started_at ?? null, endedAt: trial?.ended_at ?? null,
        stevex: team && { connectSec: team.connect_s, goalDelaySec: team.goals?.delay_s, cancel: team.end?.cancel, cancelDelaySec: team.end?.cancel_delay_s } })
    }
    return { dir, case: c, arm: m[2], repeat: Number(m[3]), attempt: Number(m[4]), record, episodes, scale: c.scenario === 'Dash and Dine' ? 0.1 : 1 }
  }

  /** steveX events of one episode (arm B), cut to that episode's wall-clock window. */
  function episodeEvents(dir, episode) {
    const root = matchPath(dir)
    const trial = store.readJson(path.join(root, 'logs', 'scenario0', `episode${episode}`, 'trial.json'))
    const stevexDir = path.join(root, 'logs', 'scenario0', 'stevex')
    if (!fs.existsSync(path.join(stevexDir, 'events.jsonl'))) return { events: [], note: 'A 臂的模型输入输出见该场目录下的 run.log 与 llm-usage.jsonl' }
    const start = (trial?.started_at || 0) * 1000
    const end = (trial?.ended_at || Date.now() / 1000) * 1000
    const events = stevexEvents(stevexDir).filter(e => { const at = Date.parse(e.at); return at >= start - 5000 && at <= end + 5000 })
      .map(e => ({ ...e, t: Math.round((Date.parse(e.at) - start) / 100) / 10, text: redact(e.text), cmd: e.cmd ? redact(e.cmd) : e.cmd }))
    return { events }
  }

  const actions = {
    'POST /api/pb/experiment': body => {
      if (runner?.busy()) throw new Error('当前实验还在运行，先暂停或中止再切换')
      const next = open(body.name, Boolean(body.create))
      runner?.removeAllListeners()
      runner = next; runnerError = null
      return { ok: true }
    },
    'POST /api/pb/queue/preview': body => {
      const plan = need().plan(selection(body))
      return { total: plan.items.length, alreadyQueued: plan.alreadyQueued, alreadyExecuted: plan.alreadyExecuted,
        items: plan.items.slice(0, 60).map(i => `#${i.case}${i.arm} r${i.repeat}`) }
    },
    'POST /api/pb/queue/add': body => need().addToQueue(selection(body)),
    'POST /api/pb/queue/remove': body => { need().removeItems(body.ids || []); return { ok: true } },
    'POST /api/pb/queue/move': body => { need().moveItem(body.id, body.delta); return { ok: true } },
    'POST /api/pb/queue/clear': () => { need().clearQueue(); return { ok: true } },
    'POST /api/pb/run/start': body => { need().start({ acceptCodeChange: Boolean(body.acceptCodeChange) }); return { ok: true } },
    'POST /api/pb/run/pause': () => { need().pauseAfterCurrent(); return { ok: true } },
    'POST /api/pb/run/abort': () => { need().abort(); return { ok: true } },
  }
  const queries = {
    'GET /api/pb/state': () => {
      const r = need()
      const rows = store.matchRows(config, r.exp)
      const counts = { none: 0, A: 0, B: 0, both: 0 }
      for (const row of rows) counts[row.status]++
      return { ...r.state(), counts, totalPairs: rows.length, experiments: store.listExperiments(config), busy: r.busy(),
        cases: CASES, repeats: config.match.repeats, episodes: config.match.episodes, arms: config.arms }
    },
    'GET /api/pb/rows': () => store.matchRows(config, need().exp),
    'GET /api/pb/summary': () => store.summarize(config, need().exp),
    'GET /api/pb/match': q => matchDetail(q.get('dir')),
    'GET /api/pb/events': q => episodeEvents(q.get('dir'), Number(q.get('episode') || 0)),
    // Live log of a match (the running one when dir is omitted): run.log of both arms plus steveX events of arm B,
    // incremental by cursor. running = keep polling.
    'GET /api/pb/live': q => {
      const r = need()
      const current = r.current
      const dir = q.get('dir') || current?.dir
      if (!dir) return { dir: null, running: false, events: [], cursor: {} }
      const root = matchPath(dir)
      const record = store.readJson(path.join(root, 'match.json'))
      const running = current?.dir === dir
      const startedAt = running ? current.startedAt : record?.startedAt || fs.statSync(root).birthtime.toISOString()
      const { events, cursor } = matchLiveEvents(root, startedAt, { log: q.get('log'), sx: q.get('sx') }, redact)
      return { dir, running, startedAt, arm: MATCH_DIR.exec(dir)[2], outcome: record?.outcome ?? null, events, cursor }
    },
    'GET /api/pb/input': q => ({ text: redact(trialInput(path.join(matchPath(q.get('dir')), 'logs', 'scenario0', 'stevex'), q.get('ref')) ?? '（找不到这次调用的输入）') }),
  }

  return {
    queries, actions,
    get runner() { return runner },
    on(event, fn) { listeners.push([event, fn]); runner?.on(event, fn) },
    busy: () => Boolean(runner?.busy()),
  }
}

module.exports = { createPbConsole }
