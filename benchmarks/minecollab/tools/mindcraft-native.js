#!/usr/bin/env node
// Run ONE MineCollab task with mindcraft's own (native) task runtime: mindcraft agents set up the
// task themselves via OP chat commands and judge themselves. Used for P0 smoke tests and the P1
// native baseline; formal comparisons use the neutral referee instead.
//
// Usage: node tools/mindcraft-native.js --task-path <json> --task-id <id> --template <profile>
//        [--out <dir>] [--grace-sec 120]
// The benchmark server must already be running with the right world loaded.
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { connectRcon } = require('../harness/rcon')
const { agentNames } = require('../harness/tasks')
const { summarizeUsage } = require('../harness/usage')
const { prepare, startProcess, killTree } = require('../arms/mindcraft')

function args() {
  const out = {}
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1]
  for (const key of ['task-path', 'task-id', 'template']) if (!out[key]) throw new Error(`Missing --${key}`)
  return out
}

/**
 * Run one task natively. opts: { taskPath, taskId, template, out?, graceSec? }. Resolves to the result
 * record (also written to <out>/result.json). The server must already be running with the task's world.
 */
async function runNativeTask(config, opts) {
  const taskPath = path.resolve(opts.taskPath)
  const task = JSON.parse(fs.readFileSync(taskPath, 'utf8'))[opts.taskId]
  if (!task) throw new Error(`Task ${opts.taskId} not in ${taskPath}`)
  const names = agentNames(task.agent_count || 1)
  const outDir = path.resolve(opts.out || path.join(config.root, '../../runs/benchmark/native', `${Date.now()}-${opts.taskId}`))
  fs.mkdirSync(outDir, { recursive: true })
  const { env, usageLog } = prepare(config, { names, template: opts.template, outDir })
  const started = Date.now()
  const { child } = startProcess(config, { taskPath, taskId: opts.taskId, env, outDir })
  console.log(`mindcraft pid ${child.pid}; agents ${names.join(', ')}; out ${outDir}`)

  // Native mode: mindcraft agents run /give, /clear, /tp themselves, so they need OP.
  const rcon = await connectRcon(config.server.rcon)
  const opped = new Set()
  const opTimer = setInterval(async () => {
    try {
      const list = await rcon.command('list')
      for (const name of names) if (!opped.has(name) && list.includes(name)) { await rcon.command(`op ${name}`); opped.add(name) }
    } catch {}
  }, 500)

  const hardLimitMs = ((task.timeout || 300) + Number(opts.graceSec || 120)) * 1000
  const exit = await new Promise(resolve => {
    const timer = setTimeout(() => { killTree(child.pid); resolve({ code: null, reason: 'hard_timeout' }) }, hardLimitMs)
    child.on('exit', code => { clearTimeout(timer); resolve({ code, reason: 'exited' }) })
  })
  clearInterval(opTimer)
  killTree(child.pid)
  for (const name of names) { try { await rcon.command(`deop ${name}`) } catch {} }
  rcon.close()

  const result = { taskId: opts.taskId, taskPath, agents: names, timeoutSec: task.timeout || 300, wallMs: Date.now() - started, exit, scores: {} }
  for (const name of names) {
    const botDir = path.join(config.mindcraft.root, 'bots', name)
    try {
      fs.cpSync(botDir, path.join(outDir, 'bots', name), { recursive: true })
      const memory = fs.readFileSync(path.join(botDir, 'memory.json'), 'utf8')
      const match = memory.match(/Task ended with score\s*:\s*([\d.]+)/)
      result.scores[name] = match ? Number(match[1]) : null
    } catch { result.scores[name] = null }
  }
  result.usage = summarizeUsage(usageLog)
  result.outDir = outDir
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2))
  return result
}

async function main() {
  const opts = args()
  const result = await runNativeTask(loadConfig(), { taskPath: opts['task-path'], taskId: opts['task-id'],
    template: opts.template, out: opts.out, graceSec: opts['grace-sec'] })
  console.log(JSON.stringify(result))
}

module.exports = { runNativeTask, summarizeUsage, agentNames }
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
