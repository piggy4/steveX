// PillagerBench experiment storage, mirroring benchmarks/minecollab/harness/store.js.
//
// Layout of runs/benchmark/pillagerbench/<name>/
//   manifest.json                 code/data hashes at creation (+ recorded changes), seed, sanitised config, versions
//   queue.json                    the persistent run queue (runner.js)
//   matches/<NN>-<arm>-r<k>-a<n>/ one attempt of match (case NN, arm, repeat k): match.yaml (Hydra config),
//                                 run.log, llm-usage.jsonl (arm A), logs/scenario0/... (PillagerBench output incl.
//                                 per-episode trial.json and, for arm B, stevex/), match.json (this module's record)
//   summary.json / .md            regenerated after every match
//
// A match is "executed" once one attempt completed all its episodes (outcome 'completed'); infra_error, aborted and
// incomplete attempts do not count and are flagged (⚠). The counted result is the first executed attempt.
// Episode validity (trial.json) is reported per episode; invalid episodes are excluded from the means, not hidden.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const mc = require('../../minecollab/harness/config')
const { CASES, ARMS, MATCH_DIR, matchDirName, caseOf, scale } = require('./catalog')

const ROOT = path.resolve(__dirname, '..')
const NOT_EXECUTED = new Set(['infra_error', 'aborted', 'incomplete', null, undefined])

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }

/** config.json resolved, plus the MineCollab config for the shared LLM settings (no secrets loaded here). */
function loadConfig() {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'))
  config.root = ROOT
  config.pillagerbench.root = path.resolve(ROOT, config.pillagerbench.root)
  config.pillagerbench.python = path.resolve(config.pillagerbench.root, config.pillagerbench.python)
  config.minecollab = mc.loadConfig()
  config.stevexRoot = config.minecollab.stevex.root
  return config
}

// ── Code freeze ──
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'logs', 'outputs'])
function walk(dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p)); else out.push(p)
  }
  return out
}
function hashFiles(base, rels) {
  const h = crypto.createHash('sha256')
  const files = rels.flatMap(rel => {
    const p = path.join(base, rel)
    if (!fs.existsSync(p)) return []
    return fs.statSync(p).isDirectory() ? walk(p) : [p]
  }).sort()
  for (const f of files) h.update(path.relative(base, f).replace(/\\/g, '/')).update('\0')
    .update(fs.readFileSync(f).toString('latin1').replace(/\r\n/g, '\n')).update('\0')
  return h.digest('hex').slice(0, 16)
}
/**
 * What a match's behaviour depends on. The PillagerBench server folder is hashed selectively: the original worlds and
 * server.jar count, the per-episode copy ("world"), ops.json, logs and generated server.properties do not.
 */
function codeHashes(config) {
  const pb = config.pillagerbench.root
  const benchDir = path.join(pb, 'bench')
  const benchFiles = fs.existsSync(benchDir) ? fs.readdirSync(benchDir).filter(f => f.endsWith('.py')).map(f => `bench/${f}`) : []
  return {
    benchmark: hashFiles(config.root, ['harness', 'arms', 'config.json']),
    pillagerbench: hashFiles(pb, [...benchFiles, 'agents', 'scenarios', 'voyager', 'main.py', 'api_keys.py', 'requirements.lock',
      'configs/agents', 'bench/mc_server/mc_server.py', 'bench/mc_server/server_properties_template']),
    pillagerbenchWorlds: hashFiles(pb, ['bench/mc_server/Mushroom War', 'bench/mc_server/Dash and Dine', 'bench/mc_server/server.jar']),
    stevex: hashFiles(config.stevexRoot, ['src', 'package.json']),
    stevexArm: hashFiles(config.minecollab.root, ['arms/stevex.js', 'arms/stevex-entry.js', 'harness/config.js']),
  }
}

