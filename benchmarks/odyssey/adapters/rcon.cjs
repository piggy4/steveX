const net = require('node:net')
function rcon (cmds, host = process.env.MC_HOST || '127.0.0.1', port = Number(process.env.RCON_PORT), pass = process.env.RCON_PASSWORD || '') {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, host); let buf = Buffer.alloc(0); const out = []
    const send = (id, type, body) => {
      const b = Buffer.from(body, 'utf8'); const p = Buffer.alloc(14 + b.length)
      p.writeInt32LE(10 + b.length, 0); p.writeInt32LE(id, 4); p.writeInt32LE(type, 8)
      b.copy(p, 12); p.writeInt16LE(0, 12 + b.length); s.write(p)
    }
    let idx = 0
    const next = () => { if (idx >= cmds.length) return s.end(); send(2 + idx, 2, cmds[idx]) }
    s.on('connect', () => send(1, 3, pass))
    s.on('data', d => {
      buf = Buffer.concat([buf, d])
      while (buf.length >= 12) {
        const len = buf.readInt32LE(0); if (buf.length < 4 + len) return
        const id = buf.readInt32LE(4), type = buf.readInt32LE(8)
        const body = buf.subarray(12, 4 + len - 2).toString('utf8'); buf = buf.subarray(4 + len)
        if (type === 2) { if (id === 1) next(); else s.end() }
        else if (type === 0) { out.push(body); idx++; next() }
      }
    })
    s.on('close', () => resolve(out)); s.on('error', reject)
    setTimeout(() => { s.destroy(); reject(new Error('rcon timeout')) }, 60000)
  })
}
module.exports = { rcon }
