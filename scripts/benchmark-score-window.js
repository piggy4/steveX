const { setTimeout: sleep } = require('node:timers/promises')

const dropObservationMs = 5000
const scoreReadReserveMs = 350

async function observeFinalScore({score, lastDropAt, deadline, readScore, now = Date.now, wait = sleep}) {
  const observeThrough = lastDropAt == null ? null : lastDropAt + dropObservationMs
  if (score === 0 && observeThrough !== null) {
    const until = Math.min(observeThrough, deadline - scoreReadReserveMs)
    const delay = until - now()
    if (delay > 0) await wait(delay)
  }
  const final = now() < deadline ? await readScore(deadline) : null
  return {
    score:final ?? score,
    finalScoreObserved:final !== null,
    dropObservationComplete:observeThrough === null ? null :
      (final ?? score) > 0 || (final !== null && now() >= observeThrough)
  }
}

module.exports = { observeFinalScore }
