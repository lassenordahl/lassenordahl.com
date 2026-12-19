// Validation scenarios for the snow module: RESEARCH.md section 7, the rows
// marked (snow), plus invariants. Shared by the Node tests
// (scripts/skier-snow.test.mjs) and the snow lab's tests panel.
//
// Each scenario's run() returns rows:
//   { name, measured, expected, tolerance, unit, pass, note }
// Everything is driven as section 8.5 says: a prescribed ski, or a sled
// integrated with symplectic Euler (sled.mjs). No engine.

import { createSnow, SNOW, snowType, defaultSki, flat, plane, powderPit, bump, mixed, sidecutStations } from "./index.mjs";
import { skiSled, createSled, standOn, launch, run, rotate, frameQuat, quatAxis, quatMul, G } from "./sled.mjs";

const DT = 1 / 480;
const DEG = Math.PI / 180;

// Section 7's set-up: R_sc 15 m, contact length 1.5 m.
export const TEST_SKI = defaultSki({ contactLength: 1.5 });
// Section 7.7's powder ski: a plain 1.75 x 0.105 m plank.
export const POWDER_SKI = defaultSki({ length: 1.75, contactLength: 1.75, sidecutRadius: Infinity, waistWidth: 0.105, camber: 0, mountOffset: 0 });
// "mu 0.05" in 7.2: hardpack with a flat glide coefficient.
const GLIDE_05 = snowType("hardpack", { name: "hardpack mu 0.05", mu0: 0.05, muV: 0 });
const POWDER_1M = snowType("powder", { depth: 1 });

// ------------------------------------------------------------------ rows
const near = (name, measured, expected, tol, unit = "", note) => ({
  name, measured, expected, unit, note, tolerance: `±${Math.round(tol * 100)}%`,
  pass: Number.isFinite(measured) && Math.abs(measured - expected) <= tol * Math.abs(expected),
});
const within = (name, measured, expected, abs, unit = "", note) => ({
  name, measured, expected, unit, note, tolerance: `±${abs}`,
  pass: Number.isFinite(measured) && Math.abs(measured - expected) <= abs,
});
const below = (name, measured, max, unit = "", note) => ({
  name, measured, expected: `< ${max}`, unit, note, tolerance: "", pass: Number.isFinite(measured) && measured < max,
});
const above = (name, measured, min, unit = "", note) => ({
  name, measured, expected: `> ${min}`, unit, note, tolerance: "", pass: (Number.isFinite(measured) || measured === Infinity) && measured > min,
});
const between = (name, measured, lo, hi, unit = "", note) => ({
  name, measured, expected: `${lo} to ${hi}`, unit, note, tolerance: "", pass: Number.isFinite(measured) && measured >= lo && measured <= hi,
});
const truthy = (name, ok, measured, expected, note) => ({ name, measured, expected, unit: "", note, tolerance: "", pass: !!ok });

// --------------------------------------------------------------- helpers
function rig(terrain, sledOptions, { ski = TEST_SKI, numerics, laws } = {}) {
  const sled = skiSled(sledOptions);
  const snow = createSnow({ terrain, skis: sled.skis.map(() => ski), numerics, laws });
  return { snow, sled, terrain };
}
const speedOf = (sled) => Math.hypot(sled.state.v[0], sled.state.v[1], sled.state.v[2]);
const LOCKED = { roll: true, pitch: true, yaw: true };
const ACROSS = [0, 0, -1]; // heading across the fall line; the ski's right side is downhill (+x)

/** Least-squares circle through [x, z] points; returns the radius. */
export function fitCircle(points) {
  let n = points.length, sx = 0, sz = 0, sxx = 0, szz = 0, sxz = 0, sxr = 0, szr = 0, sr = 0;
  const ox = points[0][0], oz = points[0][1];
  for (const p of points) {
    const x = p[0] - ox, z = p[1] - oz, r = x * x + z * z;
    sx += x; sz += z; sxx += x * x; szz += z * z; sxz += x * z; sxr += x * r; szr += z * r; sr += r;
  }
  const A = [[sxx, sxz, sx, sxr], [sxz, szz, sz, szr], [sx, sz, n, sr]];
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const f = A[j][i] / A[i][i];
    for (let k = i; k < 4; k++) A[j][k] -= f * A[i][k];
  }
  const c = A[2][3] / A[2][2], b = (A[1][3] - A[1][2] * c) / A[1][1], a = (A[0][3] - A[0][2] * c - A[0][1] * b) / A[0][0];
  const r2 = c + (a * a + b * b) / 4;
  return r2 > 0 ? Math.sqrt(r2) : Infinity;
}

/** Acceleration along `dir` between two times, from the sled's velocity. */
function accelAlong(snow, sled, dir, t0, t1) {
  let v0 = 0, v1 = 0;
  const dot = () => sled.state.v[0] * dir[0] + sled.state.v[1] * dir[1] + sled.state.v[2] * dir[2];
  run(snow, sled, { dt: DT, time: t0 }); v0 = dot();
  run(snow, sled, { dt: DT, time: t1 - t0 }); v1 = dot();
  return (v1 - v0) / (t1 - t0);
}
const downhill = (angle) => [Math.cos(angle * DEG), -Math.sin(angle * DEG), 0];

// A carve run: flat snow, prescribed edge angle (roll locked), yaw and pitch free.
function carveRun({ edge, snow: type = SNOW.hardpack, mass = 46, load = 1800, speed = 12, turn = 90, maxTime = 4, spin = true }) {
  const { snow, sled } = rig(flat({ snow: type }), { load, mass, edge, lock: { roll: true } });
  standOn(sled, snow.terrain, 0, 0);
  run(snow, sled, { dt: DT, time: 0.4 }); // settle onto the edges, then release already turning
  launch(sled, speed);
  if (spin) sled.state.w = [0, (-Math.sign(edge) * speed) / (15 * Math.cos(edge * DEG)), 0];
  sled.state.t = 0;
  const points = [];
  let attackMax = 0, rearSlip = 0, rearN = 0, states = { air: 0, carve: 0, skid: 0 }, radiusSum = 0, n = 0, yaw0 = null;
  run(snow, sled, { dt: DT, time: maxTime, onStep(out, s, t) {
    if (t < 0.3) return;
    const f = rotate(s.state.q, [1, 0, 0]);
    const yaw = Math.atan2(f[2], f[0]);
    if (yaw0 === null) yaw0 = yaw;
    points.push([s.state.p[0], s.state.p[2]]);
    for (const o of out) {
      attackMax = Math.max(attackMax, o.attackAngle);
      const N = o.stations.length;
      for (let i = 0; i < N; i++) {
        const st = o.stations[i];
        states[st.state]++;
        if (i < N / 2 - 1 && st.state !== "air") { rearSlip += st.slipAngle; rearN++; }
      }
      radiusSum += 1 / o.turnRadius; n++;
    }
    if (Math.abs(yaw - yaw0) > turn * DEG) return false;
  } });
  const loaded = states.carve + states.skid;
  return {
    radius: fitCircle(points), footprintRadius: n / radiusSum, attackMax: attackMax / DEG,
    rearSlip: rearN ? rearSlip / rearN / DEG : 0, skidShare: loaded ? states.skid / loaded : 0,
    speed: speedOf(sled),
  };
}

