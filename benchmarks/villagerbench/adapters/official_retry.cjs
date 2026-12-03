const fs = require('node:fs')
const { spawn, execSync } = require('node:child_process')
const API = process.env.PANEL_URL || 'http://127.0.0.1:8090'
const VA = process.env.VILLAGER_DIR
const PY = process.env.PYTHON || 'python'
const PAPER_LOG = process.env.PAPER_LOG || './paper-run.log'
const OUT = process.env.OUT || './official_retry.jsonl'
const blue = JSON.parse(fs.readFileSync(VA + '/data/building_blue_print.json', 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))
function coords (i) { const e = blue[i]; const xoff = -Math.floor(e.size[0] / 2) - 8; return e.blocks.filter(b => !['air','water','lava'].includes(b.name)).map(b => ({ name: b.name, x: b.position[0] + xoff, y: b.position[1] - 60, z: b.position[2] })) }
function cleanup () {
  try { execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match \'build_judger\' -or $_.CommandLine -match \'pydeps.*javascript.*bridge\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"', { stdio: 'ignore', timeout: 30000 }) } catch {}
}
function scoreEntries () { try { return JSON.parse(fs.readFileSync(VA + '/data/score.json', 'utf8')) } catch { return [] } }
function setupSeen (sinceBytes) { const s = fs.readFileSync(PAPER_LOG, 'utf8'); const tail = s.slice(sinceBytes); return tail.includes('build_judge issued server command') }
async function run (idx) {
  cleanup(); await sleep(1500)
  const logPath = VA + '/retry-' + idx + '.log'
  const fd = fs.openSync(logPath, 'w')
  const sizeBefore = fs.statSync(PAPER_LOG).size
  const judge = spawn(PY, ['-u', 'env/build_judger.py', '--idx', String(idx), '--host', process.env.MC_HOST || '127.0.0.1', '--port', String(process.env.MC_PORT), '--agent_names', 'steveX-1', '--task_name', 'retry-' + idx, '--mc_version', '1.19.2'], { cwd: VA, stdio: ['ignore', fd, fd] })
  let ready = false
  for (let i = 0; i < 45; i++) { await sleep(2000); if (setupSeen(sizeBefore)) { ready = true; break } }
  const blocks = coords(idx)
  const spec = blocks.map(b => `(${b.x},${b.y},${b.z}) ${b.name}`).join('；')
  const t0 = Date.now()
  await fetch(API + '/api/agents/steveX-1/planner/message', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ message: `按清单放置方块：${spec}。材料在附近箱子或背包里。全部放好后报告。`, mode: 'continuous', operation: 'new', limits: { maxCalls: 200, maxDurationMs: 720000 } }) })
  let task = null
  while (Date.now() - t0 < 740000) { await sleep(3000); const s = await (await fetch(API + '/api/status?agent=steveX-1')).json(); task = s.agents[0].brain.task; if (task && task.status !== 'running') break }
  const wall = (Date.now() - t0) / 1000
  await sleep(30000)
  const entries = scoreEntries().filter(e => new Date(e.time.replace(' ', 'T')) .getTime() >= t0 - 5000)
  const last = entries[entries.length - 1] || null
  try { execSync('taskkill /PID ' + judge.pid + ' /T /F', { stdio: 'ignore' }) } catch { try { judge.kill() } catch {} }
  return { idx, setup_ready: ready, blocks: blocks.length, wall_s: Number(wall.toFixed(1)), status: task?.status, calls: task?.calls, tokens: task?.metrics?.usage?.total_tokens, samples: entries.length, score: last }
}
;(async () => {
  fs.writeFileSync(OUT, '')
  for (const idx of [1, 2]) { const r = await run(idx); fs.appendFileSync(OUT, JSON.stringify(r) + '\n'); console.log(JSON.stringify(r)) }
  console.log('DONE')
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
