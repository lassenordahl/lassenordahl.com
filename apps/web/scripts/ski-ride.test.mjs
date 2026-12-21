// The rider model (src/skier/ride/): what must stay true however the feel
// numbers are tuned. The numbers themselves are printed by scripts/ski-feel.mjs.
// Run from apps/web: node --test scripts/ski-ride.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { FEEL, feelDefaults } from "../src/skier/ride/feel.mjs";
import { SKIS, SKI_IDS } from "../src/skier/ride/skis.mjs";
import { PRESETS } from "../src/skier/ski/presets.mjs";
import { carve, check, climb, cruise, glide, jump, kicker, landing, plane, powderPlane, profile, run, spin } from "../src/skier/ride/strips.mjs";
const DEG = Math.PI / 180;

test("ride: every feel number sits inside its own range", () => {
  for (const [k, d] of Object.entries(FEEL)) {
    assert.ok(d.v >= d.min && d.v <= d.max, `${k} = ${d.v} outside ${d.min}..${d.max}`);
    assert.ok(d.group && d.about, `${k} has a group and a description`);
  }
});

test("ride: each ski points at a real shape and carries a full card", () => {
  for (const id of SKI_IDS) {
    const k = SKIS[id];
    assert.ok(PRESETS[k.preset], `${id} preset`);
    for (const stat of ["carve", "float", "stability", "playful", "pop"]) assert.ok(k.stats[stat] >= 0 && k.stats[stat] <= 10);
    for (const m of ["grip", "edgeQuick", "stability", "pivot", "swing", "float", "pop", "spin"]) assert.ok(k.ride[m] > 0, `${id}.${m}`);
  }
});

test("ride: speed settles, a tuck is faster, and steeper is faster", () => {
  const a = cruise(22), b = cruise(22, { seconds: 80 });
  assert.ok(Math.abs(a - b) < 0.2, `settled: ${a} vs ${b}`);
  assert.ok(a > 16 && a < 24, `22° cruise ${a}`);
  assert.ok(cruise(22, { tuck: true }) > a * 1.2);
  assert.ok(cruise(32) > a && cruise(12) < a);
});

test("ride: too fast for the ski falls; the race ski holds more", () => {
  const fast = (ski) => run(plane(32), { seconds: 40, ski, input: () => ({ tuck: true }) }).s;
  assert.equal(fast("powder").crashReason, "speed");
  assert.equal(fast("race").crashed, false);
});

test("ride: never stuck — the flat is glided, then skated; rollers are climbed", () => {
  assert.ok(glide() > 30, "glides well across the flat");
  const flat = run(plane(0), { seconds: 10 }).s;
  assert.ok(flat.speed > 2 && flat.p[2] > 15, "skates on the flat from a standstill");
  assert.ok(run(plane(-12), { seconds: 10 }).s.p[2] > 8, "skates up a 12° hill");
  assert.ok(climb().cleared, "coasts over a 5 m roller after a 20 m drop");
  assert.ok(climb({ up: 8, width: 50, skate: true }).cleared, "skates over what momentum will not clear");
  // Parked across a slope with no input: the skis find the fall line.
  const across = run(plane(15), { seconds: 8, start: { yaw: Math.PI / 2 } }).s;
  assert.ok(across.p[2] > 10, `moved downhill ${across.p[2]}`);
  // Pointed up something too steep to skate: turns round instead of sitting there.
  const steep = run(plane(-40), { seconds: 12 }).s;
  assert.ok(steep.p[2] < -5, `came back down ${steep.p[2]}`);
});

test("ride: a held carve keeps its speed and comes round up the hill", () => {
  const { s } = run(plane(10), { seconds: 3.2, start: { speed: 10 }, input: () => ({ steer: 1 }) });
  assert.ok(Math.cos(s.yaw) < -0.3, "turned past across the hill to face up it");
  assert.equal(s.crashed, false);
  const flat = run(plane(0), { seconds: 1.6, start: { speed: 9 }, input: () => ({ steer: 1 }) }).s;
  const straight = run(plane(0), { seconds: 1.6, start: { speed: 9 } }).s;
  assert.ok(flat.speed > straight.speed - 0.3, `a carve costs next to nothing: ${flat.speed} vs ${straight.speed} straight`);
  const c = carve({ speed: 9 });
  assert.ok(Math.abs(c.driftDeg) < 12);
});

