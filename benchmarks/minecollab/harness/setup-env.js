// Environment check + automatic repair for the one-click runner. Every step is idempotent: it checks first
// and only changes what is missing. Steps that need the user (Java, API key, server_data.zip) stop with a
// message saying exactly what to do. Messages are in Chinese because the runner is for the team.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync, execFileSync } = require('node:child_process')
const { apiKey } = require('./config')
const { benchmarkProcesses, killProcesses } = require('./processes')
const { setProperties } = require('./slots')

class SetupError extends Error {}
const fail = message => { throw new SetupError(message) }

/** Run a shell command in cwd, streaming output to this console; throws on failure. */
function sh(command, cwd, label) {
  console.log(`    $ ${command}`)
  const r = spawnSync(command, { cwd, shell: true, stdio: 'inherit' })
  if (r.status !== 0) fail(`${label} 失败（命令：${command}，退出码 ${r.status}）。请查看上面的输出。`)
}

function hashFiles(files) {
  const h = crypto.createHash('sha256')
  for (const f of files) h.update(path.basename(f)).update(fs.readFileSync(f))
  return h.digest('hex').slice(0, 16)
}

const patchFiles = config => fs.readdirSync(config.mindcraft.patches).filter(f => f.endsWith('.patch')).sort().map(f => path.join(config.mindcraft.patches, f))

function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) fail(`Node.js 版本过低（当前 ${process.version}，需要 22.18 或更高）。请从 https://nodejs.org 安装新版本。`)
  return process.version
}

function checkJava() {
  const r = spawnSync('java', ['-version'], { encoding: 'utf8' })
  if (r.error) fail('找不到 Java。Minecraft 1.21.1 服务器需要 Java 21 或更高版本，请安装（如 https://adoptium.net ）并确保 java 在 PATH 中。')
  const m = /version "(\d+)/.exec(r.stderr || r.stdout || '')
  if (!m || Number(m[1]) < 21) fail(`Java 版本过低（${(r.stderr || '').split('\n')[0]}），需要 Java 21 或更高。`)
  return (r.stderr || '').split('\n')[0].trim()
}

function checkGit() {
  const r = spawnSync('git', ['--version'], { encoding: 'utf8' })
  if (r.error) fail('找不到 git。请安装 Git for Windows（https://git-scm.com ）。')
  return r.stdout.trim()
}

function stevexDeps(config) {
  const root = config.stevex.root
  if (fs.existsSync(path.join(root, 'node_modules', 'mineflayer', 'package.json'))) return '已安装'
  sh('npm install', root, '安装 steveX 依赖')
  return '已安装（刚刚执行 npm install）'
}

function checkApiKey(config) {
  try { apiKey(config) } catch {
    fail(`没有找到模型 API 密钥。请任选一种方式：\n` +
      `  1) 在 steveX-piggy\\${config.llm.apiKeyFrom.file.replace(/^(\.\.\/)+/, '').replace(/\//g, '\\')} 中填写 agents[0].llm.apiKey（参考 README 的多 Agent 配置示例）；\n` +
      `  2) 设置环境变量 MINECOLLAB_API_KEY。`)
  }
  return '已配置'
}

