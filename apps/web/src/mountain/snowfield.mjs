// Persistent writable snowpack deformation field for /tools/mountain/.
//
// Connects the real ski-snow contact physics (snow/index.mjs) to both:
//   1. The mountain terrain shader (real 3D carved trenches, darker recessed
//      compacted troughs, and raised sunlit/shaded outer snow berms), and
//   2. Physics read-back (crossing or riding inside an existing compacted track
//      sees reduced soft depth and firmer snow).
//
// Channels (RGBA8, 1024 x 1024 rolling world-space window):
//   R: trench depth below undisturbed surface (0..MAX_TRENCH_M)
//   G: raised berm height of displaced snow   (0..MAX_BERM_M)
//   B: compaction / subsurface darkness       (0..1)
//   A: disturbance mask (suppresses corduroy) (0..1)

import * as THREE from 'three';

export const SNOWFIELD_SIZE = 1024;
export const SNOWFIELD_SPAN = 16.0; // mountain units across (covers full view at cam distance 11)
export const MAX_TRENCH_M = 0.60;
export const MAX_BERM_M = 0.35;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createSnowfield({ size = SNOWFIELD_SIZE, span = SNOWFIELD_SPAN } = {}) {
  const data = new Uint8Array(size * size * 4);
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;

  const texelU = span / size; // mountain units per texel
  const frame = new THREE.Vector4(0, 0, span, texelU);

  let cx = 0;
  let cz = 0;
  let fullUpload = true;
  let dirtyY0 = size;
  let dirtyY1 = -1;

  // Previous mountain-space footprints for continuous capsule stamping
  const prevSkiPts = [null, null]; // each: array of [mx, mz] per sampled station
  const prevBodyPts = new Map();

  function markDirtyRow(iy) {
    if (iy < dirtyY0) dirtyY0 = iy;
    if (iy > dirtyY1) dirtyY1 = iy;
  }

  function worldToTexel(mx, mz) {
    return [
      ((mx - cx) / span + 0.5) * size,
      ((mz - cz) / span + 0.5) * size,
    ];
  }

  function stampDisc(tx, ty, radTex, rVal, gVal, bVal, aVal, mode = 'trench') {
    const rCeil = Math.ceil(radTex + 0.5);
    const ix0 = Math.max(0, Math.floor(tx - rCeil));
    const ix1 = Math.min(size - 1, Math.ceil(tx + rCeil));
    const iy0 = Math.max(0, Math.floor(ty - rCeil));
    const iy1 = Math.min(size - 1, Math.ceil(ty + rCeil));
    if (ix0 > ix1 || iy0 > iy1) return;

    const invR2 = 1 / Math.max(0.25, radTex * radTex);
    for (let iy = iy0; iy <= iy1; iy++) {
      const dy = iy + 0.5 - ty;
      const dy2 = dy * dy;
      let rowDirty = false;
      for (let ix = ix0; ix <= ix1; ix++) {
        const dx = ix + 0.5 - tx;
        const d2 = (dx * dx + dy2) * invR2;
        if (d2 >= 1) continue;
        // Smooth flat-bottomed profile for trenches, rounded ridge for berms
        const w = mode === 'trench'
          ? (1 - d2 * d2)
          : (1 - d2) * (1 - d2);
        const idx = (iy * size + ix) * 4;
        if (mode === 'trench') {
          const nr = (rVal * w) | 0;
          const nb = (bVal * w) | 0;
          const na = (aVal * w) | 0;
          if (nr > data[idx]) { data[idx] = nr; rowDirty = true; }
          // Cutting a trench removes any pre-existing berm inside the cut
          const ng = (data[idx + 1] * (1 - w * 0.85)) | 0;
          if (ng !== data[idx + 1]) { data[idx + 1] = ng; rowDirty = true; }
          if (nb > data[idx + 2]) { data[idx + 2] = nb; rowDirty = true; }
          if (na > data[idx + 3]) { data[idx + 3] = na; rowDirty = true; }
        } else {
          // Berm accumulates gently along shoulders without overriding an active deep trough
          const existingTrench = data[idx] / 255;
          const scale = Math.max(0, 1 - existingTrench * 1.35);
          const addG = (gVal * w * scale) | 0;
          if (addG > data[idx + 1]) {
            data[idx + 1] = addG > 255 ? 255 : addG;
            rowDirty = true;
          }
          const na = (aVal * w * 0.7) | 0;
          if (na > data[idx + 3]) { data[idx + 3] = na; rowDirty = true; }
        }
      }
      if (rowDirty) markDirtyRow(iy);
    }
  }

  /**
   * Stamp a continuous snow trench + optional displaced snow berm between two
   * mountain-space points (x0, z0) -> (x1, z1).
   */
  function stampSegment(x0, z0, x1, z1, opts = {}) {
    const {
      radiusU = 0.018,
      trenchM = 0.14,
      bermM = 0.06,
      bermDirX = 0,
      bermDirZ = 0,
      bermSymmetric = false,
      compaction = 0.65,
      disturb = 0.9,
    } = opts;

    const [tx0, ty0] = worldToTexel(x0, z0);
    const [tx1, ty1] = worldToTexel(x1, z1);
    const distTex = Math.hypot(tx1 - tx0, ty1 - ty0);
    // Reject teleport jumps across reset/recenter
    if (distTex > size * 0.25) return;

    const radTex = Math.max(1.05, radiusU / texelU);
    const steps = Math.max(1, Math.ceil(distTex / Math.max(0.55, radTex * 0.45)));
    const rByte = clamp(Math.round((trenchM / MAX_TRENCH_M) * 255), 0, 255);
    const gByte = clamp(Math.round((bermM / MAX_BERM_M) * 255), 0, 255);
    const bByte = clamp(Math.round(compaction * 255), 0, 255);
    const aByte = clamp(Math.round(disturb * 255), 0, 255);

    const hasBermDir = Math.hypot(bermDirX, bermDirZ) > 0.1;
    const bermOffsetTex = radTex * 1.35;
    const bermRadTex = radTex * 1.05;

    for (let s = 0; s <= steps; s++) {
      const f = steps === 0 ? 1 : s / steps;
      const tx = tx0 + (tx1 - tx0) * f;
      const ty = ty0 + (ty1 - ty0) * f;
      stampDisc(tx, ty, radTex, rByte, 0, bByte, aByte, 'trench');
      if (gByte > 4 && hasBermDir) {
        stampDisc(
          tx + bermDirX * bermOffsetTex,
          ty + bermDirZ * bermOffsetTex,
          bermRadTex,
          0, gByte, 0, aByte, 'berm',
        );
        if (bermSymmetric) {
          stampDisc(
            tx - bermDirX * bermOffsetTex,
            ty - bermDirZ * bermOffsetTex,
            bermRadTex,
            0, (gByte * 0.7) | 0, 0, aByte, 'berm',
          );
        }
      }
    }
  }

  /**
   * Stamp real per-station ski contact from createSnow() output.
   * Uses a handful of representative stations along the ski (tail, waist, shovel)
   * so carving, skidding, and ploughing deep powder all produce physically
   * proportional trenches and displaced outer berms.
   */
  function stampSki(skiIndex, skiOut, origin, METRE) {
    if (!skiOut || !skiOut.stations || skiOut.contacts === 0 || skiOut.load < 15) {
      prevSkiPts[skiIndex] = null;
      return;
    }

    const stations = skiOut.stations;
    const N = stations.length;
    // Sample 3 stations (tail, underfoot, shovel) for smooth wide footprints when skidding
    const picks = [Math.floor(N * 0.18), Math.floor(N * 0.5), Math.floor(N * 0.82)];
    const prev = prevSkiPts[skiIndex];
    const next = new Array(picks.length);

    const skidMag = clamp(Math.abs(skiOut.lateralSpeed) / 4.5, 0, 1);
    const speedMag = clamp(Math.hypot(skiOut.forwardSpeed, skiOut.lateralSpeed) / 10, 0.25, 1.3);

    for (let k = 0; k < picks.length; k++) {
      const st = stations[picks[k]];
      if (!st || (st.normalForce + st.softForce + st.firmForce) < 5) {
        next[k] = null;
        continue;
      }
      const mx = origin.x + st.point[0] * METRE;
      const mz = origin.z + st.point[2] * METRE;
      next[k] = [mx, mz];

      // Real snow-depth displacement from Bekker sinkage + edge cut + firm pressure
      const softDepth = st.softDepth || 0;
      const edgeDepth = st.edgeDepth || 0;
      const isSoft = softDepth > 0.015;
      const firmCut = clamp(st.normalForce / 140, 0, 1) * 0.14;
      const trenchM = clamp(
        softDepth * 1.15 + edgeDepth * 5.0 + firmCut * (1 + skidMag * 0.6),
        0.04,
        MAX_TRENCH_M,
      );

      // Lateral plough pushes displaced snow outward onto a raised berm
      const latSign = skiOut.lateralSpeed >= 0 ? 1 : -1;
      const lx = (st.lateral?.[0] || 0) * latSign;
      const lz = (st.lateral?.[2] || 0) * latSign;
      const lLen = Math.hypot(lx, lz);
      const bermDirX = lLen > 1e-3 ? lx / lLen : 0;
      const bermDirZ = lLen > 1e-3 ? lz / lLen : 0;

      const bermM = clamp(
        (softDepth * 0.72 + skidMag * 0.16 + firmCut * 0.35) * speedMag,
        0.02,
        MAX_BERM_M,
      );
      const compaction = clamp(
        0.35 + (softDepth / 0.45) * 0.55 + skidMag * 0.25 + clamp(st.normalForce / 180, 0, 0.25),
        0.25,
        1.0,
      );

      // Ski track half-width scales up smoothly in deep powder or wide skids
      const baseHalfW = (0.14 + softDepth * 0.55 + skidMag * 0.16) * METRE;

      const p0 = prev && prev[k] ? prev[k] : [mx, mz];
      stampSegment(p0[0], p0[1], mx, mz, {
        radiusU: baseHalfW,
        trenchM,
        bermM,
        bermDirX,
        bermDirZ,
        bermSymmetric: isSoft && skidMag < 0.35,
        compaction,
        disturb: 1.0,
      });
    }

    prevSkiPts[skiIndex] = next;
  }

  /**
   * Stamp body / boot / ragdoll snow plough trench (continuous per body key).
   */
  function stampBody(key, mx, mz, radiusM, depthM, METRE, active = true) {
    if (!active || depthM <= 0.01) {
      prevBodyPts.delete(key);
      return;
    }
    const prev = prevBodyPts.get(key) || [mx, mz];
    const dx = mx - prev[0];
    const dz = mz - prev[1];
    const d = Math.hypot(dx, dz);
    // Lateral direction perpendicular to motion for symmetric body wake berms
    const bermDirX = d > 1e-4 ? -dz / d : 1;
    const bermDirZ = d > 1e-4 ? dx / d : 0;
    stampSegment(prev[0], prev[1], mx, mz, {
      radiusU: Math.max(0.018, radiusM * METRE),
      trenchM: clamp(depthM * 1.25, 0.06, MAX_TRENCH_M),
      bermM: clamp(depthM * 0.65, 0.04, MAX_BERM_M),
      bermDirX,
      bermDirZ,
      bermSymmetric: true,
      compaction: clamp(0.55 + depthM, 0.5, 1.0),
      disturb: 1.0,
    });
    prevBodyPts.set(key, [mx, mz]);
  }

  /**
   * Physics read-back: sample snowpack deformation at mountain coords (mx, mz).
   */
  function sample(mx, mz) {
    const u = ((mx - cx) / span + 0.5) * size - 0.5;
    const v = ((mz - cz) / span + 0.5) * size - 0.5;
    if (u < 0 || v < 0 || u >= size - 1 || v >= size - 1) {
      return { trenchM: 0, bermM: 0, compaction: 0, disturbed: 0 };
    }
    const ix = u | 0;
    const iy = v | 0;
    const fu = u - ix;
    const fv = v - iy;
    const i00 = (iy * size + ix) * 4;
    const i10 = i00 + 4;
    const i01 = i00 + size * 4;
    const i11 = i01 + 4;
    const bilerp = (ch) => {
      const a = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * fu;
      const b = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * fu;
      return (a + (b - a) * fv) / 255;
    };
    return {
      trenchM: bilerp(0) * MAX_TRENCH_M,
      bermM: bilerp(1) * MAX_BERM_M,
      compaction: bilerp(2),
      disturbed: bilerp(3),
    };
  }

  /**
   * Shift rolling window by an exact integer number of texels when the skier
   * nears the border, preserving all existing tracks without resampling blur.
   */
  function recenter(mx, mz, force = false) {
    const margin = span * 0.24;
    if (!force && Math.abs(mx - cx) < span * 0.5 - margin && Math.abs(mz - cz) < span * 0.5 - margin) {
      return false;
    }
    const shiftX = Math.round((mx - cx) / texelU);
    const shiftY = Math.round((mz - cz) / texelU);
    if (!force && shiftX === 0 && shiftY === 0) return false;

    if (Math.abs(shiftX) >= size || Math.abs(shiftY) >= size) {
      data.fill(0);
    } else {
      const next = new Uint8Array(size * size * 4);
      const srcY0 = Math.max(0, shiftY);
      const srcY1 = Math.min(size, size + shiftY);
      const srcX0 = Math.max(0, shiftX);
      const srcX1 = Math.min(size, size + shiftX);
      const copyCols = (srcX1 - srcX0) * 4;
      if (copyCols > 0) {
        for (let sy = srcY0; sy < srcY1; sy++) {
          const dy = sy - shiftY;
          const srcOff = (sy * size + srcX0) * 4;
          const dstOff = (dy * size + (srcX0 - shiftX)) * 4;
          next.set(data.subarray(srcOff, srcOff + copyCols), dstOff);
        }
      }
      data.set(next);
    }

    cx += shiftX * texelU;
    cz += shiftY * texelU;
    frame.set(cx, cz, span, texelU);
    fullUpload = true;
    dirtyY0 = size;
    dirtyY1 = -1;
    return true;
  }

  function clear(newCx = cx, newCz = cz) {
    data.fill(0);
    cx = newCx;
    cz = newCz;
    frame.set(cx, cz, span, texelU);
    prevSkiPts[0] = null;
    prevSkiPts[1] = null;
    prevBodyPts.clear();
    fullUpload = true;
    dirtyY0 = size;
    dirtyY1 = -1;
  }

  function resetStrokes() {
    prevSkiPts[0] = null;
    prevSkiPts[1] = null;
    prevBodyPts.clear();
  }

  /**
   * Upload only modified rows to WebGL2 (zero-copy subarray, ~0.02 ms/frame).
   */
  function flush(renderer) {
    if (fullUpload) {
      texture.needsUpdate = true;
      fullUpload = false;
      dirtyY0 = size;
      dirtyY1 = -1;
      return;
    }
    if (dirtyY1 < dirtyY0) return;

    const props = renderer?.properties?.get?.(texture);
    const glTex = props?.__webglTexture;
    const gl = renderer?.getContext?.();
    if (gl && glTex) {
      const y0 = dirtyY0;
      const rows = dirtyY1 - dirtyY0 + 1;
      const slice = data.subarray(y0 * size * 4, (dirtyY1 + 1) * size * 4);
      gl.bindTexture(gl.TEXTURE_2D, glTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, size, rows, gl.RGBA, gl.UNSIGNED_BYTE, slice);
      gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      texture.needsUpdate = true;
    }
    dirtyY0 = size;
    dirtyY1 = -1;
  }

  function dispose() {
    texture.dispose();
  }

  return {
    texture,
    frame,
    data,
    size,
    span,
    texelU,
    stampSegment,
    stampSki,
    stampBody,
    sample,
    recenter,
    clear,
    resetStrokes,
    flush,
    dispose,
  };
}
