'use strict'
// PillagerBench experiment console (no build step, no dependencies). Same look and conventions as the MineCollab page.

for (const name of ['append', 'replaceChildren']) {
  const original = Element.prototype[name]
  Element.prototype[name] = function (...children) { return original.apply(this, children.flat().filter(c => c != null && c !== false)) }
}
const $ = sel => document.querySelector(sel)
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'class') el.className = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c))
  return el
}
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v)
  for (const c of children.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)))
  return el
}
async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) { const e = new Error(data.error || res.statusText); e.code = data.code; e.changed = data.changed; throw e }
  return data
}
const fmt = (x, d = 2) => x == null || Number.isNaN(x) ? '—' : Number(x).toFixed(d)
const fmtSec = s => s == null ? '—' : s >= 3600 ? `${(s / 3600).toFixed(1)}h` : s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`
const fmtCost = c => c == null ? '—' : `$${c.toFixed(c < 1 ? 3 : 2)}`
const OUTCOME = { completed: '完成', incomplete: '未跑满', infra_error: '基础设施错误', aborted: '已中止' }
const RUN_ST = { running: '运行中', idle: '空闲（队列为空）', paused: '已暂停', error: '出错' }
const ARM_COLOR = { A: 'var(--a, #3b6fd8)', B: 'var(--b, #d8833b)' }
const S = { state: null, page: 'run', rows: null, detailKey: null }
loadRecords.first = true

// ── top, side ──
function renderTop() {
  const s = S.state, c = s.counts, total = s.totalPairs
  const pct = n => `${(100 * n / total).toFixed(2)}%`
  $('#progress').replaceChildren(
    h('b', {}, `实验 ${s.experiment}`),
    h('span', {}, `两臂都完成 ${c.both}/${total}（编号 × 重复）`),
    h('div', { class: 'bar', title: `都完成 ${c.both}，只有 A ${c.A}，只有 B ${c.B}` },
      h('i', { style: `width:${pct(c.both)};background:var(--ok)` }), h('i', { style: `width:${pct(c.A)};background:var(--a)` }), h('i', { style: `width:${pct(c.B)};background:var(--b)` })),
    h('span', {}, `队列 ${s.queue.length} 场`))
}
function renderSide() {
  const s = S.state, sel = $('#expSelect'), names = s.experiments.map(e => e.name)
  if (sel.dataset.v !== names.join('|') + s.experiment) {
    sel.replaceChildren(...names.map(n => h('option', { value: n, selected: n === s.experiment }, n)))
    sel.dataset.v = names.join('|') + s.experiment
  }
}
$('#expSelect').onchange = e => act('/api/pb/experiment', { name: e.target.value }).then(() => { S.rows = null; showPage() })
$('#newExp').onclick = async () => {
  const name = prompt('新实验名（字母、数字、_ . -）')
  if (!name) return
  await act('/api/pb/experiment', { name, create: true }); S.rows = null; showPage()
}

// ── run page ──
const selection = () => ({ cases: $('#selCases').value, repeats: $('#selRepeats').value, rerun: $('#selRerun').checked,
  arms: [['A', '#armA'], ['B', '#armB']].filter(([, id]) => $(id).checked).map(([a]) => a) })
let previewTimer = null
async function updatePreview() {
  try {
    const p = await api('/api/pb/queue/preview', selection())
    $('#preview').className = 'muted small'
    $('#preview').textContent = `将加入 ${p.total} 场（已在队列 ${p.alreadyQueued}，已完成 ${p.alreadyExecuted}）：${p.items.join('、')}${p.total > p.items.length ? ' …' : ''}`
  } catch (e) { $('#preview').className = 'small err'; $('#preview').textContent = e.message }
}
for (const id of ['#selCases', '#selRepeats', '#armA', '#armB', '#selRerun']) $(id).addEventListener('input', () => { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 250) })
$('#addQueue').onclick = async () => {
  try { const r = await api('/api/pb/queue/add', selection()); $('#preview').className = 'small ok'; $('#preview').textContent = `已加入 ${r.added} 场；已在队列 ${r.alreadyQueued}，已完成 ${r.alreadyExecuted}`; refreshState() }
  catch (e) { $('#preview').className = 'small err'; $('#preview').textContent = e.message }
}
async function act(url, body) { try { await api(url, body); await refreshState() } catch (e) { alert(e.message); throw e } }
async function start(acceptCodeChange = false) {
  try { await api('/api/pb/run/start', { acceptCodeChange }); refreshState() } catch (e) {
    if (e.code === 'CODE_CHANGED' && confirm(`${e.message}\n\n确认在新代码上继续吗？改动会记入 manifest，之后的比赛与之前的分开统计。`)) return start(true)
    if (e.code !== 'CODE_CHANGED') alert(e.message)
  }
}
$('#start').onclick = () => start()
$('#pause').onclick = () => act('/api/pb/run/pause', {})
$('#abort').onclick = () => { if (confirm('立即中止当前比赛？该场不计入统计，会放回队首。')) act('/api/pb/run/abort', {}) }
$('#clearQueue').onclick = () => { if (confirm('清空队列（正在运行的除外）？')) act('/api/pb/queue/clear', {}) }

function renderRun() {
  const s = S.state
  $('#runStatus').textContent = RUN_ST[s.status] || s.status
  $('#runStatus').title = s.message || ''
  const c = s.current
  if (!c) { $('#current').replaceChildren(h('div', { class: 'muted small' }, s.message ? `上次错误：${s.message}` : '当前没有正在运行的比赛')); return }
  const k = c.short.startsWith('D&D') ? 0.1 : 1
  const red = c.sample?.scores?.Scores?.red_team, blue = c.sample?.scores?.Scores?.blue_team
  $('#current').replaceChildren(h('dl', { class: 'kv' },
    h('dt', {}, '比赛'), h('dd', {}, `#${c.case} ${c.short} · ${s.arms[c.arm].label} · 重复 ${c.repeat} · 第 ${c.attempt} 次尝试`),
    h('dt', {}, '进度'), h('dd', {}, c.episode == null ? '启动中（起服、入服）…' : `第 ${c.episode + 1}/${s.episodes} 局，已完成 ${c.finished} 局`),
    h('dt', {}, '本局实时分数'), h('dd', {}, c.sample ? `红 ${fmt(red * k, 1)} : 蓝 ${fmt(blue * k, 1)}（t = ${fmtSec(c.sample.t / 1000)}）` : '—'),
    h('dt', {}, '已用时间'), h('dd', {}, fmtSec((Date.now() - Date.parse(c.startedAt)) / 1000)),
    h('dt', {}, '目录'), h('dd', { class: 'small muted' }, c.dir)))
}
function renderQueue() {
  const q = S.state.queue
  $('#queueTitle').textContent = `队列（${q.length} 场）`
  if (!q.length) { $('#queue').replaceChildren(h('div', { class: 'muted small' }, '队列为空')); return }
  $('#queue').replaceChildren(h('table', {}, h('tbody', {}, q.map((it, i) => h('tr', {},
    h('td', { class: 'muted' }, i + 1), h('td', {}, `#${it.case} ${it.short}`), h('td', { style: `color:${ARM_COLOR[it.arm]}` }, S.state.arms[it.arm].label),
    h('td', {}, `重复 ${it.repeat}`), h('td', {}, it.rerun ? '重跑' : ''), h('td', {}, it.running ? h('b', {}, '运行中') : [
      h('button', { class: 'link', onclick: () => act('/api/pb/queue/move', { id: it.id, delta: 'top' }) }, '置顶'),
      h('button', { class: 'link', onclick: () => act('/api/pb/queue/remove', { ids: [it.id] }) }, '移除')]))))))
}
function renderNotices() {
  $('#notices').replaceChildren(...S.state.notices.slice().reverse().map(n => h('div', { class: n.level === 'error' ? 'err' : n.level === 'warn' ? 'warn' : '' },
    `[${new Date(n.at).toLocaleTimeString()}] ${n.text}`)))
}

