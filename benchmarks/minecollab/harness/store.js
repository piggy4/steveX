// Experiment storage: the numbered task catalog, experiment folders, the code-freeze manifest, trial records
// and the summary. Pure bookkeeping — running trials is runner.js's job.
//
// Layout of runs/benchmark/minecollab/<name>/
//   manifest.json            code/data hashes at creation (+ recorded changes), sanitised config, versions
//   queue.json               the persistent run queue (runner.js)
//   trials/<NNN>-<arm>-a<k>/ one attempt of task #NNN by one arm: trial.json + every log of that run
//   summary.json / .md       regenerated after every trial
//
// Status of a task: an arm has "executed" it once one attempt ended with a real outcome (success, timeout,
// agents_exited, agents_stopped). infra_error and aborted attempts do not count and are only flagged (⚠).
// The counted result of an arm is its first executed attempt; later reruns are kept but not counted.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { loadTestSet, loadTask, timeoutSec } = require('./tasks')

const ARMS = ['mindcraft', 'stevex']
const SEED = 20261203
const NOT_EXECUTED = new Set(['infra_error', 'aborted', null, undefined])

// ── Numbered catalog: #1–#352 in test-set order (crafting → cooking → construction, file order inside) ──
let catalogCache = null
const kindOf = (type, taskId) => type === 'cooking' && taskId.endsWith('hells_kitchen') ? 'hells_kitchen' : type
function targetText(task) {
  if (task.type === 'construction') return `blueprint ${task.blueprint?.levels?.length || 0} levels`
  const t = task.target
  if (typeof t === 'string') return `${task.number_of_target || 1}× ${t}`
  if (Array.isArray(t)) return t.map(x => typeof x === 'string' ? x : Object.keys(x).join('+')).join(' | ')
  if (t && typeof t === 'object') return Object.entries(t).map(([k, v]) => `${v}× ${k}`).join(', ')
  return ''
}
function catalog(config) {
  if (catalogCache) return catalogCache
  catalogCache = loadTestSet(config.tasks.root).map((t, i) => {
    const task = loadTask(t.taskPath, t.taskId)
    return { no: i + 1, file: t.file, taskId: t.taskId, type: task.type, kind: kindOf(task.type, t.taskId),
      agents: task.agent_count || 1, target: targetText(task), timeoutSec: timeoutSec(task) }
  })
  return catalogCache
}
function taskByNo(config, no) {
  const entry = catalog(config)[no - 1]
  if (!entry) throw new Error(`没有编号为 #${no} 的任务（共 ${catalog(config).length} 个）`)
  return { entry, taskPath: path.join(config.tasks.root, entry.file), task: loadTask(path.join(config.tasks.root, entry.file), entry.taskId) }
}

// ── Hashes for the code freeze ──
function walk(dir, skip = new Set(['node_modules', '.git'])) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p, skip)); else out.push(p)
  }
  return out
}
function hashPaths(base, rels) {
  const h = crypto.createHash('sha256')
  const files = rels.flatMap(rel => { const p = path.join(base, rel); return fs.existsSync(p) && fs.statSync(p).isDirectory() ? walk(p) : fs.existsSync(p) ? [p] : [] }).sort()
  // Line endings are normalised so a checkout with autocrlf hashes like the original.
  for (const f of files) h.update(path.relative(base, f).replace(/\\/g, '/')).update('\0').update(fs.readFileSync(f).toString('latin1').replace(/\r\n/g, '\n')).update('\0')
  return h.digest('hex').slice(0, 16)
}
/** What a trial's behaviour depends on. The console (console/) is not part of it: it only starts and shows runs. */
function codeHashes(config) {
  const mindcraftStamp = (() => { try { return JSON.parse(fs.readFileSync(path.join(config.mindcraft.root, 'node_modules/.minecollab-setup.json'), 'utf8')) } catch { return {} } })()
  return {
    benchmark: hashPaths(config.root, ['harness', 'arms', 'patches', 'config.json']),
    tasks: hashPaths(config.root, ['tasks']),
    stevex: hashPaths(config.stevex.root, ['src', 'package.json']),
    mindcraft: hashPaths(config.mindcraft.root, ['src', 'main.js', 'settings.js', 'package.json', 'profiles']),
    mindcraftMineflayer: mindcraftStamp.mineflayer || null,
  }
}

