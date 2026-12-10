'use strict'
// MineCollab experiment console (no build step, no dependencies).

// ── helpers ──
// append/replaceChildren would print null/false as text; conditional children are written as `cond ? el : null`.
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
    else if (k === 'html') el.innerHTML = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c))
  return el
}
async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) { const e = new Error(data.error || res.statusText); e.code = data.code; e.changed = data.changed; throw e }
  return data
}
const ARM = { mindcraft: { label: 'mindcraft', side: 'A' }, stevex: { label: 'stevex', side: 'B' } }
const ARMS = ['mindcraft', 'stevex']
const KIND = { techtree: 'crafting', cooking: 'cooking', hells_kitchen: "Hell's Kitchen", construction: 'construction' }
const STATUS = { none: '未执行', mindcraft: 'mindcraft 执行过', stevex: 'stevex 执行过', both: '都执行过' }
const LANE_ST = { running: '运行中', idle: '空闲', paused: '已暂停', error: '出错' }
const OUTCOME = { success: '成功', timeout: '超时', agents_exited: 'agent 退出', agents_stopped: 'agent 停止', infra_error: '基础设施错误', aborted: '已中止' }
const fmtSec = s => s == null ? '-' : s >= 3600 ? `${(s / 3600).toFixed(1)}h` : s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`
const fmtCost = c => c == null ? '-' : `$${c.toFixed(c < 1 ? 3 : 2)}`
function toast(text, bad = false) { const p = $('#preview'); p.textContent = text; p.className = 'small ' + (bad ? 'err' : 'ok'); clearTimeout(toast.t); toast.t = setTimeout(() => updatePreview(), 6000) }
function modal(title, body) {
  $('#modalTitle').textContent = title
  const b = $('#modalBody'); b.replaceChildren(body)
  $('#modal').hidden = false
}
$('#modalClose').onclick = () => { $('#modal').hidden = true }
$('#modal').onclick = e => { if (e.target.id === 'modal') $('#modal').hidden = true }
function resultBadge(r, executed, warn, running) {
  const w = warn ? h('span', { class: 'warn', title: '出现过基础设施错误或被中止（未计入）' }, ' ⚠') : null
  if (running && !r) return h('span', { class: 'muted' }, '运行中…', w)
  if (!r) return h('span', { class: 'muted' }, '—', w)
  return h('span', {}, h('span', { class: r.success ? 'ok' : 'bad' }, r.success ? '✔' : '✘'), ' ', OUTCOME[r.outcome] || r.outcome, ' ',
    h('span', { class: 'muted' }, `${fmtSec(r.elapsedSec)} ${fmtCost(r.cost)}`), w)
}

// ── global state ──
const S = { state: null, tasks: null, page: 'run', viewLane: null, laneView: {} }

async function refreshState() {
  try { S.state = await api('/api/state') } catch (e) { $('#progress').textContent = '无法连接控制台：' + e.message; return }
  renderTop(); renderSide()
  if (S.page === 'run') { renderLanes(); renderQueue(); renderNotices(); syncLive() }
}
setInterval(refreshState, 1500)

function renderTop() {
  const s = S.state, c = s.counts
  const pct = n => `${(100 * n / s.total).toFixed(2)}%`
  const vision = s.perception && s.perception !== 'text'
  $('#progress').replaceChildren(
    h('b', {}, `实验 ${s.experiment}`),
    ...(vision ? [h('span', { class: 'badge-vision', title: `steveX 感知档位 ${s.perception}；只跑 B 臂` }, '视觉')] : []),
    h('span', {}, vision ? `steveX 执行过 ${c.both + c.stevex}/${s.total}` : `都执行过 ${c.both}/${s.total}`),
    h('div', { class: 'bar', title: `都执行过 ${c.both}，只有 mindcraft ${c.mindcraft}，只有 stevex ${c.stevex}` },
      h('i', { style: `width:${pct(c.both)};background:var(--ok)` }), h('i', { style: `width:${pct(c.mindcraft)};background:var(--a)` }), h('i', { style: `width:${pct(c.stevex)};background:var(--b)` })),
    h('span', {}, `队列 ${s.queue.length} 个任务`),
    h('span', {}, `预计剩余 ${s.etaSec == null ? '—' : fmtSec(s.etaSec)}`),
    h('span', {}, `累计花费 ${fmtCost(s.cost)}`))
}
function renderSide() {
  const s = S.state
  const sel = $('#expSelect')
  const names = s.experiments.map(e => e.name)
  if (sel.dataset.v !== names.join('|') + s.experiment) {
    sel.replaceChildren(...s.experiments.map(e => h('option', { value: e.name, selected: e.name === s.experiment },
      e.perception && e.perception !== 'text' ? `${e.name}（视觉）` : e.name)))
    sel.dataset.v = names.join('|') + s.experiment
  }
  $('#sideLanes').replaceChildren(...s.lanes.map(l => h('div', {}, h('span', {}, `工位 ${l.id}`), h('span', {}, l.current ? `#${l.current.no}` : LANE_ST[l.status] || l.status))))
  $('#sideMem').textContent = `空闲内存 ${s.memory.freeGB.toFixed(1)} / ${s.memory.totalGB.toFixed(1)} GB`
}
$('#expSelect').onchange = async e => {
  try { await api('/api/experiment', { name: e.target.value }); S.tasks = null; resetPanels(); await refreshState(); if (S.page === 'records') loadRecords() }
  catch (err) { alert(err.message); refreshState() }
}
$('#newExp').onclick = async () => {
  const vision = $('#newExpVision').checked
  const name = prompt(`新实验名（字母、数字、_ . -）${vision ? '\n将开启视觉：steveX 用 vision-assisted 档，只跑 B 臂，只用一个串行工位' : ''}：`)
  if (!name) return
  try { await api('/api/experiment', { name, create: true, vision }); $('#newExpVision').checked = false; S.tasks = null; resetPanels(); await refreshState() } catch (err) { alert(err.message) }
}

