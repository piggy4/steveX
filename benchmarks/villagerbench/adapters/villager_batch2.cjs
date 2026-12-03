const fs = require('node:fs')
const { rcon } = require('./rcon.cjs')
const mineflayer = require('mineflayer')
const { Vec3 } = require('vec3')
const API = (process.env.PANEL_URL || 'http://127.0.0.1:8090')
const DATA = process.env.VILLAGER_DATA || './blueprint_description_all.json'
const OUT = process.env.OUT || './villager_batch.jsonl'
const tasks = JSON.parse(fs.readFileSync(DATA, 'utf8'))

function expand (spec) {
  const out = []
  const matM = /material:\s*(\S+)/.exec(spec)
  if (!matM) return out
  const material = matM[1]
  // start/end boxes
  const boxRe = /start:\[\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s*\]\s*end:\[\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s*\]/g
  let m, consumed = spec
  while ((m = boxRe.exec(spec))) {
    const [x1, y1, z1, x2, y2, z2] = m.slice(1).map(Number)
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
        for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) out.push({ material, x, y, z })
    consumed = consumed.replace(m[0], '')
  }
  // remaining plain triples
  const ptRe = /\[\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s*\]/g
  while ((m = ptRe.exec(consumed))) out.push({ material, x: +m[1], y: +m[2], z: +m[3] })
  return out
}
function parseTask (specs) {
  const out = []
  for (const s of specs) {
    // 可能是 "[material:... positions:[...]]" 也可能是 "material: ... position: [..]"
    const flat = s.replace(/^\[|\]$/g, '')
    if (flat.includes('positions:')) out.push(...expand(flat))
    else {
      const pos = /position:\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\]/.exec(s)
      const mat = /material:\s*(\S+)/.exec(s)
      if (pos && mat) out.push({ material: mat[1], x: +pos[1], y: +pos[2], z: +pos[3] })
      else if (mat) out.push(...expand(s))
    }
  }
  // 去重 + 上限
  const seen = new Set(), uniq = []
  for (const b of out) { const k = `${b.x},${b.y},${b.z}`; if (!seen.has(k)) { seen.add(k); uniq.push(b) } }
  return uniq.slice(0, 40)
}
function checkBlocks (blocks) {
  return new Promise(resolve => {
    const bot = mineflayer.createBot({ host: process.env.MC_HOST || '127.0.0.1', port: Number(process.env.MC_PORT), username: 'ref' + Date.now() % 100000, version: '1.19.2', auth: 'offline' })
    const timer = setTimeout(() => { try { bot.quit() } catch {}; resolve(null) }, 20000)
    bot.once('spawn', () => {
      const got = blocks.map(b => { const blk = bot.blockAt(new Vec3(b.x, b.y, b.z)); return { ...b, actual: blk ? blk.name : null } })
      clearTimeout(timer); bot.quit(); resolve(got)
    })
    bot.on('error', () => { clearTimeout(timer); resolve(null) })
  })
}
async function setup (blocks) {
  const cmds = ['clear steveX-1', 'tp steveX-1 -8.5 -60 0.5', 'gamemode survival steveX-1', 'time set day']
  for (const b of blocks) cmds.push(`setblock ${b.x} ${b.y} ${b.z} minecraft:air replace`)
  const need = {}
  for (const b of blocks) need[b.material] = (need[b.material] || 0) + 1
  for (const [item, count] of Object.entries(need)) cmds.push(`give steveX-1 minecraft:${item} ${count}`)
  await rcon(cmds)
}
async function runTask (id, blocks) {
  await setup(blocks)
  const spec = blocks.map(b => `(${b.x},${b.y},${b.z}) ${b.material}`).join('；')
  const goal = `按蓝图在以下位置放方块：${spec}。全部放好后报告完成。`
  const t0 = Date.now()
  const start = await (await fetch(API + '/api/agents/steveX-1/planner/message', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ message: goal, mode: 'continuous', operation: 'new', limits: { maxCalls: 20, maxDurationMs: 180000 } })
  })).json()
  if (!start.ok) return { id, error: start.error || 'start failed' }
  let task = null
  while (Date.now() - t0 < 200000) {
    await new Promise(r => setTimeout(r, 2000))
    const s = await (await fetch(API + '/api/status?agent=steveX-1')).json()
    task = s.agents[0].brain.task
    if (task && task.status !== 'running') break
  }
  const check = await checkBlocks(blocks)
  const matched = check ? check.filter(c => c.actual === c.material).length : 0
  return { id, wall: Number(((Date.now() - t0) / 1000).toFixed(1)), status: task?.status, calls: task?.calls, steps: task?.steps,
    tokens: task?.metrics?.usage?.total_tokens, modelMs: Math.round(task?.metrics?.modelMs || 0),
    blocks: blocks.length, matched, ok: matched === blocks.length,
    detail: check ? check.map(c => `${c.x},${c.y},${c.z}:${c.actual}${c.actual === c.material ? '' : '(want ' + c.material + ')'}`).join(' | ').slice(0, 400) : 'verify failed' }
}
;(async () => {
  const done = new Set()
  if (fs.existsSync(OUT)) for (const line of fs.readFileSync(OUT, 'utf8').split('\n')) { try { done.add(JSON.parse(line).id) } catch {} }
  const ids = Object.keys(tasks).filter(k => /^task_\d+$/.test(k)).sort((a, b) => +a.split('_')[1] - +b.split('_')[1]).slice(0, 24).filter(id => !done.has(id))
  console.log('remaining=' + ids.length)
  for (const id of ids) {
    const blocks = parseTask(tasks[id])
    if (!blocks.length) { console.log(JSON.stringify({ id, skipped: 'unparsable' })); continue }
    const r = await runTask(id, blocks)
    fs.appendFileSync(OUT, JSON.stringify(r) + '\n')
    console.log(JSON.stringify({ id: r.id, ok: r.ok, matched: r.matched, blocks: r.blocks, calls: r.calls, tokens: r.tokens }))
  }
  console.log('DONE')
})().catch(e => { console.log('ERR ' + e.message); process.exit(1) })
