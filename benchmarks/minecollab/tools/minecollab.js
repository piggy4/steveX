#!/usr/bin/env node
// Entry for the MineCollab experiment (run-minecollab.bat calls this).
//   node tools/minecollab.js              check/prepare the environment, then open the web console (default)
//   node tools/minecollab.js setup        only check/prepare the environment
//   node tools/minecollab.js status       print the summary of an experiment
//   node tools/minecollab.js run          headless: queue tasks and run them with the configured lanes
// Options: --name <experiment> (default main)
//   run:   --tasks "<sequence>" (default: every task; same syntax as the console, e.g. "3-28, 40 @2; 101-200")
//          --types techtree,cooking,construction   --accept-code-change   --no-setup
const { spawn } = require('node:child_process')
const { loadConfig } = require('../harness/config')
const { runSetup } = require('../harness/setup-env')
const store = require('../harness/store')
const { Runner } = require('../harness/runner')
const { parseSequence } = require('../console/public/sequence')

function args(argv) {
  const out = { command: 'console' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { out.command = a; continue }
    const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    if (['acceptCodeChange', 'noSetup', 'noBrowser'].includes(key)) out[key] = true
    else out[key] = argv[++i]
  }
  return out
}

function openBrowser(url) {
  try { spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore' }).unref() } catch {}
}

async function consoleMode(opts) {
  const { startConsole } = require('../console/server')
  let started
  try { started = await startConsole(loadConfig()) } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    const url = `http://127.0.0.1:${loadConfig().console?.port || 8096}/`
    console.log(`\n控制台已经在运行（${url}），已在浏览器中打开。`)
    if (!opts.noBrowser) openBrowser(url)
    return
  }
  console.log(`\n实验控制台已启动：${started.url}`)
  console.log('请在浏览器里操作。实验运行期间不要关闭这个窗口；关闭窗口会立即中止正在运行的试次。')
  if (!opts.noBrowser) openBrowser(started.url)
  const runner = () => started.app.runner
  const onNotice = (text, level) => console.log(`[${new Date().toLocaleTimeString()}] ${level === 'error' ? '错误：' : level === 'warn' ? '注意：' : ''}${text}`)
  let watched = null
  setInterval(() => { if (watched !== runner()) { watched?.off('notice', onNotice); watched = runner(); watched.on('notice', onNotice) } }, 1000).unref()
  process.on('SIGINT', async () => {
    console.log('\n正在中止所有工位并清理进程……')
    runner().abort()
    const deadline = Date.now() + 60000
    while (runner().busy() && Date.now() < deadline) await new Promise(r => setTimeout(r, 500))
    process.exit(0)
  })
}

async function runMode(config, opts) {
  const name = opts.name || 'main'
  const runner = new Runner(config, name, { create: true })
  const max = store.catalog(config).length
  const { segments, errors } = parseSequence(opts.tasks || '', max)
  if (errors.length) throw new Error(errors.join('；'))
  const types = opts.types ? opts.types.split(',') : null
  const byNo = new Map(store.catalog(config).map(e => [e.no, e]))
  for (const s of segments) {
    const nos = s.nos.filter(no => !types || types.includes(byNo.get(no).type))
    const r = runner.addToQueue(nos, { lane: s.lane })
    console.log(`加入队列 ${r.added} 个任务${s.lane ? `（工位 ${s.lane}）` : ''}；已在队列 ${r.alreadyQueued}，已执行过 ${r.alreadyExecuted}`)
  }
  runner.on('notice', (text, level) => console.log(`${level === 'info' ? '' : level === 'error' ? '错误：' : '注意：'}${text}`))
  runner.on('trial', ({ lane, no, arm, record: r }) => console.log(`[工位 ${lane}] #${no} ${arm} → ${r.outcome}${r.success ? '（成功）' : ''} · ` +
    `${r.elapsedSec == null ? '-' : Math.round(r.elapsedSec) + 's'}${r.usage?.listCost != null ? ` · $${r.usage.listCost.toFixed(3)}` : ''}`))
  process.on('SIGINT', () => { console.log('\n中止中……'); runner.abort() })
  try { runner.start(null, { acceptCodeChange: Boolean(opts.acceptCodeChange) }) } catch (error) {
    if (error.code === 'CODE_CHANGED') { console.log(`${error.message}。确认要在新代码上继续，请加 --accept-code-change。`); return }
    throw error
  }
  await new Promise(resolve => {
    const check = () => {
      const lanes = [...runner.lanes.values()]
      const done = !runner.queue.items.length && lanes.every(l => !l.current)
      const stopped = lanes.every(l => !l.loop)
      if (done || stopped) { runner.pauseAfterCurrent(); resolve() }
    }
    runner.on('change', check); runner.on('lane-stopped', check); check()
  })
  while (runner.busy()) await new Promise(r => setTimeout(r, 300))
  const s = store.summarize(config, runner.exp)
  console.log(`\n结束。两臂都执行过 ${s.counts.both}/${s.tasks}。结果见 ${runner.exp.dir}\\summary.md`)
}

async function main() {
  const opts = args(process.argv.slice(2))
  const config = loadConfig()
  if (opts.command === 'status') {
    const exp = store.openExperiment(config, opts.name || 'main')
    store.summarize(config, exp)
    console.log(require('node:fs').readFileSync(require('node:path').join(exp.dir, 'summary.md'), 'utf8'))
    return
  }
  if (!['console', 'run', 'setup'].includes(opts.command)) throw new Error(`未知命令 ${opts.command}（可用：console、run、setup、status）`)
  // A console that is already running owns the benchmark processes: never run setup (which cleans up
  // leftover processes) underneath it — just show it.
  const url = `http://127.0.0.1:${config.console?.port || 8096}/`
  const running = await fetch(url + 'api/state', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false)
  if (running) {
    if (opts.command === 'console') { console.log(`控制台已经在运行（${url}），已在浏览器中打开。`); if (!opts.noBrowser) openBrowser(url); return }
    console.log(`控制台正在运行（${url}）。请在控制台里操作，或先关闭它再使用命令行。`); process.exitCode = 1; return
  }
  if (!opts.noSetup && !runSetup(config)) { console.log('\n环境还没准备好，请按上面的提示处理后重新运行。'); process.exitCode = 1; return }
  if (opts.command === 'setup') { console.log('\n环境已就绪。'); return }
  if (opts.command === 'run') return runMode(loadConfig(), opts)
  return consoleMode(opts)
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
