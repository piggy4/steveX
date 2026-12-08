const samePosition = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z
const coordinates = p => [p?.x, p?.y, p?.z].every(Number.isSafeInteger)
const xyz = p => `${p.x} ${p.y} ${p.z}`
const adjacent = (a, b) => a.y === b.y && Math.abs(a.x-b.x)+Math.abs(a.z-b.z) === 1

// Advancing the iterator is the only way to start the next operation.
async function* supply({execute, currentWindow, revise, behavior, count, signal}) {
  const {item, dimension} = behavior
  if (!coordinates(behavior.source) || !/^[a-z0-9_]+$/.test(item) ||
      !Number.isSafeInteger(count) || count < 1 || count > 64) throw Error('Invalid supply behavior')
  const check = () => signal?.throwIfAborted()
  async function* call(node, command, options) {
    yield {phase:'before', node, command}
    check()
    const result = await execute(command, {...options,signal})
    yield {phase:'after', node, command, result}
    return result
  }
  const fail = reason => ({ok:false, reason, behavior})
  const position = yield* call('dimension', 'pos')
  if (!position.ok || position.output?.split(' | Dimension: ').at(-1) !== dimension) return fail('DIMENSION_MISMATCH')
  let marker = null
  if (behavior.marker) {
    if (!/^[a-z0-9_]+$/.test(behavior.marker)) throw Error('Invalid marker block')
    const observed = yield* call('marker', 'findblock '+behavior.marker+' 4 8')
    if (!observed.ok || observed.blocks?.length !== 1 || !coordinates(observed.blocks[0].position))
      return fail('MARKER_NOT_UNIQUE')
    marker = observed.blocks[0].position
  }
  let target = behavior.source, patch = null
  let aim = yield* call('aim', 'look block ' + xyz(target))
  if ((marker && !adjacent(target,marker)) || aim.errorCode === 'TARGET_IS_AIR' ||
      (aim.ok && aim.targetMatched && aim.crosshair?.name !== 'chest')) {
    const discovery = yield* call('discover', 'findblock chest 4 8')
    const candidates = discovery.ok ? (discovery.blocks ?? []).filter(b => coordinates(b.position) && !samePosition(b.position,target)) : []
    if (!candidates.length) return fail('NO_REPLACEMENT_CANDIDATE')
    yield {phase:'before', node:'revise', candidates, marker}
    check()
    const index = await revise({behavior, candidates, marker, signal})
    if (!Number.isInteger(index) || !candidates[index]) return fail('INVALID_REPLACEMENT')
    target = candidates[index].position
    if (marker && !adjacent(target,marker)) return fail('REPLACEMENT_MARKER_MISMATCH')
    patch = {field:'source', before:behavior.source, after:target}
    yield {phase:'proposal', node:'revise', patch}
    aim = yield* call('aim', 'look block ' + xyz(target))
  }
  if (!aim.ok || !aim.targetMatched || aim.crosshair?.name !== 'chest') return fail('TARGET_NOT_AIMED')
  const opened = yield* call('open', 'right click')
  if (!opened.ok || !opened.confirmed) return fail('OPEN_NOT_CONFIRMED')
  const instance = currentWindow()
  const observed = yield* call('inspect', 'window')
  const window = observed.window
  if (!observed.ok || window?.openedFrom?.dimension !== dimension ||
      window.openedFrom.name !== 'chest' || !samePosition(window.openedFrom.position,target))
    return fail('UNEXPECTED_CONTAINER')
  const stack = window.slots.find(s => /^chest:\d+$/.test(s.ref) && s.name === item && s.count >= count)
  if (!stack) return fail('INSUFFICIENT_STOCK')
  const checkWindow = () => !instance || currentWindow() !== instance
    ? {ok:false,errorCode:'WINDOW_CONTEXT_STALE'} : null
  const result = yield* call('withdraw', `transfer withdraw ${stack.ref} ${count}`, {checkWindow})
  const delta = result.changes?.find(c => c.ref === stack.ref)
  if (!result.ok || !result.confirmed || delta?.before?.name !== item ||
      delta.before.count - (delta.after?.count ?? 0) !== count) return fail('WITHDRAWAL_NOT_CONFIRMED')
  const next = patch ? {...behavior, source:target, version:behavior.version + 1} : behavior
  if (patch) yield {phase:'accepted', node:'revise', patch, version:next.version}
  return {ok:true, behavior:next}
}

module.exports = {supply}
