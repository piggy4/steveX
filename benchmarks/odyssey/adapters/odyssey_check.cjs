const { rcon } = require('./rcon.cjs')
;(async () => {
  const out = await rcon(['data get entity steveX-1 Inventory'], process.env.MC_HOST || '127.0.0.1', Number(process.env.RCON_PORT), process.env.RCON_PASSWORD || '')
  const s = out.join(' ')
  const logs = (s.match(/minecraft:oak_log/g) || []).length
  const counts = [...s.matchAll(/id: "minecraft:oak_log", Count: (\d+)b/g)].map(m => Number(m[1]))
  console.log('oak_log_stacks=' + logs + ' counts=' + JSON.stringify(counts) + ' total=' + counts.reduce((a, b) => a + b, 0))
})()