// ── Experiments ──
const experimentsRoot = config => path.resolve(config.root, '../../runs/benchmark/minecollab')
const legacyExperimentsRoot = config => path.resolve(config.root, '../../runs/benchmark/experiments')
const VALID_NAME = /^[A-Za-z0-9_.-]{1,40}$/
function experimentDir(config, name) {
  if (!VALID_NAME.test(name)) throw new Error(`实验名只能用字母、数字、_ . -（1–40 个字符）：${name}`)
  if (name === '.' || name === '..') throw new Error('Invalid experiment name')
  const current = path.join(experimentsRoot(config), name)
  const legacy = path.join(legacyExperimentsRoot(config), name)
  const exists = dir => fs.existsSync(path.join(dir, 'manifest.json'))
  if (exists(current) && exists(legacy)) throw new Error(`Experiment "${name}" exists in both locations: ${current}; ${legacy}`)
  return exists(legacy) ? legacy : current
}
function listExperiments(config) {
  const roots = [experimentsRoot(config), legacyExperimentsRoot(config)]
  const names = new Set(roots.flatMap(root => fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true })
    .filter(e => e.isDirectory() && VALID_NAME.test(e.name) && fs.existsSync(path.join(root, e.name, 'manifest.json'))).map(e => e.name) : []))
  return [...names]
    .map(name => { const m = readJson(path.join(experimentDir(config, name), 'manifest.json')); return { name, created: m?.created || null, format: m?.format || 1, perception: m?.perception || 'text' } })
    .filter(e => e.format === 2)
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }

function sanitizedConfig(config) {
  const { server, llm, mindcraft, stevex } = config
  return { server: { port: server.port, version: server.version, javaArgs: server.javaArgs }, llm: { ...llm, apiKeyFrom: undefined },
    mindcraft: { repo: mindcraft.repo, commit: mindcraft.commit }, stevex: { webPort: stevex.webPort, llmTimeoutMs: stevex.llmTimeoutMs,
      captureMode: stevex.captureMode ?? 'on-demand' } }
}
function versions(config) {
  const java = spawnSync('java', ['-version'], { encoding: 'utf8' }).stderr?.split('\n')[0]?.trim() || null
  const stevexMineflayer = (() => { try { return require(path.join(config.stevex.root, 'node_modules/mineflayer/package.json')).version } catch { return null } })()
  return { node: process.version, java, stevexMineflayer }
}

/** Open (or create) an experiment. Format 2 = numbered tasks + queue; older plan-based folders are refused. */
const PERCEPTIONS = ['text', 'vision-assisted']
function openExperiment(config, name, { create = false, perception } = {}) {
  const dir = experimentDir(config, name)
  const manifestFile = path.join(dir, 'manifest.json')
  let manifest = readJson(manifestFile)
  if (!manifest) {
    if (!create) throw new Error(`实验 "${name}" 不存在`)
    perception = perception || config.stevex.perception || 'text'
    if (!PERCEPTIONS.includes(perception)) throw new Error(`不支持的感知档位：${perception}`)
    fs.mkdirSync(path.join(dir, 'trials'), { recursive: true })
    // perception: steveX's perception mode for every arm-B trial of this experiment, frozen at creation.
    manifest = { format: 2, name, created: new Date().toISOString(), seed: SEED, code: codeHashes(config),
      config: sanitizedConfig(config), versions: versions(config), codeChanges: [], perception }
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2))
  }
  if (create && perception && (manifest.perception || 'text') !== perception) {
    throw new Error(`实验 "${name}" 已存在，且感知档位是 ${manifest.perception || 'text'}，不能按 ${perception} 新建。请换一个实验名。`)
  }
  if (manifest.format !== 2) throw new Error(`实验 "${name}" 是旧格式（按计划顺序编号），控制台不支持。请换一个实验名。`)
  return { name, dir, manifest }
}

/** steveX perception mode of an experiment; experiments created before the field existed are text-only. */
function perceptionOf(exp) { return exp.manifest.perception || 'text' }

/** Keys of codeHashes() that differ from the manifest (the code freeze). */
function codeChanges(config, exp) {
  const now = codeHashes(config)
  return { now, changed: Object.keys(now).filter(k => now[k] !== exp.manifest.code[k]) }
}
function acceptCodeChange(config, exp) {
  const { now, changed } = codeChanges(config, exp)
  if (!changed.length) return
  exp.manifest.codeChanges.push({ at: new Date().toISOString(), afterTrials: countTrials(exp), changed, from: exp.manifest.code, to: now })
  exp.manifest.code = now
  fs.writeFileSync(path.join(exp.dir, 'manifest.json'), JSON.stringify(exp.manifest, null, 2))
}

// ── Trials ──
const pad = no => String(no).padStart(3, '0')
const trialDirName = (no, arm, attempt) => `${pad(no)}-${arm}-a${attempt}`
const TRIAL_DIR = /^(\d{3})-(mindcraft|stevex)-a(\d+)$/

const recordCache = new Map() // trial.json path -> { mtimeMs, size, record }
function readRecord(file) {
  let stat
  try { stat = fs.statSync(file) } catch { return null }
  const hit = recordCache.get(file)
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.record
  const record = readJson(file)
  recordCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, record })
  return record
}

