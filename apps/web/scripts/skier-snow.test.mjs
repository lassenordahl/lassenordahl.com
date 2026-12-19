// Headless validation of the ski <-> snow module (src/skier/physics/snow).
// The scenarios are RESEARCH.md section 7's (snow) rows plus invariants; they
// live in snow/scenarios.mjs so the snow lab page runs the same code.
// Each row prints measured against expected; a failing row fails its test.
import test from 'node:test'
import assert from 'node:assert/strict'
import {scenarios, runScenario, formatValue} from '../src/skier/physics/snow/scenarios.mjs'
import {createSnow, flat, SNOW, defaultSki} from '../src/skier/physics/snow/index.mjs'
import {skiSled, standOn, launch, run} from '../src/skier/physics/snow/sled.mjs'

for (const scenario of scenarios) {
  test(`snow ${scenario.id}: ${scenario.title}`, t => {
    const result = runScenario(scenario)
    for (const row of result.rows) {
      const expected = `${formatValue(row.expected)}${row.tolerance ? ' ' + row.tolerance : ''}`
      t.diagnostic(`${row.pass ? 'ok  ' : 'FAIL'} ${row.name}: measured ${formatValue(row.measured)}${row.unit ? ' ' + row.unit : ''}, expected ${expected}${row.note ? ' (' + row.note + ')' : ''}`)
    }
    for (const row of result.rows) {
      assert.ok(row.pass, `${scenario.id} ${row.name}: measured ${formatValue(row.measured)} ${row.unit}, expected ${formatValue(row.expected)} ${row.tolerance}`)
    }
  })
}

test('snow: every (snow) row of section 7 has a scenario', () => {
  const ids = new Set(scenarios.map(s => s.id))
  for (const id of ['1b', '1d', '1e', '2a', '2d', '2e', '2f', '2g', '3a', '3b', '3c', '3d',
    '4a', '4b', '4c', '4d', '4e', '4f', '4g', '6a', '6b', '6c', '6d', '7a', '7b', '7c', '7d', '7e', '7f', '7g']) {
    assert.ok(ids.has(id), `scenario ${id} is missing`)
  }
})

test('snow: cheap enough for 2 skis x 8 substeps x 60 fps', () => {
  const terrain = flat({snow: SNOW.hardpack})
  const sled = skiSled({load: 1800, mass: 46, edge: 40, lock: {roll: true}})
  const snow = createSnow({terrain, skis: [defaultSki(), defaultSki()]})
  standOn(sled, terrain, 0, 0); launch(sled, 12)
  run(snow, sled, {time: 0.5})
  const steps = 4800, start = performance.now()
  run(snow, sled, {time: steps / 480})
  const perStep = (performance.now() - start) / steps
  // 480 substeps a second: budget 10% of a core, i.e. 0.2 ms a substep. Typical is 0.02 ms.
  assert.ok(perStep < 0.2, `one substep for two skis took ${perStep.toFixed(4)} ms`)
})