// ── live log panel (run page: the running match; records page: any match attempt) ──
// Same look as the MineCollab event panel. Sources: run.log of the match (both arms: bench status, TactiCrafter's
// model messages and calls, server chat, warnings) and, for arm B, steveX events. Polls by cursor while running.
const KIND_LABEL = { llm_output: '模型回复', call: '模型调用', result: '命令结果', chat: '对话', verdict: '裁判', status: '状态', warn: '告警', info: '其他输出', server: '服务器' }
const KIND_ICON = { llm_output: '💬', call: '⏱', chat: '🗨', verdict: '⚖', warn: '⚠', status: '●', info: '·', server: '▫' }
const AGENT_COLORS = ['#2f6fd1', '#b5562b', '#1f8a4c', '#8a3fb5', '#a07800', '#00838f', '#6d4c41']
class LogPanel {
  constructor() {
    this.el = h('div', { class: 'panel' })
    this.kinds = { llm_output: true, call: true, result: true, chat: true, verdict: true, status: true, warn: true, info: false, server: false }
    this.reset()
  }
  reset(placeholder = '当前没有正在运行的比赛') {
    clearTimeout(this.timer); this.timer = null
    this.dir = null; this.events = []; this.cursor = {}; this.agent = 'all'; this.follow = true; this.fresh = 0; this.meta = null; this.colors = new Map()
    this.el.className = 'panel'
    this.el.replaceChildren(h('div', { class: 'phead' }, h('b', {}, '实时日志')), h('div', { class: 'empty muted small', style: 'padding:10px' }, placeholder))
  }
  /** Show a match directory; with no dir, keep the last match on screen (or the placeholder if there was none). */
  show(dir, placeholder) {
    if (!dir) { if (!this.dir && placeholder) this.reset(placeholder); return }
    if (dir === this.dir) return
    this.reset('加载中…'); this.dir = dir; this.build(); this.poll()
  }
  build() {
    this.head = h('div', { class: 'phead' })
    this.tabs = h('div', { class: 'atabs' })
    this.kindBar = h('div', { class: 'kinds' }, Object.entries(KIND_LABEL).map(([k, label]) =>
      h('label', {}, h('input', { type: 'checkbox', checked: this.kinds[k], onchange: e => { this.kinds[k] = e.target.checked; this.rerender() } }), label)))
    this.list = h('div', { class: 'events' })
    this.list.addEventListener('scroll', () => {
      const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 30
      this.follow = atBottom
      if (atBottom) { this.fresh = 0; this.newBtn.hidden = true }
    })
    this.newBtn = h('button', { class: 'newbtn', hidden: true, onclick: () => { this.follow = true; this.list.scrollTop = this.list.scrollHeight; this.newBtn.hidden = true; this.fresh = 0 } }, '')
    this.el.replaceChildren(this.head, this.tabs, this.kindBar, this.list)
  }
  async poll() {
    const dir = this.dir
    this.timer = null
    let data
    try { data = await api(`/api/pb/live?dir=${encodeURIComponent(dir)}&log=${this.cursor.log || 0}&sx=${this.cursor.sx || 0}`) } catch (e) {
      if (dir === this.dir) this.timer = setTimeout(() => this.poll(), 3000)
      return
    }
    if (dir !== this.dir) return
    if ((data.cursor.log || 0) < (this.cursor.log || 0)) { this.events = []; this.list.replaceChildren() } // log rewritten
    this.cursor = data.cursor; this.meta = data
    this.el.className = `panel ${data.arm}`
    const before = this.agentsSeen()
    this.events.push(...data.events)
    if (this.agentsSeen() !== before || !this.tabs.firstChild) this.renderTabs()
    this.renderHead()
    this.append(data.events)
    // keep polling while the match runs; one extra poll after it ends picks up the tail of the log
    if (data.running || data.events.length) this.timer = setTimeout(() => this.poll(), 1500)
  }
  agentsSeen() { return [...new Set(this.events.map(e => e.agent).filter(Boolean))].join('|') }
  color(agent) {
    if (!this.colors.has(agent)) this.colors.set(agent, AGENT_COLORS[this.colors.size % AGENT_COLORS.length])
    return this.colors.get(agent)
  }
  renderHead() {
    const m = this.meta
    this.head.replaceChildren(
      h('b', { class: m.arm }, S.state?.arms?.[m.arm]?.label || `${m.arm} 臂`),
      h('span', { class: 'muted small' }, this.dir),
      m.running ? h('span', { class: 'st running pill' }, '运行中') : h('span', { class: 'small' }, OUTCOME[m.outcome] || m.outcome || '已结束'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, `${this.events.length} 条`))
  }
  renderTabs() {
    const agents = this.agentsSeen().split('|').filter(Boolean)
    const tab = (id, label) => h('button', { class: this.agent === id ? 'active' : '', onclick: () => { this.agent = id; this.renderTabs(); this.rerender() } }, label)
    this.tabs.replaceChildren(tab('all', '全部'), agents.map(a => tab(a, a)))
  }
  visible(e) { return this.kinds[e.kind] !== false && (this.agent === 'all' || e.agent === this.agent) }
  row(e) {
    const icon = KIND_ICON[e.kind] || (e.ok === false ? '✘' : e.ok === true ? '✔' : 'ℹ')
    const long = e.text && (e.text.length > 220 || e.text.split('\n').length > 2)
    const tx = h('div', { class: 'tx' + (long ? ' clip' : '') })
    if (e.cmd) tx.append(h('span', { class: 'cmd' }, e.cmd), e.kind === 'llm_output' ? '\n' : ' → ')
    tx.append(e.text || '')
    const tools = []
    if (long) tools.push(h('button', { class: 'link more', onclick: ev => { tx.classList.toggle('clip'); ev.target.textContent = tx.classList.contains('clip') ? '展开' : '收起' } }, '展开'))
    if (e.ref) tools.push(h('button', { class: 'link more', onclick: () => this.showInput(e) }, '看输入'))
    if (e.meta) tools.push(h('span', { class: 'muted more' }, ` ${e.meta}`))
    return h('div', { class: `ev k-${e.kind} ok${e.ok}` },
      h('span', { class: 't' }, e.t == null ? '' : `${fmt(e.t, 1)}s`), h('span', { class: 'ag', style: `color:${this.color(e.agent)}`, title: e.agent }, e.agent),
      h('span', {}, icon), h('div', {}, tx, tools.length ? h('div', {}, tools) : null))
  }
  append(list) {
    const show = list.filter(e => this.visible(e))
    if (!show.length) return
    const frag = document.createDocumentFragment()
    for (const e of show) frag.append(this.row(e))
    this.list.append(frag)
    if (this.follow) this.list.scrollTop = this.list.scrollHeight
    else { this.fresh += show.length; this.newBtn.textContent = `↓ 有 ${this.fresh} 条新日志`; this.newBtn.hidden = false; this.list.append(this.newBtn) }
  }
  rerender() {
    this.list.replaceChildren()
    const frag = document.createDocumentFragment()
    for (const e of this.events) if (this.visible(e)) frag.append(this.row(e))
    this.list.append(frag)
    if (this.follow) this.list.scrollTop = this.list.scrollHeight
  }
  async showInput(e) {
    const pre = h('pre', {}, '加载中…')
    const modal = h('div', { id: 'modal' }, h('div', { class: 'modal-box' }, h('div', { class: 'modal-head' }, h('h3', {}, `${e.agent} 在 ${fmt(e.t, 1)}s 的模型输入`),
      h('button', { class: 'link', onclick: () => modal.remove() }, '关闭')), h('div', { id: 'modalBody' }, pre)))
    modal.onclick = ev => { if (ev.target === modal) modal.remove() }
    document.body.append(modal)
    try { pre.textContent = (await api(`/api/pb/input?dir=${encodeURIComponent(this.dir)}&ref=${encodeURIComponent(e.ref)}`)).text } catch (err) { pre.textContent = err.message }
  }
}
const livePanel = new LogPanel()
$('#liveLog').append(livePanel.el)

