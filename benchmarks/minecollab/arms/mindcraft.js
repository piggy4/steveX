// Arm A: the paper's MINDcraft agents (mindcraft-develop, patched for this benchmark).
// prepare() builds the profiles + environment shared by native and referee runs; launch() starts a
// referee-mode run whose agents wait for the go file and never judge or set up the task themselves.
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { apiKey } = require('../harness/config')

function killTree(pid) {
  try { execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
}

/** Profiles (one per agent) and the environment the paper's settings require. */
function prepare(config, { names, template, outDir }) {
  fs.mkdirSync(path.join(outDir, 'profiles'), { recursive: true })
  const base = JSON.parse(fs.readFileSync(path.resolve(config.mindcraft.root, template), 'utf8'))
  const profiles = names.map(name => {
    const profile = { ...base, name,
      model: { api: 'openai', model: config.llm.model, url: config.llm.openaiBaseUrl },
      embedding: { api: 'openai', model: config.llm.embeddingModel, url: config.llm.openaiBaseUrl } }
    const file = path.join(outDir, 'profiles', `${name}.json`)
    fs.writeFileSync(file, JSON.stringify(profile, null, 2))
    return file
  })
  // mindcraft keeps per-bot memory/histories under bots/<name>; start every trial clean.
  for (const name of names) fs.rmSync(path.join(config.mindcraft.root, 'bots', name), { recursive: true, force: true })
  const usageLog = path.join(outDir, 'llm-usage.jsonl')
  const env = { ...process.env,
    OPENAI_API_KEY: apiKey(config),
    MINECRAFT_PORT: String(config.server.port),
    MINDSERVER_PORT: String(config.mindcraft.mindserverPort),
    PROFILES: JSON.stringify(profiles),
    MAX_MESSAGES: '15', NUM_EXAMPLES: '2', LOG_ALL: 'true',
    // blocked_actions: [] matches the paper's reproducibility fork (icwhite/mindcraft settings.js); the
    // current upstream default blocks the blueprint queries that the paper's construction prompts use.
    // Per-agent task blocks (task.blocked_actions) still apply on top of this.
    SETTINGS_JSON: JSON.stringify({ auto_open_ui: false, host: config.server.host, minecraft_version: config.server.version, blocked_actions: [] }),
    MINDCRAFT_LLM_EXTRA: JSON.stringify({ headers: { 'User-Agent': config.llm.userAgent }, sessionHeader: config.llm.sessionHeader, usageLog }) }
  return { env, profiles, usageLog }
}

function startProcess(config, { taskPath, taskId, env, outDir }) {
  const log = fs.openSync(path.join(outDir, 'mindcraft.log'), 'w')
  const child = spawn(process.execPath, ['main.js', '--task_path', taskPath, '--task_id', taskId],
    { cwd: config.mindcraft.root, env, stdio: ['ignore', log, log] })
  const exited = new Promise(resolve => child.on('exit', code => resolve(code)))
  return { child, exited }
}

/** Copy bots/<name> (memory, histories, logs) into the trial directory. */
function collectBots(config, names, outDir) {
  for (const name of names) {
    try { fs.cpSync(path.join(config.mindcraft.root, 'bots', name), path.join(outDir, 'bots', name), { recursive: true }) } catch {}
  }
}

/**
 * Referee-mode launch. Returns { go(), stop(), alive(), exited, usageLog, shadowLog }.
 * The task file is passed as-is so mindcraft builds its own goal text and per-agent blocked actions.
 */
function launch(config, { task, taskPath, names, outDir, template = templateFor(task) }) {
  const { env, usageLog } = prepare(config, { names, template, outDir })
  const goFile = path.join(outDir, 'go.signal')
  const shadowLog = path.join(outDir, 'shadow-verdicts.jsonl')
  fs.rmSync(goFile, { force: true })
  // INSECURE_CODING mirrors the paper's construction runs (evaluation_script.py --insecure_coding).
  const runEnv = { ...env, MINDCRAFT_REFEREE_GO: goFile, MINDCRAFT_REFEREE_SHADOW: shadowLog,
    ...(task.type === 'construction' ? { INSECURE_CODING: 'true' } : {}) }
  const { child, exited } = startProcess(config, { taskPath, taskId: task.task_id, env: runEnv, outDir })
  let running = true
  exited.then(() => { running = false })
  return {
    pid: child.pid, exited, usageLog, shadowLog,
    alive: () => running,
    go: async () => fs.writeFileSync(goFile, new Date().toISOString()),
    stop: async () => { killTree(child.pid); await exited; collectBots(config, names, outDir) },
  }
}

/** The paper's profile template per task type (evaluation_script.py --template_profile). */
function templateFor(task) {
  return { techtree: 'profiles/tasks/crafting_profile.json', cooking: 'profiles/tasks/cooking_profile.json',
    construction: 'profiles/tasks/construction_profile.json' }[task.type]
}

module.exports = { name: 'mindcraft', prepare, startProcess, collectBots, launch, killTree, templateFor }
