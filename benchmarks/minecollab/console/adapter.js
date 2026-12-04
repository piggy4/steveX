// Unified event stream for one trial, built read-only from the files the trial wrote. Both arms map to
//   { t, at, agent, kind, text, cmd?, ok?, ref? }
// t = seconds from the go signal (negative before it). kinds:
//   llm_output  model reply (ref → the full input, loaded on demand)   result  command result / system feedback
//   chat        message between agents                                  status  agent task state (steveX)
//   inventory   server-side inventory change (referee, same for both)   verdict referee verdict / outcome
//   warn        errors and notes
// Sources: arm A = mindcraft's per-call conversation logs (bots/<name>/logs/conversation_<time>.txt); arm B =
// events.jsonl written by stevex-entry.js; both = trial.json (referee). Raw files are never modified.
const fs = require('node:fs')
const path = require('node:path')

const fileCache = new Map() // path -> { size, mtimeMs, value }
function cached(file, parse) {
  let stat
  try { stat = fs.statSync(file) } catch { return null }
  const hit = fileCache.get(file)
  if (hit && hit.size === stat.size && hit.mtimeMs === stat.mtimeMs) return hit.value
  let value = null
  try { value = parse(fs.readFileSync(file, 'utf8')) } catch { value = null }
  fileCache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, value })
  if (fileCache.size > 20000) fileCache.delete(fileCache.keys().next().value)
  return value
}
const readJson = file => cached(file, JSON.parse)
const readJsonl = file => cached(file, text => text.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line) } catch { return null } }).filter(Boolean)) || []

// ── referee (trial.json) ──
function diffInventory(before, after) {
  if (after === null) return '离线'
  if (before === null) return '重新上线'
  const parts = []
  for (const item of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const d = (after[item] || 0) - (before[item] || 0)
    if (d) parts.push(`${d > 0 ? '+' : ''}${d} ${item}`)
  }
  return parts.join(', ')
}
const listInventory = inv => inv === null ? '离线' : Object.entries(inv).map(([k, v]) => `${v} ${k}`).join(', ') || '（空）'

function refereeEvents(record, zero) {
  const out = []
  const at = sec => new Date(zero + sec * 1000).toISOString()
  if (record.setup) out.push({ t: 0, at: at(0), agent: '裁判', kind: 'verdict', text: `任务布置完成（${record.setup.ms ?? '-'}ms）` +
    (record.setup.failedGives?.length ? `；发放失败：${record.setup.failedGives.map(g => g.item).join(', ')}` : '') })
  const timeline = record.inventoryTimeline || []
  timeline.forEach((entry, i) => {
    for (const [agent, inv] of Object.entries(entry.inventories)) {
      const prev = i ? timeline[i - 1].inventories[agent] : undefined
      const text = prev === undefined ? `初始背包：${listInventory(inv)}` : diffInventory(prev, inv)
      if (text) out.push({ t: entry.elapsedSec, at: at(entry.elapsedSec), agent, kind: 'inventory', text })
    }
  })
  for (const v of record.verdicts || []) {
    if (record.type === 'construction') out.push({ t: v.elapsedSec, at: at(v.elapsedSec), agent: '裁判', kind: 'verdict', text: `蓝图得分 ${v.score.toFixed(1)}`, ok: v.valid })
  }
  for (const note of record.notes || []) {
    const m = /^(\d+)s: (.*)$/s.exec(note)
    if (m && /offline agents: none/.test(m[2])) continue
    const t = m ? Number(m[1]) : record.elapsedSec ?? 0
    out.push({ t, at: at(t), agent: '裁判', kind: 'warn', text: m ? m[2] : note })
  }
  if (record.outcome) {
    const t = record.elapsedSec ?? 0
    out.push({ t, at: at(t), agent: '裁判', kind: 'verdict', ok: Boolean(record.success),
      text: `结束：${record.outcome}${record.success ? '（成功）' : ''}，得分 ${record.score ?? '-'}` + (record.error ? `；${record.error.split('\n')[0]}` : '') })
  }
  return out
}

// ── arm B: steveX events.jsonl ──
function resultText(result, error) {
  if (error) return String(error.message || error).slice(0, 400)
  if (result == null) return ''
  if (typeof result === 'string') return result.slice(0, 400)
  if (result.message) return String(result.message).slice(0, 400)
  const { ok, ...rest } = result
  return JSON.stringify(rest).slice(0, 400)
}
function stevexEvents(dir) {
  const out = []
  const inputLine = new Map() // requestId -> line index of its llm_input
  readJsonl(path.join(dir, 'events.jsonl')).forEach((e, line) => {
    const base = { at: e.at, agent: e.name }
    if (e.type === 'llm_input') inputLine.set(e.requestId, line)
    else if (e.type === 'llm_output') out.push({ ...base, kind: 'llm_output', text: e.output, cmd: e.command && e.command !== e.output ? e.command : null,
      ref: inputLine.has(e.requestId) ? `sx:${inputLine.get(e.requestId)}` : null, meta: e.modelMs ? `${(e.modelMs / 1000).toFixed(1)}s` : null })
    else if (e.type === 'step') {
      const ok = !e.error && !e.cancelled && e.result?.ok !== false
      if (e.command && /^say\s/.test(e.command)) out.push({ ...base, kind: 'chat', text: e.command.slice(4) })
      out.push({ ...base, kind: 'result', cmd: e.command, ok, text: (e.cancelled ? '（已取消）' : e.superseded ? '（被替换）' : '') + resultText(e.result, e.error),
        meta: e.timings?.executionMs != null ? `${(e.timings.executionMs / 1000).toFixed(1)}s` : null })
    } else if (e.type === 'llm_error') { if (!e.cancelled) out.push({ ...base, kind: 'warn', text: `模型调用失败：${e.error}` }) }
    else if (e.type === 'task') out.push({ ...base, kind: 'status', text: `任务状态：${e.status}${e.reason ? `（${e.reason}）` : ''}`, ok: e.status === 'completed' ? true : e.status === 'running' ? null : false })
  })
  return out
}