// ── pages ──
function showPage() {
  S.page = location.hash.startsWith('#records') ? 'records' : 'run'
  const linked = /^#records\/(\d+)$/.exec(location.hash)
  if (linked) R.selected = Number(linked[1])
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.dataset.page === S.page))
  $('#page-run').hidden = S.page !== 'run'
  $('#page-records').hidden = S.page !== 'records'
  if (S.page === 'records') loadRecords()
  else refreshState()
}
window.addEventListener('hashchange', showPage)

// ═════════════ event panel (shared by both pages) ═════════════
class EventPanel {
  constructor(arm) {
    this.arm = arm
    this.el = h('div', { class: `panel ${ARM[arm].side}` })
    this.dir = null
    this.reset()
  }
  reset(placeholder = '暂无') {
    clearTimeout(this.timer)
    this.dir = null; this.events = []; this.record = null; this.agent = 'all'; this.follow = true; this.fresh = 0
    this.kinds = this.kinds || { llm_output: true, result: true, chat: true, inventory: true, verdict: true, warn: true, status: true }
    this.el.replaceChildren(h('div', { class: 'phead' }, h('b', { class: ARM[this.arm].side }, ARM[this.arm].label)), h('div', { class: 'empty' }, placeholder))
  }
  /** Show trial dir; live = keep polling while it runs. */
  show(dir, { placeholder } = {}) {
    if (!dir) { if (this.dir || placeholder !== this.placeholder) { this.placeholder = placeholder; this.reset(placeholder) } return }
    if (dir === this.dir) return
    this.reset('加载中…'); this.dir = dir; this.placeholder = null
    this.build(); this.poll()
  }
  build() {
    this.head = h('div', { class: 'phead' })
    this.tabs = h('div', { class: 'atabs' })
    const kindLabels = { llm_output: 'LLM 回复', result: '命令结果', chat: '对话', inventory: '背包', verdict: '裁判', warn: '告警', status: '状态' }
    this.kindBar = h('div', { class: 'kinds' }, ...Object.entries(kindLabels).map(([k, label]) =>
      h('label', {}, h('input', { type: 'checkbox', checked: this.kinds[k], onchange: e => { this.kinds[k] = e.target.checked; this.rerender() } }), label)))
    this.list = h('div', { class: 'events' })
    this.list.addEventListener('scroll', () => {
      const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 30
      this.follow = atBottom
      if (atBottom) { this.fresh = 0; this.newBtn.hidden = true }
    })
    this.newBtn = h('button', { class: 'newbtn', hidden: true, onclick: () => { this.follow = true; this.list.scrollTop = this.list.scrollHeight; this.newBtn.hidden = true; this.fresh = 0 } }, '')
    this.cards = h('div', { class: 'cards' })
    this.el.replaceChildren(this.head, this.tabs, this.kindBar, this.list, this.cards)
  }
  async poll() {
    const dir = this.dir
    let data
    try { data = await api(`/api/events?dir=${encodeURIComponent(dir)}&since=${this.events.length}`) } catch (e) {
      if (dir === this.dir) this.timer = setTimeout(() => this.poll(), 3000)
      return
    }
    if (dir !== this.dir) return
    if (data.total < this.events.length) { this.events = []; this.list.replaceChildren() } // file rewritten
    const first = !this.record
    this.record = data.record
    const added = data.events
    this.events.push(...added)
    if (first) this.renderTabs()
    this.renderHead()
    this.append(added)
    this.renderCards()
    if (data.running) this.timer = setTimeout(() => this.poll(), 1500)
  }
  renderHead() {
    const r = this.record
    if (!r) return
    const elapsed = r.goAt ? (r.elapsedSec ?? (Date.now() - Date.parse(r.goAt)) / 1000) : 0
    const running = !r.outcome
    const pct = Math.min(100, 100 * elapsed / (r.timeoutSec || 1))
    this.head.replaceChildren(
      h('b', { class: ARM[this.arm].side }, ARM[this.arm].label),
      h('span', { class: 'muted' }, this.dir),
      running ? h('span', {}, h('span', { class: 'st running pill' }, r.goAt ? '运行中' : '准备中'), ` ${fmtSec(elapsed)} / ${fmtSec(r.timeoutSec)}`)
        : h('span', {}, h('span', { class: r.success ? 'ok' : 'bad' }, r.success ? '✔ ' : '✘ '), OUTCOME[r.outcome] || r.outcome, ` ${fmtSec(r.elapsedSec)}`),
      running && r.goAt ? h('div', { class: 'tbar' }, h('i', { style: `width:${pct}%` })) : null,
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted small' }, r.usage ? `${r.usage.chatCalls} 次调用 · ${((r.usage.promptTokens + r.usage.completionTokens) / 1000).toFixed(0)}k tokens · ${fmtCost(r.usage.listCost)}` : ''),
      r.run ? h('span', { class: 'muted small', title: '运行条件' }, `工位${r.run.lane}·${r.run.laneMode === 'parallel' ? '并行' : '串行'}·槽位${r.run.slot}`) : null)
  }
  renderTabs() {
    const agents = this.record?.agents || []
    const tab = (id, label) => h('button', { class: this.agent === id ? 'active' : '', onclick: () => { this.agent = id; this.renderTabs(); this.rerender() } }, label)
    this.tabs.replaceChildren(tab('all', '全部'), ...agents.map(a => tab(a, a)))
  }
  visible(e) {
    if (!this.kinds[e.kind]) return false
    if (this.agent === 'all') return true
    return e.agent === this.agent || (e.kind === 'chat' && e.text.includes(this.agent)) || e.agent === '裁判'
  }
  row(e) {
    const agents = this.record?.agents || []
    const idx = agents.indexOf(e.agent)
    const color = idx >= 0 ? ['#2f6fd1', '#b5562b', '#1f8a4c', '#8a3fb5', '#a07800'][idx % 5] : '#6b7385'
    const icon = { llm_output: '💬', chat: '🗨', inventory: '🎒', verdict: '⚖', warn: '⚠', status: '●' }[e.kind] || (e.ok === false ? '✘' : e.ok === true ? '✔' : 'ℹ')
    const long = e.text && (e.text.length > 220 || e.text.split('\n').length > 2)
    const tx = h('div', { class: 'tx' + (long ? ' clip' : '') })
    if (e.cmd) tx.append(h('span', { class: 'cmd' }, e.cmd), e.kind === 'llm_output' ? '\n' : ' → ')
    tx.append(e.text || '')
    const tools = []
    if (long) tools.push(h('button', { class: 'link more', onclick: ev => { tx.classList.toggle('clip'); ev.target.textContent = tx.classList.contains('clip') ? '展开' : '收起' } }, '展开'))
    if (e.ref) tools.push(h('button', { class: 'link more', onclick: () => this.showInput(e) }, '看输入'))
    if (e.meta) tools.push(h('span', { class: 'muted more' }, ` ${e.meta}`))
    const el = h('div', { class: `ev k-${e.kind} ok${e.ok}`, 'data-t': e.t },
      h('span', { class: 't' }, `${e.t}s`), h('span', { class: 'ag', style: `color:${color}`, title: e.agent }, e.agent), h('span', {}, icon), h('div', {}, tx, tools.length ? h('div', {}, ...tools) : null))
    return el
  }
  append(list) {
    const show = list.filter(e => this.visible(e))
    if (!show.length) return
    const frag = document.createDocumentFragment()
    for (const e of show) frag.append(this.row(e))
    this.list.append(frag)
    if (this.follow) this.list.scrollTop = this.list.scrollHeight
    else { this.fresh += show.length; this.newBtn.textContent = `↓ 有 ${this.fresh} 条新事件`; this.newBtn.hidden = false; this.list.append(this.newBtn) }
  }
  rerender() {
    this.list.replaceChildren()
    const frag = document.createDocumentFragment()
    for (const e of this.events) if (this.visible(e)) frag.append(this.row(e))
    this.list.append(frag)
    if (this.follow) this.list.scrollTop = this.list.scrollHeight
  }
  renderCards() {
    const agents = this.record?.agents || []
    const tl = this.record?.inventoryTimeline
    const inv = tl?.length ? tl[tl.length - 1].inventories : null
    this.cards.replaceChildren(...agents.map(a => {
      const mine = this.events.filter(e => e.agent === a)
      const out = [...mine].reverse().find(e => e.kind === 'llm_output')
      const res = [...mine].reverse().find(e => e.kind === 'result')
      const items = inv ? (inv[a] === null ? '离线' : Object.entries(inv[a] || {}).map(([k, v]) => `${v} ${k}`).join(', ') || '（空）') : '—'
      return h('div', { class: 'acard' }, h('b', {}, a),
        h('div', { title: out?.text || '' }, '命令：', out?.cmd || (out?.text || '—').slice(0, 60)),
        h('div', { title: res?.text || '' }, '结果：', res ? `${res.ok === false ? '✘ ' : ''}${(res.text || '').slice(0, 60)}` : '—'),
        h('div', { title: items }, '背包：', items))
    }))
  }
  async showInput(e) {
    modal(`${e.agent} 在 ${e.t}s 的模型输入`, h('pre', {}, '加载中…'))
    try { const { text } = await api(`/api/input?dir=${encodeURIComponent(this.dir)}&ref=${encodeURIComponent(e.ref)}`); $('#modalBody').replaceChildren(h('pre', {}, text)) }
    catch (err) { $('#modalBody').replaceChildren(h('pre', {}, err.message)) }
  }
  jumpTo(t) {
    const rows = [...this.list.querySelectorAll('.ev')]
    rows.forEach(r => r.classList.remove('hit'))
    const target = rows.find(r => Number(r.dataset.t) >= t) || rows[rows.length - 1]
    if (!target) return
    target.classList.add('hit')
    this.follow = false
    this.list.scrollTop = target.offsetTop - this.list.clientHeight / 3
  }
}

