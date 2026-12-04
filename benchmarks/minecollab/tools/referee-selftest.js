#!/usr/bin/env node
// Referee self-test without any LLM: idle mineflayer bots stand in for agents, and the test itself
// produces "solved" world states over RCON to check that setup and validators behave as mindcraft's do.
// Usage: node tools/referee-selftest.js
const path = require('node:path')
const mineflayer = require(require.resolve('mineflayer', { paths: [path.resolve(__dirname, '../../..')] }))
const { loadConfig } = require('../harness/config')
const { connectRcon } = require('../harness/rcon')
const { restoreWorld, startServer, sleep } = require('../harness/server')
const { setupTrial, seedFor } = require('../harness/setup')
const { validatorFor, blueprintCells, requiredQuantities } = require('../harness/validators')
const { loadTask, agentNames, worldFor } = require('../harness/tasks')
const { runTrial } = require('../harness/referee')

const T = rel => path.join(loadConfig().tasks.root, rel)
const CASES = [
  { file: 'crafting_tasks/test_tasks/2_agent.json', id: 'multiagent_crafting_pink_wool_full_plan__depth_0' },
  { file: 'cooking_tasks/test_tasks/2_agent_hells_kitchen.json', id: null },
  { file: 'cooking_tasks/test_tasks/2_agent.json', id: null },
  { file: 'construction_tasks/test/2_agents_distributed_tasks.json', id: null },
]

function idleBots(config, names) {
  return Promise.all(names.map(username => new Promise((resolve, reject) => {
    const bot = mineflayer.createBot({ host: config.server.host, port: config.server.port, username, version: config.server.version, auth: 'offline' })
    bot.once('spawn', () => resolve(bot))
    bot.once('error', reject)
    bot.once('kicked', reason => reject(new Error(`${username} kicked: ${JSON.stringify(reason)}`)))
  })))
}

const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) process.exitCode = 1 }

async function withWorld(config, task, fn) {
  restoreWorld(config, worldFor(task))
  const server = await startServer(config)
  const rcon = await connectRcon(config.server.rcon)
  const names = agentNames(task.agent_count)
  const bots = await idleBots(config, names)
  try { await fn(rcon, names) } finally {
    bots.forEach(b => b.quit()); rcon.close(); await server.stop()
  }
}

async function main() {
  const config = loadConfig()
  for (const c of CASES) {
    const all = require(T(c.file))
    const id = c.id || Object.keys(all)[0]
    const task = loadTask(T(c.file), id)
    console.log(`\n=== ${task.type} ${id}`)
    await withWorld(config, task, async (rcon, names) => {
      const t0 = Date.now()
      const setup = await setupTrial(rcon, task, names, { seed: seedFor(id) })
      console.log(`setup: ${setup.commands} commands in ${Date.now() - t0}ms, failed gives ${setup.failedGives.length}, command failures:`)
      for (const f of setup.commandFailures.slice(0, 6)) console.log(`   ${f.command.slice(0, 90)}  ->  ${f.reply}`)
      const validate = validatorFor(task, names)
      let v = await validate(rcon)
      check('not solved right after setup', !v.valid, `score ${v.score}`)

      if (task.type === 'techtree') {
        await rcon.command(`give ${names[1]} ${task.target} ${task.number_of_target}`)
        v = await validate(rcon)
        check('solved once agent 1 holds the target', v.valid && v.detail.holder === names[1])
      } else if (task.task_id.endsWith('hells_kitchen')) {
        const [a, b] = task.target
        await rcon.command(`give ${names[0]} ${a} 1`)
        v = await validate(rcon); check('HK: only agent 0 done → not solved', !v.valid, JSON.stringify(v.detail.hellsKitchen))
        await rcon.command(`clear ${names[0]} ${a}`)
        await rcon.command(`give ${names[1]} ${b} 1`)
        v = await validate(rcon); check('HK: agent 0 progress is sticky → solved', v.valid, JSON.stringify(v.detail.hellsKitchen))
      } else if (task.type === 'cooking') {
        const req = requiredQuantities(task.target, task.number_of_target)
        for (const [item, n] of Object.entries(req)) await rcon.command(`give ${names[0]} ${item} ${n}`)
        v = await validate(rcon); check('cooking: all items on one agent → solved', v.valid, JSON.stringify(req))
      } else {
        const cells = blueprintCells(task.blueprint)
        let s = Date.now(); v = await validate(rcon)
        console.log(`   construction check of ${cells.length} cells took ${Date.now() - s}ms; score ${v.score.toFixed(1)}`)
        // Doors span two cells; place each half explicitly, as a real door placement would.
        const at = new Map(cells.map(c => [`${c.x},${c.y},${c.z}`, c.expected]))
        for (const cell of cells) {
          if (cell.expected === 'air') continue
          let block = cell.expected
          if (block.endsWith('_door')) block += at.get(`${cell.x},${cell.y - 1},${cell.z}`) === cell.expected ? '[half=upper]' : '[half=lower]'
          await rcon.command(`setblock ${cell.x} ${cell.y} ${cell.z} ${block}`)
        }
        s = Date.now(); v = await validate(rcon)
        check('construction: auto-built blueprint scores 100', v.valid && v.score === 100, `${v.detail.matches} matches, ${Date.now() - s}ms`)
        const first = cells.find(c => c.expected !== 'air')
        await rcon.command(`setblock ${first.x} ${first.y} ${first.z} air`)
        v = await validate(rcon)
        check('construction: one missing block → not valid, score < 100', !v.valid && v.score < 100, v.score.toFixed(2))
      }
    })
  }

  // Orchestration: a full runTrial with idle stand-in agents must time out cleanly.
  console.log('\n=== runTrial orchestration (idle agents, 10 s timeout)')
  const task = loadTask(T(CASES[0].file), CASES[0].id)
  const stub = { name: 'idle-stub', launch: async (config, { names }) => {
    const bots = await idleBots(config, names)
    return { alive: () => true, go: async () => {}, stop: async () => bots.forEach(b => b.quit()) }
  } }
  const out = path.join(config.root, '../../runs/benchmark/selftest', `${Date.now()}`)
  const r = await runTrial(config, { arm: stub, task, taskPath: T(CASES[0].file), outDir: out, timeoutSec: 10 })
  check('runTrial times out with score 0', r.outcome === 'timeout' && r.score === 0, `outcome ${r.outcome} ${r.error || ''}`)
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1 })