// ── arm A: mindcraft conversation logs ──
const LOG_FILE = /^conversation_(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.txt$/
const COMMAND = /!\w+(\((?:[^()"]|"(?:\\.|[^"\\])*")*\))?/
function parseConversationLog(text) {
  const r = text.lastIndexOf('\n\nResponse:\n')
  const response = r >= 0 ? text.slice(r + 12).trim() : ''
  const prompt = r >= 0 ? text.slice(0, r) : text
  let messages = []
  const c = prompt.lastIndexOf('\nConversation:\n')
  if (c >= 0) { try { messages = JSON.parse(prompt.slice(c + 15)) } catch { messages = [] } }
  let lastAssistant = -1
  messages.forEach((m, i) => { if (m.role === 'assistant') lastAssistant = i })
  // mindcraft merges consecutive turns into one message ("SYSTEM: a\nSYSTEM: b"); split them back.
  const fresh = messages.slice(lastAssistant + 1).flatMap(m => String(m.content || '').split(/\n(?=SYSTEM: |\w+: \(FROM OTHER BOT\))/))
    .map(s => s.replace(/\*\*\*\s*$/, '').trim()).filter(Boolean)
  return { response, fresh }
}
function mindcraftBotsDir(dir, liveRoot) {
  const own = path.join(dir, 'bots')
  if (fs.existsSync(own)) return own
  return liveRoot ? path.join(liveRoot, 'bots') : null
}
function mindcraftEvents(dir, agents, liveRoot) {
  const out = []
  const botsDir = mindcraftBotsDir(dir, liveRoot)
  if (!botsDir) return out
  for (const agent of agents) {
    const logs = path.join(botsDir, agent, 'logs')
    let files = []
    try { files = fs.readdirSync(logs).filter(f => LOG_FILE.test(f)).sort() } catch { continue }
    const seen = []
    for (const file of files) {
      const m = LOG_FILE.exec(file)
      const at = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`
      const parsed = cached(path.join(logs, file), parseConversationLog)
      if (!parsed) continue
      for (const content of parsed.fresh) {
        if (seen.includes(content)) continue
        seen.push(content); if (seen.length > 60) seen.shift()
        const chat = /^(\w+): \(FROM OTHER BOT\)([\s\S]*)$/.exec(content)
        if (chat) { if (chat[2].trim()) out.push({ at, agent: chat[1], kind: 'chat', text: `→ ${agent}：${chat[2].trim()}` }); continue }
        const system = content.replace(/^SYSTEM: /, '')
        const isOutput = /^(Action output|Code output|Code execution)/i.test(system.trim())
        out.push({ at, agent, kind: 'result', ok: isOutput ? !/error|failed|cannot|don't have|not enough/i.test(system) : null, text: system.trim().slice(0, 600) })
      }
      if (parsed.response) {
        const cmd = COMMAND.exec(parsed.response)?.[0] || null
        out.push({ at, agent, kind: 'llm_output', text: parsed.response, cmd, ref: `mc:${agent}/${file}` })
      }
    }
  }
  return out
}

/** All events of one trial, sorted. liveMindcraftRoot: the slot's mindcraft folder while arm A is still running. */
function trialEvents(dir, { liveMindcraftRoot = null } = {}) {
  const record = readJson(path.join(dir, 'trial.json'))
  if (!record) return { record: null, events: [] }
  const zero = Date.parse(record.goAt || record.startedAt)
  const armEvents = record.arm === 'stevex' ? stevexEvents(dir) : mindcraftEvents(dir, record.agents || [], liveMindcraftRoot)
  const events = [...armEvents.map(e => ({ ...e, t: Math.round((Date.parse(e.at) - zero) / 100) / 10 })), ...refereeEvents(record, zero)]
  for (const e of events) e.t = Math.round(e.t * 10) / 10 || 0
  events.sort((a, b) => a.t - b.t)
  return { record, events }
}

/** Full model input behind an llm_output's ref. */
function trialInput(dir, ref, { liveMindcraftRoot = null } = {}) {
  let m = /^sx:(\d+)$/.exec(ref || '')
  if (m) {
    const e = readJsonl(path.join(dir, 'events.jsonl'))[Number(m[1])]
    if (!e) return null
    return e.messages ? e.messages.map(x => `── ${x.role} ──\n${x.content}`).join('\n\n') : `（只记录了命令目录之后的部分）\n\n${e.input}`
  }
  m = /^mc:(\w+)\/(conversation_[\w-]+\.txt)$/.exec(ref || '')
  if (m) {
    const botsDir = mindcraftBotsDir(dir, liveMindcraftRoot)
    try { const text = fs.readFileSync(path.join(botsDir, m[1], 'logs', m[2]), 'utf8'); return text.slice(0, text.lastIndexOf('\n\nResponse:\n')) } catch { return null }
  }
  return null
}

module.exports = { trialEvents, trialInput, parseConversationLog, stevexEvents }
