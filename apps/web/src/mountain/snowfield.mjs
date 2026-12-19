// The snow the skier has moved, for /tools/ski/.
//
// One field, and everything writes to it: skis, boots, a tumbling body, loose
// gear. Each texel holds how far the snow surface now sits above or below
// where it fell (metres, signed), so marks add up: a ski presses a trench, the
// snow it pushed aside piles beside it, a second track cuts through the first
// one's pile, and a body landing in a trench deepens it. The terrain shader
// lights the result and moves the ground's depth with it, so a ski in a trench
// is seen in the trench. The rider reads the same field back (packed snow is
// firmer; old ruts jolt).
//
// The field covers the whole mountain as sparse tiles, made when first
// written, so tracks last until the page is reloaded. The GPU sees a window of
// tiles around the skier. The window texture wraps: a tile always lands in the
// same slot (its coordinates modulo the window), so moving the window uploads
// only the tiles that came into view.
//
// Channels (RGBA8):
//   R  surface offset: (R - 128) / 127 * RANGE_M metres. 128 is untouched.
//   G  how packed the snow is, 0..1
//   B  how disturbed it is, 0..1 (hides corduroy, marks thrown snow)

import * as THREE from 'three';

export const TILE = 128; // texels across one tile
export const RANGE_M = 0.6; // deepest trench and highest pile, metres
const ZERO = 128;
const MAX_TILES = 2500; // about 160 MB; the oldest tiles outside the window go first

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * @param metre         mountain units per metre
 * @param texelM        metres across one texel
 * @param windowTiles   tiles across the GPU window (even)
 */
