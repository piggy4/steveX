// Live log of one PillagerBench match for the console, in the MineCollab event-panel format
// ({ t, kind, agent, text, cmd?, ok?, ref?, meta? }).
//   run.log      Hydra/Python output of the whole match (both arms): bench status, TactiCrafter's LLM messages
//                (tactics, causal graph, opponent model, action code, critic), warnings and tracebacks
//   stevex/      arm B only: steveX events (model replies, command results, chat), via the MineCollab adapter
// Reading is incremental with one cursor per source (byte offset of run.log, event count of steveX), so a poll
// only returns what was appended since the last one. Events of each source stay in order; the two sources are
// interleaved in arrival order.
const fs = require('node:fs')
const path = require('node:path')
const { stevexEvents } = require('../../minecollab/console/adapter')

const PREFIX = /^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}),(\d{3})\]\[([^\]]*)\]\[(\w+)\] - ?([\s\S]*)$/
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g
const MAX_CHUNK = 2 * 1024 * 1024

const SOURCE = {
  pillager_bench: '环境', pillager_env: '环境', mc_server: '服务器', scenario: '环境', trial: '环境',
  tacticrafter: 'TactiCrafter', tactics_module: '战术', causal_module: '因果图', opponent_module: '对手建模',
  llm: '模型', stevex_team: 'steveX', action: '动作', critic: '评价', curriculum: '课程', skill: '技能',
}
const STATUS = [
  [/^Running scenario (.+)$/, m => `场景 ${m[1]}`],
  [/^Running the game\.\.\.$/, () => '▶ 对局开始'],
  [/^Episode complete$/, () => '■ 本局结束'],
  [/^Running (agent |scenario )?(pre-pre-game|pre-game|post-game)\.\.\.$/, m => `${m[1] === 'agent ' ? '队伍' : m[1] === 'scenario ' ? '场景' : ''}${{ 'pre-pre-game': '赛前准备', 'pre-game': '赛前', 'post-game': '赛后' }[m[2]]}…`],
  [/^(Resetting agents|Creating agent environments|Closing agents|Connecting external team .*)\.\.\.$/, m => m[0]],
]

function sourceName(logger) {
  const last = String(logger || '').split('.').pop()
  return SOURCE[last] || last || '—'
}

/** One run.log record (prefixed line plus any unprefixed continuation lines) → event. */
function logEvent(rec, startMs) {
  const text = rec.text.replace(ANSI, '').replace(/\s+$/, '')
  const t = rec.at == null ? null : Math.round((rec.at - startMs) / 100) / 10
  const agent = rec.logger == null ? '输出' : sourceName(rec.logger)
  if (!text) return null
  const level = rec.level || ''
  let m
  if (rec.logger === 'minecraft_server') {
    // every server console line is relayed into run.log; player chat is worth showing, the rest is hidden by default
    if ((m = /\]: <([\w]{2,16})> ([\s\S]*)$/.exec(text))) return { t, agent: m[1], kind: 'chat', text: m[2] }
    return { t, agent: '服务器', kind: 'server', text: text.replace(/^\[[\d:]+\] \[[^\]]+\]: /, '') }
  }
  if (/^(WARNING|ERROR|CRITICAL)$/.test(level) || (rec.logger == null && /Traceback|Error:|Exception/.test(text))) return { t, agent, kind: 'warn', text }
  if ((m = /^Trial: (.*)$/.exec(text))) return { t, agent: '裁判', kind: 'verdict', text: m[1] }
  for (const [re, label] of STATUS) if ((m = re.exec(text))) return { t, agent, kind: 'status', text: label(m) }
  if ((m = /^(.*?)AI invoke: response time: ([\d.]+)s, usage metadata: (.*)$/.exec(text))) {
    let tokens = ''
    const u = /'input_tokens': (\d+), 'output_tokens': (\d+)/.exec(m[3])
    if (u) tokens = ` · ${u[1]} 入 / ${u[2]} 出`
    return { t, agent: m[1].trim() || agent, kind: 'call', text: `模型调用 ${m[2]}s${tokens}` }
  }
  if (/AI message|ai message|^Critique|^Success: /.test(text)) return { t, agent, kind: 'llm_output', text: text.replace(/^\*+.*?ai message\*+\n?/i, '').replace(/^(Causal |Opponent )?AI message: /, '') }
  if (/^(steveX team (online|stopped)|Agent \S+ finished)/.test(text)) return { t, agent, kind: 'status', text }
  return { t, agent, kind: 'info', text }
}

/**
 * New complete lines of run.log from byte `offset` on. A record is a prefixed line plus the unprefixed lines after
 * it; continuation lines that arrive in a later poll become their own record (logged writes are whole records, so
 * this only splits stray print() output).
 */
function readRunLog(file, offset, startMs) {
  let fd
  try { fd = fs.openSync(file, 'r') } catch { return { events: [], next: offset } }
  try {
    const size = fs.fstatSync(fd).size
    if (size < offset) offset = 0 // file replaced
    if (size === offset) return { events: [], next: offset }
    const buf = Buffer.alloc(Math.min(MAX_CHUNK, size - offset))
    const n = fs.readSync(fd, buf, 0, buf.length, offset)
    const end = buf.lastIndexOf(0x0a, n - 1)
    if (end < 0) return { events: [], next: offset } // no complete line yet
    const lines = buf.subarray(0, end).toString('utf8').replace(/\r/g, '').split('\n')
    const records = []
    for (const line of lines) {
      const m = PREFIX.exec(line)
      if (m) records.push({ at: new Date(`${m[1]}T${m[2]}.${m[3]}`).getTime(), logger: m[4], level: m[5], text: m[6] })
      else if (records.length && records.at(-1).logger != null) records.at(-1).text += '\n' + line
      else if (line.trim()) records.push({ at: null, logger: null, level: null, text: line })
    }
    return { events: records.map(r => logEvent(r, startMs)).filter(Boolean), next: offset + end + 1 }
  } finally { fs.closeSync(fd) }
}

/**
 * Events of a match directory appended after `cursor` ({ log, sx }). `redact` scrubs secrets from text.
 * Returns { events, cursor }.
 */
function matchLiveEvents(dir, startedAt, cursor = {}, redact = s => s) {
  const startMs = Date.parse(startedAt) || 0
  const log = readRunLog(path.join(dir, 'run.log'), Number(cursor.log) || 0, startMs)
  const events = log.events
  let sx = Number(cursor.sx) || 0
  const stevexDir = path.join(dir, 'logs', 'scenario0', 'stevex')
  if (fs.existsSync(path.join(stevexDir, 'events.jsonl'))) {
    const all = stevexEvents(stevexDir)
    if (all.length < sx) sx = 0
    // chat comes from the server log (it also has the opponents' lines), so steveX's own copy of `say` is dropped
    for (const e of all.slice(sx)) if (e.kind !== 'chat') events.push({ ...e, t: Math.round((Date.parse(e.at) - startMs) / 100) / 10 })
    sx = all.length
  }
  // merge the two sources by time within this batch; unprefixed run.log lines (t null) stay after their predecessor
  let last = -Infinity
  events.forEach((e, i) => { e._k = e.t ?? last; e._i = i; last = e._k })
  events.sort((a, b) => a._k - b._k || a._i - b._i)
  for (const e of events) { delete e._k; delete e._i }
  for (const e of events) { e.text = redact(e.text); if (e.cmd) e.cmd = redact(e.cmd) }
  return { events, cursor: { log: log.next, sx } }
}

module.exports = { matchLiveEvents, readRunLog, logEvent }