function mindcraftSource(config) {
  const root = config.mindcraft.root
  const { repo, commit } = config.mindcraft
  let note = ''
  if (!fs.existsSync(path.join(root, 'package.json'))) {
    console.log(`    没有在 ${root} 找到 mindcraft，自动下载官方仓库……`)
    sh(`git clone "${repo}" "${root}"`, path.dirname(root), '下载 mindcraft')
    sh(`git -c advice.detachedHead=false checkout ${commit}`, root, '切换到实验使用的 mindcraft 版本')
    note = '已下载；'
  }
  const tasksJs = fs.readFileSync(path.join(root, 'src/agent/tasks/tasks.js'), 'utf8')
  if (tasksJs.includes('MINDCRAFT_REFEREE_GO')) {
    // Already patched once: find how many leading patches are in place and apply the rest, so a patch added later
    // is not skipped (0004 once was, because only 0003's marker was looked at). Patches overlap (0002 edits 0001's
    // lines), so a prefix is checked as a whole: its patches concatenated in order must reverse cleanly
    // (several files passed to one `git apply -R` are not chained, a single concatenated stream is).
    const patches = patchFiles(config)
    const gitApply = (args, list) => spawnSync('git', ['apply', ...args], { cwd: root, input: list.map(p => fs.readFileSync(p)).join(''), encoding: 'utf8' }).status === 0
    let done = patches.length
    while (done > 0 && !gitApply(['--reverse', '--check'], patches.slice(0, done))) done--
    const rest = patches.slice(done)
    if (!rest.length) return `${note}补丁已打上（${patches.length} 个）`
    if (!gitApply(['--check'], rest)) fail(`mindcraft 已打上前 ${done} 个补丁，但 ${rest.map(p => path.basename(p)).join('、')} 无法打上。请检查 ${root} 是否有其他改动。`)
    sh(`git apply --whitespace=nowarn ${rest.map(p => `"${p}"`).join(' ')}`, root, '补打 mindcraft 补丁')
    return `${note}补丁已打上（本次补打 ${rest.map(p => path.basename(p).slice(0, 4)).join('、')}）`
  }
  if (fs.existsSync(path.join(root, '.git'))) {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()
    if (head !== commit) {
      const dirty = spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).stdout.trim()
      if (dirty) fail(`mindcraft 当前版本是 ${head.slice(0, 7)} 且有未提交的修改，与实验要求的 ${commit.slice(0, 7)} 不符。请先处理这些修改，或删除该文件夹让脚本重新下载。`)
      sh(`git -c advice.detachedHead=false checkout ${commit}`, root, '切换到实验使用的 mindcraft 版本')
    }
  } else {
    console.log(`    提示：${root} 不是 git 仓库，无法核对版本，直接尝试打补丁（要求是官方 ${commit.slice(0, 7)} 的代码）。`)
  }
  const patches = patchFiles(config)
  const quoted = patches.map(p => `"${p}"`).join(' ')
  // One git apply over all patches, in order: atomic (nothing changes if any patch fails).
  sh(`git apply --whitespace=nowarn ${quoted}`, root, '打 mindcraft 补丁（要求官方版本 ' + commit.slice(0, 7) + '）')
  return `${note}已打上 ${patches.length} 个补丁`
}

/** npm install --ignore-scripts (native 'gl' cannot build on Node 24 and vision is off), prebuilt canvas, patch-package. */
function mindcraftDeps(config) {
  const root = config.mindcraft.root
  const stampFile = path.join(root, 'node_modules', '.minecollab-setup.json')
  // mindcraft does not commit a lock file; ours pins every dependency to the versions the experiment used.
  const lock = path.join(config.mindcraft.patches, 'package-lock.json')
  const want = { commit: config.mindcraft.commit, patches: hashFiles(patchFiles(config)), package: hashFiles([path.join(root, 'package.json')]), lock: hashFiles([lock]) }
  let stamp = null
  try { stamp = JSON.parse(fs.readFileSync(stampFile, 'utf8')) } catch {}
  if (stamp && stamp.patches === want.patches && stamp.package === want.package && stamp.lock === want.lock) return `已安装（mineflayer ${stamp.mineflayer}）`
  console.log('    安装 mindcraft 依赖（首次约需几分钟）……')
  fs.copyFileSync(lock, path.join(root, 'package-lock.json'))
  sh('npm ci --ignore-scripts --no-audit --no-fund', root, '安装 mindcraft 依赖')
  sh('npm rebuild canvas', root, '安装 canvas 预编译包')
  sh('npx patch-package', root, '应用 mindcraft 自带的依赖补丁')
  const mineflayer = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/mineflayer/package.json'), 'utf8')).version
  fs.writeFileSync(stampFile, JSON.stringify({ ...want, mineflayer, at: new Date().toISOString() }, null, 2))
  return `已安装（mineflayer ${mineflayer}）`
}