/** Map no -> { mindcraft: [attempt...], stevex: [attempt...] }, attempts sorted; attempt = { dir, attempt, record }. */
function trialsOf(exp) {
  const root = path.join(exp.dir, 'trials')
  const out = new Map()
  if (!fs.existsSync(root)) return out
  for (const d of fs.readdirSync(root)) {
    const m = TRIAL_DIR.exec(d)
    if (!m) continue
    const no = Number(m[1])
    const slot = out.get(no) || { mindcraft: [], stevex: [] }
    slot[m[2]].push({ dir: d, attempt: Number(m[3]), record: readRecord(path.join(root, d, 'trial.json')) })
    out.set(no, slot)
  }
  for (const v of out.values()) for (const arm of ARMS) v[arm].sort((a, b) => a.attempt - b.attempt)
  return out
}
function countTrials(exp) { let n = 0; for (const v of trialsOf(exp).values()) n += v.mindcraft.length + v.stevex.length; return n }

const executed = a => a.record && !NOT_EXECUTED.has(a.record.outcome)
/** { executed, counted (first executed attempt or null), attempts, warn (any infra_error/aborted), running } */
function armState(attempts = []) {
  const counted = attempts.find(executed) || null
  return { executed: Boolean(counted), counted, attempts,
    warn: attempts.some(a => a.record && ['infra_error', 'aborted'].includes(a.record.outcome)),
    running: attempts.some(a => a.record && !a.record.outcome) }
}
function statusOf(m, s) { return m.executed && s.executed ? 'both' : m.executed ? 'mindcraft' : s.executed ? 'stevex' : 'none' }

/** Brief per-attempt result for lists. */
function brief(a) {
  if (!a?.record) return null
  const r = a.record
  return { dir: a.dir, attempt: a.attempt, outcome: r.outcome, success: r.success, score: r.score,
    elapsedSec: r.elapsedSec == null ? null : Math.round(r.elapsedSec), cost: r.usage?.listCost ?? null, calls: r.usage?.chatCalls ?? null,
    lane: r.run?.lane ?? null, laneMode: r.run?.laneMode ?? null, machine: r.run?.machine ?? null }
}

/** One row per catalog task: status and the counted result of each arm. */
function taskRows(config, exp) {
  const trials = trialsOf(exp)
  return catalog(config).map(entry => {
    const t = trials.get(entry.no) || { mindcraft: [], stevex: [] }
    const m = armState(t.mindcraft), s = armState(t.stevex)
    return { ...entry, status: statusOf(m, s),
      mindcraft: { executed: m.executed, warn: m.warn, running: m.running, attempts: m.attempts.length, result: brief(m.counted) },
      stevex: { executed: s.executed, warn: s.warn, running: s.running, attempts: s.attempts.length, result: brief(s.counted) } }
  })
}
function isExecuted(exp, no, arm) { return armState(trialsOf(exp).get(no)?.[arm]).executed }
function nextAttempt(exp, no, arm) { const list = trialsOf(exp).get(no)?.[arm] || []; return (list.at(-1)?.attempt || 0) + 1 }

// ── Summary ──
const KIND_LABEL = { techtree: 'crafting', cooking: 'cooking', hells_kitchen: "Hell's Kitchen", construction: 'construction' }
const ARM_LABEL = { mindcraft: 'A 臂 mindcraft', stevex: 'B 臂 steveX' }

