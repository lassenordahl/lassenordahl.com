// The matcher without a GPU: the same two jobs as gpu.mjs, in plain JS. Used where WebGPU is missing, and by
// the tests, which pin the camera convention against the offline renderer.

import { bodyToCamera, POSE } from "./math.mjs";
import { resample } from "./shape2d.mjs";

// Fill one body's silhouette for one pose into `mask` (res x res, row 0 on top). A pixel is on when its
// centre is inside a triangle. `scratch` holds the projected vertices.
export function rasterise(catalogue, body, poses, at, res, mask, scratch) {
  const m = bodyToCamera([poses[at], poses[at + 1], poses[at + 2], poses[at + 3]]);
  const s = poses[at + 4];
  const tx = poses[at + 5];
  const ty = poses[at + 6];
  const half = res / 2;
  const { positions } = catalogue;
  const v0 = body.firstVertex;
  for (let i = 0; i < body.vertexCount; i++) {
    const k = 3 * (v0 + i);
    const x = positions[k];
    const y = positions[k + 1];
    const z = positions[k + 2];
    scratch[2 * i] = (s * (m[0] * x + m[1] * y + m[2] * z) + tx + 1) * half;
    scratch[2 * i + 1] = (1 - (s * (m[3] * x + m[4] * y + m[5] * z) + ty)) * half;
  }
  fillTriangles(catalogue, body, res, mask, scratch);
}

// Any projection: `map(x, y, z, out)` writes the pixel position (in a res x res image) of a body point.
export function silhouetteWith(catalogue, body, res, map) {
  const scratch = new Float32Array(2 * body.vertexCount);
  const out = [0, 0];
  for (let i = 0; i < body.vertexCount; i++) {
    const k = 3 * (body.firstVertex + i);
    map(catalogue.positions[k], catalogue.positions[k + 1], catalogue.positions[k + 2], out);
    scratch[2 * i] = out[0];
    scratch[2 * i + 1] = out[1];
  }
  const mask = new Uint8Array(res * res);
  fillTriangles(catalogue, body, res, mask, scratch);
  return mask;
}

function fillTriangles(catalogue, body, res, mask, scratch) {
  const { indices } = catalogue;
  const v0 = body.firstVertex;
  mask.fill(0);
  const end = body.firstIndex + body.indexCount;
  for (let f = body.firstIndex; f < end; f += 3) {
    let a = 2 * (indices[f] - v0);
    let b = 2 * (indices[f + 1] - v0);
    let c = 2 * (indices[f + 2] - v0);
    // sort by y
    if (scratch[b + 1] < scratch[a + 1]) [a, b] = [b, a];
    if (scratch[c + 1] < scratch[a + 1]) [a, c] = [c, a];
    if (scratch[c + 1] < scratch[b + 1]) [b, c] = [c, b];
    const ax = scratch[a];
    const ay = scratch[a + 1];
    const bx = scratch[b];
    const by = scratch[b + 1];
    const cx = scratch[c];
    const cy = scratch[c + 1];
    const y0 = Math.max(0, Math.ceil(ay - 0.5));
    const y1 = Math.min(res - 1, Math.ceil(cy - 0.5) - 1);
    if (y1 < y0 || cy - ay < 1e-9) continue;
    const longSlope = (cx - ax) / (cy - ay);
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5;
      const xl = ax + (yc - ay) * longSlope;
      const xs = yc < by ? ax + ((yc - ay) * (bx - ax)) / (by - ay) : bx + ((yc - by) * (cx - bx)) / (cy - by);
      const lo = Math.max(0, Math.ceil(Math.min(xl, xs) - 0.5));
      const hi = Math.min(res - 1, Math.ceil(Math.max(xl, xs) - 0.5) - 1);
      if (hi >= lo) mask.fill(1, y * res + lo, y * res + hi + 1);
    }
  }
}

function popcount(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Coarse pass: every stored view against every turn of the drawing and of its mirror image.
// Returns, per (view, mirror), the best IoU and the roll that gave it.
export function coarseCpu(catalogue, bits, rolls) {
  const { masks, words } = catalogue;
  const total = masks.length / words;
  const score = new Float32Array(2 * total);
  const roll = new Uint16Array(2 * total);
  for (let v = 0; v < total; v++) {
    const base = v * words;
    for (let mirror = 0; mirror < 2; mirror++) {
      let best = -1;
      let bestRoll = 0;
      for (let r = 0; r < rolls; r++) {
        const q = (mirror * rolls + r) * words;
        let inter = 0;
        let union = 0;
        for (let w = 0; w < words; w++) {
          const a = masks[base + w];
          const b = bits[q + w];
          inter += popcount(a & b);
          union += popcount(a | b);
        }
        const value = union ? inter / union : 0;
        if (value > best) {
          best = value;
          bestRoll = r;
        }
      }
      score[2 * v + mirror] = best;
      roll[2 * v + mirror] = bestRoll;
    }
  }
  return { score, roll };
}

// Let the page breathe between chunks of work (the search would otherwise hold the main thread for seconds).
let lastPause = 0;
function pause() {
  if (typeof MessageChannel === "undefined" || typeof window === "undefined" || performance.now() - lastPause < 12) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      lastPause = performance.now();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

export function createCpuBackend(catalogue) {
  let canon = null;
  const queries = new Map();
  const maxVerts = Math.max(...catalogue.bodies.map((b) => b.vertexCount));
  const scratch = new Float32Array(2 * maxVerts);
  const query = (res) => {
    if (!queries.has(res)) queries.set(res, resample(canon, res, 0, false, res >= 128 ? 2 : 4));
    return queries.get(res);
  };
  return {
    kind: "cpu",
    setQuery(next) {
      canon = next;
      queries.clear();
    },
    async coarse(bits, rolls) {
      return coarseCpu(catalogue, bits, rolls);
    },
    // tasks: [{ body, poses: Float32Array(count * 7) }] -> IoU of each pose's silhouette with the drawing.
    async score(tasks, res) {
      await pause();
      const q = query(res);
      const mask = new Uint8Array(res * res);
      const count = tasks.reduce((n, t) => n + t.poses.length / POSE, 0);
      const out = new Float32Array(count);
      let at = 0;
      for (const task of tasks) {
        for (let p = 0; p < task.poses.length; p += POSE) {
          rasterise(catalogue, task.body, task.poses, p, res, mask, scratch);
          let inter = 0;
          let union = 0;
          for (let i = 0; i < mask.length; i++) {
            inter += mask[i] & q[i];
            union += mask[i] | q[i];
          }
          out[at++] = union ? inter / union : 0;
        }
      }
      return out;
    },
    // One silhouette, for tests and for the "ortho view reproduces the engine" check.
    silhouette(body, pose, res) {
      const mask = new Uint8Array(res * res);
      rasterise(catalogue, body, pose, 0, res, mask, scratch);
      return mask;
    },
    dispose() {},
  };
}
