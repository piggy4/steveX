// Minimal SNBT reader for `data get` output (compounds, lists, typed arrays, quoted/bare strings, numbers).
// Numbers lose their type suffix; that is all the referee needs to read inventories and positions.

function parseSnbt(text) {
  let i = 0
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++ }
  const fail = msg => { throw new Error(`SNBT ${msg} at ${i}: ${text.slice(Math.max(0, i - 20), i + 20)}`) }

  function quoted() {
    const q = text[i++]
    let out = ''
    while (i < text.length && text[i] !== q) {
      if (text[i] === '\\') i++
      out += text[i++]
    }
    if (text[i] !== q) fail('unterminated string')
    i++
    return out
  }

  function bare() {
    const start = i
    while (i < text.length && !/[,\]}:\s]/.test(text[i])) i++
    if (i === start) fail('empty value')
    return text.slice(start, i)
  }

  function scalar() {
    if (text[i] === '"' || text[i] === "'") return quoted()
    const raw = bare()
    const num = raw.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)[bslfdBSLFD]?$/)
    if (num) return Number(num[1])
    if (raw === 'true') return true
    if (raw === 'false') return false
    return raw
  }

  function value() {
    ws()
    if (text[i] === '{') return compound()
    if (text[i] === '[') return list()
    return scalar()
  }

  function compound() {
    i++
    const out = {}
    ws()
    if (text[i] === '}') { i++; return out }
    for (;;) {
      ws()
      const key = text[i] === '"' || text[i] === "'" ? quoted() : bare()
      ws()
      if (text[i++] !== ':') fail('expected :')
      out[key] = value()
      ws()
      if (text[i] === ',') { i++; continue }
      if (text[i] === '}') { i++; return out }
      fail('expected , or }')
    }
  }

  function list() {
    i++
    ws()
    if (/^[BIL];/.test(text.slice(i, i + 2))) i += 2
    const out = []
    ws()
    if (text[i] === ']') { i++; return out }
    for (;;) {
      out.push(value())
      ws()
      if (text[i] === ',') { i++; continue }
      if (text[i] === ']') { i++; return out }
      fail('expected , or ]')
    }
  }

  const result = value()
  ws()
  if (i !== text.length) fail('trailing data')
  return result
}

/** Parse the payload of "<name> has the following entity data: <snbt>". Returns undefined if absent. */
function parseDataGet(reply) {
  const marker = 'has the following entity data: '
  const at = reply.indexOf(marker)
  if (at < 0) return undefined
  return parseSnbt(reply.slice(at + marker.length).trim())
}

module.exports = { parseSnbt, parseDataGet }