// ═════════════ run page ═════════════
const live = { mindcraft: new EventPanel('mindcraft'), stevex: new EventPanel('stevex') }
$('#liveSplit').append(live.mindcraft.el, live.stevex.el)
function resetPanels() { S.viewLane = null; S.laneView = {}; for (const p of Object.values(live)) p.reset() }

function laneOptions(select, { auto = true } = {}) {
  const lanes = S.state?.lanes || []
  const want = [auto ? ['auto', '自动（任意工位）'] : null, ...lanes.map(l => [String(l.id), `工位 ${l.id}`])].filter(Boolean)
  const key = want.map(w => w[0]).join('|')
  if (select.dataset.v === key) return
  const cur = select.value
  select.replaceChildren(...want.map(([v, label]) => h('option', { value: v }, label)))
  if (want.some(w => w[0] === cur)) select.value = cur
  select.dataset.v = key
}

function renderLanes() {
  const s = S.state
  laneOptions($('#fLane'))
  laneOptions($('#viewLane'), { auto: false })
  if (S.viewLane == null || !s.lanes.some(l => l.id === S.viewLane)) S.viewLane = s.lanes.find(l => l.current)?.id ?? s.lanes[0]?.id ?? null
  if (S.viewLane != null) $('#viewLane').value = String(S.viewLane)
  $('#lanes').replaceChildren(...s.lanes.map(l => {
    const c = l.current
    const st = l.wanted === 'pause' && l.current ? '暂停中（跑完当前）' : LANE_ST[l.status] || l.status
    return h('div', { class: 'lane' + (l.id === S.viewLane ? ' viewing' : ''), onclick: () => { S.viewLane = l.id; renderLanes(); syncLive() } },
      h('div', { class: 'head' }, h('span', {}, `工位 ${l.id} · ${l.settings.mode === 'parallel' ? '并行 2 台' : '串行 1 台'}`), h('span', { class: `st ${l.status}` }, st)),
      h('div', { class: 'arms' }, c ? [h('b', {}, `#${c.no} `), `${KIND[c.type] || c.type} `, h('span', { class: 'muted' }, c.taskId)] : h('span', { class: 'muted' }, l.message ? '' : '没有运行中的任务')),
      c ? h('div', { class: 'arms' }, ...ARMS.map(arm => { const a = c.arms[arm]; return h('div', {}, h('span', { class: `pill ${ARM[arm].side}` }, arm), ' ', a ? (a.outcome ? `${OUTCOME[a.outcome] || a.outcome} ${fmtSec(a.elapsedSec)}` : `运行中 · 槽位 ${a.slot}`) : '等待') })) : null,
      l.message ? h('div', { class: 'arms err' }, l.message) : null,
      h('div', { class: 'muted small' }, `服务器内存 ${l.settings.xmxGB} GB · 槽位 ${l.slots.join('、')}${l.pending ? ' · 设置待生效' : ''}${l.settings.enabled ? '' : ' · 已停用'}`),
      h('div', { class: 'btns', onclick: e => e.stopPropagation() },
        h('button', { class: 'small', disabled: !l.settings.enabled || (l.wanted === 'run'), onclick: () => start(l.id) }, '▶ 开始'),
        h('button', { class: 'small', disabled: l.wanted !== 'run', onclick: () => act('/api/run/pause', { lane: l.id }) }, '⏸ 跑完当前后暂停'),
        h('button', { class: 'small danger', disabled: !l.current, onclick: () => { if (confirm(`立即中止工位 ${l.id} 的 #${l.current.no}？正在运行的试次记为"已中止"，不计入统计，并放回队首。`)) act('/api/run/abort', { lane: l.id }) } }, '■ 中止')))
  }))
}
async function act(url, body) { try { await api(url, body); refreshState() } catch (e) { alert(e.message) } }
async function start(lane = null, acceptCodeChange = false) {
  try { await api('/api/run/start', { lane, acceptCodeChange }); refreshState() } catch (e) {
    if (e.code === 'CODE_CHANGED' && confirm(`${e.message}\n\n正式实验要求代码冻结。确定要在新代码上继续吗？改动会记录在 manifest 里。`)) return start(lane, true)
    if (e.code !== 'CODE_CHANGED') alert(e.message)
  }
}
$('#startAll').onclick = () => start()
$('#pauseAll').onclick = () => act('/api/run/pause', {})
$('#abortAll').onclick = () => { if (confirm('立即中止所有工位？正在运行的试次记为"已中止"，不计入统计，并放回队首。')) act('/api/run/abort', {}) }
$('#viewLane').onchange = e => { S.viewLane = Number(e.target.value); renderLanes(); syncLive() }