export function createSnowfield({ metre, texelM = 0.04, windowTiles = 24 } = {}) {
  const texelU = texelM * metre;
  const W = windowTiles;
  const size = W * TILE;
  const half = (W / 2) * TILE * texelU; // window half-width, mountain units

  const blank = new Uint8Array(TILE * TILE * 4);
  for (let i = 0; i < blank.length; i += 4) blank[i] = ZERO;
  const initial = new Uint8Array(size * size * 4);
  for (let i = 0; i < initial.length; i += 4) initial[i] = ZERO;
  const texture = new THREE.DataTexture(initial, size, size, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;

  /** (window centre x, z, window half-width, units per texel) */
  const frame = new THREE.Vector4(0, 0, half, texelU);
  /** (texels across the window texture, metres per unit) */
  const info = new THREE.Vector2(size, 1 / metre);

  const tiles = new Map(); // key -> { data, tx, tz, y0, y1 }
  const slotOwner = new Float64Array(W * W).fill(-1); // key of the tile uploaded to each slot, or -1 for blank
  let wtx = 0, wtz = 0; // tile under the window centre
  let windowMoved = true;
  const dirty = new Set();
  const prevBodyPts = new Map();

  const keyOf = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768);
  const mod = (a) => ((a % W) + W) % W;
  const slotOf = (tx, tz) => mod(tz) * W + mod(tx);
  const inWindow = (tx, tz) => tx >= wtx - W / 2 && tx < wtx + W / 2 && tz >= wtz - W / 2 && tz < wtz + W / 2;

  let lastTile = null;
  function tileAt(tx, tz, make) {
    if (lastTile && lastTile.tx === tx && lastTile.tz === tz) return lastTile;
    const key = keyOf(tx, tz);
    let t = tiles.get(key);
    if (!t) {
      if (!make) return null;
      t = { key, data: blank.slice(), tx, tz, y0: TILE, y1: -1 };
      tiles.set(key, t);
      if (tiles.size > MAX_TILES) evict();
    }
    lastTile = t;
    return t;
  }
  function evict() {
    for (const t of tiles.values()) {
      if (inWindow(t.tx, t.tz)) continue;
      tiles.delete(t.key);
      dirty.delete(t);
      if (lastTile === t) lastTile = null;
      if (tiles.size <= MAX_TILES - 50) break;
    }
  }
  function touch(t, ly) {
    if (ly < t.y0) t.y0 = ly;
    if (ly > t.y1) t.y1 = ly;
    dirty.add(t);
  }

  /** Visit every texel within `reach` texels of the segment a->b (texel coords). */
  function sweep(ax, az, bx, bz, reach, fn) {
    const x0 = Math.floor(Math.min(ax, bx) - reach), x1 = Math.ceil(Math.max(ax, bx) + reach);
    const z0 = Math.floor(Math.min(az, bz) - reach), z1 = Math.ceil(Math.max(az, bz) + reach);
    if ((x1 - x0) * (z1 - z0) > 400000) return; // a teleport, not a stroke
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    for (let gz = z0; gz <= z1; gz++) {
      const pz = gz + 0.5 - az;
      for (let gx = x0; gx <= x1; gx++) {
        const px = gx + 0.5 - ax;
        const along = l2 > 1e-9 ? (px * dx + pz * dz) / l2 : 0;
        const t = clamp(along, 0, 1);
        const d = Math.hypot(px - dx * t, pz - dz * t);
        if (d < reach) fn(gx, gz, d, along);
      }
    }
  }

  /**
   * Press the snow down under a footprint swept from (x0, z0) to (x1, z1), mountain units.
   * The floor ends up `depthM` below the fallen surface: pressing the same place twice
   * changes nothing, a pile in the way is flattened.
   */
  function press(x0, z0, x1, z1, { halfU, depthM, compaction = 0.6, rough = 1 }) {
    const rad = Math.max(0.8, halfU / texelU);
    const wall = Math.min(1.6, 0.5 + rad * 0.35); // texels of sloping side
    const floor = ZERO - (clamp(depthM, 0, RANGE_M) / RANGE_M) * 127;
    const gByte = compaction * 255, bByte = rough * 255;
    sweep(x0 / texelU, z0 / texelU, x1 / texelU, z1 / texelU, rad + wall, (gx, gz, d) => {
      let w = clamp((rad + wall - d) / (2 * wall), 0, 1);
      w = w * w * (3 - 2 * w);
      const t = tileAt(gx >> 7, gz >> 7, true);
      const ly = gz & 127, i = (ly * TILE + (gx & 127)) * 4, data = t.data;
      const cur = data[i];
      const target = floor * w + (cur > ZERO ? cur : ZERO) * (1 - w);
      let changed = false;
      if (target < cur - 0.5) { data[i] = Math.round(target); changed = true; }
      const g = gByte * w, b = bByte * w;
      if (g > data[i + 1] + 0.5) { data[i + 1] = g; changed = true; }
      if (b > data[i + 2] + 0.5) { data[i + 2] = b; changed = true; }
      if (changed) touch(t, ly);
    });
  }

  /**
   * Pile snow along the path from (x0, z0) to (x1, z1): one pass adds `heightM` at the middle
   * of the pile, a second pass adds it again. Standing still adds nothing.
   */
  function pile(x0, z0, x1, z1, { halfU, heightM, capM = RANGE_M }) {
    const rad = Math.max(1.3, halfU / texelU);
    const add = (heightM / RANGE_M) * 127;
    const cap = ZERO + (clamp(capM, 0, RANGE_M) / RANGE_M) * 127; // a pile slumps past this height
    if (add < 0.5 || Math.hypot(x1 - x0, z1 - z0) < 1e-7) return;
    sweep(x0 / texelU, z0 / texelU, x1 / texelU, z1 / texelU, rad, (gx, gz, d, along) => {
      if (along < 0 || along >= 1) return; // each stretch of path is paid out once
      const q = 1 - (d / rad) * (d / rad);
      const t = tileAt(gx >> 7, gz >> 7, true);
      const ly = gz & 127, i = (ly * TILE + (gx & 127)) * 4, data = t.data;
      const next = Math.min(cap, Math.round(data[i] + add * q * q));
      if (next > data[i]) {
        data[i] = next;
        if (data[i + 2] < 150 * q) data[i + 2] = 150 * q;
        touch(t, ly);
      }
    });
  }

  /**
   * A trench with the snow from it thrown to one side (or both).
   * radiusU: half-width of the footprint. bermDir: unit direction the snow goes, in xz.
   */
  function stampSegment(x0, z0, x1, z1, {
    radiusU = 0.018, trenchM = 0.14, bermM = 0.06, bermCapM = RANGE_M, bermDirX = 0, bermDirZ = 0, bermSymmetric = false, compaction = 0.65, disturb = 0.9,
  } = {}) {
    press(x0, z0, x1, z1, { halfU: radiusU, depthM: trenchM, compaction, rough: disturb });
    if (bermM < 0.005 || Math.hypot(bermDirX, bermDirZ) < 0.1) return;
    const halfU = Math.max(radiusU * 1.1, 1.6 * texelU);
    const off = radiusU + halfU * 0.9;
    pile(x0 + bermDirX * off, z0 + bermDirZ * off, x1 + bermDirX * off, z1 + bermDirZ * off, { halfU, heightM: bermM, capM: bermCapM });
    if (bermSymmetric) pile(x0 - bermDirX * off, z0 - bermDirZ * off, x1 - bermDirX * off, z1 - bermDirZ * off, { halfU, heightM: bermM * 0.7, capM: bermCapM });
  }

  /** The dent a body part or a loose object leaves: as wide as the thing, as deep as it sits. */
  function stampBody(key, mx, mz, radiusM, depthM, active = true) {
    if (!active || depthM <= 0.01) {
      prevBodyPts.delete(key);
      return;
    }
    const prev = prevBodyPts.get(key) || [mx, mz];
    const dx = mx - prev[0], dz = mz - prev[1], d = Math.hypot(dx, dz);
    stampSegment(prev[0], prev[1], mx, mz, {
      radiusU: Math.max(texelU, radiusM * metre),
      trenchM: clamp(depthM, 0.02, RANGE_M),
      bermM: clamp(depthM * 0.45, 0.01, 0.3),
      bermCapM: clamp(depthM * 0.6, 0.03, 0.3),
      bermDirX: d > 1e-5 ? -dz / d : 1,
      bermDirZ: d > 1e-5 ? dx / d : 0,
      bermSymmetric: true,
      compaction: clamp(0.5 + depthM, 0.5, 1),
      disturb: 1,
    });
    prevBodyPts.set(key, [mx, mz]);
  }

  /** What the snow at (mx, mz) is like now: heightM (signed), trenchM, bermM, compaction, disturbed. */
  function sample(mx, mz) {
    const gx = Math.floor(mx / texelU), gz = Math.floor(mz / texelU);
    const t = tileAt(gx >> 7, gz >> 7, false);
    if (!t) return { heightM: 0, trenchM: 0, bermM: 0, compaction: 0, disturbed: 0 };
    const i = ((gz & 127) * TILE + (gx & 127)) * 4;
    const h = ((t.data[i] - ZERO) / 127) * RANGE_M;
    return { heightM: h, trenchM: Math.max(0, -h), bermM: Math.max(0, h), compaction: t.data[i + 1] / 255, disturbed: t.data[i + 2] / 255 };
  }

  /** Keep the GPU window around (mx, mz). Returns true when it moved. */
  function recenter(mx, mz, force = false) {
    const tx = Math.floor(mx / (texelU * TILE)), tz = Math.floor(mz / (texelU * TILE));
    if (!force && Math.abs(tx - wtx) < 3 && Math.abs(tz - wtz) < 3) return false;
    wtx = tx;
    wtz = tz;
    frame.set((wtx + 0.5) * TILE * texelU, (wtz + 0.5) * TILE * texelU, half - 0.5 * TILE * texelU, texelU);
    windowMoved = true;
    return true;
  }

  function clear() {
    tiles.clear();
    dirty.clear();
    lastTile = null;
    prevBodyPts.clear();
    windowMoved = true;
  }

  function resetStrokes() {
    prevBodyPts.clear();
  }

  function upload(gl, slot, data, y0, rows) {
    const sx = (slot % W) * TILE, sy = Math.floor(slot / W) * TILE;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, sx, sy + y0, TILE, rows, gl.RGBA, gl.UNSIGNED_BYTE, data.subarray(y0 * TILE * 4, (y0 + rows) * TILE * 4));
  }

  /** Send what changed to the GPU: the rows written since last time, and any tile new to the window. */
  function flush(renderer) {
    if (!windowMoved && !dirty.size) return;
    const glTex = renderer?.properties?.get?.(texture)?.__webglTexture;
    const gl = renderer?.getContext?.();
    if (!gl || !glTex) return; // not drawn yet; everything stays queued
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (windowMoved) {
      for (let tz = wtz - W / 2; tz < wtz + W / 2; tz++) {
        for (let tx = wtx - W / 2; tx < wtx + W / 2; tx++) {
          const slot = slotOf(tx, tz);
          const t = tiles.get(keyOf(tx, tz));
          const want = t ? t.key : -1;
          if (slotOwner[slot] === want) continue;
          upload(gl, slot, t ? t.data : blank, 0, TILE);
          slotOwner[slot] = want;
          if (t) { t.y0 = TILE; t.y1 = -1; dirty.delete(t); }
        }
      }
      windowMoved = false;
    }
    for (const t of dirty) {
      if (inWindow(t.tx, t.tz)) {
        const slot = slotOf(t.tx, t.tz);
        if (slotOwner[slot] !== t.key) {
          upload(gl, slot, t.data, 0, TILE);
          slotOwner[slot] = t.key;
        } else if (t.y1 >= t.y0) upload(gl, slot, t.data, t.y0, t.y1 - t.y0 + 1);
      }
      t.y0 = TILE;
      t.y1 = -1;
    }
    dirty.clear();
  }

  function dispose() {
    texture.dispose();
    tiles.clear();
  }

  return {
    texture, frame, info, size, texelU, texelM,
    press, pile, stampSegment, stampBody, sample, recenter, clear, resetStrokes, flush, dispose,
    tileCount: () => tiles.size,
  };
}