test("ride: a slide throws the skis across and checks speed hard", () => {
  const s = carve({ slide: 1, seconds: 0.6 });
  assert.ok(Math.abs(s.driftDeg) > 50, `drift ${s.driftDeg}`);
  assert.ok(check() < 8, "12 m/s is under 8 after a second");
  assert.ok(check({ seconds: 4 }) < 1.5, "and nearly stopped after four");
});

test("ride: skis differ where they should", () => {
  assert.ok(carve({ ski: "race" }).radius < carve({ ski: "allMountain" }).radius, "race carves tighter");
  const sink = (ski) => run(powderPlane(18), { seconds: 12, ski }).s;
  assert.ok(sink("powder").sink < sink("allMountain").sink && sink("allMountain").sink < sink("race").sink, "wider floats higher");
  assert.ok(sink("powder").speed > sink("race").speed, "and is faster through deep snow");
});

test("ride: the kicker floats about two seconds and lands clean ridden straight", () => {
  const j = jump();
  assert.ok(j.airTime > 1.4 && j.airTime < 2.6, `airtime ${j.airTime}`);
  assert.equal(j.quality, "clean");
  assert.ok(jump({ pop: true }).airTime > j.airTime + 0.15, "a pop off the lip adds air");
  assert.ok(j.s.speed > j.takeoffSpeed * 0.85, "and momentum is kept through the landing");
});

test("ride: landings — close is clean, off is sketchy, stupid is a crash", () => {
  assert.equal(landing({ yawDeg: 15 }), "clean");
  assert.equal(landing({ yawDeg: 40 }), "sketchy");
  assert.equal(landing({ yawDeg: 60 }), "backseat", "a little past the limit is saved, in the back seat");
  assert.equal(landing({ yawDeg: 80 }), "sideways");
  assert.equal(landing({ yawDeg: 180 }), "sideways");
  assert.equal(landing({ yawDeg: 180, ski: "powder" }), "clean", "a twin lands backwards");
  assert.equal(landing({ pitchDeg: 30 }), "clean", "room in the back seat");
  assert.equal(landing({ pitchDeg: -30 }), "clean", "and over the tips");
  assert.equal(landing({ pitchDeg: 80 }), "backseat", "sat back hard is saved too");
  assert.equal(landing({ pitchDeg: 100 }), "backslap");
});

test("ride: tricks — a held spin is a 360, half of one is a crash, and a flip goes round", () => {
  const full = spin({ hold: 1 });
  assert.ok(Math.abs(full.deg - 360) < 25 && full.quality === "clean", `${full.deg} ${full.quality}`);
  assert.notEqual(spin({ hold: 0.5 }).quality, "clean");
  const flip = spin({ hold: 1, flip: 1 });
  assert.ok(flip.flips > 0.8 && flip.quality === "clean", `${flip.flips} ${flip.quality}`);
});

test("ride: something solid at speed is a crash, and a fast one is a yardsale", () => {
  const tree = { solids: [{ x: 0, z: 40, r: 0.3 }] };
  const hit = run(plane(20, tree), { seconds: 20 });
  assert.equal(hit.s.crashReason, "tree");
  assert.equal(hit.log.events.find((e) => e.type === "crash").yardsale, true);
  const slow = run(plane(0, { solids: [{ x: 0, z: 6, r: 0.3 }] }), { seconds: 10 });
  assert.equal(slow.s.crashed, false, "walking pace into a tree just stops you");
});

test("ride: deterministic, and cheap", () => {
  const a = run(profile((z) => -0.3 * z + Math.sin(z / 4)), { seconds: 8, input: (t) => ({ steer: Math.sin(t * 2) }) }).s;
  const b = run(profile((z) => -0.3 * z + Math.sin(z / 4)), { seconds: 8, input: (t) => ({ steer: Math.sin(t * 2) }) }).s;
  assert.deepEqual(a.p, b.p);
  const t0 = performance.now();
  run(plane(20), { seconds: 60 });
  assert.ok(performance.now() - t0 < 400, "a minute of riding in well under half a second");
  assert.deepEqual(Object.keys(feelDefaults()).length, Object.keys(FEEL).length);
});

test("ride: a small roll is absorbed; a held turn or tuck through unplanned air does no trick", () => {
  // A 0.25 m hump on a 15° run at speed: the skis stay on the snow.
  const hump = profile((z) => -z * Math.tan(15 * DEG) + 0.25 * Math.exp(-(((z - 60) / 2.5) ** 2)));
  const over = run(hump, { seconds: 8 });
  assert.equal(over.log.events.filter((e) => e.type === "takeoff").length, 0, "no air off a small hump");
  // Off the kicker with a turn and a tuck held from the ground: no spin, no flip.
  const held = run(kicker(22), { seconds: 30, input: (t, st) => ({ steer: st.p[2] > 45 ? 1 : 0, tuck: true, flip: st.p[2] > 45 ? -1 : 0 }), until: (st, lg) => lg.events.some((e) => e.type === "land" || e.type === "crash") });
  const land = held.log.events.find((e) => e.type === "land");
  assert.ok(land && Math.abs(land.spinDeg) < 60 && Math.abs(land.flips) < 0.2, `held input: ${JSON.stringify(land)}`);
});

