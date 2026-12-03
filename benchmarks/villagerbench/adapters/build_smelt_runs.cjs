const { rcon } = require('./rcon.cjs')
const API = (process.env.PANEL_URL || 'http://127.0.0.1:8090')
const BUILD_GOAL = '在坐标 (10, -60, 10) 放置 1 个 cut_sandstone；再在它正上方 (10, -59, 10) 放置 1 个 terracotta；最后在最上方 (10, -58, 10) 放置 1 个 torch。三格都放好后报告完成。'
const SMELT_GOAL = '在坐标 (10, -60, 12) 放一个 furnace（地面在 y=-61）。然后在熔炉里放入 1 个 beef 和 1 个 coal，等到烧出 1 个 cooked_beef 并取出，完成后报告。'

const resetBuild = () => rcon([
  'setblock 10 -60 10 air', 'setblock 10 -59 10 air', 'setblock 10 -58 10 air', 'setblock 11 -59 10 air',
  'clear steveX-1', 'tp steveX-1 10.5 -60 6.5', 'gamemode survival steveX-1', 'time set day',
  'give steveX-1 cut_sandstone 1', 'give steveX-1 terracotta 1', 'give steveX-1 torch 1'
])
const resetSmelt = () => rcon([
  'setblock 10 -60 12 air', 'clear steveX-1', 'tp steveX-1 10.5 -60 6.5', 'gamemode survival steveX-1', 'time set day',
  'give steveX-1 furnace 1', 'give steveX-1 beef 1', 'give steveX-1 coal 2'
])

async function run (kind, trial) {
  if (kind === 'build') await resetBuild(); else await resetSmelt()
  const body = { message: kind === 'build' ? BUILD_GOAL : SMELT_GOAL, mode: 'continuous', operation: 'new', limits: { maxCalls: 32, maxDurationMs: 300000 } }
  const t0 = Date.now()
  const start = await (await fetch(API + '/api/agents/steveX-1/planner/message', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body)
  })).json()
  if (!start.ok) return { kind, trial, error: start.error || 'start failed' }
  let task = null
  while (Date.now() - t0 < 320000) {
    await new Promise(r => setTimeout(r, 2000))
    const s = await (await fetch(API + '/api/status?agent=steveX-1')).json()
    task = s.agents[0].brain.task
    if (task && task.status !== 'running') break
  }
  const wall = (Date.now() - t0) / 1000
  let verify
  if (kind === 'build') {
    const out = await rcon(['data get block 10 -60 10', 'data get block 10 -59 10', 'data get block 10 -58 10', 'data get block 11 -59 10'])
    verify = out.map(x => x.replace(/.*entity data: |.*block data: /, '').slice(0, 60)).join(' || ')
    const ok = out[0].includes('cut_sandstone') && out[1].includes('terracotta') && out[2].includes('torch') && !out[3].includes('wall_torch')
    verify = { ok, raw: verify }
  } else {
    const out = await rcon(['data get block 10 -60 12', 'data get entity steveX-1 Inventory'])
    const ok = out[0].includes('furnace') && out[1].includes('cooked_beef')
    verify = { ok, raw: out.map(x => x.slice(0, 80)).join(' || ') }
  }
  return { kind, trial, wall: Number(wall.toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps, tokens: task?.metrics?.usage?.total_tokens, modelMs: Math.round(task?.metrics?.modelMs || 0), verify }
}

;(async () => {
  const results = []
  for (const kind of ['build', 'smelt']) for (let i = 1; i <= 2; i++) { const r = await run(kind, i); results.push(r); console.log(JSON.stringify(r)) }
  console.log('SUMMARY ' + JSON.stringify({ build: results.filter(r => r.kind === 'build'), smelt: results.filter(r => r.kind === 'smelt') }))
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
