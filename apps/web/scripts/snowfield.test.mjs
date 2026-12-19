import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnowfield, MAX_TRENCH_M, MAX_BERM_M } from '../src/mountain/snowfield.mjs';

test('snowfield stamps trenches, outer berms, and returns physics read-back', () => {
  const sf = createSnowfield({ size: 256, span: 16 });
  sf.clear(0, 0);

  // Stamp a carved line moving along +z with displaced snow pushed to +x
  sf.stampSegment(0, -1, 0, 1, {
    radiusU: 0.12,
    trenchM: 0.36,
    bermM: 0.22,
    bermDirX: 1,
    bermDirZ: 0,
    compaction: 0.85,
  });

  const center = sf.sample(0, 0);
  const outerBerm = sf.sample(0.16, 0);
  const untouched = sf.sample(3, 3);

  assert.ok(center.trenchM > 0.25 && center.trenchM <= MAX_TRENCH_M, `expected deep trench at center, got ${center.trenchM}`);
  assert.ok(center.compaction > 0.65, `expected high compaction at center, got ${center.compaction}`);
  assert.ok(outerBerm.bermM > 0.08 && outerBerm.bermM <= MAX_BERM_M, `expected raised outer berm, got ${outerBerm.bermM}`);
  assert.equal(untouched.trenchM, 0);
  assert.equal(untouched.bermM, 0);
});

test('snowfield recenters by exact integer texels without blurring existing tracks', () => {
  const sf = createSnowfield({ size: 256, span: 16 });
  sf.clear(0, 0);

  sf.stampSegment(1, 1, 1, 3, {
    radiusU: 0.12,
    trenchM: 0.42,
    bermM: 0.18,
    bermDirX: 1,
    bermDirZ: 0,
    compaction: 0.9,
  });
  const before = sf.sample(1, 2);

  // Shift window when skier moves toward edge (+6, +6)
  const shifted = sf.recenter(6, 6);
  assert.equal(shifted, true);

  const after = sf.sample(1, 2);
  assert.ok(Math.abs(after.trenchM - before.trenchM) < 1e-4, `trench should survive integer recenter: ${before.trenchM} vs ${after.trenchM}`);
  assert.ok(Math.abs(after.compaction - before.compaction) < 1e-4);
});