test("ride: a flick jumps; both legs go straight, one leg spins as far as the air allows", () => {
  const fly = (terrain, when, side, ski) => {
    let done = false;
    const r = run(terrain, { ski, seconds: 30, input: (t, st) => (!done && st.grounded && when(st) ? ((done = true), { jump: { power: 1, side } }) : { tuck: done && !st.grounded }), until: (st, lg) => lg.events.some((e) => e.type === "land" || e.type === "crash") });
    return r.log.events.find((e) => e.type === "land") ?? r.log.events.find((e) => e.type === "crash");
  };
  const flat = (st) => st.speed > 12, lip = (st) => st.p[2] > 49.3;
  // A hop on the flat: no room to come round, so the skis are thrown out and brought back.
  const both = fly(plane(18), flat, 0), hop = fly(plane(18), flat, 1);
  assert.equal(both.type, "land");
  assert.equal(hop.quality, "clean");
  assert.ok(Math.abs(both.spinDeg) < 20 && Math.abs(hop.spinDeg) < 30, `hops: ${both.spinDeg}°, ${hop.spinDeg}°`);
  assert.ok(hop.airTime < both.airTime, "one leg pushes less");
  // Off the kicker there is room for a full turn, either way.
  const right = fly(kicker(22), lip, 1), left = fly(kicker(22), lip, -1);
  assert.equal(right.type, "land");
  assert.ok(Math.abs(Math.abs(right.spinDeg) - 360) < 25 && Math.abs(Math.abs(left.spinDeg) - 360) < 25, `kicker: ${right.spinDeg}°, ${left.spinDeg}°`);
  assert.ok(Math.sign(right.spinDeg) === -Math.sign(left.spinDeg), "and the side picks the direction");
  // The playful ski gets a trick out of even a hop.
  const play = fly(plane(18), flat, 1, "powder");
  assert.ok(play.quality === "clean" && Math.abs(play.spinDeg) > 150, `powder hop: ${play.spinDeg}° ${play.quality}`);
});

test("ride: a double-pole push shoves a slow skier forward; rock throws everything", () => {
  const still = run(plane(0), { seconds: 0.7, feel: { skateSpeed: 0 }, start: { speed: 0.5 } }).s.speed;
  let pushed = false;
  const poled = run(plane(0), { seconds: 0.7, feel: { skateSpeed: 0 }, start: { speed: 0.5 }, input: () => (pushed ? {} : ((pushed = true), { pole: true })) }).s.speed;
  assert.ok(poled > still + 1.5, `poled ${poled} vs ${still}`);
  const rocky = profile((z) => -z * Math.tan(15 * DEG), { snow: (x, z) => ({ depth: 0.05, firm: 1, ice: 0, rock: z > 40 ? 1 : 0 }) });
  const r = run(rocky, { seconds: 20 });
  const crash = r.log.events.find((e) => e.type === "crash");
  assert.ok(crash && crash.reason === "rock" && crash.yardsale, JSON.stringify(crash));
});

test("ride: holding hike from a standstill turns up the hill and climbs it, steep or deep", () => {
  // Parked pointing down a 25° slope: held, the skier steps round and walks back up.
  const up = run(plane(25), { seconds: 8, input: () => ({ hike: true }) }).s;
  assert.ok(up.p[2] < -6, `climbed ${-up.p[2]} m back up the fall line`);
  assert.ok(up.speed > 1.5 && up.speed < FEEL.hikeSpeed.v + 0.5 && !up.crashed, `at a walk: ${up.speed}`);
  // Let go and the hill takes over again.
  const down = run(plane(25), { seconds: 12, input: (t) => ({ hike: t < 4 }) }).s;
  assert.ok(down.hiking < 0.1 && down.p[2] > up.p[2], "released, the skier goes back down");
  // At speed the same input does nothing: it only starts from nearly stopped.
  const fast = run(plane(25), { seconds: 3, start: { speed: 12 }, input: () => ({ hike: true }) }).s;
  assert.ok(fast.hiking < 0.1 && fast.p[2] > 20);
});