// ── records page ──
function resultCell(arm) {
  if (arm.running && !arm.result) return h('td', { class: 'muted' }, '运行中…')
  const w = arm.warn ? h('span', { class: 'warn', title: '有未计入的尝试（基础设施错误 / 中止 / 未跑满）' }, ' ⚠') : null
  const r = arm.result
  if (!r) return h('td', { class: 'muted' }, '—', w)
  return h('td', {}, h('b', { class: r.meanD > 0 ? 'ok' : r.meanD < 0 ? 'bad' : '' }, `D ${fmt(r.meanD)}`), ` · P ${fmt(r.meanP)} · 胜率 ${fmt(r.winRate)}`,
    h('span', { class: 'muted small' }, ` · 有效 ${r.validEpisodes}/${r.episodes} · ${fmtCost(r.cost)}`), w)
}
async function loadRecords() {
  const [rows, summary] = await Promise.all([api('/api/pb/rows'), api('/api/pb/summary')])
  S.rows = rows
  const arms = S.state.arms
  $('#overview').replaceChildren(h('h3', {}, '汇总（均值只算有效局；D&D 分数 ÷10）'),
    summary.groups.length ? h('div', { class: 'tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['臂', '编号', '场数', '有效局', '平均 P', '平均 D', '胜率', '调用', '限流', '费用', '/tp 脱困', 'say / 尝试'].map(t => h('th', {}, t)))),
      h('tbody', {}, summary.groups.sort((a, b) => a.case - b.case || a.arm.localeCompare(b.arm)).map(g => h('tr', {},
        h('td', { style: `color:${ARM_COLOR[g.arm]}` }, arms[g.arm].label), h('td', {}, `#${g.case} ${g.short}`), h('td', { class: 'num' }, g.matches),
        h('td', { class: 'num' }, `${g.valid}/${g.episodes}`), h('td', { class: 'num' }, fmt(g.meanP)), h('td', { class: 'num' }, fmt(g.meanD)),
        h('td', { class: 'num' }, fmt(g.winRate)), h('td', { class: 'num' }, g.calls), h('td', { class: 'num' }, g.rateLimited), h('td', { class: 'num' }, fmtCost(g.cost)),
        h('td', { class: 'num' }, g.unstuck), h('td', { class: 'num' }, g.arm === 'B' ? g.externalSay : '—')))))) : h('div', { class: 'muted' }, '还没有完成的比赛'),
    h('p', {}, summary.paired.length ? `配对比较（同编号、同重复、同种子）：${summary.paired.length} 对，D_B − D_A 平均 ${fmt(summary.pairedMeanDiff)}` : '还没有两臂都完成的配对'),
    Object.keys(summary.learning).length ? h('div', { class: 'small' }, h('b', {}, '学习曲线（第 1–5 局平均 D）'),
      Object.entries(summary.learning).map(([k, l]) => h('div', {}, `${k}：${l.map(x => fmt(x)).join(' → ')}`))) : null,
    summary.flags.warned.length ? h('div', { class: 'small warn' }, `⚠ 未计入：${summary.flags.warned.join('；')}`) : null)
  $('#matchTable').replaceChildren(
    h('thead', {}, h('tr', {}, h('th', {}, '编号'), h('th', {}, '重复'), h('th', {}, arms.A.label), h('th', {}, arms.B.label))),
    h('tbody', {}, rows.map(r => h('tr', { class: 'clickable', onclick: () => { history.replaceState(null, '', `#records/${r.case}-${r.repeat}`); showDetail(r) } },
      h('td', {}, `#${r.case} ${r.short}`), h('td', {}, r.repeat), resultCell(r.A), resultCell(r.B)))))
  if (S.detailKey) { const r = rows.find(x => `${x.case}|${x.repeat}` === S.detailKey); if (r) showDetail(r, { keep: !loadRecords.first }) }
  loadRecords.first = false
}

