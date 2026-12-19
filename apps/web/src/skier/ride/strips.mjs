// Test strips: simple terrains that isolate one part of the feel, and the
// measurements taken on them. Headless; used by scripts/ski-ride.test.mjs and
// scripts/ski-feel.mjs (the table printed while tuning).
//
// Every strip runs downhill along +z from the origin.
import { createRider } from "./rider.mjs";
import { feelDefaults } from "./feel.mjs";
import { SKIS, DEFAULT_SKI } from "./skis.mjs";

const DEG = Math.PI / 180;
const GROOMED = { depth: 0.03, firm: 1, ice: 0, rough: 0 };
const POWDER = { depth: 0.45, firm: 0, ice: 0, rough: 0 };

/** A terrain from a height profile y(z) (uniform across x). */
export function profile(y, { snow = GROOMED, solids = [] } = {}) {
  const e = 0.05;
  return {
    height: (x, z) => y(z),
    normal: (x, z) => {
      const d = (y(z + e) - y(z - e)) / (2 * e);
      const l = Math.hypot(d, 1);
      return [0, 1 / l, -d / l];
    },
    snow: typeof snow === "function" ? snow : () => snow,
    collide: (p, r) => {
      for (const o of solids) {
        const dx = p[0] - o.x, dz = p[2] - o.z, d = Math.hypot(dx, dz);
        if (d < o.r + r) return { kind: "tree", nx: dx / (d || 1), nz: dz / (d || 1), depth: o.r + r - d };
      }
      return null;
    },
  };
}

export const plane = (deg, opts) => profile((z) => -Math.tan(deg * DEG) * z, opts);
export const powderPlane = (deg) => plane(deg, { snow: POWDER });

/** `drop` metres of slope at `deg`, then dead flat. */
export function runout(deg = 20, drop = 25) {
  const t = Math.tan(deg * DEG), zEnd = drop / t;
  // Rounded join, 12 m long, so the transition itself costs nothing.
  return profile((z) => {
    if (z < zEnd - 6) return -t * z;
    if (z > zEnd + 6) return -drop;
    const u = (z - (zEnd - 6)) / 12;
    return -t * (zEnd - 6) - t * 12 * (u - u * u / 2);
  });
}

/** Slope at `deg`, then a rise of `up` metres over `width`, then slope again. */
export function roller(deg = 20, drop = 20, up = 3, width = 24) {
  const t = Math.tan(deg * DEG), z0 = drop / t;
  return profile((z) => {
    const base = -t * Math.min(z, z0) - t * Math.max(0, z - z0 - width);
    if (z <= z0 || z >= z0 + width) return base;
    const u = (z - z0) / width;
    return base + up * Math.sin(Math.PI * u) ** 2 + (-t * 0) * u;
  });
}

/** A show kicker on a slope: `length` of ramp curling up to `lipDeg` above the horizon, then a landing at the slope's angle. */
export function kicker(deg = 22, { runIn = 45, length = 6, lipDeg = 12, gap = 0 } = {}) {
  const t = Math.tan(deg * DEG), lip = Math.tan(lipDeg * DEG);
  const z0 = runIn, z1 = runIn + length;
  // Quadratic from the slope's grade to the lip's grade.
  const ramp = (z) => { const u = z - z0; return -t * z0 - t * u + (t + lip) * u * u / (2 * length); };
  const top = ramp(z1);
  return profile((z) => {
    if (z < z0) return -t * z;
    if (z <= z1) return ramp(z);
    // Past the lip the deck drops straight back to the slope.
    return Math.max(top - 20 * (z - z1 - gap), -t * z);
  });
}

const IDLE = { steer: 0, slide: 0, tuck: false, crouch: false, flip: 0 };

