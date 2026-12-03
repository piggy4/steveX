// Neutral referee: one trial = fresh world + fresh server → arm launches its agents → referee sets up
// the task over RCON once every agent is online → go → referee polls its own validator until success
// or timeout → final verdict from server-side state. Arms never set up or judge tasks themselves.
const fs = require('node:fs')
const path = require('node:path')
const { connectRcon } = require('./rcon')
const { restoreWorld, startServer, sleep } = require('./server')
const { setupTrial, seedFor } = require('./setup')
const { validatorFor, inventoriesOf } = require('./validators')
const { agentNames, worldFor, timeoutSec } = require('./tasks')
const { summarizeUsage } = require('./usage')

function readJsonl(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) } catch { return [] }
}

class Aborted extends Error {}

/** sleep that ends early (throwing Aborted) when the signal fires. */
function pause(ms, signal) {
  if (signal?.aborted) return Promise.reject(new Aborted())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(timer); reject(new Aborted()) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * opts: { arm: { name, launch(config, {...}) }, task, taskPath, outDir, trial = 0, pollSec?, launchOptions?,
 *         signal? (AbortSignal: ends the trial as 'aborted'), run? (run conditions stored as record.run) }
 * launch() returns { go(), stop() -> detail?, alive(), stopped?() -> reason|null, usageLog?, shadowLog? }.
 * Returns the trial record (also written to <outDir>/trial.json).
 */
async function runTrial(config, opts) {
  const { arm, task, taskPath, outDir, signal } = opts
  const checkpoint = () => { if (signal?.aborted) throw new Aborted() }
  const trialIndex = opts.trial || 0
  fs.mkdirSync(outDir, { recursive: true })
  const names = agentNames(task.agent_count || 1)
  const limitSec = opts.timeoutSec || timeoutSec(task) // override only for harness self-tests
  const pollSec = opts.pollSec || (task.type === 'construction' ? 15 : 2)
  const record = {
    arm: arm.name, taskId: task.task_id, taskPath, type: task.type, agents: names, trial: trialIndex,
    world: worldFor(task), timeoutSec: limitSec, model: config.llm.model,
    seed: seedFor(`${task.task_id}#${trialIndex}`), startedAt: new Date().toISOString(),
    outcome: null, score: null, success: null, elapsedSec: null, verdicts: [], notes: [],
    ...(opts.run ? { run: opts.run } : {}),
  }
  const save = () => fs.writeFileSync(path.join(outDir, 'trial.json'), JSON.stringify(record, null, 2))

  let server = null, rcon = null, agents = null
  save() // a trial.json without outcome marks a running (or interrupted) attempt
  try {
    checkpoint()
    restoreWorld(config, record.world)
    server = await startServer(config, { logFile: path.join(outDir, 'server.log'), signal })
    checkpoint()
    rcon = await connectRcon(config.server.rcon)
    agents = await arm.launch(config, { task, taskPath, names, outDir, timeoutSec: limitSec, ...(opts.launchOptions || {}) })

    const setupStarted = Date.now()
    record.setup = await setupTrial(rcon, task, names, { seed: record.seed })
    record.setup.ms = Date.now() - setupStarted
    if (record.setup.failedGives.length) record.notes.push(`failed gives: ${record.setup.failedGives.map(g => g.item).join(', ')}`)
    await pause(500, signal)

    const validate = validatorFor(task, names)
    // Item tasks: server-side inventories of every agent, one entry per change (null = agent offline).
    // Lets analysis count hand-overs and progress from server truth, independent of either arm's logs.
    const trackInventory = task.type !== 'construction'
    let lastInventory = null
    const noteInventory = (elapsedSec, inventories) => {
      const key = JSON.stringify(inventories)
      if (key === lastInventory) return
      record.inventoryTimeline.push({ elapsedSec: Math.round(elapsedSec * 10) / 10, inventories })
      lastInventory = key
      return true
    }
    if (trackInventory) { record.inventoryTimeline = []; noteInventory(0, await inventoriesOf(rcon, names)) }
    checkpoint()
    await agents.go()
    const goAt = Date.now()
    record.goAt = new Date(goAt).toISOString()
    save()

    let last = null, lastOffline = ''
    for (;;) {
      try { await pause(pollSec * 1000, signal) } catch (error) {
        if (!(error instanceof Aborted)) throw error
        record.outcome = 'aborted'; record.notes.push(`${Math.round((Date.now() - goAt) / 1000)}s: aborted by the operator`); break
      }
      const elapsed = (Date.now() - goAt) / 1000
      const verdict = await validate(rcon)
      let changed = false
      if (trackInventory) changed = noteInventory(elapsed, Object.fromEntries(names.map(n => [n, verdict.detail.offline.includes(n) ? null : verdict.detail.inventories[n]])))
      const offline = verdict.detail?.offline?.join(',') || ''
      if (offline !== lastOffline) { record.notes.push(`${Math.round(elapsed)}s: offline agents: ${offline || 'none'}`); lastOffline = offline }
      const key = `${verdict.valid}|${Math.round(verdict.score * 100)}`
      if (key !== last) { record.verdicts.push({ elapsedSec: elapsed, valid: verdict.valid, score: verdict.score }); last = key; changed = true }
      if (changed) save() // keeps the live view (console) current
      if (verdict.valid) { record.outcome = 'success'; break }
      if (elapsed >= limitSec) { record.outcome = 'timeout'; break }
      if (!agents.alive()) { record.outcome = 'agents_exited'; record.notes.push('agent process exited before the end'); break }
      // Arms whose agents can stop on their own (steveX task states) end the trial early; nothing can change any more.
      const stopped = agents.stopped?.()
      if (stopped) { record.outcome = 'agents_stopped'; record.notes.push(`all agents stopped: ${stopped}`); break }
    }
    record.elapsedSec = (Date.now() - goAt) / 1000
    const final = await validate(rcon)
    if (trackInventory) noteInventory(record.elapsedSec, Object.fromEntries(names.map(n => [n, final.detail.offline.includes(n) ? null : final.detail.inventories[n]])))
    record.success = final.valid
    record.score = final.score
    record.finalDetail = final.detail
    // The verdict is fixed above; keep agents alive a little longer only so mindcraft's shadow
    // validator (2 s throttle) gets to log its own view of the same state.
    if (agents.shadowLog && record.outcome === 'success') await sleep(5000)
  } catch (error) {
    if (error instanceof Aborted || signal?.aborted) { record.outcome = 'aborted'; record.notes.push('aborted by the operator before the go signal') }
    else { record.outcome = 'infra_error'; record.error = error.stack || error.message }
  } finally {
    record.endedAt = new Date().toISOString()
    if (agents) {
      try { const detail = await agents.stop(); if (detail) record.armDetail = detail } catch (error) { record.notes.push(`stop failed: ${error.message}`) }
    }
    if (rcon) rcon.close()
    if (server) await server.stop()
    if (agents?.usageLog) record.usage = summarizeUsage(agents.usageLog)
    if (agents?.shadowLog) record.shadow = readJsonl(agents.shadowLog)
    save()
  }
  return record
}

module.exports = { runTrial }