// ── Experiments ──
const experimentsRoot = config => path.resolve(config.root, '../../runs/benchmark/pillagerbench')
const VALID_NAME = /^[A-Za-z0-9_.-]{1,40}$/
function experimentDir(config, name) {
  if (!VALID_NAME.test(name)) throw new Error(`实验名只能用字母、数字、_ . -（1–40 个字符）：${name}`)
  return path.join(experimentsRoot(config), name)
}
function listExperiments(config) {
  const root = experimentsRoot(config)
  if (!fs.existsSync(root)) return []
  return fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(root, e.name, 'manifest.json')))
    .map(e => ({ name: e.name, created: readJson(path.join(root, e.name, 'manifest.json'))?.created || null }))
}
function sanitizedConfig(config) {
  const { llm } = config.minecollab
  return { pillagerbench: { mcPort: config.pillagerbench.mcPort, serverVersion: config.pillagerbench.serverVersion }, match: config.match,
    arms: config.arms, llm: { model: llm.model, openaiBaseUrl: llm.openaiBaseUrl, sessionHeader: llm.sessionHeader, userAgent: llm.userAgent } }
}
function versions(config) {
  const first = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return (r.stdout || r.stderr || '').split('\n')[0].trim() || null }
  return { node: process.version, java: first('java', ['-version']), python: first(config.pillagerbench.python, ['--version']),
    pillagerbenchCommit: first('git', ['-C', config.pillagerbench.root, 'rev-parse', '--short', 'HEAD']),
    pillagerbenchDirty: Boolean(spawnSync('git', ['-C', config.pillagerbench.root, 'status', '--porcelain'], { encoding: 'utf8' }).stdout?.trim()),
    stevexCommit: first('git', ['-C', config.stevexRoot, 'rev-parse', '--short', 'HEAD']) }
}
function openExperiment(config, name, { create = false } = {}) {
  const dir = experimentDir(config, name)
  const manifestFile = path.join(dir, 'manifest.json')
  let manifest = readJson(manifestFile)
  if (!manifest) {
    if (!create) throw new Error(`实验 "${name}" 不存在`)
    fs.mkdirSync(path.join(dir, 'matches'), { recursive: true })
    manifest = { benchmark: 'pillagerbench', name, created: new Date().toISOString(), seed: config.seed, code: codeHashes(config),
      config: sanitizedConfig(config), versions: versions(config), codeChanges: [] }
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2))
  }
  if (manifest.benchmark !== 'pillagerbench') throw new Error(`"${name}" 不是 PillagerBench 实验`)
  return { name, dir, manifest }
}
function codeChanges(config, exp) {
  const now = codeHashes(config)
  return { now, changed: Object.keys(now).filter(k => now[k] !== exp.manifest.code[k]) }
}
function acceptCodeChange(config, exp) {
  const { now, changed } = codeChanges(config, exp)
  if (!changed.length) return
  exp.manifest.codeChanges.push({ at: new Date().toISOString(), afterMatches: matchAttempts(exp).length, changed, from: exp.manifest.code, to: now })
  exp.manifest.code = now
  fs.writeFileSync(path.join(exp.dir, 'manifest.json'), JSON.stringify(exp.manifest, null, 2))
}
function takeCurrentCode(config, exp) {
  exp.manifest.code = codeHashes(config)
  fs.writeFileSync(path.join(exp.dir, 'manifest.json'), JSON.stringify(exp.manifest, null, 2))
}