function renderQueue() {
  const s = S.state
  const byNo = S.tasks ? new Map(S.tasks.map(t => [t.no, t])) : new Map()
  if (!S.tasks) loadTasks()
  $('#queueTitle').textContent = `队列（${s.queue.length} 个任务；共享 ${s.queue.filter(i => i.lane == null).length}，指定工位 ${s.queue.filter(i => i.lane != null).length}）`
  if (!s.queue.length) { $('#queue').replaceChildren(h('div', { class: 'empty' }, '队列是空的。在上面输入任务序列，点"加入队列"。')); return }
  const rows = s.queue.slice(0, 400).map(item => {
    const t = byNo.get(item.no)
    const sel = h('select', { disabled: Boolean(item.runningOn), onchange: e => act('/api/queue/assign', { ids: [item.id], lane: e.target.value }) },
      h('option', { value: 'auto' }, '自动'), ...s.lanes.map(l => h('option', { value: l.id, selected: item.lane === l.id }, `工位 ${l.id}`)))
    return h('tr', { class: item.runningOn ? 'running' : '' },
      h('td', {}, h('b', {}, `#${item.no}`)), h('td', {}, t ? KIND[t.kind] : ''), h('td', {}, t?.target || ''), h('td', {}, t ? `${t.agents}` : ''),
      h('td', {}, item.arms.map(a => h('span', { class: `pill ${ARM[a].side}` }, a)), item.rerun ? h('span', { class: 'pill' }, '重跑') : null),
      h('td', {}, item.runningOn ? `运行中（工位 ${item.runningOn}）` : sel),
      h('td', { class: 'small' }, item.runningOn ? '' : [
        h('button', { class: 'link', title: '移到最前', onclick: () => act('/api/queue/move', { id: item.id, delta: 'top' }) }, '⤒'),
        h('button', { class: 'link', title: '上移', onclick: () => act('/api/queue/move', { id: item.id, delta: -1 }) }, '↑'),
        h('button', { class: 'link', title: '下移', onclick: () => act('/api/queue/move', { id: item.id, delta: 1 }) }, '↓'),
        h('button', { class: 'link', title: '移出队列', onclick: () => act('/api/queue/remove', { ids: [item.id] }) }, '✕')]))
  })
  $('#queue').replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...['#', '类型', '目标', 'agents', '要跑的臂', '工位', ''].map(x => h('th', {}, x)))), h('tbody', {}, ...rows)),
    s.queue.length > 400 ? h('div', { class: 'muted small' }, `……还有 ${s.queue.length - 400} 个`) : '')
}
$('#clearQueue').onclick = () => { if (confirm('清空队列（正在运行的任务不受影响）？')) act('/api/queue/clear', {}) }
function renderNotices() {
  const list = S.state.notices
  $('#noticesBox').querySelector('summary').textContent = `系统消息（${list.length}）`
  $('#notices').replaceChildren(...list.slice().reverse().map(n => h('div', { class: n.level === 'error' ? 'err' : n.level === 'warn' ? 'warn' : '' }, `${new Date(n.at).toLocaleTimeString()}  ${n.text}`)))
}

