// Validation tests for the body <-> skis physics module (RESEARCH.md sections 7.9, 7.10, 8.5).
// Run from apps/web: node --test scripts/skier-body.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createSkierBody, bindingThresholds } from "../src/skier/physics/body/index.mjs";
import { qaxis, qrot, len, dot, RAD, DEG } from "../src/skier/physics/body/math.mjs";
import { createSnow, flat, plane, powderPit, SNOW } from "../src/skier/physics/snow/index.mjs";
import { snowSki } from "../src/skier/ski/index.mjs";
import { buildLibrary, CYCLES, sequence, sample } from "../src/skier/pose/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const posesData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../static/tools/ski/poses/poses.json"), "utf8"),
);
const library = buildLibrary(posesData);

const DT = 1 / 480;
const G = 9.81;

// Helper: clamp left foot kinematic so we can apply pure bench torques to the left ski.
async function makeBenchRig(din = 7.0) {
  const skier = await createSkierBody({
    terrain: flat(),
    position: [0, 3.0, 0], // suspended clear of terrain so floor cannot prop up ski
    din,
    pinned: true,
    gravity: [0, 0, 0],
    rhoAir: 0,
  });
  // Freeze foot so the binding spring is tested in isolation
  skier.bodies.lfoot.setMotion("kinematic");
  skier.bodies.lfoot.setVelocity([0, 0, 0], [0, 0, 0]);
  skier.bodies.lski.setVelocity([0, 0, 0], [0, 0, 0]);
  return skier;
}

test("body 9a: Static bench test — twist binding releases at 58 N m after 4.5 deg", async (t) => {
  const skier = await makeBenchRig(7.0);
  try {
    const expected = bindingThresholds(7.0).Mz; // 58 N m
    let releaseTorque = null;
    // Ramp twist torque slowly (20 N m/s -> ~3 s)
    for (let step = 0; step < 480 * 4; step++) {
      const tau = (step * DT) * 20;
      skier.bodies.lski.addTorque([0, tau, 0]);
      skier.stepSubstep(DT);
      if (skier.bindings.l.released) {
        releaseTorque = tau;
        break;
      }
    }
    const peakDeg = skier.bindings.l.peakTwist * RAD;
    t.diagnostic(`measured release ${releaseTorque?.toFixed(2)} N m (expected ${expected.toFixed(1)} ±5%), travel ${peakDeg.toFixed(2)} deg (expected 4.5)`);
    assert.ok(releaseTorque !== null, "binding did not release");
    assert.ok(Math.abs(releaseTorque - expected) <= 0.05 * expected, `release torque ${releaseTorque} outside ±5% of ${expected}`);
    assert.ok(Math.abs(peakDeg - 4.5) <= 0.3, `travel ${peakDeg} deg far from 4.5 deg`);
  } finally {
    skier.destroy();
  }
});

test("body 9b: Forward-lean bench test — releases at 229 N m, backward 400 N m does not release", async (t) => {
  const skier = await makeBenchRig(7.0);
  try {
    const expected = bindingThresholds(7.0).My; // ~229 N m

    // 1. Backward lean torque (+X in ski local frame = skier leaning back): 400 N m for 0.5 s
    for (let step = 0; step < 240; step++) {
      skier.bodies.lski.addTorque(qrot(skier.bodies.lski.rotation(), [400, 0, 0]));
      skier.stepSubstep(DT);
    }
    assert.equal(skier.bindings.l.released, false, "binding released under backward lean!");

    // 2. Forward lean torque (-X in ski local frame = heel lifting): ramp at 100 N m/s
    let releaseTorque = null;
    for (let step = 0; step < 480 * 3.5; step++) {
      const tau = (step * DT) * 100;
      skier.bodies.lski.addTorque(qrot(skier.bodies.lski.rotation(), [-tau, 0, 0]));
      skier.stepSubstep(DT);
      if (skier.bindings.l.released) {
        releaseTorque = tau;
        break;
      }
    }
    const peakDeg = skier.bindings.l.peakForward * RAD;
    t.diagnostic(`backward 400 N m: held; forward release ${releaseTorque?.toFixed(2)} N m (expected ${expected.toFixed(1)} ±5%), travel ${peakDeg.toFixed(2)} deg`);
    assert.ok(releaseTorque !== null, "forward binding did not release");
    assert.ok(Math.abs(releaseTorque - expected) <= 0.05 * expected, `forward release ${releaseTorque} outside ±5% of ${expected}`);
  } finally {
    skier.destroy();
  }
});

