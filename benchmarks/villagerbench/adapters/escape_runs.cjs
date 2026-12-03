const { rcon } = require('./rcon.cjs')
const API = (process.env.PANEL_URL || 'http://127.0.0.1:8090')
const GOAL = '你被关在一个 3×3 的橡木木板房间里，西侧（x=19）中间有一扇橡木门。打开门并走出房间，走到 x 小于 19 的位置，完成后报告。'

function walls () {
  const cmds = []
  for (let x = 19; x <= 23; x++) for (let z = 9; z <= 13; z++) {
    const onEdge = (x === 19 || x === 23 || z === 9 || z === 13)
    if (!onEdge || (x === 19 && z === 11)) continue
    for (const y of [-60, -59]) cmds.push(`setblock ${x} ${y} ${z} minecraft:oak_planks replace`)
  }
  cmds.push('setblock 19 -60 11 minecraft:oak_door[half=lower,facing=east,hinge=left] replace')
  cmds.push('setblock 19 -59 11 minecraft:oak_door[half=upper,facing=east,hinge=left] replace')
  return cmds
}
const reset = () => rcon([...walls(), 'clear steveX-1', 'tp steveX-1 21.5 -60 11.5', 'gamemode survival steveX-1', 'time set day'])

async function run (trial) {
  await reset()
  const body = { message: GOAL, mode: 'continuous', operation: 'new', limits: { maxCalls: 24, maxDurationMs: 240000 } }
  const t0 = Date.now()
  const r = await fetch(API + '/api/agents/steveX-1/planner/message', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body)
  })
  const start = await r.json()
  if (!start.ok) return { trial, error: start.error || 'start failed' }
  let task = null
  while (Date.now() - t0 < 260000) {
    await new Promise(r => setTimeout(r, 2000))
    const s = await (await fetch(API + '/api/status?agent=steveX-1')).json()
    task = s.agents[0].brain.task
    if (task && task.status !== 'running') break
  }
  const wall = (Date.now() - t0) / 1000
  const pos = await rcon(['data get entity steveX-1 Pos'])
  const escaped = /Pos: \[(-?[\d.]+)d/.exec(pos.join(' ')) ? Number(/Pos: \[(-?[\d.]+)d/.exec(pos.join(' '))[1]) < 19 : null
  return {
    trial, wall: Number(wall.toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps,
    tokens: task?.metrics?.usage?.total_tokens, modelMs: Math.round(task?.metrics?.modelMs || 0),
    escaped, pos: pos.join(' ').slice(0, 120)
  }
}

;(async () => {
  const results = []
  for (let i = 1; i <= 2; i++) { results.push(await run(i)) ; console.log(JSON.stringify(results.at(-1))) }
  console.log('SUMMARY ' + JSON.stringify({ runs: results.length, escaped: results.filter(r => r.escaped).length }))
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
