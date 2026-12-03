const fs = require('node:fs')
const { rcon } = require('./rcon.cjs')
const API = (process.env.PANEL_URL || 'http://127.0.0.1:8090')
const OUT = process.env.OUT || './odyssey_batch.jsonl'
const RC = (cmds) => rcon(cmds, process.env.MC_HOST || '127.0.0.1', Number(process.env.RCON_PORT), process.env.RCON_PASSWORD || '')

async function setup (n, spot) {
  const cmds = ['clear steveX-1', `tp steveX-1 ${spot[0]}.5 160 ${spot[1]}.5`, 'gamemode survival steveX-1', 'time set day']
  for (let i = 0; i < n; i++) cmds.push(`setblock ${spot[0] + 2 + (i % 5)} 160 ${spot[1] + 2 + Math.floor(i / 5)} minecraft:oak_log replace`)
  await RC(cmds)
  return n
}
async function run (trial, n, spot) {
  await setup(n, spot)
  const goal = `在你附近有 ${n} 根橡木原木，走过去把它们全部采集到背包，完成后报告。`
  const t0 = Date.now()
  const start = await (await fetch(API + '/api/agents/steveX-1/planner/message', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ message: goal, mode: 'continuous', operation: 'new', limits: { maxCalls: 20, maxDurationMs: 180000 } })
  })).json()
  if (!start.ok) return { trial, error: start.error }
  let task = null
  while (Date.now() - t0 < 200000) {
    await new Promise(r => setTimeout(r, 2000))
    const s = await (await fetch(API + '/api/status?agent=steveX-1')).json()
    task = s.agents[0].brain.task
    if (task && task.status !== 'running') break
  }
  const inv = (await RC(['data get entity steveX-1 Inventory'])).join(' ')
  const counts = [...inv.matchAll(/id: "minecraft:oak_log", Count: (\d+)b/g)].map(m => +m[1])
  const total = counts.reduce((a, b) => a + b, 0)
  return { trial, n, wall: Number(((Date.now() - t0) / 1000).toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps,
    tokens: task?.metrics?.usage?.total_tokens, modelMs: Math.round(task?.metrics?.modelMs || 0), collected: total, ok: total >= n }
}
;(async () => {
  fs.writeFileSync(OUT, '')
  const plan = [[2, [-8, -2]], [3, [-2, 6]], [5, [4, -6]], [4, [8, 2]]]
  for (let i = 0; i < plan.length; i++) {
    const r = await run(i + 1, plan[i][0], plan[i][1])
    fs.appendFileSync(OUT, JSON.stringify(r) + '\n')
    console.log(JSON.stringify(r))
  }
  console.log('DONE')
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