function curveSvg(points, { scale, legacy }) {
  const W = 320, H = 140, pad = 24
  const series = [['red', '#c62828'], ['blue', '#1565c0'], ...(legacy ? [['legacyRed', '#ef9a9a'], ['legacyBlue', '#90caf9']] : [])]
  const vals = points.flatMap(p => series.map(([k]) => p[k]).filter(v => v != null)).map(v => v * scale)
  const maxY = Math.max(1, ...vals), maxT = Math.max(120, ...points.map(p => p.t))
  const x = t => pad + (W - pad - 6) * t / maxT, y = v => H - pad + 4 - (H - pad - 6) * v / maxY
  const line = (key, color, dash) => {
    const pts = points.filter(p => p[key] != null).map(p => `${x(p.t).toFixed(1)},${y(p[key] * scale).toFixed(1)}`)
    return pts.length ? svg('polyline', { points: pts.join(' '), fill: 'none', stroke: color, 'stroke-width': dash ? 1 : 1.8, 'stroke-dasharray': dash ? '3 2' : null }) : null
  }
  return svg('svg', { viewBox: `0 0 ${W} ${H}` },
    svg('line', { x1: pad, y1: H - pad + 4, x2: W - 6, y2: H - pad + 4, stroke: '#999' }), svg('line', { x1: pad, y1: 2, x2: pad, y2: H - pad + 4, stroke: '#999' }),
    svg('line', { x1: x(120), y1: 2, x2: x(120), y2: H - pad + 4, stroke: '#bbb', 'stroke-dasharray': '2 3' }),
    svg('text', { x: 2, y: 10, 'font-size': 9, fill: '#777' }, fmt(maxY, 0)), svg('text', { x: W - 30, y: H - 6, 'font-size': 9, fill: '#777' }, `${maxT}s`),
    ...series.map(([k, c], i) => line(k, c, i >= 2)))
}

