#!/usr/bin/env node
// P1 native baseline: run several MineCollab tasks with mindcraft's own runtime, one fresh world and
// one fresh server per trial. Results go to runs/benchmark/native-batch/<ts>/ (summary.json + per-task dirs).
//
// Usage: node tools/native-batch.js --task-path <json> --template <profile> --world Forest
//        [--ids id1,id2,...] [--every 2] [--limit 10] [--grace-sec 120]
// Without --ids, tasks are taken in file order, every Nth one, up to --limit.
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { restoreWorld, startServer } = require('../harness/server')
const { runNativeTask } = require('./mindcraft-native')

function args() {
  const out = {}
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1]
  for (const key of ['task-path', 'template', 'world']) if (!out[key]) throw new Error(`Missing --${key}`)
  return out
}

function pickIds(taskPath, opts) {
  if (opts.ids) return opts.ids.split(',').map(s => s.trim()).filter(Boolean)
  const all = Object.keys(JSON.parse(fs.readFileSync(taskPath, 'utf8')))
  const every = Number(opts.every || 1)
  return all.filter((_, i) => i % every === 0).slice(0, Number(opts.limit || all.length))
}

async function main() {
  const opts = args()
  const config = loadConfig()
  const taskPath = path.resolve(opts['task-path'])
  const ids = pickIds(taskPath, opts)
  const batchDir = path.join(config.root, '../../runs/benchmark/native-batch', new Date().toISOString().replace(/[:.]/g, '-'))
  fs.mkdirSync(batchDir, { recursive: true })
  const summary = { taskPath, template: opts.template, world: opts.world, model: config.llm.model, started: new Date().toISOString(), trials: [] }
  const save = () => fs.writeFileSync(path.join(batchDir, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(`batch ${batchDir}: ${ids.length} tasks`)

  for (const [i, taskId] of ids.entries()) {
    const out = path.join(batchDir, `${String(i).padStart(2, '0')}-${taskId}`)
    fs.mkdirSync(out, { recursive: true })
    let server = null
    let trial
    try {
      restoreWorld(config, opts.world)
      server = await startServer(config, { logFile: path.join(out, 'server.log') })
      trial = await runNativeTask(config, { taskPath, taskId, template: opts.template, out, graceSec: opts['grace-sec'] })
    } catch (error) {
      trial = { taskId, infraError: error.message }
    } finally {
      if (server) await server.stop()
    }
    summary.trials.push(trial)
    save()
    const scores = trial.scores ? Object.values(trial.scores) : []
    console.log(`[${i + 1}/${ids.length}] ${taskId} scores=${JSON.stringify(scores)} wall=${Math.round((trial.wallMs || 0) / 1000)}s ` +
      `exit=${trial.exit?.reason ?? 'n/a'}${trial.infraError ? ' INFRA ' + trial.infraError : ''}`)
  }
  const done = summary.trials.filter(t => !t.infraError)
  summary.finished = new Date().toISOString()
  summary.successes = done.filter(t => Object.values(t.scores).some(s => s >= 1)).length
  summary.completed = done.length
  save()
  console.log(`done: ${summary.successes}/${summary.completed} succeeded (${ids.length - done.length} infra errors)`)
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