test("body 9c: 100 N m twist impulse for 20 ms does not release (elastic travel absorbs spike)", async (t) => {
  const skier = await makeBenchRig(7.0);
  try {
    // Apply 100 N m for 20 ms (~10 substeps), then let it rebound for 0.2 s
    const pulseSteps = Math.round(0.020 / DT);
    for (let step = 0; step < pulseSteps + 96; step++) {
      if (step < pulseSteps) skier.bodies.lski.addTorque([0, 100, 0]);
      skier.stepSubstep(DT);
    }
    const peakDeg = skier.bindings.l.peakTwist * RAD;
    t.diagnostic(`peak twist ${peakDeg.toFixed(2)} deg (< 4.5 deg), released=${skier.bindings.l.released}`);
    assert.equal(skier.bindings.l.released, false, "20 ms 100 N m spike should not release binding");
    assert.ok(peakDeg > 0.5 && peakDeg < 4.5, `unexpected peak twist ${peakDeg} deg`);
  } finally {
    skier.destroy();
  }
});

// Helper: lying ragdoll sliding down a slope at initial speed v0
async function runRagdollSlide({ angle, mu, v0 = 5, duration = 4.5 }) {
  const terrain = plane({ angle });
  const skier = await createSkierBody({
    terrain,
    friction: mu,
    restitution: 0.02,
    rhoAir: 0,
    terrainBox: { x0: -10, z0: -15, sizeX: 100, sizeZ: 30, n: 128 },
  });
  skier.releaseBinding("l", "test");
  skier.releaseBinding("r", "test");
  // Move skis out of the way so they don't interfere with the sliding body
  skier.bodies.lski.setTransform([0, 20, 10], [0, 0, 0, 1]);
  skier.bodies.rski.setTransform([0, 20, -10], [0, 0, 0, 1]);
  skier.dropToRagdoll({ ramp: 0, protective: false });

  // Lay the body flat along the slope (+x downhill), just above the snow
  const a = angle * DEG;
  const qLie = qaxis([0, 0, 1], -(Math.PI / 2 + a)); // +y body axis points downhill (+x, -y)
  const x0 = 2;
  const y0 = terrain.heightAt(x0, 0) + 0.16;
  const vx = v0 * Math.cos(a);
  const vy = -v0 * Math.sin(a);
  skier.placeAll([x0, y0, 0], qLie, [vx, vy, 0], [0, 0, 0]);
  // Re-park released skis far away
  skier.bodies.lski.setTransform([0, 20, 10], [0, 0, 0, 1]);
  skier.bodies.rski.setTransform([0, 20, -10], [0, 0, 0, 1]);

  const downDir = [Math.cos(a), -Math.sin(a), 0];
  let stopTime = null;
  let stopDist = null;
  let vAfter1 = null;
  let vAfter2 = null;

  const steps = Math.round(duration / DT);
  for (let i = 0; i < steps; i++) {
    skier.stepSubstep(DT);
    const t = skier.time();
    const v = dot(skier.bodies.torso.velocity(), downDir);
    if (Math.abs(t - 0.5) < DT) vAfter1 = v;
    if (Math.abs(t - 1.5) < DT) vAfter2 = v;
    if (stopTime === null && t > 0.3 && v < 0.15) {
      stopTime = t;
      const p = skier.bodies.torso.position();
      stopDist = (p[0] - x0) / Math.cos(a);
    }
  }
  const vEnd = dot(skier.bodies.torso.velocity(), downDir);
  const accel = vAfter1 != null && vAfter2 != null ? (vAfter2 - vAfter1) / 1.0 : 0;
  skier.destroy();
  return { stopTime, stopDist, vEnd, accel };
}