async function showDetail(row, { keep = false } = {}) {
  S.detailKey = `${row.case}|${row.repeat}`
  const arms = S.state.arms
  const box = h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', {}, `#${row.case} ${row.short} · 重复 ${row.repeat}`), h('div', { class: 'spacer' }),
    h('button', { class: 'link', onclick: () => { S.detailKey = null; $('#detail').replaceChildren() } }, '关闭')))
  for (const arm of ['A', 'B']) {
    const r = row[arm].result
    box.append(h('h4', { style: `color:${ARM_COLOR[arm]}` }, arms[arm].label, r ? h('span', { class: 'muted small' }, ` · ${r.dir} · ${OUTCOME[r.outcome] || r.outcome} · ${fmtSec(r.elapsedSec)} · ${r.calls ?? '—'} 次调用 · ${fmtCost(r.cost)}`) : null))
    if (!r) { box.append(h('div', { class: 'muted small' }, row[arm].attempts ? '没有计入的尝试（见 ⚠）' : '未执行')); continue }
    const logBox = h('div', {})
    box.append(h('div', {}, h('button', { class: 'link', onclick: ev => {
      if (logBox.firstChild) { logBox.replaceChildren(); ev.target.textContent = '查看完整日志'; return }
      const p = new LogPanel(); logBox.replaceChildren(p.el); p.show(r.dir); ev.target.textContent = '收起日志'
    } }, '查看完整日志'), logBox))
    const d = await api(`/api/pb/match?dir=${encodeURIComponent(r.dir)}`)
    if (d.record?.tripwireTainted) box.append(h('div', { class: 'err' }, `⚠ 有 ${d.record.tripwire.length} 次请求打到 OpenAI 绊线：${d.record.tripwire.map(t => `${t.method} ${t.path} ${t.model || ''}`).join('；')}`))
    box.append(h('div', { class: 'tablewrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['局', '有效', '红 P', '蓝', 'D', '胜', '旧计分 红/蓝', '/tp 脱困', arm === 'B' ? 'say / 尝试' : 'agent 命令', arm === 'B' ? '目标送达 / 取消延迟' : '', ''].map(t => h('th', {}, t)))),
      h('tbody', {}, d.episodes.map(e => {
        const x = e.result || {}
        return h('tr', { class: x.valid ? '' : 'ep-invalid', title: x.valid ? '' : (x.invalidReasons || []).join('；') },
          h('td', {}, e.episode + 1), h('td', {}, x.valid ? '✔' : h('span', { class: 'bad' }, '✘')), h('td', { class: 'num' }, fmt(x.P, 1)), h('td', { class: 'num' }, fmt(x.opp, 1)),
          h('td', { class: 'num' }, fmt(x.D, 1)), h('td', { class: 'num' }, x.win ?? '—'),
          h('td', { class: 'num' }, x.legacyRed == null ? '—' : `${fmt(x.legacyRed * d.scale, 1)} / ${fmt(x.legacyBlue * d.scale, 1)}`),
          h('td', { class: 'num' }, Object.values(x.unstuck || {}).reduce((a, b) => a + b, 0)),
          h('td', { class: 'num' }, arm === 'B' ? x.externalSay : x.agentCodeCommands),
          h('td', { class: 'small' }, e.stevex ? `${fmt(e.stevex.goalDelaySec, 1)}s / ${fmt(e.stevex.cancelDelaySec, 1)}s` : ''),
          h('td', {}, arm === 'B' ? h('button', { class: 'link', onclick: () => showEvents(r.dir, e.episode) }, '事件') : null))
      })))))
    box.append(h('div', { class: 'legend small muted' }, '分数曲线', h('i', { style: 'background:#c62828' }), '红（被测）', h('i', { style: 'background:#1565c0' }), '蓝（对手）',
      h('i', { style: 'background:#ef9a9a' }), '旧计分（仅 MW，对照）'))
    box.append(h('div', { class: 'curves' }, d.episodes.map(e => h('div', { class: 'curve' }, h('div', { class: 'small' }, `第 ${e.episode + 1} 局`),
      curveSvg(e.curve, { scale: d.scale, legacy: d.case.scenario === 'Mushroom War' })))))
  }
  $('#detail').replaceChildren(box)
  if (!keep) box.scrollIntoView({ behavior: 'smooth' })
}