/** server.jar, server.properties and the two pristine worlds come from the paper's server_data.zip. */
function serverFiles(config) {
  const { dir, pristineWorlds, serverDataZip } = config.server
  const ready = fs.existsSync(path.join(dir, 'server.jar')) && fs.existsSync(path.join(dir, 'server.properties')) &&
    ['Forest', 'Superflat'].every(w => fs.existsSync(path.join(pristineWorlds, w, 'level.dat')))
  if (ready) return '已就绪'
  if (!fs.existsSync(serverDataZip)) {
    fail(`缺少论文的服务器数据包。请从 https://drive.google.com/drive/folders/1XygbitBBTsNO6q_doEiZHmdETpnyRmCS 下载 server_data.zip，\n  放到 ${serverDataZip}（不用解压），然后重新运行。`)
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'minecollab-server-'))
  try {
    console.log('    解压 server_data.zip ……')
    // Windows' own bsdtar reads zip files; a GNU tar earlier on PATH (Git Bash) would not.
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    if (fs.existsSync(tar)) execFileSync(tar, ['-xf', serverDataZip, '-C', tmp], { stdio: 'inherit' })
    else execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${serverDataZip}' -DestinationPath '${tmp}'`], { stdio: 'inherit' })
    const src = path.join(tmp, 'server_data')
    if (!fs.existsSync(path.join(src, 'server.jar'))) fail('server_data.zip 的内容不对：里面没有 server_data/server.jar。')
    fs.mkdirSync(dir, { recursive: true })
    for (const name of fs.readdirSync(src)) {
      if (['Forest', 'Superflat', 'world', 'logs', '.DS_Store'].includes(name)) continue
      fs.cpSync(path.join(src, name), path.join(dir, name), { recursive: true })
    }
    fs.mkdirSync(pristineWorlds, { recursive: true })
    for (const world of ['Forest', 'Superflat']) {
      fs.rmSync(path.join(pristineWorlds, world), { recursive: true, force: true })
      // session.lock is a stale lock from the authors' machine; the server writes its own.
      fs.cpSync(path.join(src, world), path.join(pristineWorlds, world), { recursive: true, filter: p => path.basename(p) !== 'session.lock' })
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
  return '已从 server_data.zip 解压'
}

/** RCON secret (generated once) and the only server.properties changes relative to the paper's file. */
function serverConfig(config) {
  let note = '已就绪'
  if (!config.server.rcon) {
    fs.mkdirSync(path.dirname(config.server.rconSecretFile), { recursive: true })
    config.server.rcon = { host: '127.0.0.1', port: 25576, password: crypto.randomBytes(18).toString('base64url') }
    fs.writeFileSync(config.server.rconSecretFile, JSON.stringify(config.server.rcon, null, 2))
    note = '已生成 RCON 密码'
  }
  setProperties(path.join(config.server.dir, 'server.properties'), {
    'enable-rcon': 'true', 'rcon.port': config.server.rcon.port, 'rcon.password': config.server.rcon.password,
    'server-ip': '127.0.0.1', 'server-port': config.server.port, 'spawn-protection': 0,
  })
  const eula = path.join(config.server.dir, 'eula.txt')
  if (!fs.existsSync(eula) || !/^eula=true/m.test(fs.readFileSync(eula, 'utf8'))) {
    fail(`运行 Minecraft 服务器需要同意 Minecraft EULA（https://aka.ms/MinecraftEULA ）。\n  同意的话，把 ${eula} 中的 eula=false 改为 eula=true 后重新运行。`)
  }
  return note
}

function leftovers(config) {
  const found = benchmarkProcesses(config)
  if (!found.length) return '无'
  killProcesses(found)
  return `清理了 ${found.length} 个上次遗留的进程（${found.map(p => `${p.name}#${p.pid}`).join(', ')}）`
}

function ports(config) {
  const wanted = [config.server.port, config.server.rcon.port, config.stevex.webPort, config.mindcraft.mindserverPort]
  const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' })
  const busy = wanted.filter(port => new RegExp(`\\s(127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::\\]):${port}\\s+\\S+\\s+LISTENING`).test(out))
  if (busy.length) fail(`端口 ${busy.join(', ')} 被占用。请关闭占用它们的程序，或在 config.local.json 中换端口。`)
  return `${wanted.join(', ')} 空闲`
}

const STEPS = [
  ['Node.js', checkNode], ['Java', checkJava], ['Git', checkGit],
  ['steveX 依赖', stevexDeps], ['模型 API 密钥', checkApiKey],
  ['mindcraft 源码与补丁', mindcraftSource], ['mindcraft 依赖', mindcraftDeps],
  ['服务器与世界', serverFiles], ['服务器配置', serverConfig],
  ['遗留进程', leftovers], ['端口', ports],
]

/** Returns true when everything is ready; prints one line per step. */
function runSetup(config) {
  console.log('== 环境检查 ==')
  for (const [label, step] of STEPS) {
    try {
      const result = step(config)
      console.log(`  [OK] ${label}：${result}`)
    } catch (error) {
      console.log(`  [需要处理] ${label}：${error instanceof SetupError ? error.message : error.stack}`)
      return false
    }
  }
  return true
}

module.exports = { runSetup, SetupError, serverFiles, serverConfig }
