#!/usr/bin/env node
// Arm B vision self-test without any LLM call: construction trial setup with perception vision-assisted.
// Checks that each renderer reaches its 1.21.1 server through ViaProxy as an operator spectator, survives the
// construction teleport, serves first-person captures to every agent, and that shutdown leaves nothing behind.
// Usage: node tools/stevex-vision-selftest.js [--slots 0,1]   (several slots run at the same time)
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig } = require('../harness/config')
const { connectRcon } = require('../harness/rcon')
const { restoreWorld, startServer, sleep } = require('../harness/server')
const { setupTrial, seedFor } = require('../harness/setup')
const { loadTask, agentNames, worldFor } = require('../harness/tasks')
const { benchmarkProcesses } = require('../harness/processes')
const { prepareSlot } = require('../harness/slots')
const { RENDERER, slotDir } = require('../arms/vision-stack')
const arm = require('../arms/stevex')

let failed = false
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failed = true }

async function runSlot(base, k, task, stamp) {
  const config = prepareSlot(base, k, { xmxGB: 2 })
  const names = agentNames(task.agent_count)
  const tag = `[slot ${k}]`
  const outDir = path.join(base.root, '../../runs/benchmark/selftest', `stevex-vision-${stamp}-slot${k}`)
  fs.mkdirSync(outDir, { recursive: true })
  restoreWorld(config, worldFor(task))
  const server = await startServer(config, { logFile: path.join(outDir, 'server.log') })
  const rcon = await connectRcon(config.server.rcon)
  let agents = null
  const webBase = `http://127.0.0.1:${config.stevex.webPort}`
  const command = async (name, text) => (await (await fetch(`${webBase}/api/agents/${name}/command`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: text }) })).json())
  try {
    const started = Date.now()
    agents = await arm.launch(config, { task, names, outDir, timeoutSec: 60, perception: 'vision-assisted' })
    check(`${tag} vision stack ready before task setup`, true, `${Math.round((Date.now() - started) / 1000)}s`)
    const steveConfig = JSON.parse(fs.readFileSync(path.join(outDir, 'stevex-config.json'), 'utf8'))
    check(`${tag} agents configured for vision-assisted`, steveConfig.agents.every(a => a.brain.vision === true && a.brain.perception === 'vision-assisted'))
    check(`${tag} renderer uses this slot's WebSocket port`, steveConfig.renderer.url.endsWith(':' + config.vision.renderPort), steveConfig.renderer.url)

    await setupTrial(rcon, task, names, { seed: seedFor(task.task_id) })
    await sleep(3000)
    const mode = await rcon.command(`data get entity ${RENDERER} playerGameType`)
    check(`${tag} renderer stays a spectator after task setup`, /: 3$/.test(mode.trim()), mode.trim())
    const agentPos = await rcon.command(`data get entity ${names[0]} Pos`)
    const [x, , z] = task.blueprint.levels[0].coordinates
    // tp centres integer coordinates on the block, so compare block cells.
    const pos = (agentPos.match(/-?\d+(?:\.\d+)?(?=d)/g) || []).map(Number).map(Math.floor)
    check(`${tag} construction teleport still moves the agents`, pos[0] === x && pos[2] === z, agentPos.trim())

    for (const name of names) {
      const res = await command(name, 'observe')
      check(`${tag} observe works for ${name}`, res.ok === true, res.output || res.error)
    }
    const obs = path.join(outDir, 'observations')
    const pngs = fs.existsSync(obs) ? fs.readdirSync(obs, { recursive: true }).filter(f => String(f).endsWith('.png')) : []
    check(`${tag} captures saved in the trial directory`, pngs.length === names.length, `${pngs.length} png`)
  } finally {
    const detail = agents ? await agents.stop() : null
    check(`${tag} arm detail records perception`, detail?.perception === 'vision-assisted')
    rcon.close()
    await server.stop()
    check(`${tag} renderer slot lock released`, !fs.existsSync(path.join(slotDir(base, k), '.minecollab-renderer.lock')))
  }
}

async function main() {
  const at = process.argv.indexOf('--slots')
  const slots = at > 0 ? process.argv[at + 1].split(',').map(Number) : [0]
  const config = loadConfig()
  const file = path.join(config.tasks.root, 'construction_tasks/test/2_agents_distributed_tasks.json')
  const id = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))[0]
  const task = loadTask(file, id)
  console.log(`=== ${id} on slots ${slots.join(', ')}`)
  const results = await Promise.allSettled(slots.map(k => runSlot(config, k, task, Date.now())))
  for (const [i, r] of results.entries()) if (r.status === 'rejected') check(`slot ${slots[i]} completed`, false, r.reason?.message)
  await sleep(2000)
  const left = benchmarkProcesses(config)
  check('no benchmark processes left', left.length === 0, left.map(p => `${p.name}:${p.pid}`).join(', '))
  process.exitCode = failed ? 1 : 0
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
