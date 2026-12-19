// How deep the loose snow is, everywhere on the mountain.
//
// One baked grid, read by both the rider (how far skis sink, how much they are
// slowed) and the terrain shader (deep snow is drawn smoother and brighter),
// so what looks deep is deep. Depth comes from two things: broad drifts
// (smooth noise), and the shape of the ground: hollows fill, ridges and
// steeps are scoured.
import * as THREE from "three";

export const POWDER_MAX = 0.7; // metres of loose snow at the deepest
const SIZE = 192;

const hash = (ix, iz, seed) => {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const fade = (t) => t * t * (3 - 2 * t);
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = fade(x - ix), fz = fade(z - iz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a + (a - b + d - c) * fx) * fz;
}

/**
 * Bake the depth grid over [min, max] in both x and z (mountain units).
 * `surface(mx, mz)` is the ground height. Returns { depthAt(mx, mz) -> metres,
 * texture, frame } where the texture's red channel is depth / POWDER_MAX and
 * frame = (min, min, 1 / span, one texel in uv) maps mountain xz to its uv.
 */
export function bakePowder({ surface, min, max, seed = 178 }) {
  const span = max - min;
  const data = new Uint8Array(SIZE * SIZE);
  const d = span / SIZE; // one cell
  for (let j = 0; j < SIZE; j++) {
    const z = min + (j + 0.5) * d;
    for (let i = 0; i < SIZE; i++) {
      const x = min + (i + 0.5) * d;
      // Broad drifts: two scales of smooth noise.
      const drift = 0.65 * noise(x * 0.55, z * 0.55, seed) + 0.35 * noise(x * 1.7 + 9, z * 1.7 - 4, seed + 1);
      // The ground's shape, over a few cells: hollows collect, ridges shed.
      const e = d * 2.5;
      const h = surface(x, z);
      const hx0 = surface(x - e, z), hx1 = surface(x + e, z), hz0 = surface(x, z - e), hz1 = surface(x, z + e);
      const hollow = (hx0 + hx1 + hz0 + hz1 - 4 * h) / (e * e); // + in a dip
      const steep = Math.hypot(hx1 - hx0, hz1 - hz0) / (2 * e);
      let depth = 0.12 + 0.62 * fade(Math.min(1, Math.max(0, (drift - 0.28) / 0.5)));
      depth += Math.max(-0.2, Math.min(0.25, hollow * 0.045));
      depth *= 1 - 0.55 * fade(Math.min(1, Math.max(0, (steep - 0.75) / 0.6))); // sloughs off the steepest faces
      data[j * SIZE + i] = Math.round(255 * Math.min(1, Math.max(0.06, depth / POWDER_MAX)));
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  function depthAt(mx, mz) {
    const u = Math.min(SIZE - 1.001, Math.max(0, ((mx - min) / span) * SIZE - 0.5));
    const v = Math.min(SIZE - 1.001, Math.max(0, ((mz - min) / span) * SIZE - 0.5));
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * SIZE + i;
    const a = data[k] + (data[k + 1] - data[k]) * fu;
    const b = data[k + SIZE] + (data[k + SIZE + 1] - data[k + SIZE]) * fu;
    return ((a + (b - a) * fv) / 255) * POWDER_MAX;
  }

  return { depthAt, texture, frame: new THREE.Vector4(min, min, 1 / span, 1 / SIZE), data, size: SIZE };
}
