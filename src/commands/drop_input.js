const usage = 'drop <itemName> [count] | drop slot <slot> [count]'
const description = 'Drop exact-name items or drop slot <inventoryRef|hotbarRef> [count] from one fixed player slot. Slot mode never spills to another stack; omitted count drops the selected stack. Name mode spans identical-component stacks only. Close windows first. Items are thrown in the direction you are facing. A drop confirms inventory loss, not delivery'
const assistedUsage = usage.split(' | ').map(form => form + ' [to <player>]').join(' | ')

function splitDrop(args) {
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) return null
  const max = args[0]?.toLowerCase() === 'slot' ? 3 : 2
  const min = max - 1
  for (const index of [min, max]) {
    if (typeof args[index] !== 'string' || args[index].toLowerCase() !== 'to') continue
    if (args.length !== index + 2 || !/^[a-z0-9_]{1,16}$/i.test(args[index + 1] ?? '')) return null
    return { items: args.slice(0, index), recipient: args[index + 1] }
  }
  return { items: args, recipient: null }
}

module.exports = { usage, description, assistedUsage, splitDrop }