// selection + preview
function selectionBody() {
  return { spec: $('#seq').value, lane: $('#fLane').value, rerun: $('#fRerun').checked,
    filters: { type: $('#fType').value, agents: $('#fAgents').value, status: $('#fRerun').checked ? 'all' : $('#fStatus').value } }
}
let previewTimer = null
function updatePreview() {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(async () => {
    const local = window.parseSequence($('#seq').value, S.state?.total || 352)
    if (local.errors.length) { $('#preview').className = 'small err'; $('#preview').textContent = local.errors.join('；'); return }
    try {
      const p = await api('/api/queue/preview', selectionBody())
      $('#preview').className = 'small ' + (p.errors.length ? 'err' : 'muted')
      $('#preview').textContent = p.errors.length ? p.errors.join('；') :
        `匹配 ${p.total} 个任务` + (p.segments.length > 1 || p.segments[0]?.lane ? '：' + p.segments.map(s => `${s.lane ? '工位 ' + s.lane : '自动'} ${s.count} 个`).join('，') : '') +
        ($('#fRerun').checked ? '（允许重跑：已执行过的臂会再跑一次，作为新的 attempt，不替换计入统计的结果）' : '（已执行过的臂会自动跳过）')
    } catch (e) { $('#preview').className = 'small err'; $('#preview').textContent = e.message }
  }, 250)
}
for (const id of ['#seq', '#fType', '#fAgents', '#fStatus', '#fLane', '#fRerun']) $(id).addEventListener('input', updatePreview)
$('#addQueue').onclick = async () => {
  try {
    const r = await api('/api/queue/add', selectionBody())
    toast(`已加入 ${r.added} 个任务` + (r.alreadyQueued ? `；${r.alreadyQueued} 个已在队列中` : '') + (r.alreadyExecuted ? `；${r.alreadyExecuted} 个两臂都已执行过，已跳过` : ''))
    refreshState()
  } catch (e) { toast(e.message, true) }
}

// live panels follow the viewed lane
function syncLive() {
  const lane = S.state?.lanes.find(l => l.id === S.viewLane)
  if (!lane) return
  const c = lane.current
  if (c) S.laneView[lane.id] = { no: c.no, taskId: c.taskId, type: c.type, mode: c.mode, arms: Object.fromEntries(ARMS.map(a => [a, c.arms[a]?.dir || S.laneView[lane.id]?.no === c.no && S.laneView[lane.id]?.arms[a] || null])) }
  const v = S.laneView[lane.id]
  $('#viewTask').textContent = v ? `#${v.no} ${KIND[v.type] || v.type} · ${v.taskId}${c ? '' : '（已结束）'}` : ''
  for (const arm of ARMS) {
    const dir = v?.arms[arm]
    let placeholder = '这个工位还没有运行过任务'
    if (v && !dir) placeholder = c && c.mode === 'serial' ? '等待中（串行工位：两臂先后运行）' : c ? '这一臂已执行过，本次不需要运行' : '本次没有运行这一臂'
    live[arm].show(dir, { placeholder })
  }
}

