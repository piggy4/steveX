const net = require('node:net')
function rcon (host, port, pass, cmds) {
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
    setTimeout(() => { s.destroy(); reject(new Error('timeout')) }, 30000)
  })
}
;(async () => {
  const cmds = []
  const walls = []
  for (let x = 19; x <= 23; x++) for (let z = 9; z <= 13; z++) {
    const onEdge = (x === 19 || x === 23 || z === 9 || z === 13)
    if (!onEdge) continue
    if (x === 19 && z === 11) continue
    walls.push([x, z])
  }
  for (const y of [-60, -59]) for (const [x, z] of walls) cmds.push(`setblock ${x} ${y} ${z} minecraft:oak_planks replace`)
  cmds.push('setblock 19 -60 11 minecraft:oak_door[half=lower,facing=east,hinge=left] replace')
  cmds.push('setblock 19 -59 11 minecraft:oak_door[half=upper,facing=east,hinge=left] replace')
  cmds.push('clear steveX-1')
  cmds.push('tp steveX-1 21 -60 11')
  cmds.push('gamemode survival steveX-1')
  cmds.push('time set day')
  const res = await rcon(cmds, process.env.MC_HOST || '127.0.0.1', Number(process.env.RCON_PORT), process.env.RCON_PASSWORD || '')
  const fails = res.filter(r => /failed|error|Unknown/i.test(r))
  console.log('commands=' + cmds.length + ' fails=' + fails.length)
  if (fails.length) console.log(fails.slice(0, 5).join(' | '))
  console.log('last: ' + res.slice(-4).join(' | '))
})()
