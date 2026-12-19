import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnowfield, RANGE_M } from '../src/mountain/snowfield.mjs';

// 0.15 mountain units to the metre, as in the game; a small window keeps the test light.
const make = () => createSnowfield({ metre: 0.15, windowTiles: 4 });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: expected about ${b}, got ${a}`);

test('a ski presses a trench to its own depth, and pressing again changes nothing', () => {
  const sf = make();
  const stroke = () => sf.press(0, -0.3, 0, 0.3, { halfU: 0.012, depthM: 0.2, compaction: 0.8 });
  stroke();
  const once = sf.sample(0, 0);
  near(once.trenchM, 0.2, 0.01, 'trench depth');
  assert.ok(once.compaction > 0.7);
  stroke();
  stroke();
  assert.equal(sf.sample(0, 0).heightM, once.heightM);
  assert.equal(sf.sample(0.1, 0).heightM, 0, 'snow away from the ski is untouched');
});

test('thrown snow adds up: each pass piles more, standing still piles none', () => {
  const sf = make();
  sf.pile(0, -0.3, 0, 0.3, { halfU: 0.02, heightM: 0.08 });
  near(sf.sample(0, 0).bermM, 0.08, 0.012, 'one pass');
  sf.pile(0, -0.3, 0, 0.3, { halfU: 0.02, heightM: 0.08 });
  near(sf.sample(0, 0).bermM, 0.16, 0.02, 'two passes');
  // The same path laid in short pieces comes to the same height: no doubling where pieces meet.
  const pieces = make();
  for (let z = -0.3; z < 0.3 - 1e-9; z += 0.02) pieces.pile(0, z, 0, z + 0.02, { halfU: 0.02, heightM: 0.08 });
  near(pieces.sample(0, 0.01).bermM, 0.08, 0.02, 'in pieces');
  const still = make();
  for (let i = 0; i < 50; i++) still.pile(0, 0, 0, 0, { halfU: 0.02, heightM: 0.08 });
  assert.equal(still.sample(0, 0).bermM, 0);
});

test('a later track cuts through an earlier pile, and a pile can fill a trench', () => {
  const sf = make();
  sf.pile(-0.3, 0, 0.3, 0, { halfU: 0.03, heightM: 0.2 });
  sf.press(0, -0.3, 0, 0.3, { halfU: 0.012, depthM: 0.1 });
  near(sf.sample(0, 0).heightM, -0.1, 0.01, 'crossing');
  assert.ok(sf.sample(0.15, 0).bermM > 0.15, 'the pile stands either side of the cut');
  sf.pile(-0.3, 0, 0.3, 0, { halfU: 0.03, heightM: 0.06 });
  near(sf.sample(0, 0).heightM, -0.04, 0.012, 'partly filled');
});

test('heights stay within range and marks far apart both last', () => {
  const sf = make();
  sf.press(0, 0, 0, 0, { halfU: 0.05, depthM: 5 });
  near(sf.sample(0, 0).trenchM, RANGE_M, 0.01, 'deepest');
  for (let i = 0; i < 20; i++) sf.pile(1, -0.1, 1, 0.1, { halfU: 0.03, heightM: 0.2 });
  near(sf.sample(1, 0).bermM, RANGE_M, 0.01, 'highest');
  // 40 units (270 m) away, well outside the GPU window: the first marks are still there.
  sf.recenter(40, 40, true);
  sf.press(40, 40, 40, 40.1, { halfU: 0.02, depthM: 0.3 });
  near(sf.sample(40, 40.05).trenchM, 0.3, 0.01, 'far mark');
  near(sf.sample(0, 0).trenchM, RANGE_M, 0.01, 'first mark');
  assert.ok(sf.tileCount() >= 3);
});
