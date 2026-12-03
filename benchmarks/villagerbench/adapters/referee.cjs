const mineflayer = require('mineflayer')
const bot = mineflayer.createBot({ host: process.env.MC_HOST || '127.0.0.1', port: Number(process.env.MC_PORT), username: 'referee', version: '1.19.2', auth: 'offline' })
bot.once('spawn', () => {
  const pts = [[10,-60,10],[10,-59,10],[10,-58,10],[11,-59,10]]
  for (const [x,y,z] of pts) {
    const b = bot.blockAt(new (require('vec3').Vec3)(x,y,z))
    console.log(`(${x},${y},${z}) = ${b ? b.name : 'unloaded'}${b && b._properties && Object.keys(b._properties).length ? ' ' + JSON.stringify(b._properties) : ''}`)
  }
  setTimeout(() => { bot.quit(); process.exit(0) }, 500)
})
bot.on('error', e => { console.log('ERR ' + e.message); process.exit(1) })
setTimeout(() => { console.log('timeout'); process.exit(1) }, 30000)