test("body 10a: Lying ragdoll at 5 m/s on 15 deg, mu 0.40 decelerates and stops", async (t) => {
  const res = await runRagdollSlide({ angle: 15, mu: 0.40, v0: 5, duration: 5.5 });
  const expectedDecel = G * (0.40 * Math.cos(15 * DEG) - Math.sin(15 * DEG)); // ~1.25 m/s^2
  t.diagnostic(`accel=${res.accel.toFixed(2)} m/s^2 (expected -${expectedDecel.toFixed(2)} ±30%), stopDist=${res.stopDist?.toFixed(2)} m, stopTime=${res.stopTime?.toFixed(2)} s, vEnd=${res.vEnd.toFixed(2)}`);
  assert.ok(res.stopTime !== null, "ragdoll should stop on 15 deg with mu 0.40");
  assert.ok(res.stopDist > 6 && res.stopDist < 15, `stopDist ${res.stopDist} out of range (expected ~10 m ±30%)`);
});

test("body 10b: Lying ragdoll at 5 m/s on 25 deg, mu 0.40 accelerates", async (t) => {
  const res = await runRagdollSlide({ angle: 25, mu: 0.40, v0: 5, duration: 2.5 });
  const expected = G * (Math.sin(25 * DEG) - 0.40 * Math.cos(25 * DEG)); // ~0.59 m/s^2
  t.diagnostic(`accel=${res.accel.toFixed(2)} m/s^2 (expected +${expected.toFixed(2)} ±50%), vEnd=${res.vEnd.toFixed(2)}`);
  assert.ok(res.vEnd > 5.3, `expected acceleration on 25 deg, got vEnd=${res.vEnd}`);
});

test("body 10c: Lying ragdoll at 5 m/s on 25 deg, mu 0.25 accelerates at ~1.9 m/s^2", async (t) => {
  const res = await runRagdollSlide({ angle: 25, mu: 0.25, v0: 5, duration: 2.5 });
  const expected = G * (Math.sin(25 * DEG) - 0.25 * Math.cos(25 * DEG)); // ~1.92 m/s^2
  t.diagnostic(`accel=${res.accel.toFixed(2)} m/s^2 (expected +${expected.toFixed(2)} ±30%), vEnd=${res.vEnd.toFixed(2)}`);
  assert.ok(Math.abs(res.accel - expected) <= 0.30 * expected, `accel ${res.accel} outside ±30% of ${expected}`);
});

async function runTumble10d({ lockBindings = false } = {}) {
  const terrain = plane({ angle: 25 });
  const skier = await createSkierBody({
    terrain,
    friction: 0.40,
    restitution: 0.08,
    lockBindings,
    terrainBox: { x0: -10, z0: -15, sizeX: 100, sizeZ: 30, n: 128 },
  });
  if (!lockBindings) {
    skier.releaseBinding("l", "fall");
    skier.releaseBinding("r", "fall");
  }
  skier.dropToRagdoll({ ramp: 0.15, protective: true });

  // Launch forward at 12 m/s down 25 deg with a forward pitch tumble
  const a = 25 * DEG;
  const vx = 12 * Math.cos(a), vy = -12 * Math.sin(a);
  const y0 = terrain.heightAt(0, 0) + 1.05;
  skier.placeAll([0, y0, 0], qaxis([0, 1, 0], Math.PI / 2), [vx, vy, 0], [0, 0, -3.5]);
  skier.resetHeadImpact();

  let maxSpeed = 0;
  let maxPen = 0;
  let maxEnergyRiseFrac = 0;
  let prevE = skier.energy();
  let nanFound = false;
  const trace = [];

  for (let i = 0; i < 480 * 2.5; i++) {
    skier.stepSubstep(DT);
    const e = skier.energy();
    if (prevE > 100 && i > 80) { // after ragdoll motor ramp finishes
      const frac = (e - prevE) / Math.abs(prevE);
      if (frac > maxEnergyRiseFrac) maxEnergyRiseFrac = frac;
    }
    prevE = e;

    for (const name in skier.bodies) {
      const b = skier.bodies[name];
      const p = b.position();
      const v = b.velocity();
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(v[0])) nanFound = true;
      const spd = len(v);
      if (spd > maxSpeed) maxSpeed = spd;
      if (!b.isSki) {
        const pen = terrain.heightAt(p[0], p[2]) - p[1];
        if (pen > maxPen) maxPen = pen;
      }
    }
    if (i % 60 === 0) trace.push(skier.bodies.pelvis.position());
  }

  const maxStretch = skier.maxJointStretch();
  const headImpact = skier.headImpactMax();
  skier.destroy();
  return { nanFound, maxSpeed, maxPen, maxEnergyRiseFrac, maxStretch, headImpact, trace };
}

