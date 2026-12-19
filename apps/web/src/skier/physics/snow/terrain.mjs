// Terrain is three functions:
//   heightAt(x, z)   -> y of the FIRM BASE (under any soft layer)
//   normalAt(x, z)   -> [nx, ny, nz], unit normal of the snow SURFACE the ski meets
//   snowTypeAt(x, z) -> a snow type (types.mjs); its `depth` is the soft layer over the base
// World: y up. The helpers put the fall line along +x (downhill = +x).
// Each helper returns a terrain; the ones that take a terrain wrap it, so
// slices compose: patchy(powderPit(plane({ angle: 15 }), {...}), {...}).

import { SNOW } from "./types.mjs";

const UP = [0, 1, 0];

/** Numerical surface normal for any height function (reuses one array per terrain). */
export function normalFrom(surfaceAt, h = 0.02) {
  const out = [0, 1, 0];
  return (x, z) => {
    const dx = (surfaceAt(x + h, z) - surfaceAt(x - h, z)) / (2 * h);
    const dz = (surfaceAt(x, z + h) - surfaceAt(x, z - h)) / (2 * h);
    const len = Math.hypot(dx, 1, dz);
    out[0] = -dx / len; out[1] = 1 / len; out[2] = -dz / len;
    return out;
  };
}

/** Build a terrain from a base height function and a snow map. */
export function makeTerrain({ heightAt, snowTypeAt, normalAt }) {
  const surface = (x, z) => heightAt(x, z) + (snowTypeAt(x, z).depth || 0);
  return { heightAt, snowTypeAt, normalAt: normalAt || normalFrom(surface) };
}

/** Level ground. */
export function flat({ snow = SNOW.hardpack } = {}) {
  return { heightAt: () => 0, normalAt: () => UP, snowTypeAt: () => snow, angle: 0 };
}

/** An endless plane falling toward +x at `angle` degrees. */
export function plane({ angle = 15, snow = SNOW.hardpack } = {}) {
  const a = (angle * Math.PI) / 180;
  const slope = Math.tan(a), n = [Math.sin(a), Math.cos(a), 0];
  return { heightAt: (x) => -slope * x, normalAt: () => n, snowTypeAt: () => snow, angle };
}

/**
 * A pit of soft snow let into a terrain, flush with its surface: the firm
 * base drops by `depth` inside x0..x1, z0..z1 and the hole is filled with
 * `snow`. The floor ramps down over `ramp` metres so a ski meets a slope, not
 * a wall.
 */
export function powderPit(base, { x0 = 5, x1 = 15, z0 = -2.5, z1 = 2.5, depth = 1, snow = SNOW.powder, ramp = 1 } = {}) {
  const full = { ...snow, depth };
  const inside = (x, z) => {
    const d = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    return d <= 0 ? 0 : ramp > 0 ? Math.min(1, d / ramp) : 1;
  };
  return {
    ...base,
    heightAt: (x, z) => base.heightAt(x, z) - depth * inside(x, z),
    normalAt: base.normalAt, // the filled surface is the surface it had
    snowTypeAt: (x, z) => {
      const f = inside(x, z);
      if (f <= 0) return base.snowTypeAt(x, z);
      return f >= 1 ? full : { ...snow, depth: depth * f };
    },
  };
}

/** A cosine bump across the fall line, x0 to x0 + length: (height / 2) (1 - cos(2 pi (x - x0) / length)). */
export function bump(base, { x0 = 8, length = 4, height = 0.5 } = {}) {
  const lift = (x) => (x <= x0 || x >= x0 + length ? 0 : 0.5 * height * (1 - Math.cos((2 * Math.PI * (x - x0)) / length)));
  const heightAt = (x, z) => base.heightAt(x, z) + lift(x);
  const flatNormal = base.normalAt;
  const numeric = normalFrom((x, z) => heightAt(x, z) + (base.snowTypeAt(x, z).depth || 0));
  return {
    ...base,
    heightAt,
    normalAt: (x, z) => (x <= x0 - 0.05 || x >= x0 + length + 0.05 ? flatNormal(x, z) : numeric(x, z)),
  };
}

// Deterministic value noise in 0..1 (no Math.random).
function hash(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c2 = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c2 - a) * sz + (a - b - c2 + d) * sx * sz;
}

/**
 * Patchy crud over a region (default everywhere): the soft layer's k varies
 * between kMin and kMax in patches about `patch` metres across. The base
 * drops by the layer's depth so the surface stays where it was, ramping in
 * over `ramp` metres at the region's edge. All snow types are made once here
 * (levels x 6 ramp steps) and reused, so nothing is allocated per sample.
 */
export function patchy(base, { snow = SNOW.crud, kMin = 30, kMax = 300, patch = 1.2, seed = 7, levels = 8, ramp = 1, x0 = -Infinity, x1 = Infinity, z0 = -Infinity, z1 = Infinity } = {}) {
  const STEPS = 6;
  const depth = snow.depth || 0;
  const types = Array.from({ length: levels }, (_, i) => Array.from({ length: STEPS }, (_, r) => ({
    ...snow, k: kMin * Math.pow(kMax / kMin, i / (levels - 1)), depth: (depth * (r + 1)) / STEPS,
  })));
  const step = (x, z) => { // 0 outside, 1..STEPS inside
    const d = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    if (!(d > 0)) return 0;
    return ramp > 0 && d < ramp ? Math.max(1, Math.ceil((d / ramp) * STEPS)) : STEPS;
  };
  return {
    ...base,
    heightAt: (x, z) => base.heightAt(x, z) - (depth * step(x, z)) / STEPS,
    normalAt: base.normalAt,
    snowTypeAt: (x, z) => {
      const r = step(x, z);
      if (!r) return base.snowTypeAt(x, z);
      return types[Math.min(levels - 1, Math.floor(noise(x / patch, z / patch, seed) * levels))][r - 1];
    },
  };
}

/** A strip of another snow type, x0..x1, at the same level (ice patch on a groomer). */
export function strip(base, { x0 = 6, x1 = 10, snow = SNOW.ice } = {}) {
  return { ...base, snowTypeAt: (x, z) => (x > x0 && x < x1 ? snow : base.snowTypeAt(x, z)) };
}

/** Mixed slice: a piste with an ice strip, a powder pit and a crud field down the fall line. */
export function mixed({ angle = 12, snow = SNOW.hardpack } = {}) {
  let t = plane({ angle, snow });
  t = strip(t, { x0: 6, x1: 12, snow: SNOW.ice });
  t = powderPit(t, { x0: 18, x1: 30, z0: -6, z1: 6, depth: 0.8 });
  t = patchy(t, { x0: 36, x1: 60, z0: -8, z1: 8 });
  return t;
}
