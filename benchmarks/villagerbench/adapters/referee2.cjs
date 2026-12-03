const mineflayer = require('mineflayer')
const bot = mineflayer.createBot({ host: process.env.MC_HOST || '127.0.0.1', port: Number(process.env.MC_PORT), username: 'referee2', version: '1.19.2', auth: 'offline' })
bot.once('spawn', () => {
  const Vec3 = require('vec3').Vec3
  for (const [x,y,z] of [[10,-60,12],[10,-60,10],[10,-59,10],[10,-58,10]]) {
    const b = bot.blockAt(new Vec3(x,y,z))
    console.log(`(${x},${y},${z}) = ${b ? b.name : 'unloaded'}`)
  }
  setTimeout(() => { bot.quit(); process.exit(0) }, 400)
})
bot.on('error', e => { console.log('ERR ' + e.message); process.exit(1) })
setTimeout(() => { console.log('timeout'); process.exit(1) }, 25000)