// A prescribed ski pressed evenly into flat snow until it carries `force`.
function pressedDepth(type, force, edge) {
  const ski = defaultSki({ contactLength: 1.5, sidecutRadius: Infinity, camber: 0, EI: 1e9, torsionFactor: 0 });
  const terrain = flat({ snow: type });
  const snow = createSnow({ terrain, skis: [ski] });
  const q = quatAxis([1, 0, 0], edge * DEG);
  const record = { position: [0, 0, 0], orientation: q, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0], attached: true, dt: DT };
  let lo = -0.2, hi = 0.2, out;
  for (let i = 0; i < 60; i++) {
    record.position[1] = 0.5 * (lo + hi);
    out = snow.step([record])[0];
    if (out.load > force) lo = record.position[1]; else hi = record.position[1];
  }
  return out.stations[6].edgeDepth;
}

// ------------------------------------------------------------- scenarios
export const scenarios = [];
const add = (id, title, basis, runFn) => scenarios.push({ id, title, basis, run: runFn });

add("1b", "Standing on flat hardpack", "7.1 / 2.2", () => {
  const { snow, sled } = rig(flat(), { load: 902 });
  standOn(sled, snow.terrain, 0, 0);
  run(snow, sled, { dt: DT, time: 2 });
  let sum = 0, sum2 = 0, n = 0, out;
  run(snow, sled, { dt: DT, time: 1, onStep(o) { const f = o[0].load + o[1].load; sum += f; sum2 += f * f; n++; out = o; } });
  const mean = sum / n, ripple = Math.sqrt(Math.max(0, sum2 / n - mean * mean)) / mean;
  let physical = 0;
  for (const o of out) for (const st of o.stations) physical = Math.max(physical, st.edgeDepth);
  const sink = -(sled.records(DT)[0].position[1]);
  return [
    near("total normal force", mean, 902, 0.02, "N"),
    near("one ski", out[0].load, 451, 0.02, "N"),
    within("centre of pressure from the boot", out[0].centreOfPressure, 0, 0.02, "m"),
    between("numerical sink (stiffness cap)", sink * 1000, 0.3, 5, "mm", "doc: 1-2 mm, order of magnitude"),
    below("physical penetration, deepest station", physical * 1000, 0.1, "mm"),
    below("force ripple (RMS / mean)", ripple, 0.05),
  ];
});

add("2.2", "Physical penetration against the section 2.2 table", "2.2 [D] table", () => {
  const spring = snowType("slush", { depth: 0 });
  return [
    near("race piste, 450 N, 30 deg", pressedDepth(SNOW.ice, 450, 30) * 1000, 1.3, 0.05, "mm"),
    near("race piste, 1800 N, 60 deg", pressedDepth(SNOW.ice, 1800, 60) * 1000, 4.5, 0.05, "mm"),
    near("spring snow, 900 N, 45 deg", pressedDepth(spring, 900, 45) * 1000, 7.4, 0.05, "mm"),
    near("firm snow, flat ski, 450 N", pressedDepth(SNOW.ice, 450, 0) * 1000, 0.03, 0.5, "mm", "doc says 'about 0.03'; H w L gives 0.017 at 85 mm width"),
  ];
});

