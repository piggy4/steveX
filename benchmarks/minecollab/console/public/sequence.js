// Task sequence syntax, shared by the browser and the server:
//   "3-28, 40, 100-120"          task numbers (ranges inclusive; separators , ， space)
//   "3-28 @2"                    the segment goes to lane 2 only
//   "1-100 @1; 101-200 @2; 201-352"   several segments separated by ; or ；
//   "" or "all" / "全部"         every task
// parseSequence(text, max) -> { segments: [{ nos: number[], lane: number|null, text }], errors: string[] }
;(function (root) {
  function parseSequence(text, max) {
    const segments = [], errors = []
    const raw = String(text || '').trim()
    const parts = raw ? raw.split(/[;；]/).map(s => s.trim()).filter(Boolean) : ['']
    for (const part of parts) {
      let body = part, lane = null
      const at = /@\s*(\S+)\s*$/.exec(body)
      if (at) {
        lane = Number(at[1])
        if (!Number.isInteger(lane) || lane < 1) { errors.push(`"${part}"：工位号必须是正整数`); continue }
        body = body.slice(0, at.index).trim()
      }
      const nos = []
      if (!body || /^(all|全部)$/i.test(body)) { for (let i = 1; i <= max; i++) nos.push(i) }
      else {
        for (const token of body.split(/[,，\s]+/).filter(Boolean)) {
          const m = /^(\d+)(?:\s*[-~–—]\s*(\d+))?$/.exec(token)
          if (!m) { errors.push(`无法识别 "${token}"（写法如 3-28, 40）`); continue }
          const a = Number(m[1]), b = m[2] ? Number(m[2]) : a
          if (a < 1 || b > max || a > b) { errors.push(`"${token}" 超出范围（任务编号 1–${max}，且起点不大于终点）`); continue }
          for (let i = a; i <= b; i++) nos.push(i)
        }
      }
      segments.push({ nos: [...new Set(nos)], lane, text: part })
    }
    return { segments, errors }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { parseSequence }
  else root.parseSequence = parseSequence
})(this)