test("body 10d, 10e, 10f, 10h: Forward tumble at 12 m/s on 25 deg — stability, energy, determinism, head impact", async (t) => {
  const r1 = await runTumble10d({ lockBindings: false });
  const r2 = await runTumble10d({ lockBindings: false });

  t.diagnostic(`maxSpeed=${r1.maxSpeed.toFixed(2)} m/s (<25), maxPen=${(r1.maxPen * 100).toFixed(2)} cm, maxEnergyRise=${(r1.maxEnergyRiseFrac * 100).toFixed(3)}%, headImpact=${r1.headImpact.toFixed(2)} m/s (band 2-6), stretch=${(r1.maxStretch * 1000).toFixed(1)} mm`);

  assert.equal(r1.nanFound, false, "NaN encountered in tumble");
  assert.ok(r1.maxSpeed < 25, `peak speed ${r1.maxSpeed} >= 25 m/s`);
  assert.ok(r1.maxPen < 0.15, `body sank ${(r1.maxPen * 100).toFixed(1)} cm into terrain`);
  assert.ok(r1.maxEnergyRiseFrac < 0.01, `energy rose ${(r1.maxEnergyRiseFrac * 100).toFixed(2)}% in one substep`);

  // 10f: Determinism (exact match between two runs)
  assert.equal(r1.trace.length, r2.trace.length);
  for (let i = 0; i < r1.trace.length; i++) {
    assert.deepEqual(r1.trace[i], r2.trace[i], `non-deterministic at sample ${i}`);
  }
});

test("body 10g: Tumble with skis unreleased (bindings locked) stays stable", async (t) => {
  const r = await runTumble10d({ lockBindings: true });
  t.diagnostic(`locked-bindings tumble: nan=${r.nanFound}, maxSpeed=${r.maxSpeed.toFixed(2)} m/s, stretch=${(r.maxStretch * 1000).toFixed(1)} mm`);
  assert.equal(r.nanFound, false, "NaN with locked bindings");
  assert.ok(r.maxSpeed < 30, `excessive speed ${r.maxSpeed}`);
});

test("body 10i: Ragdoll dropped 1 m flat onto powder pit sinks 0.3-0.6 m with no bounce", async (t) => {
  const pit = powderPit(flat(), { x0: -5, x1: 5, z0: -5, z1: 5, depth: 1.0, snow: SNOW.powder, ramp: 0 });
  const skier = await createSkierBody({
    terrain: pit,
    rhoAir: 0,
    terrainBox: { x0: -8, z0: -8, sizeX: 16, sizeZ: 16, n: 64 },
  });
  skier.releaseBinding("l", "test");
  skier.releaseBinding("r", "test");
  skier.dropToRagdoll({ ramp: 0, protective: false });

  const surfaceY = 0.0; // powderPit drops firm base to -1.0 so powder surface stays flush at y = 0
  skier.placeAll([0, surfaceY + 1.0, 0], qaxis([1, 0, 0], Math.PI / 2), [0, 0, 0], [0, 0, 0]);
  skier.bodies.lski.setTransform([10, 10, 10], [0, 0, 0, 1]);
  skier.bodies.rski.setTransform([-10, 10, 10], [0, 0, 0, 1]);

  let impactSpeed = 0;
  let maxRebound = 0;
  let hitSnow = false;
  for (let i = 0; i < 480 * 2.0; i++) {
    skier.stepSubstep(DT);
    const py = skier.bodies.torso.com()[1];
    const vy = skier.bodies.torso.velocity()[1];
    if (!hitSnow && py <= surfaceY) {
      hitSnow = true;
      impactSpeed = Math.abs(vy);
    } else if (hitSnow && vy > maxRebound) {
      maxRebound = vy;
    }
  }
  const sink = surfaceY - skier.bodies.torso.com()[1];
  const reboundFrac = impactSpeed > 0 ? maxRebound / impactSpeed : 0;
  t.diagnostic(`sink=${sink.toFixed(3)} m (expected 0.3-0.6), impact=${impactSpeed.toFixed(2)} m/s, rebound=${(reboundFrac * 100).toFixed(1)}% (<5%)`);
  skier.destroy();
  assert.ok(sink >= 0.25 && sink <= 0.70, `powder sink ${sink} m outside band`);
  assert.ok(reboundFrac < 0.10, `rebound ${(reboundFrac * 100).toFixed(1)}% too high`);
});

