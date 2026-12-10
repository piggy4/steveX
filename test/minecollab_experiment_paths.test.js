const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const store = require('../benchmarks/minecollab/harness/store')

test('legacy MineCollab experiments are listed and opened without creating duplicates', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'minecollab-paths-'))
  const config = { root: path.join(root, 'benchmarks', 'minecollab') }
  const legacyRoot = path.join(root, 'runs', 'benchmark', 'experiments')
  const currentRoot = store.experimentsRoot(config)
  const legacy = path.join(legacyRoot, 'old')
  const duplicate = path.join(currentRoot, 'old')
  const writeManifest = dir => {
    fs.mkdirSync(dir, {recursive:true})
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({format:2}))
  }
  t.after(() => {
    for (const dir of [duplicate, legacy]) {
      const manifest = path.join(dir, 'manifest.json')
      if (fs.existsSync(manifest)) { fs.unlinkSync(manifest); fs.rmdirSync(dir) }
    }
    for (const dir of [currentRoot, legacyRoot, path.dirname(legacyRoot), path.join(root, 'runs'), root]) {
      if (fs.existsSync(dir)) fs.rmdirSync(dir)
    }
  })
  writeManifest(legacy)
  assert.equal(store.openExperiment(config, 'old', {create:true}).dir, legacy)
  assert.deepEqual(store.listExperiments(config).map(entry => entry.name), ['old'])
  assert.equal(store.experimentDir(config, 'new'), path.join(currentRoot, 'new'))
  assert.equal(fs.existsSync(duplicate), false)
  assert.throws(() => store.experimentDir(config, '..'), /Invalid/)
  writeManifest(duplicate)
  assert.throws(() => store.openExperiment(config, 'old'), /both locations/)
})
