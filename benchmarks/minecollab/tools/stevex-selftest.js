#!/usr/bin/env node
// Arm B self-test without any LLM call: launches the steveX arm on a construction task, checks that the
// task-provided blueprint queries are registered and answer like mindcraft's, then checks clean shutdown.
// Usage: node tools/stevex-selftest.js
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { connectRcon } = require('../harness/rcon')
const { restoreWorld, startServer, sleep } = require('../harness/server')
const { setupTrial, seedFor } = require('../harness/setup')
const { loadTask, agentNames, worldFor } = require('../harness/tasks')
const arm = require('../arms/stevex')

const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) process.exitCode = 1 }

async function main() {
  const config = loadConfig()
  const file = path.join(config.tasks.root, 'construction_tasks/test/2_agents_distributed_tasks.json')
  const id = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))[0]
  const task = loadTask(file, id)
  const names = agentNames(task.agent_count)
  const outDir = path.join(config.root, '../../runs/benchmark/selftest', `stevex-${Date.now()}`)
  fs.mkdirSync(outDir, { recursive: true })
  console.log(`=== ${id} -> ${outDir}`)

  restoreWorld(config, worldFor(task))
  const server = await startServer(config, { logFile: path.join(outDir, 'server.log') })
  const rcon = await connectRcon(config.server.rcon)
  const agents = await arm.launch(config, { task, names, outDir, timeoutSec: 60 })
  const base = `http://127.0.0.1:${config.stevex.webPort}`
  const command = async (name, text) => (await (await fetch(`${base}/api/agents/${name}/command`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: text }) })).json())
  try {
    await setupTrial(rcon, task, names, { seed: seedFor(id) })
    await sleep(3000) // let the clients receive the cleared area

    const catalog = await (await fetch(`${base}/api/commands`)).json()
    const taskCategory = catalog.categories.find(c => c.id === 'task')
    check('blueprint queries registered in their own catalog category',
      taskCategory?.commands.map(c => c.name).join(',') === 'blueprint,checkblueprint', JSON.stringify(taskCategory?.commands.map(c => c.usage)))
    check('blueprint queries visible to the Brain by default', catalog.commands.filter(c => c.category === 'task').every(c => c.llmDefaultVisible))

    const overview = await command(names[0], 'blueprint')
    check('blueprint -> level start coordinates', overview.ok && /Level 0: Start at coordinates X: -?\d+, Y: -?\d+, Z: -?\d+/.test(overview.output), overview.output?.slice(0, 120))
    const grid = await command(names[0], 'blueprint 0')
    check('blueprint 0 -> placement grid', grid.ok && grid.output.includes('[\n['), grid.output?.slice(0, 80).replace(/\n/g, '\\n'))

    const level = task.blueprint.levels[0]
    const solid = []
    level.placement.forEach((row, dz) => row.forEach((b, dx) => { if (b !== 'air') solid.push({ b, x: level.coordinates[0] + dx, y: level.coordinates[1], z: level.coordinates[2] + dz }) }))
    const places = text => (text.match(/^Place /gm) || []).length
    let res = await command(names[1], 'checkblueprint 0')
    check('checkblueprint 0 on empty area lists every block of level 0', places(res.output) === solid.length, `${places(res.output)} of ${solid.length}`)

    await rcon.command(`setblock ${solid[0].x} ${solid[0].y} ${solid[0].z} ${solid[0].b}`)
    await sleep(1500)
    res = await command(names[1], 'checkblueprint 0')
    check('placing one block removes exactly that fix', places(res.output) === solid.length - 1, `${places(res.output)}`)

    res = await command(names[1], 'checkblueprint 99')
    check('out-of-range level is rejected', !res.ok)
  } finally {
    const started = Date.now()
    const detail = await agents.stop()
    check('graceful shutdown', !agents.alive() && Date.now() - started < 20000, `${Date.now() - started}ms`)
    check('final agent status recorded', Array.isArray(detail.agents) && detail.agents.length === names.length)
    rcon.close()
    await server.stop()
  }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