// lane settings
$('#laneSettings').onclick = async () => {
  const info = await api('/api/lanes')
  let lanes = info.lanes.map(l => ({ ...l.settings }))
  const slotPorts = JSON.parse(JSON.stringify(info.slotPorts || {}))
  const machine = h('input', { value: info.machine || '', placeholder: '如 alice-desktop（只用来区分数据来自哪台机器）', style: 'width:320px' })
  const body = h('div', {})
  const memLine = h('div', { class: 'memline' })
  const err = h('div', { class: 'err small' })
  const est = l => l.mode === 'parallel' ? 2 * l.xmxGB + 2 : l.xmxGB + 1.5
  const defaultPorts = k => {
    const base = info.lanes[0]?.slots?.[0]?.ports
    return base ? { server: base.server + k, rcon: base.rcon + k, mindserver: base.mindserver + k, stevexWeb: base.stevexWeb + 10 * k } : {}
  }
  const draw = () => {
    const rows = lanes.map((l, i) => {
      const id = i + 1
      const slots = l.mode === 'parallel' ? [2 * i, 2 * i + 1] : [2 * i]
      return h('tr', {},
        h('td', {}, h('b', {}, `工位 ${id}`)),
        h('td', {}, h('select', { onchange: e => { l.mode = e.target.value; draw() } }, h('option', { value: 'serial', selected: l.mode === 'serial' }, '串行（1 台服务器）'), h('option', { value: 'parallel', selected: l.mode === 'parallel' }, '并行（2 台服务器）'))),
        h('td', {}, h('input', { type: 'number', min: 2, max: 8, value: l.xmxGB, onchange: e => { l.xmxGB = Number(e.target.value); draw() } }), ' GB'),
        h('td', {}, h('input', { type: 'checkbox', checked: l.enabled, onchange: e => { l.enabled = e.target.checked; draw() } })),
        h('td', { class: 'small' }, ...slots.map(k => {
          const p = { ...defaultPorts(k), ...(slotPorts[k] || {}) }
          const input = (key, label) => h('label', { class: 'inline' }, label, h('input', { type: 'number', style: 'width:78px', value: p[key], onchange: e => { slotPorts[k] = { ...(slotPorts[k] || {}), [key]: Number(e.target.value) } } }))
          return h('div', {}, `槽位 ${k}：`, input('server', 'MC'), input('rcon', 'RCON'), input('mindserver', 'MindServer'), input('stevexWeb', 'steveX'))
        })),
        h('td', {}, `${est(l).toFixed(1)} GB`),
        h('td', {}, lanes.length > 1 && i === lanes.length - 1 ? h('button', { class: 'link', onclick: () => { lanes.pop(); draw() } }, '删除') : ''))
    })
    const need = lanes.filter(l => l.enabled).reduce((a, l) => a + est(l), 0)
    const over = need > info.memory.freeGB
    memLine.replaceChildren(h('span', { class: over ? 'err' : 'ok' }, `启用的工位估计需要 ${need.toFixed(1)} GB 内存`),
      `；本机共 ${info.memory.totalGB.toFixed(1)} GB，当前空闲 ${info.memory.freeGB.toFixed(1)} GB（正在运行的工位占用的内存会算作可用）。`,
      over ? h('span', { class: 'err' }, '超过当前空闲内存，仍可保存，但运行时可能内存不足。') : '')
    body.replaceChildren(
      h('div', { class: 'small muted' }, '一个工位一次跑一个任务的两臂。并行：两臂各用一台服务器、同时开跑；串行：一台服务器，两臂先后跑（顺序由种子随机决定）。同一台机器上建议所有工位用同一种模式。正在运行的工位改了设置，会在当前任务跑完后生效。'),
      h('table', { class: 'lanecfg' }, h('thead', {}, h('tr', {}, ...['', '模式', '服务器内存', '启用', '端口（自动分配，可改）', '内存估计', ''].map(x => h('th', {}, x)))), h('tbody', {}, ...rows)),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { onclick: () => { if (lanes.length < 8) { lanes.push({ mode: lanes[0]?.mode || 'serial', xmxGB: 3, enabled: true }); draw() } } }, '＋ 添加工位')),
      memLine,
      h('label', { style: 'margin-top:10px' }, '机器标签（记录在每个试次里，组员分机器跑时用来区分）', machine),
      err,
      h('div', { class: 'row', style: 'margin-top:12px' }, h('div', { class: 'spacer' }),
        h('button', { onclick: () => { $('#modal').hidden = true } }, '取消'),
        h('button', { class: 'primary', onclick: async () => {
          try { await api('/api/lanes', { lanes, machine: machine.value, slotPorts }); $('#modal').hidden = true; refreshState() } catch (e) { err.textContent = e.message }
        } }, '保存')))
  }
  draw()
  modal('工位设置', body)
}

// ═════════════ records page ═════════════
async function loadTasks() { S.tasks = await api('/api/tasks'); return S.tasks }
const R = { status: 'all', sort: 'no', dir: 1, selected: null, panels: { mindcraft: new EventPanel('mindcraft'), stevex: new EventPanel('stevex') } }

async function loadRecords() {
  await loadTasks()
  renderOverview()
  renderTaskTable()
  if (R.selected) showDetail(R.selected, { keep: true })
}
setInterval(() => { if (S.page === 'records' && !document.hidden) { loadTasks().then(() => renderTaskTable()) } }, 10000)

async function renderOverview() {
  let s
  try { s = await api('/api/summary') } catch { return }
  const by = {}
  for (const g of s.groups) { const a = by[g.arm] ||= { n: 0, success: 0, seconds: 0, cost: 0 }; a.n += g.n; a.success += g.success; a.seconds += g.seconds; a.cost += g.cost }
  const pct = (a, b) => b ? `${(100 * a / b).toFixed(1)}%` : '-'
  const kinds = [...new Set(s.groups.map(g => g.kind))]
  $('#overview').replaceChildren(
    h('div', { class: 'row wrap' }, ...ARMS.map(arm => { const a = by[arm] || { n: 0, success: 0, seconds: 0, cost: 0 }; return h('div', { style: 'margin-right:30px' },
      h('span', { class: `pill ${ARM[arm].side}` }, arm), ' ', h('b', {}, `成功 ${a.success}/${a.n}（${pct(a.success, a.n)}）`), h('span', { class: 'muted' }, ` · 平均用时 ${fmtSec(a.n ? a.seconds / a.n : null)} · 花费 ${fmtCost(a.cost)}`)) }),
      h('span', { class: 'muted small' }, `配对：都成功 ${s.pairs.both} · 只有 A ${s.pairs.onlyA} · 只有 B ${s.pairs.onlyB} · 都失败 ${s.pairs.neither}`)),
    kinds.length ? h('details', {}, h('summary', { class: 'small' }, '按任务类别'),
      h('table', {}, h('thead', {}, h('tr', {}, ...['类别', 'mindcraft 成功率', 'stevex 成功率', 'mindcraft 平均用时', 'stevex 平均用时'].map(x => h('th', {}, x)))),
        h('tbody', {}, ...kinds.map(k => { const g = arm => s.groups.find(x => x.kind === k && x.arm === arm)
          return h('tr', {}, h('td', {}, KIND[k] || k), ...ARMS.map(a => h('td', {}, g(a) ? `${g(a).success}/${g(a).n}（${pct(g(a).success, g(a).n)}）` : '-')), ...ARMS.map(a => h('td', {}, g(a) ? fmtSec(g(a).seconds / g(a).n) : '-'))) })))) : null,
    s.mixedModes ? h('div', { class: 'warn small' }, '注意：本实验混用了并行和串行工位，比较用时请按模式分层（见 summary.md）。') : null)
}