add("1d", "Flat skis across a 15 degree slope slide sideways", "7.1 / 2.4", () => {
  const { snow, sled } = rig(plane({ angle: 15 }), { load: 902, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0, ACROSS);
  const a = accelAlong(snow, sled, downhill(15), 0.5, 2);
  return [near("sideways acceleration", a, G * (Math.sin(15 * DEG) - 0.2 * Math.cos(15 * DEG)), 0.2, "m/s^2")];
});

add("1e", "Flat skis across a 10 degree slope hold", "7.1 / 2.4, 2.6", () => {
  const { snow, sled } = rig(plane({ angle: 10 }), { load: 902, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0, ACROSS);
  run(snow, sled, { dt: DT, time: 1 });
  const p0 = sled.state.p.slice();
  run(snow, sled, { dt: DT, time: 5 });
  const moved = Math.hypot(sled.state.p[0] - p0[0], sled.state.p[1] - p0[1], sled.state.p[2] - p0[2]);
  return [
    below("creep over 5 s", moved * 1000, 1, "mm"),
    below("speed", speedOf(sled) * 1000, 0.5, "mm/s"),
  ];
});

add("2a", "Sled on 15 degrees, mu 0.05, no air", "7.2", () => {
  const { snow, sled } = rig(plane({ angle: 15, snow: GLIDE_05 }), { load: 902, lock: { roll: true, yaw: true } });
  standOn(sled, snow.terrain, 0, 0);
  const a = accelAlong(snow, sled, downhill(15), 1, 2);
  return [near("acceleration", a, 2.07, 0.03, "m/s^2")];
});

function terminalSpeed(angle, mu, cdA) {
  const type = snowType("hardpack", { mu0: mu, muV: 0 });
  const { snow, sled } = rig(plane({ angle, snow: type }), { load: 902, lock: { roll: true, yaw: true } });
  const rho = 1.05, m = sled.mass;
  const expected = Math.sqrt((2 * m * G * (Math.sin(angle * DEG) - mu * Math.cos(angle * DEG))) / (rho * cdA));
  sled.external = (s) => { const v = Math.hypot(s.v[0], s.v[1], s.v[2]), f = -0.5 * rho * cdA * v; return { force: [f * s.v[0], f * s.v[1], f * s.v[2]] }; };
  standOn(sled, snow.terrain, 0, 0); launch(sled, 0.85 * expected);
  let last = speedOf(sled);
  for (let t = 0; t < 240; t += 2) {
    run(snow, sled, { dt: DT, time: 2 });
    const v = speedOf(sled);
    if (Math.abs(v - last) / 2 < 0.002) { last = v; break; }
    last = v;
  }
  return { speed: last, expected };
}

add("2d", "Terminal speed on 15 degrees by drag area (aero from the harness)", "7.2", () => [
  near("tuck, CdA 0.24", terminalSpeed(15, 0.05, 0.24).speed, 38.8, 0.05, "m/s"),
  near("middle, CdA 0.50", terminalSpeed(15, 0.05, 0.5).speed, 26.9, 0.05, "m/s"),
  near("upright, CdA 0.65", terminalSpeed(15, 0.05, 0.65).speed, 23.6, 0.05, "m/s"),
]);

add("2e", "Terminal speed, middle stance, 10 and 25 degrees", "7.2", () => [
  near("10 degrees", terminalSpeed(10, 0.05, 0.5).speed, 20.7, 0.05, "m/s"),
  near("25 degrees", terminalSpeed(25, 0.05, 0.5).speed, 36.0, 0.05, "m/s"),
]);

add("2f", "Terminal speed sensitivity to glide friction", "7.2", () => {
  const slick = terminalSpeed(15, 0.03, 0.5).speed, sticky = terminalSpeed(15, 0.08, 0.5).speed;
  return [
    near("mu 0.03", slick, 28.1, 0.05, "m/s"),
    near("mu 0.08", sticky, 25.0, 0.05, "m/s"),
    truthy("ordering", slick > sticky, `${slick.toFixed(2)} > ${sticky.toFixed(2)}`, "mu 0.03 faster"),
  ];
});

add("2g", "Glide out on the flat from 10 m/s, mu 0.05", "7.2", () => {
  const { snow, sled } = rig(flat({ snow: GLIDE_05 }), { load: 902, lock: { roll: true, yaw: true } });
  standOn(sled, snow.terrain, 0, 0); launch(sled, 10);
  run(snow, sled, { dt: DT, time: 40, onStep: (o, s) => speedOf(s) > 0.01 });
  return [
    near("stopping distance", sled.state.p[0], 102, 0.05, "m"),
    near("stopping time", sled.state.t, 20.4, 0.05, "s"),
  ];
});

add("3a", "Sideslip down 25 degrees, edge angle 10 degrees", "7.3 / Komissarov", () => {
  const { snow, sled } = rig(plane({ angle: 25 }), { load: 902, edge: -10, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0, ACROSS);
  const a = accelAlong(snow, sled, downhill(25), 0.5, 2);
  const exact = G * (Math.sin(25 * DEG) - Math.tan(10 * DEG + Math.atan(0.2)) * Math.cos(25 * DEG));
  return [near("acceleration", a, 0.73, 0.25, "m/s^2", `unrounded formula gives ${exact.toFixed(2)}`)];
});

add("3b", "Sideslip down 25 degrees, edge angle 20 degrees, from 1 m/s", "7.3", () => {
  const { snow, sled } = rig(plane({ angle: 25 }), { load: 902, edge: -20, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0, ACROSS);
  run(snow, sled, { dt: DT, time: 0.5 }); // settle on the edges
  const d = downhill(25), p0 = sled.state.p.slice();
  sled.state.v = [d[0], d[1], d[2]];
  run(snow, sled, { dt: DT, time: 4 });
  const slid = (sled.state.p[0] - p0[0]) * d[0] + (sled.state.p[1] - p0[1]) * d[1];
  return [
    below("distance to stop", slid, 1, "m"),
    below("speed after 4 s", speedOf(sled), 0.001, "m/s"),
  ];
});

add("3c", "Traverse at 5 m/s across 15 degrees, edge angle 20 degrees", "7.3 / 2.4, 2.5", () => {
  // Left alone the ski follows its carve arc, uphill. The doc's slip and
  // height-loss bounds belong to this case: a ski that is carving.
  const free = rig(plane({ angle: 15 }), { load: 902, edge: -20, lock: { roll: true } });
  standOn(free.sled, free.terrain, 0, 0, ACROSS);
  run(free.snow, free.sled, { dt: DT, time: 0.5 });
  launch(free.sled, 5); free.sled.state.t = 0;
  const pts = [];
  let slipMax = 0, sideSlip = 0, path = 0;
  run(free.snow, free.sled, { dt: DT, time: 1.5, onStep(out, s, t) {
    if (t < 0.3) return;
    pts.push([s.state.p[0] / Math.cos(15 * DEG), s.state.p[2]]);
    const slip = 0.5 * (out[0].lateralSpeed + out[1].lateralSpeed);
    slipMax = Math.max(slipMax, Math.abs(slip)); sideSlip += Math.abs(slip) * DT; path += speedOf(s) * DT;
  } });
  // Heading held straight against the sidecut ("steered"): the arc-shaped edge
  // cannot track a straight line, so some scrub is expected. Not a doc row.
  const held = rig(plane({ angle: 15 }), { load: 902, edge: -20, lock: { roll: true, yaw: true } });
  standOn(held.sled, held.terrain, 0, 0, ACROSS);
  run(held.snow, held.sled, { dt: DT, time: 0.5 });
  const x0 = held.sled.state.p[0];
  launch(held.sled, 5);
  run(held.snow, held.sled, { dt: DT, time: 12, onStep: (out, s) => -s.state.p[2] < 30 && speedOf(s) > 0.3 });
  const travelled = -held.sled.state.p[2];
  const drop = (held.sled.state.p[0] - x0) / Math.cos(15 * DEG);
  const flatDrop = 0.5 * 0.64 * Math.pow(travelled / 4.4, 2); // what flat skis lose in the same time (3d)
  return [
    near("track radius (the carve arc)", fitCircle(pts), 15 * Math.cos(20 * DEG), 0.15, "m"),
    truthy("curves uphill", free.sled.state.p[0] < 0, `x = ${free.sled.state.p[0].toFixed(2)} m`, "x < 0 (uphill)"),
    below("lateral slip speed", slipMax, 0.05, "m/s"),
    below("height lost to side-slip, scaled to 30 m of track", (sideSlip * 30) / path, 0.2, "m"),
    below("heading held straight: height lost per 30 m (informational bound: a fifth of flat skis)", (drop * 30) / travelled, 0.2 * flatDrop * 30 / travelled, "m",
      `${travelled.toFixed(1)} m traversed before glide friction stops it`),
  ];
});

add("3d", "Traverse at 5 m/s across 15 degrees, flat skis", "7.3", () => {
  const { snow, sled } = rig(plane({ angle: 15 }), { load: 902, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0, ACROSS); launch(sled, 5);
  run(snow, sled, { dt: DT, time: 2 });
  const drop = sled.state.p[0] / Math.cos(15 * DEG);
  return [
    near("slide down the slope after 2 s", drop, 1.3, 0.25, "m"),
    near("lateral acceleration", (2 * drop) / 4, 0.64, 0.25, "m/s^2"),
  ];
});

const CARVES = [["4a", 15, 0.1], ["4b", 30, 0.1], ["4c", 45, 0.1], ["4d", 60, 0.15]];
for (const [id, edge, tol] of CARVES) {
  add(id, `Carved radius at ${edge} degrees, 900 N per ski, 12 m/s`, "7.4 / 2.5", () => {
    const r = carveRun({ edge });
    return [
      near("track radius over a quarter turn", r.radius, 15 * Math.cos(edge * DEG), tol, "m"),
      near("reported footprint radius", r.footprintRadius, 15 * Math.cos(edge * DEG), tol, "m"),
      below("share of loaded stations skidding", r.skidShare, 0.25),
    ];
  });
}

add("4e", "5 degrees and 100 N per ski: not pressed into an arc", "7.4 / Reid 2020", () => {
  const r = carveRun({ edge: 5, mass: 200 / G, load: 200, turn: 30, maxTime: 2 });
  return [above("track radius", r.radius, 30, "m", "R_sc is 15 m")];
});

add("4f", "Carving on ice, hardpack and soft groomer", "7.4 / 2.4", () => {
  const ice = carveRun({ edge: 45, snow: SNOW.ice }), hard = carveRun({ edge: 45 }), softG = carveRun({ edge: 45, snow: SNOW.softGroomer });
  const radii = [ice.radius, hard.radius, softG.radius];
  const spread = (Math.max(...radii) - Math.min(...radii)) / Math.min(...radii);
  // The carve criterion's own case: lateral demand N tan(theta), i.e. a
  // balanced, un-angulated skier. Load 1,800 N per ski is the sled's weight,
  // launched at the ideal-carving speed sqrt(g R_sc sin(theta)).
  const v = Math.sqrt(G * 15 * Math.sin(60 * DEG));
  const hot = { edge: 60, mass: 3600 / G, load: 3600, speed: v, turn: 60, maxTime: 2 };
  const iceHot = carveRun({ ...hot, snow: SNOW.ice }), softHot = carveRun({ ...hot, snow: SNOW.softGroomer });
  return [
    below("45 deg: spread of radius across the three snows", spread, 0.1, "", radii.map((x) => x.toFixed(2)).join(" / ") + " m"),
    near("60 deg, 1800 N, balanced: ice holds, radius", iceHot.radius, 7.5, 0.15, "m"),
    below("ice: peak attack angle", iceHot.attackMax, 5, "deg"),
    above("soft groomer breaks into a skid: track radius over the ice radius", softHot.radius / iceHot.radius, 1.3),
    above("soft groomer: share of loaded stations skidding", softHot.skidShare, 0.5),
    above("soft groomer: peak attack angle", softHot.attackMax, 8, "deg", "over the 5 deg carving bound"),
  ];
});

add("4g", "Attack angle while carving (45 degrees)", "7.4 / Reid 2020", () => {
  const r = carveRun({ edge: 45 });
  return [
    below("ski attack angle, peak", r.attackMax, 5, "deg"),
    below("rear half of the ski, mean slip angle", r.rearSlip, 3, "deg"),
  ];
});

// 7.6. The doc's table uses the published form g sin(gamma) tan(theta) + 0.05;
// its own formula, and the model, use tan(theta + beta) with beta = atan(muT).
function skidRun(gamma, theta) {
  const { snow, sled } = rig(flat(), { load: 1800, edge: theta, steer: gamma, lock: LOCKED });
  standOn(sled, snow.terrain, 0, 0);
  run(snow, sled, { dt: DT, time: 0.5 }); // settle onto the edges
  launch(sled, 10);
  sled.constrain = (s) => { s.v[2] = 0; };
  run(snow, sled, { dt: DT, time: 0.1 });
  const v0 = sled.state.v[0];
  let lateral = 0, platform = 0, normal = 0, n = 0, mu = 0, yaw = 0;
  run(snow, sled, { dt: DT, time: 0.2, onStep(out) {
    for (const o of out) for (const st of o.stations) if (st.firmForce > 0) {
      lateral += Math.abs(st.lateralForce); yaw += Math.abs(st.lateralForce) * st.yaw;
      platform += st.firmForce * Math.tan(Math.abs(st.edgeAngle) + Math.atan(0.2));
      normal += st.firmForce; mu += st.mu; n++;
    }
  } });
  const decel = (v0 - sled.state.v[0]) / 0.2;
  // strength: lateral force over the platform limit; ratio: the platform limit over the load,
  // a little under tan(theta + beta) because torsion flattens tip and tail
  return { decel, strength: lateral / platform, ratio: platform / normal, mu: mu / n, yaw: yaw / lateral };
}
const SKIDS = [["6a", 10, 30, 1.5], ["6b", 15, 30, 1.9], ["6c", 30, 45, 5.3], ["6d", 90, 30, 5.7]];
for (const [id, gamma, theta, doc] of SKIDS) {
  add(id, `Skid: attack ${gamma} degrees, edge ${theta} degrees, 10 m/s`, "7.6 / Komissarov", () => {
    const r = skidRun(gamma, theta);
    const g = gamma * DEG, platform = Math.tan(theta * DEG + Math.atan(0.2));
    const full = G * (Math.sin(g) * platform + r.mu * Math.cos(g));
    const model = G * (Math.sin(g + r.yaw) * r.ratio * r.strength + r.mu * Math.cos(g));
    return [
      near("deceleration vs the doc's own formula, tan(theta + beta), strength 1", r.decel, full, 0.3, "m/s^2",
        `doc table lists ${doc} from the simpler tan(theta) + 0.05; measured strength ${r.strength.toFixed(2)}, platform ratio ${r.ratio.toFixed(3)} against tan(theta + beta) ${platform.toFixed(3)}, footprint yawed ${(r.yaw / DEG).toFixed(2)} deg off the ski axis`),
      near("deceleration vs the same formula with the measured strength, platform ratio and footprint yaw", r.decel, model, 0.03, "m/s^2"),
      below("deceleration / platform-limit deceleration (ledge shear only lowers it)", r.decel / full, 1.02),
    ];
  });
}

// ---- 7.7 powder
function powderStand({ load, single = false }) {
  const { snow, sled } = rig(flat({ snow: POWDER_1M }), { load, single, lock: LOCKED }, { ski: POWDER_SKI });
  standOn(sled, snow.terrain, 0, 0);
  const out = run(snow, sled, { dt: DT, time: 12 });
  return { sink: out[0].sinkDepth, speed: speedOf(sled) };
}
const bekker = (pressure) => Math.pow(pressure / 30000, 1 / 1.6);
const SKI_AREA = 1.75 * 0.105;

add("7a", "Powder: 92 kg standing on both skis", "7.7 / 2.8", () => {
  const r = powderStand({ load: 902 });
  return [near("sink", r.sink, 0.21, 0.1, "m"), below("settled: speed", r.speed, 0.002, "m/s")];
});
add("7b", "Powder: 92 kg on one ski", "7.7", () => [near("sink", powderStand({ load: 902, single: true }).sink, 0.32, 0.1, "m")]);
add("7c", "Powder: standing in boots (bodyInSnow, 2 x 0.03 m^2)", "7.7 / 8.2", () => {
  const snow = createSnow({ terrain: flat({ snow: POWDER_1M }), skis: [POWDER_SKI] });
  const sinkOf = (mass) => {
    const p = [0, 1, 0], v = [0, 0, 0];
    for (let i = 0; i < 12 / DT; i++) {
      const f = snow.bodyInSnow({ position: p, velocity: v, footprintArea: 0.06, frontalArea: 0, mass, dt: DT });
      v[1] += DT * (f[1] / mass - G); p[1] += DT * v[1];
    }
    return 1 - p[1];
  };
  return [
    near("92 kg", sinkOf(92), 0.65, 0.15, "m"),
    within("300 kg: stops where the layer is fully compacted", sinkOf(300), 0.8, 0.02, "m", "h (1 - rho0 / rhoF)"),
  ];
});

function powderGlide({ speed, pitch }) {
  const { snow, sled } = rig(flat({ snow: POWDER_1M }), { load: 902, pitch, lock: LOCKED }, { ski: POWDER_SKI });
  standOn(sled, snow.terrain, 0, 0);
  sled.constrain = (s) => { s.v[0] = speed; s.v[2] = 0; };
  let drag = 0, plough = 0, glide = 0, n = 0, out;
  run(snow, sled, { dt: DT, time: 10 });
  run(snow, sled, { dt: DT, time: 0.5, onStep(o) {
    out = o; n++;
    drag += -(o[0].force[0] + o[1].force[0]) / 2;
    for (const st of o[0].stations) { plough += st.ploughForce; glide += st.mu * (st.firmForce + st.softForce); }
  } });
  const st = out[0].stations;
  return { sink: out[0].sinkDepth, drag: drag / n, plough: plough / n, glide: glide / n, load: out[0].load, tail: st[0].softDepth, tip: st[st.length - 1].softDepth };
}

add("7d", "Powder: sink against speed, bases pitched 8 degrees", "7.7 / 2.8 table", () => {
  const speeds = [0, 10, 15, 20, 25], expected = [0.21, 0.2, 0.18, 0.15, 0.12];
  const sinks = speeds.map((speed) => powderGlide({ speed, pitch: 8 }).sink);
  const rows = speeds.map((v, i) => near(`${v} m/s`, sinks[i], expected[i], 0.15, "m"));
  rows.push(truthy("monotonic", sinks.every((s, i) => i === 0 || s <= sinks[i - 1] + 1e-6), sinks.map((s) => s.toFixed(3)).join(" > "), "never rises with speed"));
  return rows;
});

add("7e", "Powder: sink against load", "7.7", () => {
  const light = powderStand({ load: 60 * G }).sink, heavy = powderStand({ load: 120 * G }).sink;
  return [
    near("60 kg", light, 0.16, 0.1, "m"),
    near("120 kg", heavy, 0.25, 0.1, "m"),
    near("ratio (2^0.625)", heavy / light, Math.pow(2, 0.625), 0.05),
  ];
});

add("7f", "Powder: compaction drag at 10 m/s", "7.7 / 2.7", () => {
  const level = powderGlide({ speed: 10, pitch: 0 });
  const rc = (z) => (0.105 * 30000 * Math.pow(z, 2.6)) / 2.6;
  const pitched = powderGlide({ speed: 10, pitch: 8 });
  return [
    near("level ski: compaction drag per ski", level.plough, 18, 0.25, "N", "doc's 18 N is b k z^2.6 / 2.6 at 0.20 m"),
    near("level ski: drag = compaction at the shovel's depth + glide friction", level.drag, rc(level.tip) + level.glide, 0.05, "N"),
    near("level ski: glide friction / load", level.glide / level.load, 0.06 + (0.02 * 5) / 15, 0.03, "", "powder mu0 0.06 + muV term at 10 m/s"),
    near("pitched 8 deg: drag per ski = load tan(8 deg) + shovel + glide", pitched.drag,
      pitched.load * Math.tan(8 * DEG) / Math.cos(8 * DEG) * Math.cos(8 * DEG) + rc(pitched.tip) + pitched.glide * Math.cos(8 * DEG), 0.08, "N",
      "corrected expectation: a pitched base carries its load on a tilted normal, so drag is load x tan(pitch), about 63 N; the doc's 18 N assumes a level ski"),
  ];
});

// Section 2.8: "give the boot and lower shank the plough drag from 2.7". Each
// boot + shin is a 0.11 m wide post standing on its ski; bodyInSnow gets the
// part that is in the snow.
function pitEntry(withBoots) {
  const terrain = powderPit(flat(), { x0: 5, x1: 60, z0: -5, z1: 5, depth: 1, ramp: 0.5 });
  const { snow, sled } = rig(terrain, { load: 902, foreAft: 0.1, comHeight: 0.9, lock: { roll: true, yaw: true } }, { ski: defaultSki() });
  const arm = [0, 0, 0];
  if (withBoots) sled.external = (st) => {
    const force = [0, 0, 0], torque = [0, 0, 0];
    for (const k of sled.skis) {
      rotate(st.q, k.offset, arm);
      const x = st.p[0] + arm[0], y = st.p[1] + arm[1], z = st.p[2] + arm[2];
      const buried = Math.max(0, Math.min(0.5, terrain.heightAt(x, z) + (terrain.snowTypeAt(x, z).depth || 0) - y));
      if (!(buried > 0)) continue;
      const f = snow.bodyInSnow({ position: [x, y + buried / 2, z], velocity: st.v, frontalArea: 0.11 * buried, footprintArea: 0 });
      const r = [arm[0], arm[1] + buried / 2, arm[2]]; // applied half-way up the buried part
      force[0] += f[0]; force[1] += f[1]; force[2] += f[2];
      torque[0] += r[1] * f[2] - r[2] * f[1]; torque[1] += r[2] * f[0] - r[0] * f[2]; torque[2] += r[0] * f[1] - r[1] * f[0];
    }
    return { force, torque };
  };
  standOn(sled, terrain, 0, 0);
  run(snow, sled, { dt: DT, time: 0.5 });
  launch(sled, 10); sled.state.t = 0;
  const pitchOf = () => Math.asin(rotate(sled.state.q, [1, 0, 0])[1]) / DEG;
  const r = { tipDeeper: false, pitch: 0, piste: 0, pit: 0, pisteDrag: 0, pitDrag: 0 };
  let dragN = 0;
  let before = 0, v0 = 10, vIn = 0, tIn = -1;
  run(snow, sled, { dt: DT, time: withBoots ? 2.2 : 3.3, onStep(out, s, t) {
    const st = out[0].stations, N = st.length, x = s.state.p[0];
    if (t < 0.1) { v0 = s.state.v[0]; return; }
    if (x < 3.5) { before = pitchOf(); r.piste = (v0 - s.state.v[0]) / (t - 0.1); r.pisteDrag = -(out[0].force[0] + out[1].force[0]); return; }
    if (x < 5.5) return; // crossing the lip
    if (tIn < 0) { tIn = t; vIn = s.state.v[0]; }
    r.pitch = Math.min(r.pitch, pitchOf() - before);
    if (st[N - 1].softDepth > st[0].softDepth + 0.02) r.tipDeeper = true;
    if (t - tIn <= 1) r.pit = (vIn - s.state.v[0]) / Math.max(t - tIn, DT);
    if (t > 3) { r.pitDrag += -(out[0].force[0] + out[1].force[0]); dragN++; }
  } });
  if (dragN) r.pitDrag /= dragN;
  return r;
}

add("7g", "Entering the powder pit from hardpack at 10 m/s, weight forward", "7.7 / 2.7, 2.8", () => {
  const bare = pitEntry(false), boots = pitEntry(true);
  return [
    truthy("tip station deeper than tail", boots.tipDeeper && bare.tipDeeper, boots.tipDeeper ? "yes" : "no", "yes"),
    below("pitch change (tips dive, centre of mass pitches forward)", boots.pitch, -2, "deg", `skis alone: ${bare.pitch.toFixed(1)} deg`),
    above("deceleration in the pit over deceleration on the piste (skis + boots and shins)", boots.pit / boots.piste, 2, "",
      `${boots.pit.toFixed(2)} against ${boots.piste.toFixed(2)} m/s^2, first second in the pit`),
    above("skis alone, once the sink has settled (2 s in): snow drag over the drag on the piste", bare.pitDrag / bare.pisteDrag, 1.2, "",
      `${bare.pitDrag.toFixed(0)} N against ${bare.pisteDrag.toFixed(0)} N. In their first second in the pit the bare skis slow at ${bare.pit.toFixed(2)} m/s^2, less than the piste's ${bare.piste.toFixed(2)}: sinking trades height for speed. The strong braking comes from boots and shins`),
  ];
});

add("11a", "Bonus: rigid sled over the bump on 15 degrees at 10 m/s (11a with stiff legs)", "7.11", () => {
  const terrain = bump(plane({ angle: 15 }), { x0: 8, length: 4, height: 0.5 });
  const { snow, sled } = rig(terrain, { load: 902, lock: { roll: true, yaw: true } });
  standOn(sled, terrain, 0, 0);
  run(snow, sled, { dt: DT, time: 0.5 });
  launch(sled, 10);
  let peak = 0, air = 0, takeoff = null, landed = false;
  run(snow, sled, { dt: DT, time: 2.5, onStep(out, s) {
    const load = out[0].load + out[1].load;
    if (!takeoff) peak = Math.max(peak, load);
    if (load === 0 && s.state.p[0] > 9 && !landed) { air += DT; if (!takeoff) takeoff = { p: s.state.p.slice(), v: s.state.v.slice() }; }
    else if (takeoff && air > 0.05) landed = true;
  } });
  // point-mass ballistic estimate from the take-off state, down to the same height over the snow
  let ballistic = 0;
  if (takeoff) {
    const p = takeoff.p.slice(), v = takeoff.v.slice(), h0 = p[1] - terrain.heightAt(p[0], 0);
    while (ballistic < 5) { v[1] -= G * DT; p[0] += v[0] * DT; p[1] += v[1] * DT; ballistic += DT; if (p[1] - terrain.heightAt(p[0], 0) < h0 && ballistic > 0.02) break; }
  }
  return [
    truthy("leaves the snow past the crest", !!takeoff, takeoff ? `at x = ${takeoff.p[0].toFixed(2)} m` : "never", "airborne (crest speed limit 3.9 m/s)"),
    near("flight time against the ballistic estimate", air, ballistic, 0.3, "s", "doc expects about 0.3-0.5 s"),
    above("normal force peak on the up-face over the standing load", peak / 902, 1.5),
  ];
});

// ----------------------------------------------------------- invariants
function tumble({ time = 20, dt = DT } = {}) {
  const terrain = bump(mixed(), { x0: 13, length: 4, height: 0.5 });
  const sled = skiSled({ load: 902, comHeight: 0.4, edge: 12 });
  const snow = createSnow({ terrain, skis: [defaultSki(), defaultSki()] });
  standOn(sled, terrain, 0, 0, [1, 0, 0.15], 0.3); launch(sled, 14);
  sled.state.w = [1.5, 0.7, -2.0];
  const trace = [];
  let finite = true;
  run(snow, sled, { dt, time, onStep(out, s) {
    const st = s.state;
    for (const o of out) {
      if (!Number.isFinite(o.force[0] + o.force[1] + o.force[2] + o.torque[0] + o.torque[1] + o.torque[2] + o.sinkDepth + o.centreOfPressure + o.edgeAngle)) finite = false;
      for (const q of o.stations) if (!Number.isFinite(q.force[0] + q.force[1] + q.force[2] + q.penetration + q.deflection)) finite = false;
    }
    if (!Number.isFinite(st.p[0] + st.p[1] + st.p[2] + st.v[0] + st.v[1] + st.v[2] + st.q[0] + st.w[0] + st.w[1] + st.w[2])) { finite = false; return false; }
    trace.push(st.p[0], st.p[1], st.p[2], st.q[0], st.q[1], st.q[2], st.q[3], st.v[0], st.v[1], st.v[2], out[0].force[1], out[1].torque[2]);
  } });
  return { finite, trace, snow, sled };
}

add("inv-finite", "No NaN or Infinity: a free sled tumbling 20 s over ice, pit, bump and crud", "task", () => {
  const r = tumble();
  // and some hostile records
  const snow = createSnow({ terrain: mixed(), skis: [defaultSki()] });
  const poses = [
    quatAxis([1, 0, 0], Math.PI), quatAxis([1, 0, 0], Math.PI / 2), quatAxis([0, 0, 1], Math.PI / 2),
    quatAxis([0, 0, 1], -Math.PI / 2), quatMul(quatAxis([0, 1, 0], 1), quatAxis([1, 0, 0], 2.5)),
  ];
  let hostile = true;
  for (const q of poses) for (const y of [-2, -0.01, 0, 0.3]) for (const v of [0, 60]) for (const x of [0, 8, 19, 24, 40]) {
    const o = snow.step([{ position: [x, snow.terrain.heightAt(x, 0) + y, 0], orientation: q, linearVelocity: [v, -v / 3, v / 7], angularVelocity: [v, 3, -9], attached: false, dt: DT }])[0];
    if (!Number.isFinite(o.force[0] + o.force[1] + o.force[2] + o.torque[0] + o.torque[1] + o.torque[2])) hostile = false;
  }
  return [
    truthy("sled state and forces finite for 9,600 substeps", r.finite, r.finite ? "finite" : "NaN", "finite"),
    truthy("upside down, on edge, vertical, buried 2 m, 60 m/s", hostile, hostile ? "finite" : "NaN", "finite"),
  ];
});

add("inv-determinism", "Two runs are bit-identical", "6.4", () => {
  const a = tumble({ time: 8 }).trace, b = tumble({ time: 8 }).trace;
  let same = a.length === b.length;
  for (let i = 0; same && i < a.length; i++) if (!Object.is(a[i], b[i])) same = false;
  return [truthy(`${a.length} numbers compared with Object.is`, same, same ? "identical" : "differ", "identical")];
});

add("inv-save-restore", "saveState / restoreState round trip", "8.3", () => {
  // a slow traverse on a light edge: the lateral anchors carry the hill
  const terrain = plane({ angle: 10 });
  const sled = skiSled({ load: 902, edge: -6, lock: { roll: true } });
  const snow = createSnow({ terrain, skis: [TEST_SKI, TEST_SKI] });
  standOn(sled, terrain, 0, 0, ACROSS); launch(sled, 2);
  run(snow, sled, { dt: DT, time: 1 });
  const savedSnow = JSON.parse(JSON.stringify(snow.saveState())), savedSled = sled.save();
  const record = () => { const t = []; run(snow, sled, { dt: DT, time: 1, onStep(out, s) { t.push(s.state.p[0], s.state.p[2], s.state.q[1], out[0].force[0], out[1].force[2], out[0].stations[3].lateralForce); } }); return t; };
  const first = record();
  snow.restoreState(savedSnow); sled.restore(savedSled);
  const second = record();
  let same = first.length === second.length;
  for (let i = 0; same && i < first.length; i++) if (!Object.is(first[i], second[i])) same = false;
  // and the state matters: without restoring the snow, the replay differs
  sled.restore(savedSled); snow.reset();
  const third = record();
  let differs = false;
  for (let i = 0; i < first.length; i++) if (!Object.is(first[i], third[i])) { differs = true; break; }
  return [
    truthy("replay after restore (state through JSON)", same, same ? "identical" : "differs", "identical"),
    truthy("replay with the snow state dropped", differs, differs ? "differs" : "identical", "differs (the state is real)"),
  ];
});

function energyAudit(type, ski, sledOptions, heading, speed) {
  const terrain = flat({ snow: type });
  const sled = skiSled(sledOptions);
  const snow = createSnow({ terrain, skis: sled.skis.map(() => ski) });
  standOn(sled, terrain, 0, 0, heading); launch(sled, speed);
  const e0 = sled.energy();
  let low = e0, worst = 0;
  run(snow, sled, { dt: DT, time: 12, onStep(out, s) { const e = s.energy(); worst = Math.max(worst, e - low); low = Math.min(low, e); } });
  return { e0, e1: sled.energy(), worst };
}

add("inv-energy", "The snow never creates energy (flat, no input)", "task", () => {
  // Springs store a little: load x numerical sink, about 900 N x 3 mm per ski.
  const budget = 6;
  const hard = energyAudit(SNOW.hardpack, TEST_SKI, { load: 902, edge: 20, steer: 5, lock: { roll: true } }, [1, 0, 0], 10);
  const free = energyAudit(SNOW.ice, TEST_SKI, { load: 902, edge: 8, comHeight: 0.2 }, [1, 0, 0.2], 12);
  const deep = energyAudit(POWDER_1M, POWDER_SKI, { load: 902, pitch: 4, lock: { roll: true } }, [1, 0, 0], 10);
  const row = (name, r) => below(`${name}: largest rise of KE + PE above its running minimum`, r.worst, budget, "J", `${r.e0.toFixed(0)} J -> ${r.e1.toFixed(0)} J`);
  return [
    row("hardpack, edged and steered", hard), truthy("hardpack: ends lower", hard.e1 < hard.e0, hard.e1.toFixed(0), `< ${hard.e0.toFixed(0)}`),
    row("ice, free 6-DOF sled", free), truthy("ice: ends lower", free.e1 < free.e0, free.e1.toFixed(0), `< ${free.e0.toFixed(0)}`),
    row("powder", deep), truthy("powder: ends lower", deep.e1 < deep.e0, deep.e1.toFixed(0), `< ${deep.e0.toFixed(0)}`),
  ];
});

add("inv-cap", "Stable at the stiffness cap: a loose 2.8 kg ski dropped on ice", "2.2 / 6.4", () => {
  const drop = (dt, roll) => {
    const terrain = flat({ snow: SNOW.ice });
    // RESEARCH 4.3: ski + binding 2.8 kg, roll inertia clamped to 0.01 kg m^2
    const sled = createSled({ mass: 2.8, inertia: [0.01, 0.71, 0.71], mounts: [{ offset: [0, 0, 0] }] });
    const snow = createSnow({ terrain, skis: [defaultSki()] });
    sled.state.p = [0, 0.1, 0]; sled.state.q = quatAxis([1, 0, 0], roll * DEG); sled.state.v = [3, 0, 0.5];
    const e0 = sled.energy();
    let peak = e0, finite = true;
    run(snow, sled, { dt, time: 6, onStep(out, s) { const e = s.energy(); if (!Number.isFinite(e)) { finite = false; return false; } peak = Math.max(peak, e); } });
    return { finite, gain: peak - e0, speed: Math.abs(sled.state.v[1]), spin: Math.hypot(...sled.state.w), height: sled.state.p[1] };
  };
  const rows = [];
  for (const [dt, label] of [[1 / 480, "1/480 s"], [1 / 240, "1/240 s (cap quartered)"]]) for (const roll of [0, 35]) {
    const r = drop(dt, roll);
    rows.push(truthy(`${label}, dropped at ${roll} deg roll: finite`, r.finite, r.finite ? "finite" : "NaN", "finite"));
    rows.push(below(`${label}, ${roll} deg: energy gained over the drop energy`, r.gain, 0.05, "J"));
    rows.push(below(`${label}, ${roll} deg: settled after 6 s (still sliding on ice): vertical speed + spin`, r.speed + r.spin, 0.02, "m/s + rad/s"));
    rows.push(between(`${label}, ${roll} deg: resting height of the boot point`, r.height * 1000, -3, 60, "mm"));
  }
  return rows;
});

add("inv-wrench", "The wrench is the sum of the station forces", "8.3", () => {
  const terrain = mixed();
  const snow = createSnow({ terrain, skis: [defaultSki()] });
  const rec = { position: [9, terrain.heightAt(9, 0) + 0.02, 0], orientation: quatMul(quatAxis([0, 1, 0], 0.2), quatAxis([1, 0, 0], 0.5)), linearVelocity: [9, -1, 2], angularVelocity: [0.2, 0.5, -0.3], attached: true, dt: DT };
  const o = snow.step([rec])[0];
  const f = [0, 0, 0], tq = [0, 0, 0];
  let parts = 0;
  for (const st of o.stations) {
    const r = [st.point[0] - rec.position[0], st.point[1] - rec.position[1], st.point[2] - rec.position[2]];
    f[0] += st.force[0]; f[1] += st.force[1]; f[2] += st.force[2];
    tq[0] += r[1] * st.force[2] - r[2] * st.force[1]; tq[1] += r[2] * st.force[0] - r[0] * st.force[2]; tq[2] += r[0] * st.force[1] - r[1] * st.force[0];
    const sum = [0, 1, 2].map((k) => st.firmForce * st.normal[k] + st.lateralForce * st.lateral[k] + st.longitudinalForce * st.tangent[k]);
    if (st.softForce === 0 && st.momentumForce === 0) parts = Math.max(parts, Math.hypot(sum[0] - st.force[0], sum[1] - st.force[1], sum[2] - st.force[2]));
  }
  const df = Math.hypot(f[0] - o.force[0], f[1] - o.force[1], f[2] - o.force[2]);
  const dt = Math.hypot(tq[0] - o.torque[0], tq[1] - o.torque[1], tq[2] - o.torque[2]);
  return [
    below("force mismatch", df, 1e-9, "N"), below("torque mismatch", dt, 1e-9, "N m"),
    below("components rebuild a firm station's force", parts, 1e-9, "N"),
    above("ski loaded in this pose", o.load, 10, "N"),
  ];
});

add("prog-law", "Programmable snow: one function changes the behaviour", "task", () => {
  // a sticky snow: glide friction 0.3 whatever the speed
  const glue = snowType("hardpack", { name: "glue", laws: { glide: () => 0.3 } });
  const { snow, sled } = rig(flat({ snow: glue }), { load: 902, lock: { roll: true, yaw: true } });
  standOn(sled, snow.terrain, 0, 0); launch(sled, 10);
  run(snow, sled, { dt: DT, time: 0.5 });
  const v0 = sled.state.v[0];
  run(snow, sled, { dt: DT, time: 1 });
  // a ski handed in as precomputed stations behaves the same as the built-in discretisation
  const viaArray = defaultSki({ contactLength: 1.5, stations: sidecutStations(TEST_SKI) });
  const a = carveRun({ edge: 30 }).radius;
  const sledB = skiSled({ load: 1800, mass: 46, edge: 30, lock: { roll: true } });
  const snowB = createSnow({ terrain: flat(), skis: [viaArray, viaArray] });
  standOn(sledB, snowB.terrain, 0, 0); launch(sledB, 12);
  const pts = [];
  run(snowB, sledB, { dt: DT, time: 1.5, onStep(out, s, t) { if (t > 0.3) pts.push([s.state.p[0], s.state.p[2]]); } });
  return [
    near("deceleration under a custom glide law (mu 0.3)", v0 - sled.state.v[0], 0.3 * G, 0.03, "m/s^2"),
    near("stations passed as an array: same carve radius", fitCircle(pts), a, 0.02, "m"),
  ];
});

/** Run every scenario; returns [{ id, title, basis, rows, pass, ms }]. */
export function runAll(onResult) {
  const results = [];
  for (const s of scenarios) results.push(runScenario(s, onResult));
  return results;
}
export function runScenario(s, onResult) {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  let rows;
  try { rows = s.run(); } catch (err) { rows = [{ name: "threw", measured: String(err && err.message), expected: "no error", unit: "", tolerance: "", pass: false }]; }
  const result = { id: s.id, title: s.title, basis: s.basis, rows, pass: rows.every((r) => r.pass), ms: (typeof performance !== "undefined" ? performance.now() : 0) - t0 };
  if (onResult) onResult(result);
  return result;
}

export function formatValue(v) {
  if (typeof v !== "number") return String(v);
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && a < 0.001) return v.toExponential(2);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3);
}