async function showEvents(dir, episode) {
  const { events, note } = await api(`/api/pb/events?dir=${encodeURIComponent(dir)}&episode=${episode}`)
  const body = h('div', { class: 'events' }, note ? h('div', { class: 'muted' }, note) : null,
    events.map(e => h('div', { class: 'ev' }, h('span', { class: 't' }, `${fmt(e.t, 1)}s`), h('span', { class: 'ag' }, e.agent || ''),
      h('span', { class: 'tx' }, e.kind === 'llm_output' ? '💭 ' : e.kind === 'result' ? (e.ok === false ? '✘ ' : '→ ') : e.kind === 'status' ? '◆ ' : '',
        e.cmd ? h('code', { class: 'cmd' }, e.cmd + ' ') : null, String(e.text || '').slice(0, 600)))))
  const modal = h('div', { id: 'modal' }, h('div', { class: 'modal-box' }, h('div', { class: 'modal-head' }, h('h3', {}, `${dir} · 第 ${episode + 1} 局 · steveX 事件`),
    h('button', { class: 'link', onclick: () => modal.remove() }, '关闭')), h('div', { id: 'modalBody' }, body)))
  modal.onclick = e => { if (e.target === modal) modal.remove() }
  document.body.append(modal)
}

// ── pages, polling ──
function showPage() {
  // #records/<case>-<repeat> opens that row's detail (deep link)
  const deep = /^#records\/(\d+)-(\d+)$/.exec(location.hash)
  if (deep) S.detailKey = `${deep[1]}|${deep[2]}`
  S.page = location.hash.startsWith('#records') ? 'records' : 'run'
  $('#page-run').hidden = S.page !== 'run'
  $('#page-records').hidden = S.page !== 'records'
  document.querySelectorAll('nav a[data-page]').forEach(a => a.classList.toggle('active', a.dataset.page === S.page))
  if (S.page === 'records' && S.state) loadRecords().catch(e => { $('#overview').textContent = e.message })
}
window.addEventListener('hashchange', showPage)
async function refreshState() {
  try { S.state = await api('/api/pb/state') } catch (e) { $('#progress').textContent = '无法连接控制台：' + e.message; return }
  renderTop(); renderSide()
  if (S.page === 'run') { renderRun(); renderQueue(); renderNotices(); livePanel.show(S.state.current?.dir || null, '当前没有正在运行的比赛') }
}
setInterval(refreshState, 1500)
setInterval(() => { if (S.page === 'records' && !document.hidden) loadRecords().catch(() => {}) }, 15000)
refreshState().then(() => { showPage(); updatePreview() })