function filteredTasks() {
  const q = $('#rSearch').value.trim().toLowerCase()
  const type = $('#rType').value, agents = $('#rAgents').value, result = $('#rResult').value
  return S.tasks.filter(t => {
    if (R.status !== 'all' && t.status !== R.status) return false
    if (type !== 'all' && t.kind !== type && t.type !== type) return false
    if (agents !== 'all' && t.agents !== Number(agents)) return false
    const a = t.mindcraft.result, b = t.stevex.result
    if (result === 'aWin' && !(a?.success && b && !b.success)) return false
    if (result === 'bWin' && !(b?.success && a && !a.success)) return false
    if (result === 'bothOk' && !(a?.success && b?.success)) return false
    if (result === 'bothFail' && !(a && b && !a.success && !b.success)) return false
    if (result === 'warn' && !(t.mindcraft.warn || t.stevex.warn)) return false
    if (q && !(`#${t.no}` === q || String(t.no) === q || t.taskId.toLowerCase().includes(q) || t.target.toLowerCase().includes(q))) return false
    return true
  })
}
function renderTaskTable() {
  if (!S.tasks) return
  const counts = { all: S.tasks.length, none: 0, mindcraft: 0, stevex: 0, both: 0 }
  for (const t of S.tasks) counts[t.status]++
  $('#statusTabs').replaceChildren(...['all', 'none', 'mindcraft', 'stevex', 'both'].map(k =>
    h('button', { class: R.status === k ? 'active' : '', onclick: () => { R.status = k; renderTaskTable() } }, `${k === 'all' ? '全部' : STATUS[k]} ${counts[k]}`)))
  const rows = filteredTasks()
  const key = { no: t => t.no, kind: t => t.kind, agents: t => t.agents, a: t => t.mindcraft.result?.elapsedSec ?? Infinity, b: t => t.stevex.result?.elapsedSec ?? Infinity }[R.sort]
  rows.sort((x, y) => (key(x) > key(y) ? 1 : key(x) < key(y) ? -1 : x.no - y.no) * R.dir)
  const th = (k, label) => h('th', { class: 'sortable', onclick: () => { R.dir = R.sort === k ? -R.dir : 1; R.sort = k; renderTaskTable() } }, label + (R.sort === k ? (R.dir > 0 ? ' ▲' : ' ▼') : ''))
  $('#taskTable').replaceChildren(
    h('thead', {}, h('tr', {}, th('no', '#'), th('kind', '类型'), h('th', {}, '目标'), th('agents', 'agents'), h('th', {}, '任务 ID'), th('a', 'mindcraft'), th('b', 'stevex'))),
    h('tbody', {}, ...rows.map(t => h('tr', { class: R.selected === t.no ? 'sel' : '', onclick: () => showDetail(t.no) },
      h('td', {}, h('b', {}, t.no)), h('td', {}, KIND[t.kind]), h('td', {}, t.target), h('td', {}, t.agents), h('td', { class: 'muted small' }, t.taskId),
      h('td', {}, resultBadge(t.mindcraft.result, t.mindcraft.executed, t.mindcraft.warn, t.mindcraft.running)),
      h('td', {}, resultBadge(t.stevex.result, t.stevex.executed, t.stevex.warn, t.stevex.running))))))
}
for (const id of ['#rType', '#rAgents', '#rResult', '#rSearch']) $(id).addEventListener('input', () => renderTaskTable())

const BLOCK_COLORS = {}
function blockColor(name) {
  if (name === 'air') return '#ffffff'
  if (!BLOCK_COLORS[name]) { let x = 0; for (const c of name) x = (x * 31 + c.charCodeAt(0)) >>> 0; BLOCK_COLORS[name] = `hsl(${x % 360} 45% ${55 + (x >> 9) % 25}%)` }
  return BLOCK_COLORS[name]
}
function blueprintView(bp, mismatches) {
  const wrap = h('div', {})
  const levelSel = h('select', {}, ...bp.levels.map((l, i) => h('option', { value: i }, `第 ${l.level} 层（y=${l.coordinates[1]}）`)))
  const area = h('div', { class: 'bp' })
  const bad = new Set((mismatches || []).map(c => `${c.x},${c.y},${c.z}`))
  const draw = () => {
    const level = bp.levels[Number(levelSel.value)]
    const [bx, by, bz] = level.coordinates
    const cols = Math.max(...level.placement.map(r => r.length))
    const used = new Set()
    const grid = h('div', { class: 'bpgrid', style: `grid-template-columns:repeat(${cols},14px)` }, ...level.placement.flatMap((row, dz) => row.map((block, dx) => {
      used.add(block)
      const miss = bad.has(`${bx + dx},${by},${bz + dz}`)
      return h('i', { style: `background:${blockColor(block)}${miss ? ';outline:2px solid #c0392b;outline-offset:-2px' : ''}`, title: `${block} @ ${bx + dx} ${by} ${bz + dz}${miss ? '（最终不匹配）' : ''}` }, miss ? '✘' : '')
    })))
    area.replaceChildren(grid, h('div', { class: 'bplegend' }, ...[...used].sort().flatMap(b => [h('i', { style: `background:${blockColor(b)};border:1px solid #ddd` }), b])))
  }
  levelSel.onchange = draw
  draw()
  wrap.append(h('div', { class: 'row' }, h('b', {}, '蓝图'), levelSel, mismatches ? h('span', { class: 'muted small' }, '✘ = 计入统计的那次试次结束时不匹配的格子（最多显示 50 个）') : null), area)
  return wrap
}

