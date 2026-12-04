#!/usr/bin/env node
// Run MineCollab tasks under the neutral referee. Output: runs/benchmark/referee/<ts>-<arm>/
// (summary.json + one directory per trial with trial.json, logs and agent records).
//
// Usage: node tools/referee-run.js --arm mindcraft|stevex (--task-path <json> [--ids a,b] [--every N] [--limit N] | --test-set)
//        [--types techtree,cooking,construction] [--trials 1] [--label name]
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { loadTask, loadTestSet } = require('../harness/tasks')
const { runTrial } = require('../harness/referee')

const ARMS = { mindcraft: () => require('../arms/mindcraft'), stevex: () => require('../arms/stevex') }

function args() {
  const out = {}
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '')
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) out[key] = true
    else out[key] = argv[++i]
  }
  if (!ARMS[out.arm]) throw new Error(`--arm must be one of ${Object.keys(ARMS).join(', ')}`)
  if (!out['task-path'] && !out['test-set']) throw new Error('Give --task-path or --test-set')
  return out
}

function selectTasks(config, opts) {
  let entries
  if (opts['test-set']) entries = loadTestSet(config.tasks.root)
  else {
    const taskPath = path.resolve(opts['task-path'])
    entries = Object.keys(JSON.parse(fs.readFileSync(taskPath, 'utf8'))).map(taskId => ({ taskPath, taskId }))
  }
  if (opts.ids) {
    const wanted = new Set(String(opts.ids).split(',').map(s => s.trim()))
    entries = entries.filter(e => wanted.has(e.taskId))
  }
  let tasks = entries.map(e => ({ ...e, task: loadTask(e.taskPath, e.taskId) }))
  if (opts.types) {
    const types = new Set(String(opts.types).split(','))
    tasks = tasks.filter(t => types.has(t.task.type))
  }
  const every = Number(opts.every || 1)
  return tasks.filter((_, i) => i % every === 0).slice(0, Number(opts.limit || tasks.length))
}

async function main() {
  const opts = args()
  const config = loadConfig()
  const arm = ARMS[opts.arm]()
  const tasks = selectTasks(config, opts)
  const trials = Number(opts.trials || 1)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const batchDir = path.join(config.root, '../../runs/benchmark/referee', `${stamp}-${opts.arm}${opts.label ? '-' + opts.label : ''}`)
  fs.mkdirSync(batchDir, { recursive: true })
  const summary = { arm: opts.arm, model: config.llm.model, started: new Date().toISOString(), argv: process.argv.slice(2), trials: [] }
  const save = () => fs.writeFileSync(path.join(batchDir, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(`batch ${batchDir}: ${tasks.length} tasks x ${trials} trials, arm ${opts.arm}`)

  let n = 0
  for (const { taskPath, task } of tasks) {
    for (let trial = 0; trial < trials; trial++) {
      n++
      const outDir = path.join(batchDir, `${String(n).padStart(3, '0')}-${task.task_id}${trials > 1 ? `-t${trial}` : ''}`)
      const r = await runTrial(config, { arm, task, taskPath, outDir, trial })
      const shadowValid = r.shadow?.some(s => s.valid) ?? null
      summary.trials.push({ taskId: r.taskId, type: r.type, trial, outcome: r.outcome, success: r.success, score: r.score,
        elapsedSec: r.elapsedSec, failedGives: r.setup?.failedGives?.length ?? null, shadowValid, usage: r.usage, dir: path.basename(outDir) })
      save()
      console.log(`[${n}/${tasks.length * trials}] ${task.task_id} ${r.outcome} score=${r.score} ` +
        `t=${r.elapsedSec == null ? '-' : Math.round(r.elapsedSec) + 's'} shadow=${shadowValid}${r.error ? ' ERROR ' + r.error.split('\n')[0] : ''}`)
    }
  }
  const valid = summary.trials.filter(t => t.outcome !== 'infra_error')
  summary.finished = new Date().toISOString()
  summary.completed = valid.length
  summary.successes = valid.filter(t => t.success).length
  save()
  console.log(`done: ${summary.successes}/${summary.completed} succeeded (${summary.trials.length - valid.length} infra errors)`)
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