/** Run a rider for `seconds`, calling input(t, state) each frame. Returns the rider and a log. */
export function run(terrain, { seconds = 10, input = () => IDLE, feel, ski = DEFAULT_SKI, start = {}, until } = {}) {
  const rider = createRider({ terrain, feel: { ...feelDefaults(), ...feel }, ski: SKIS[ski] });
  rider.reset({ x: 0, z: 0, yaw: 0, speed: 0, ...start });
  const dt = 1 / 60;
  const log = { events: [], maxSpeed: 0, t: 0 };
  for (let t = 0; t < seconds; t += dt) {
    rider.step({ ...IDLE, ...input(t, rider.state) }, dt);
    log.events.push(...rider.takeEvents());
    log.maxSpeed = Math.max(log.maxSpeed, rider.state.speed);
    log.t = t + dt;
    if (rider.state.crashed || (until && until(rider.state, log))) break;
  }
  return { rider, s: rider.state, log };
}

// --- measurements -------------------------------------------------------

/** Speed after `seconds` straight down a slope. */
export const cruise = (deg, { tuck = false, seconds = 40, ...o } = {}) =>
  run(plane(deg), { seconds, input: () => ({ tuck }), ...o }).s.speed;

/** Metres glided across the flat after a 25 m drop, with no skating. */
export function glide(o = {}) {
  const t = Math.tan(20 * DEG), zEnd = 25 / t + 6;
  const { s } = run(runout(20, 25), { seconds: 60, feel: { skateSpeed: 0, ...o.feel }, ski: o.ski, until: (st) => st.p[2] > zEnd && st.speed < 0.3 });
  return s.p[2] - zEnd;
}

/** Airtime and distance off the standard kicker, riding straight in. */
export function jump({ pop = false, ...o } = {}) {
  const { log, s } = run(kicker(22), {
    seconds: 30, ...o,
    input: (t, st) => ({ crouch: pop && st.grounded && st.p[2] > 38 && st.p[2] < 49.8 }),
    until: (st, lg) => lg.events.some((e) => e.type === "land" || e.type === "crash"),
  });
  const takeoff = log.events.find((e) => e.type === "takeoff");
  const land = log.events.find((e) => e.type === "land");
  const crash = log.events.find((e) => e.type === "crash");
  return { airTime: land?.airTime ?? crash?.landing?.airTime ?? 0, takeoffSpeed: takeoff?.speed ?? 0, quality: land?.quality ?? crash?.reason ?? "none", s };
}

/** Radius of a held carve at `speed` on a gentle slope, and the drift angle in it. */
export function carve({ speed = 10, steer = 1, slide = 0, seconds = 1.6, ...o } = {}) {
  const { s, log } = run(plane(8), { seconds, start: { speed }, input: () => ({ steer, slide }), ...o });
  return { radius: Math.abs(s.speed / (s.yawRate || 1e-9)), driftDeg: s.beta / DEG, speed: s.speed, crashed: s.crashed, events: log.events };
}

/** Speed left after a full slide held for `seconds` from `speed`. */
export const check = ({ speed = 12, seconds = 1, ...o } = {}) =>
  run(plane(15), { seconds, start: { speed }, input: () => ({ slide: 1, steer: 1 }), ...o }).s.speed;

/** Does a landing with the skis `yawDeg` off straight and the body `pitchDeg` back stay up? Returns the landing quality. */
export function landing({ yawDeg = 0, pitchDeg = 0, ...o } = {}) {
  let set = false;
  const { log } = run(kicker(22), {
    seconds: 30, ...o,
    // Turn the skier in mid-air by hand, with the pull toward straight switched off.
    input: (t, st) => {
      if (!st.grounded && st.airTime > 0.4 && !set) { set = true; st.yaw += yawDeg * DEG; st.pitch += pitchDeg * DEG; }
      if (set) { st.spinRate = 0; st.pitchRate = 0; st.tricked = true; }
      return {};
    },
    feel: { assistDeg: 0, ...o.feel },
    until: (st, lg) => lg.events.some((e) => e.type === "land" || e.type === "crash"),
  });
  const land = log.events.find((e) => e.type === "land");
  const crash = log.events.find((e) => e.type === "crash");
  return crash?.reason ?? land?.quality ?? "none";
}

