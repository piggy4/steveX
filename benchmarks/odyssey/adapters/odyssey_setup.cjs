const { rcon } = require('./rcon.cjs')
;(async () => {
  const cmds = []
  // 平台（y=159），覆盖出生点附近
  for (let x = -14; x <= 14; x++) for (let z = -6; z <= 10; z++) cmds.push(`setblock ${x} 159 ${z} minecraft:stone replace`)
  // 4 根原木，放在平台上（y=160），彼此隔开
  cmds.push('setblock 4 160 4 minecraft:oak_log replace')
  cmds.push('setblock 4 160 5 minecraft:oak_log replace')
  cmds.push('setblock 4 160 6 minecraft:oak_log replace')
  cmds.push('setblock 4 160 7 minecraft:oak_log replace')
  cmds.push('setblock 5 160 4 minecraft:oak_log replace')
  cmds.push('time set day')
    const res = await rcon(cmds, process.env.MC_HOST || '127.0.0.1', Number(process.env.RCON_PORT), process.env.RCON_PASSWORD || '')
  const fails = res.filter(r => /failed|error|Unknown/i.test(r))
  console.log('commands=' + cmds.length + ' fails=' + fails.length)
  if (fails.length) console.log(fails.slice(0, 3).join(' | '))
})()