function summarize(config, exp) {
  const rows = taskRows(config, exp)
  const trials = trialsOf(exp)
  const groups = {}
  const conditions = {}
  for (const row of rows) for (const arm of ARMS) {
    const r = row[arm].result
    if (!r) continue
    const record = trials.get(row.no)[arm].find(a => a.dir === r.dir).record
    const g = groups[`${arm}|${row.kind}`] ||= { arm, kind: row.kind, n: 0, success: 0, scoreSum: 0, cost: 0, calls: 0, seconds: 0, rateLimited: 0, outcomes: {} }
    g.n++; g.success += record.success ? 1 : 0; g.scoreSum += record.score || 0
    g.cost += record.usage?.listCost || 0; g.calls += record.usage?.chatCalls || 0; g.seconds += record.elapsedSec || 0
    g.rateLimited += record.usage?.rateLimited || 0
    g.outcomes[record.outcome] = (g.outcomes[record.outcome] || 0) + 1
    const c = `${record.run?.machine || '-'} · ${record.run?.laneMode || 'serial'}`
    conditions[c] = (conditions[c] || 0) + 1
  }
  const pairs = { both: 0, onlyA: 0, onlyB: 0, neither: 0 }
  for (const row of rows) {
    const a = row.mindcraft.result, b = row.stevex.result
    if (!a || !b) continue
    pairs[a.success && b.success ? 'both' : a.success ? 'onlyA' : b.success ? 'onlyB' : 'neither']++
  }
  const label = (row, arm) => `#${row.no} ${arm}`
  const flags = { warned: [], embedFailures: [], shadowDisagree: [], failedGives: [] }
  for (const row of rows) for (const arm of ARMS) {
    if (row[arm].warn) flags.warned.push(label(row, arm))
    const r = row[arm].result
    if (!r) continue
    const record = trials.get(row.no)[arm].find(a => a.dir === r.dir).record
    if (record.usage?.embedFailed > 0) flags.embedFailures.push(label(row, arm))
    if (arm === 'mindcraft' && Array.isArray(record.shadow) && record.type !== 'construction' && record.success !== record.shadow.some(s => s.valid)) flags.shadowDisagree.push(label(row, arm))
    if (record.setup?.failedGives?.length) flags.failedGives.push(`${label(row, arm)}: ${record.setup.failedGives.map(g => g.item).join(',')}`)
  }
  const counts = { none: 0, mindcraft: 0, stevex: 0, both: 0 }
  for (const row of rows) counts[row.status]++
  const summary = { updated: new Date().toISOString(), tasks: rows.length, counts, groups: Object.values(groups), pairs, conditions, flags,
    mixedModes: new Set(Object.keys(conditions).map(c => c.split(' · ')[1])).size > 1 }
  fs.writeFileSync(path.join(exp.dir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(exp.dir, 'summary.md'), summaryMarkdown(summary))
  return summary
}

function summaryMarkdown(s) {
  const pct = (a, b) => b ? `${(100 * a / b).toFixed(1)}%` : '-'
  const lines = [`# MineCollab 实验进度与结果`, '', `更新时间：${s.updated}`, '',
    `进度：共 ${s.tasks} 个任务；两臂都执行过 ${s.counts.both}，只有 mindcraft 执行过 ${s.counts.mindcraft}，只有 stevex 执行过 ${s.counts.stevex}，未执行 ${s.counts.none}。`, '',
    '| 臂 | 任务类别 | 已执行 | 成功 | 成功率 | 平均分 | 平均用时 | 模型调用 | 被限流 | 费用（list） |', '|---|---|---|---|---|---|---|---|---|---|']
  for (const g of s.groups.sort((a, b) => a.kind.localeCompare(b.kind) || a.arm.localeCompare(b.arm))) {
    const avgScore = g.kind === 'construction' ? (g.scoreSum / g.n).toFixed(1) : (g.scoreSum / g.n).toFixed(2)
    lines.push(`| ${ARM_LABEL[g.arm]} | ${KIND_LABEL[g.kind] || g.kind} | ${g.n} | ${g.success} | ${pct(g.success, g.n)} | ${avgScore} | ${Math.round(g.seconds / g.n)}s | ${g.calls} | ${g.rateLimited} | $${g.cost.toFixed(2)} |`)
  }
  lines.push('', '**同一任务两臂都执行过时的配对结果**', '', '| 两臂都成功 | 只有 A 成功 | 只有 B 成功 | 都失败 |', '|---|---|---|---|',
    `| ${s.pairs.both} | ${s.pairs.onlyA} | ${s.pairs.onlyB} | ${s.pairs.neither} |`, '',
    '**运行条件（机器 · 工位模式 → 计入的试次数）**', '', ...Object.entries(s.conditions).map(([c, n]) => `- ${c}：${n}`),
    ...(s.mixedModes ? ['', '> 注意：本实验混用了并行和串行工位，比较用时时请按模式分层。'] : []),
    '', '**需要关注的试次**', '')
  const flagLabels = { warned: '出现过基础设施错误或被中止（⚠，未计入）', embedFailures: 'A 臂嵌入请求失败（few-shot 检索可能降级）',
    shadowDisagree: 'A 臂裁判与 mindcraft 自带判分不一致', failedGives: '初始物品发放失败（任务数据中的旧物品 ID）' }
  for (const [k, label] of Object.entries(flagLabels)) lines.push(`- ${label}：${s.flags[k].length ? s.flags[k].length + ' 个 — ' + s.flags[k].slice(0, 30).join('；') : '无'}`)
  return lines.join('\n') + '\n'
}

module.exports = { ARMS, SEED, KIND_LABEL, ARM_LABEL, catalog, taskByNo, hashPaths, codeHashes, perceptionOf, experimentsRoot, experimentDir, listExperiments,
  openExperiment, codeChanges, acceptCodeChange, trialDirName, trialsOf, armState, taskRows, isExecuted, nextAttempt, summarize, readJson }
