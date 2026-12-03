const { rcon } = require('./rcon.cjs')
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')
const API = (process.env.PANEL_URL || 'http://127.0.0.1:8090')
const GOAL = '在坐标 (10, -60, 10) 放置 1 个 cut_sandstone；再在它正上方 (10, -59, 10) 放置 1 个 terracotta；最后在最上方 (10, -58, 10) 放置 1 个 torch。三格都放好后报告完成。'

function checkBlocks () {
  return new Promise((resolve) => {
    const bot = mineflayer.createBot({ host: process.env.MC_HOST || '127.0.0.1', port: Number(process.env.MC_PORT), username: 'ref' + Date.now() % 10000, version: '1.19.2', auth: 'offline' })
    const timer = setTimeout(() => { try { bot.quit() } catch {} ; resolve(null) }, 20000)
    bot.once('spawn', () => {
      const pts = [[10,-60,10],[10,-59,10],[10,-58,10],[11,-59,10]]
      const out = pts.map(([x,y,z]) => { const b = bot.blockAt(new Vec3(x,y,z)); return `${x},${y},${z}=${b ? b.name : '?'}` })
      clearTimeout(timer); bot.quit(); resolve(out)
    })
    bot.on('error', () => { clearTimeout(timer); resolve(null) })
  })
}

const resetBuild = () => rcon([
  'setblock 10 -60 10 air', 'setblock 10 -59 10 air', 'setblock 10 -58 10 air', 'setblock 11 -59 10 air',
  'clear steveX-1', 'tp steveX-1 10.5 -60 6.5', 'gamemode survival steveX-1', 'time set day',
  'give steveX-1 cut_sandstone 1', 'give steveX-1 terracotta 1', 'give steveX-1 torch 1'
])

async function run (trial) {
  await resetBuild()
  const body = { message: GOAL, mode: 'continuous', operation: 'new', limits: { maxCalls: 32, maxDurationMs: 300000 } }
  const t0 = Date.now()
  const start = await (await fetch(API + '/api/agents/steveX-1/planner/message', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body)
  })).json()
  if (!start.ok) return { trial, error: start.error }
  let task = null
  while (Date.now() - t0 < 320000) {
    await new Promise(r => setTimeout(r, 2000))
    const s = await (await fetch(API + '/api/status?agent=steveX-1')).json()
    task = s.agents[0].brain.task
    if (task && task.status !== 'running') break
  }
  const blocks = await checkBlocks()
  return { trial, wall: Number(((Date.now() - t0) / 1000).toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps, tokens: task?.metrics?.usage?.total_tokens, modelMs: Math.round(task?.metrics?.modelMs || 0), blocks }
}

;(async () => {
  const out = []
  for (let i = 1; i <= 2; i++) { const r = await run(i); out.push(r); console.log(JSON.stringify(r)) }
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
