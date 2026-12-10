// Leftover benchmark processes (e.g. after the console window was closed mid-trial). Only processes that are
// unambiguously ours are matched: the server carries -Dminecollab.bench=true, arm B runs stevex-entry.js, and
// arm A runs mindcraft's main.js/init_agent.js from the configured mindcraft root with our task/profile paths.
// Vision trials: ViaProxy carries -Dminecollab.bench=true; the renderer (run-renderer.ps1 and the Fabric client it
// starts) is matched by the benchmark's renderer WebSocket ports, which differ from the manual default 25550.
const path = require('node:path')
const { execFileSync } = require('node:child_process')

function listProcesses() {
  const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress'
  const out = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const list = JSON.parse(out || '[]')
  return (Array.isArray(list) ? list : [list]).map(p => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: String(p.Name || ''), cmd: String(p.CommandLine || '') }))
}

function benchmarkProcesses(config, processes = listProcesses()) {
  const lower = s => s.toLowerCase().replace(/\//g, '\\')
  const mindcraftRoots = [lower(config.mindcraft.root), lower(path.join(config.root, 'mindcraft-slots'))]
  const tasksRoot = lower(config.tasks.root)
  const runsRoot = lower(path.resolve(config.root, '../../runs/benchmark'))
  const ours = new Set([process.pid, process.ppid])
  const base = config.vision?.renderPort
  const rendererPort = cmd => {
    const m = cmd.match(/-dstevex\.ws\.port=(\d+)/) || (cmd.includes('run-renderer.ps1') && cmd.match(/-port\s+(\d+)/))
    return Boolean(base && m && Number(m[1]) >= base && Number(m[1]) < base + 32)
  }
  return processes.filter(p => {
    if (ours.has(p.pid)) return false
    const cmd = lower(p.cmd), name = p.name.toLowerCase()
    if (name === 'java.exe') return cmd.includes('-dminecollab.bench=true') || rendererPort(cmd)
    if (name === 'powershell.exe') return rendererPort(cmd)
    if (name !== 'node.exe') return false
    if (cmd.includes('stevex-entry.js')) return true
    if (mindcraftRoots.some(root => cmd.includes(root)) && cmd.includes('init_agent')) return true
    return cmd.includes('main.js') && cmd.includes('--task_path') && (cmd.includes(tasksRoot) || cmd.includes(runsRoot))
  })
}

function killProcesses(processes) {
  for (const p of processes) {
    try { execFileSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
  }
}

module.exports = { listProcesses, benchmarkProcesses, killProcesses }