// ── Matches ──
/** Every attempt directory: { dir, case, arm, repeat, attempt, record (match.json or null while running) }. */
function matchAttempts(exp) {
  const root = path.join(exp.dir, 'matches')
  if (!fs.existsSync(root)) return []
  return fs.readdirSync(root).map(d => {
    const m = MATCH_DIR.exec(d)
    return m && { dir: d, case: Number(m[1]), arm: m[2], repeat: Number(m[3]), attempt: Number(m[4]), record: readJson(path.join(root, d, 'match.json')) }
  }).filter(Boolean).sort((a, b) => a.case - b.case || a.arm.localeCompare(b.arm) || a.repeat - b.repeat || a.attempt - b.attempt)
}
const executed = a => a.record && !NOT_EXECUTED.has(a.record.outcome)
/** key "NN-arm-rk" -> { executed, counted, attempts, warn, running } */
function matchStates(exp) {
  const groups = new Map()
  for (const a of matchAttempts(exp)) {
    const key = `${a.case}|${a.arm}|${a.repeat}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(a)
  }
  const out = new Map()
  for (const [key, attempts] of groups) {
    const counted = attempts.find(executed) || null
    out.set(key, { executed: Boolean(counted), counted, attempts,
      warn: attempts.some(a => a.record && NOT_EXECUTED.has(a.record.outcome)), running: attempts.some(a => !a.record) })
  }
  return out
}
const stateKey = (no, arm, repeat) => `${no}|${arm}|${repeat}`
function isExecuted(exp, no, arm, repeat) { return Boolean(matchStates(exp).get(stateKey(no, arm, repeat))?.executed) }
function nextAttempt(exp, no, arm, repeat) {
  const list = matchStates(exp).get(stateKey(no, arm, repeat))?.attempts || []
  return (list.at(-1)?.attempt || 0) + 1
}
const matchDir = (exp, no, arm, repeat, attempt) => path.join(exp.dir, 'matches', matchDirName(no, arm, repeat, attempt))

// ── Episode results (from PillagerBench's per-episode trial.json) ──
/** Normalised episode result for the red team (the arm under test). */
function episodeResult(trial, scenario) {
  const k = scale(scenario)
  const final = trial?.score?.final || {}
  const red = final.red_team, blue = final.blue_team
  const known = typeof red === 'number' && typeof blue === 'number'
  const legacy = trial?.score?.legacy_final || null
  return {
    episode: trial?.episode ?? null, valid: Boolean(trial?.valid), invalidReasons: trial?.invalid_reasons || ['no trial.json'],
    red: known ? red : null, blue: known ? blue : null,
    P: known ? red * k : null, opp: known ? blue * k : null, D: known ? (red - blue) * k : null,
    win: known ? (red > blue ? 1 : red === blue ? 0.5 : 0) : null,
    legacyRed: legacy?.red_team ?? null, legacyBlue: legacy?.blue_team ?? null,
    unstuck: trial?.audit?.unstuck_teleports || {},
    externalSay: (trial?.audit?.external_say_commands || []).length,
    agentCodeCommands: (trial?.audit?.agent_code_commands || []).length,
  }
}
function readEpisodes(dir, scenario, episodes) {
  const out = []
  for (let i = 0; i < episodes; i++) {
    const file = path.join(dir, 'logs', 'scenario0', `episode${i}`, 'trial.json')
    if (fs.existsSync(file)) out.push(episodeResult(readJson(file), scenario))
  }
  return out
}

// ── Rows and summary ──
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
function brief(a) {
  if (!a?.record) return null
  const r = a.record
  const valid = (r.episodes || []).filter(e => e.valid)
  return { dir: a.dir, attempt: a.attempt, outcome: r.outcome, episodes: (r.episodes || []).length, validEpisodes: valid.length,
    meanP: mean(valid.map(e => e.P)), meanD: mean(valid.map(e => e.D)), winRate: mean(valid.map(e => e.win)),
    elapsedSec: r.elapsedSec ?? null, cost: r.usage?.listCost ?? null, calls: r.usage?.chatCalls ?? null }
}
/** One row per (case, repeat) with both arms' counted results. */
function matchRows(config, exp) {
  const states = matchStates(exp)
  const rows = []
  for (const c of CASES) for (let repeat = 1; repeat <= config.match.repeats; repeat++) {
    const arms = {}
    for (const arm of ARMS) {
      const s = states.get(stateKey(c.case, arm, repeat)) || { executed: false, counted: null, attempts: [], warn: false, running: false }
      arms[arm] = { executed: s.executed, warn: s.warn, running: s.running, attempts: s.attempts.length, result: brief(s.counted) }
    }
    const status = arms.A.executed && arms.B.executed ? 'both' : arms.A.executed ? 'A' : arms.B.executed ? 'B' : 'none'
    rows.push({ ...c, repeat, status, A: arms.A, B: arms.B })
  }
  return rows
}

function summarize(config, exp) {
  const rows = matchRows(config, exp)
  const attempts = new Map(matchAttempts(exp).map(a => [a.dir, a]))
  const groups = {}
  const learning = {} // arm|scenario -> per-episode-index D lists
  const paired = []
  for (const row of rows) {
    for (const arm of ARMS) {
      const r = row[arm].result
      if (!r) continue
      const record = attempts.get(r.dir).record
      const g = groups[`${arm}|${row.case}`] ||= { arm, case: row.case, short: row.short, matches: 0, episodes: 0, valid: 0, P: [], D: [], win: [],
        cost: 0, calls: 0, rateLimited: 0, unstuck: 0, externalSay: 0 }
      g.matches++
      g.cost += record.usage?.listCost || 0; g.calls += record.usage?.chatCalls || 0; g.rateLimited += record.usage?.rateLimited || 0
      for (const e of record.episodes || []) {
        g.episodes++
        g.unstuck += Object.values(e.unstuck || {}).reduce((a, b) => a + b, 0)
        g.externalSay += e.externalSay || 0
        if (!e.valid) continue
        g.valid++; g.P.push(e.P); g.D.push(e.D); g.win.push(e.win)
        const l = learning[`${arm}|${row.scenario}`] ||= []
        ;(l[e.episode] ||= []).push(e.D)
      }
    }
    if (row.A.result && row.B.result && row.A.result.meanD != null && row.B.result.meanD != null) {
      paired.push({ case: row.case, repeat: row.repeat, A: row.A.result.meanD, B: row.B.result.meanD, diff: row.B.result.meanD - row.A.result.meanD })
    }
  }
  const counts = { none: 0, A: 0, B: 0, both: 0 }
  for (const row of rows) counts[row.status]++
  const summary = {
    updated: new Date().toISOString(), matches: rows.length * 2, counts,
    groups: Object.values(groups).map(g => ({ ...g, meanP: mean(g.P), meanD: mean(g.D), winRate: mean(g.win), P: undefined, D: undefined, win: undefined })),
    learning: Object.fromEntries(Object.entries(learning).map(([k, l]) => [k, l.map(xs => mean(xs || []))])),
    paired, pairedMeanDiff: mean(paired.map(p => p.diff)),
    flags: { warned: rows.flatMap(r => ARMS.filter(a => r[a].warn).map(a => `#${r.case} ${a} r${r.repeat}`)) },
    codeChanges: exp.manifest.codeChanges.length,
  }
  fs.writeFileSync(path.join(exp.dir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(exp.dir, 'summary.md'), summaryMarkdown(config, summary))
  return summary
}

function summaryMarkdown(config, s) {
  const f = (x, d = 2) => x == null ? '-' : x.toFixed(d)
  const lines = ['# PillagerBench 实验进度与结果', '', `更新时间：${s.updated}`, '',
    `进度：共 ${s.matches / 2} 个（编号, 重复）；两臂都完成 ${s.counts.both}，只有 A ${s.counts.A}，只有 B ${s.counts.B}，未执行 ${s.counts.none}。`, '',
    '分数单位：D&D 已 ÷10。均值只算有效局。', '',
    '| 臂 | 编号 | 场数 | 有效局/总局 | 平均得分 P | 平均分差 D | 胜率 | 模型调用 | 被限流 | 费用（list） | /tp 脱困 | B 臂 say / 尝试 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|']
  for (const g of s.groups.sort((a, b) => a.case - b.case || a.arm.localeCompare(b.arm))) {
    lines.push(`| ${config.arms[g.arm].label} | #${g.case} ${g.short} | ${g.matches} | ${g.valid}/${g.episodes} | ${f(g.meanP)} | ${f(g.meanD)} | ${f(g.winRate)} | ${g.calls} | ${g.rateLimited} | $${g.cost.toFixed(2)} | ${g.unstuck} | ${g.arm === 'B' ? g.externalSay : '-'} |`)
  }
  lines.push('', '**配对比较（同一编号、同一重复、同一种子；D_B − D_A）**', '',
    s.paired.length ? `共 ${s.paired.length} 对，平均 ${f(s.pairedMeanDiff)}` : '还没有两臂都完成的配对。', '',
    '**学习曲线（第 1–5 局的平均 D）**', '')
  for (const [k, l] of Object.entries(s.learning)) lines.push(`- ${k}：${l.map(x => f(x)).join(' → ')}`)
  lines.push('', `**需要关注的场次（⚠ 未计入）**：${s.flags.warned.length ? s.flags.warned.join('；') : '无'}`)
  if (s.codeChanges) lines.push('', `> 实验期间记录过 ${s.codeChanges} 次代码改动，见 manifest.json。`)
  return lines.join('\n') + '\n'
}

module.exports = { ROOT, loadConfig, codeHashes, experimentsRoot, listExperiments, openExperiment, codeChanges, acceptCodeChange,
  takeCurrentCode, matchAttempts, matchStates, isExecuted, nextAttempt, matchDir, readEpisodes, episodeResult, matchRows, summarize,
  readJson, caseOf }