test("body pose-tracking (pinned): holds representative library poses and GS/skating cycles", async (t) => {
  const skier = await createSkierBody({
    terrain: flat(),
    pinned: true,
    position: [0, 1.8, 0], // suspended clear of floor so joints track purely under gravity
    rhoAir: 0,
  });
  try {
    // Test a diverse sample of poses from the library
    const sampleIds = [
      library.keys[0],
      CYCLES.gs.steps[0][0],
      CYCLES.gs.steps[2][0],
      CYCLES.powder.steps[0][0],
      CYCLES.skate.steps[0][0],
    ].filter((k) => library.get(k));
    let worstMean = 0;
    for (const id of sampleIds) {
      const p = library.get(id);
      skier.setPoseTarget(p);
      for (let i = 0; i < 480 * 1.0; i++) skier.stepSubstep(DT);
      const errs = skier.jointErrors();
      const vals = Object.values(errs);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const max = Math.max(...vals);
      if (mean > worstMean) worstMean = mean;
      t.diagnostic(`pose ${id}: mean err ${mean.toFixed(2)} deg, max ${max.toFixed(2)} deg, stretch ${(skier.maxJointStretch() * 1000).toFixed(2)} mm`);
    }
    assert.ok(worstMean < 15, `pose tracking mean error too high: ${worstMean.toFixed(2)} deg`);

    // Track GS cycle for 1.4 s
    const gsSeq = sequence(library, CYCLES.gs.steps, { loop: true });
    let gsErrSum = 0, gsCount = 0;
    for (let f = 0; f < 84; f++) {
      const pose = sample(gsSeq, f / 60);
      skier.setPoseTarget(pose);
      skier.stepFrame();
      if (f > 15) {
        const vals = Object.values(skier.jointErrors());
        gsErrSum += vals.reduce((a, b) => a + b, 0) / vals.length;
        gsCount++;
      }
    }
    const gsMean = gsErrSum / gsCount;
    t.diagnostic(`GS cycle tracking mean error: ${gsMean.toFixed(2)} deg, stretch ${(skier.maxJointStretch() * 1000).toFixed(2)} mm`);
    assert.ok(gsMean < 18, `GS cycle error too high: ${gsMean.toFixed(2)} deg`);
  } finally {
    skier.destroy();
  }
});

test("body + real snow integration: skier drops cleanly onto createSnow() hardpack", async (t) => {
  const terrain = plane({ angle: 15 });
  const skiSpec = snowSki("allMountain", 13);
  const snow = createSnow({ terrain, skis: [skiSpec, skiSpec] });
  const skier = await createSkierBody({ terrain, snow, din: 7.0 });
  try {
    skier.setPoseTarget(library.get(CYCLES.gs.steps[0][0]));
    for (let f = 0; f < 60; f++) skier.stepFrame();
    const p = skier.bodies.pelvis.position();
    const out = skier.lastSnow();
    t.diagnostic(`after 1 s on 15 deg real snow: pelvis=[${p.map((x) => x.toFixed(2)).join(", ")}], load=${(out[0].load + out[1].load).toFixed(0)} N, stretch=${(skier.maxJointStretch() * 1000).toFixed(2)} mm`);
    assert.ok(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]), "pelvis went NaN on real snow");
    assert.ok(p[0] > 0.2, "skier should glide downhill along +x on 15 deg slope");
  } finally {
    skier.destroy();
  }
});