async function showDetail(no, { keep = false } = {}) {
  R.selected = no
  if (location.hash !== `#records/${no}`) history.replaceState(null, '', `#records/${no}`)
  renderTaskTable()
  const d = await api(`/api/task?no=${no}`)
  const e = d.entry, t = d.task
  const box = h('div', {})
  const info = h('dl', { class: 'kv' },
    h('dt', {}, '编号 / ID'), h('dd', {}, `#${e.no} · ${e.taskId}`),
    h('dt', {}, '类型'), h('dd', {}, `${KIND[e.kind]}（${e.file}）`),
    h('dt', {}, '目标'), h('dd', {}, e.target),
    h('dt', {}, 'agent 数'), h('dd', {}, e.agents),
    h('dt', {}, '超时'), h('dd', {}, fmtSec(e.timeoutSec)),
    h('dt', {}, '世界'), h('dd', {}, e.type === 'techtree' ? 'Forest' : 'Superflat'),
    t.depth != null ? [h('dt', {}, '计划深度'), h('dd', {}, `${t.depth} / ${t.max_depth}`)] : null,
    t.missing_items?.length ? [h('dt', {}, '缺失物品'), h('dd', {}, t.missing_items.join(', '))] : null,
    t.requires_ctable != null || t.requires_crafting_table != null ? [h('dt', {}, '需要工作台'), h('dd', {}, String(t.requires_ctable ?? t.requires_crafting_table))] : null,
    t.blocked_access_to_recipe?.length ? [h('dt', {}, '看不到配方'), h('dd', {}, JSON.stringify(t.blocked_access_to_recipe))] : null,
    t.recipes ? [h('dt', {}, '菜谱'), h('dd', {}, h('div', { class: 'goal' }, Object.entries(t.recipes).map(([k, v]) => `${k}：\n  ${v.join('\n  ')}`).join('\n')))] : null,
    h('dt', {}, '开场对话'), h('dd', {}, t.conversation || '—'))
  const agents = h('div', { class: 'agents' }, ...d.agents.map(a => h('div', { class: 'acard' }, h('b', {}, a.name),
    h('div', {}, '初始背包：', Object.entries(a.initialInventory).map(([k, v]) => `${v} ${k}`).join(', ') || '（空）'),
    h('div', {}, '禁用命令：', a.blocked.length ? a.blocked.join(', ') + '（B 臂无对应命令）' : '—'),
    h('div', { class: 'goal' }, a.goal || ''))))
  // attempts + panels
  const sel = {}
  const split = h('div', { class: 'split' }, R.panels.mindcraft.el, R.panels.stevex.el)
  const heads = h('div', { class: 'split' }, ...ARMS.map(arm => {
    const list = d.attempts[arm]
    const s = h('select', { onchange: () => R.panels[arm].show(s.value || null, { placeholder: '没有执行记录' }) },
      ...(list.length ? list.map(a => h('option', { value: a.dir, selected: a.counted }, `attempt ${a.attempt} · ${OUTCOME[a.outcome] || a.outcome || '运行中/中断'}${a.counted ? '（计入统计）' : ''}`)) : [h('option', { value: '' }, '没有执行记录')]))
    sel[arm] = s
    return h('div', { class: 'row' }, h('span', { class: `pill ${ARM[arm].side}` }, arm), s)
  }))
  // inventory scrubber (both arms, server-side truth)
  const scrub = h('div', {})
  box.append(h('div', { class: 'card' }, h('h3', {}, `#${e.no} 任务详情`), info, agents, d.blueprint ? blueprintView(d.blueprint, null) : null),
    h('div', { class: 'card' }, h('h3', {}, '两臂日志'), heads, scrub, split))
  $('#detail').replaceChildren(box)
  for (const arm of ARMS) R.panels[arm].show(sel[arm].value || null, { placeholder: '没有执行记录' })
  // Fill the scrubber + blueprint mismatches once records are loaded.
  setTimeout(() => buildScrubber(scrub, d, box), 400)
  if (!keep) box.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function buildScrubber(scrub, d) {
  const recs = ARMS.map(a => R.panels[a].record).filter(Boolean)
  if (!recs.length) { if (ARMS.some(a => R.panels[a].dir)) setTimeout(() => buildScrubber(scrub, d), 500); return }
  const max = Math.max(...recs.map(r => r.elapsedSec || 0), 1)
  const out = h('div', { class: 'invgrid' })
  const label = h('span', { class: 'muted' })
  const range = h('input', { type: 'range', min: 0, max: Math.ceil(max), value: 0, step: 1 })
  const update = () => {
    const t = Number(range.value)
    label.textContent = `${t}s`
    out.replaceChildren(...ARMS.map(arm => {
      const r = R.panels[arm].record
      const tl = r?.inventoryTimeline
      if (!tl) return h('div', { class: 'muted' }, r ? (d.entry.type === 'construction' ? '建造任务不记录背包时间线' : '这次试次没有背包时间线') : '无记录')
      const entry = [...tl].reverse().find(x => x.elapsedSec <= t) || tl[0]
      return h('table', {}, h('tbody', {}, ...Object.entries(entry.inventories).map(([a, inv]) => h('tr', {}, h('td', {}, h('b', {}, a)),
        h('td', {}, inv === null ? '离线' : Object.entries(inv).map(([k, v]) => `${v} ${k}`).join(', ') || '（空）')))))
    }))
  }
  range.oninput = () => { update(); for (const arm of ARMS) R.panels[arm].jumpTo(Number(range.value)) }
  scrub.replaceChildren(h('div', { class: 'scrub' }, h('span', { class: 'small' }, '时间轴（拖动：两栏同时跳到这一秒，下方显示服务器上的背包）'), range, label), out)
  update()
  if (d.blueprint) {
    const counted = d.attempts.mindcraft.concat(d.attempts.stevex).filter(a => a.counted)
    // show mismatches of the arm currently selected in the right-most panel that has construction detail
    const r = R.panels.stevex.record?.finalDetail || R.panels.mindcraft.record?.finalDetail
    if (r?.sampleMismatches && counted.length) {
      const card = $('#detail .card')
      const old = card.querySelector('.bp')?.parentElement
      if (old) old.replaceWith(blueprintView(d.blueprint, r.sampleMismatches))
    }
  }
}

// ── boot ──
refreshState().then(() => { showPage(); updatePreview() })
