const fs = require('node:fs')
const { spawn } = require('node:child_process')
const API = process.env.PANEL_URL || 'http://127.0.0.1:8090'
const VA = process.env.VILLAGER_DIR
const PY = process.env.PYTHON || 'python'
const OUT = process.env.OUT || './official_scores.jsonl'
const blue = JSON.parse(fs.readFileSync(VA + '/data/building_blue_print.json', 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))
function coords (i) {
  const e = blue[i]; const xoff = -Math.floor(e.size[0] / 2) - 8
  return e.blocks.filter(b => !['air', 'water', 'lava'].includes(b.name)).map(b => ({ name: b.name, x: b.position[0] + xoff, y: b.position[1] - 60, z: b.position[2] }))
}
function scores () { try { return JSON.parse(fs.readFileSync(VA + '/data/score.json', 'utf8')) } catch { return [] } }
async function run (idx) {
  const blocks = coords(idx)
  const log = fs.openSync(VA + '/official720-' + idx + '.log', 'w')
  const judge = spawn(PY, ['env/build_judger.py', '--idx', String(idx), '--host', process.env.MC_HOST || '127.0.0.1', '--port', String(process.env.MC_PORT), '--agent_names', 'steveX-1', '--task_name', 'official720-' + idx, '--mc_version', '1.19.2'], { cwd: VA, stdio: ['ignore', log, log] })
  await sleep(22000)
  const before = scores().length
  const spec = blocks.map(b => `(${b.x},${b.y},${b.z}) ${b.name}`).join('；')
  const t0 = Date.now()
  await fetch(API + '/api/agents/steveX-1/planner/message', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ message: `按清单放置方块：${spec}。材料在附近箱子或背包里。全部放好后报告。`, mode: 'continuous', operation: 'new', limits: { maxCalls: 200, maxDurationMs: 720000 } }) })
  let task = null
  while (Date.now() - t0 < 740000) { await sleep(3000); const s = await (await fetch(API + '/api/status?agent=steveX-1')).json(); task = s.agents[0].brain.task; if (task && task.status !== 'running') break }
  const wall = (Date.now() - t0) / 1000
  await sleep(30000)
  const after = scores().slice(before)
  const last = after[after.length - 1] || null
  try { judge.kill() } catch {}
  return { idx, blocks: blocks.length, wall_s: Number(wall.toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps, tokens: task?.metrics?.usage?.total_tokens, samples: after.length, score: last }
}
;(async () => {
  fs.writeFileSync(OUT, '')
  for (const idx of [0, 1, 2, 3]) { const r = await run(idx); fs.appendFileSync(OUT, JSON.stringify(r) + '\n'); console.log(JSON.stringify(r)) }
  console.log('DONE')
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
