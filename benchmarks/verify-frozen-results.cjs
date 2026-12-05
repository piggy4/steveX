'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const legacy = process.argv[2] && read(process.argv[2])
const { marble } = legacy || read(join(__dirname, 'marble', 'frozen-2026-12-04.json'))
const { evo, evo_per_stage_profiles: perStageProfiles } = legacy || read(join(__dirname, 'mc-evobench', 'frozen-2026-12-04.json'))
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
const meanPercent = key => Number((100 * sum(marble, key) / marble.length).toFixed(2))
const positiveInt = n => Number.isSafeInteger(n) && n > 0

assert.deepEqual(marble.map(row => row.id), Array.from({ length: 100 }, (_, id) => id))
const zeroHitPlacements = { confirmed: 0, unconfirmed: 0, not_attempted: 0 }
for (const row of marble) {
  assert([row.block_hit_rate, row.view_hit_rate].every(n => Number.isFinite(n) && n >= 0 && n <= 1), `MARBLE #${row.id}`)
  assert(positiveInt(row.requests), `MARBLE #${row.id}`)
  if (row.block_hit_rate === 0) {
    assert(Object.hasOwn(zeroHitPlacements, row.zero_hit_placement), `MARBLE #${row.id} placement`)
    zeroHitPlacements[row.zero_hit_placement]++
  } else assert(!Object.hasOwn(row, 'zero_hit_placement'), `MARBLE #${row.id} placement`)
}

assert.equal(perStageProfiles, false)
assert.deepEqual(evo.map(({ id, track, chains }) => [id, track, chains.length]), [
  ['core_progression', 'scored', 5], ['transfer', 'scored', 4], ['supplementary_diversity', 'scored', 3],
  ['calibration_and_probe', 'calibration', 7]
])
const chains = evo.flatMap(split => split.chains)
assert.equal(new Set(chains.map(chain => chain.id)).size, chains.length, 'Duplicate Evo chain')
for (const { id, requests, stages, planned_stages: planned, completed } of chains) {
  assert(positiveInt(requests) && positiveInt(planned) && stages.length > 0 && stages.length <= planned, id)
  assert(stages.every(({ status, steps }, i) => Number.isSafeInteger(steps) && steps >= 0 &&
    (status === 'passed' || (i === stages.length - 1 && status === 'timeout'))), id)
  assert.equal(completed, stages.length === planned && stages.at(-1).status === 'passed', id)
  assert(completed || stages.at(-1).status === 'timeout', id)
}
const summarize = rows => ({
  evaluated: rows.length,
  completed: rows.filter(row => row.completed).map(row => row.id),
  reached_stages: rows.flatMap(row => row.stages).length,
  passed_stages: rows.flatMap(row => row.stages).filter(stage => stage.status === 'passed').length,
  stopped_at_first_stage: rows.filter(row => row.stages[0].status !== 'passed').length,
  requests: sum(rows, 'requests')
})

console.log(JSON.stringify({
  marble: {
    evaluated: marble.length,
    mean_block_hit_percent: meanPercent('block_hit_rate'),
    mean_view_hit_percent: meanPercent('view_hit_rate'),
    perfect: marble.filter(row => row.block_hit_rate === 1).map(row => row.id),
    partial: marble.filter(row => row.block_hit_rate > 0 && row.block_hit_rate < 1).length,
    zero_hit_placements: zeroHitPlacements,
    requests: sum(marble, 'requests')
  },
  evo: Object.fromEntries(['scored', 'calibration'].map(track => [track,
    summarize(evo.filter(split => split.track === track).flatMap(split => split.chains))]))
}, null, 2))