/** A spin held for `hold` seconds off the kicker: degrees turned and how it landed. */
export function spin({ hold = 1, flip = 0, ...o } = {}) {
  const { log } = run(kicker(22), {
    seconds: 30, ...o,
    // Pressed once in the air: a trick has to be asked for there (or popped into).
    input: (t, st) => (!st.grounded && st.airTime > 0.05 && st.airTime < hold + 0.05 ? { steer: flip ? 0 : 1, flip, tuck: true } : {}),
    until: (st, lg) => lg.events.some((e) => e.type === "land" || e.type === "crash"),
  });
  const crash = log.events.find((e) => e.type === "crash");
  const land = log.events.find((e) => e.type === "land") ?? crash?.landing;
  return { deg: Math.abs(land?.spinDeg ?? 0), flips: Math.abs(land?.flips ?? 0), quality: crash?.reason ?? land?.quality ?? "none" };
}

/** Height regained up a roller, as a share of the drop before it, coasting. */
export function climb(o = {}) {
  const t = Math.tan(20 * DEG), z0 = 20 / t;
  let top = false;
  const { s } = run(roller(20, 20, o.up ?? 5, o.width ?? 30), { seconds: 90, feel: { ...(o.skate ? {} : { skateSpeed: 0 }), ...o.feel }, ski: o.ski, until: (st) => { if (st.p[2] > z0 + (o.width ?? 30) / 2) top = true; return top || (!o.skate && st.p[2] > z0 && st.speed < 0.3); } });
  return { cleared: top, speed: s.speed };
}

/** The whole table, for printing. */
export function report(o = {}) {
  const r = (n, d = 1) => Number(n.toFixed(d));
  const j = jump(o), jp = jump({ pop: true, ...o });
  const c = carve(o), sl = carve({ slide: 1, seconds: 0.6, ...o });
  return {
    "cruise 12° (m/s)": r(cruise(12, o)),
    "cruise 22° (m/s)": r(cruise(22, o)),
    "tuck 22° (m/s)": r(cruise(22, { tuck: true, ...o })),
    "cruise 32° (m/s)": r(cruise(32, o)),
    "tuck 32° (m/s, or crash)": (() => { const { s } = run(plane(32), { seconds: 40, input: () => ({ tuck: true }), ...o }); return s.crashed ? `crash at ${r(s.t)} s` : r(s.speed); })(),
    "to 8 m/s on 22° (s)": r(run(plane(22), { seconds: 40, until: (s) => s.speed >= 8, ...o }).log.t),
    "flat glide after 25 m drop (m)": r(glide(o)),
    "skate speed on flat (m/s)": r(run(plane(0), { seconds: 12, ...o }).s.speed),
    "skate speed up 12° (m/s)": r(run(plane(-12), { seconds: 12, ...o }).s.speed),
    "5 m roller after 20 m drop, coasting": climb(o).cleared ? "cleared" : "stalled",
    "8 m roller after 20 m drop, skating": climb({ up: 8, width: 50, skate: true, ...o }).cleared ? "cleared" : "stalled",
    "carve radius at 10 m/s (m)": r(c.radius),
    "carve drift at 10 m/s (°)": r(c.driftDeg),
    "slide drift after 0.6 s (°)": r(sl.driftDeg),
    "12 m/s after 1 s slide (m/s)": r(check(o)),
    "kicker airtime (s)": r(j.airTime, 2),
    "kicker airtime with pop (s)": r(jp.airTime, 2),
    "kicker landing": `${j.quality} / ${jp.quality}`,
    "land 15° off": landing({ yawDeg: 15, ...o }),
    "land 40° off": landing({ yawDeg: 40, ...o }),
    "land 70° off": landing({ yawDeg: 70, ...o }),
    "land backwards": landing({ yawDeg: 180, ...o }),
    "land 30° back seat": landing({ pitchDeg: 30, ...o }),
    "land 50° back seat": landing({ pitchDeg: 50, ...o }),
    "land 80° back seat": landing({ pitchDeg: 80, ...o }),
    "spin held 1.0 s": (() => { const x = spin({ hold: 1.0, ...o }); return `${r(x.deg, 0)}° ${x.quality}`; })(),
    "spin held 0.5 s": (() => { const x = spin({ hold: 0.5, ...o }); return `${r(x.deg, 0)}° ${x.quality}`; })(),
    "backflip held 1.0 s": (() => { const x = spin({ hold: 1.0, flip: 1, ...o }); return `${r(x.flips, 2)} ${x.quality}`; })(),
  };
}
