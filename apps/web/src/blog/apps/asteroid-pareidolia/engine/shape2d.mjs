// 2D side of the match: a drawing as a solid mask, and its canonical frame.
//
// Canonical frame: the square [-1, 1]^2, y up, the shape's centroid at the origin and its RMS radius equal
// to R0. Centroid and RMS radius take out position and size in closed form. Masks are Uint8Array, row 0 on
// top, 1 = inside.

export const R0 = 0.42;
export const HI = 256;

// Centroid (pixel centres at +0.5) and RMS radius, in pixels.
export function moments(mask, w, h) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        n++;
        sx += x;
        sy += y;
      }
    }
  }
  if (!n) return null;
  const cx = sx / n + 0.5;
  const cy = sy / n + 0.5;
  let rr = 0;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        rr += dx * dx + dy * dy;
        xx += dx * dx;
        yy += dy * dy;
        xy += dx * dy;
      }
    }
  }
  return { area: n, cx, cy, rms: Math.sqrt(rr / n), xx: xx / n, yy: yy / n, xy: xy / n };
}

// A drawing -> its canonical mask (HI x HI) and the map back to its own pixels:
// canonical point u is source pixel (cx + k * u.x, cy - k * u.y).
export function canonicalise(mask, w, h) {
  const m = moments(mask, w, h);
  if (!m || m.area < 12) return null;
  const k = m.rms / R0;
  const canon = new Uint8Array(HI * HI);
  const step = 2 / HI;
  const sub = k * step > 1.5 ? 3 : 2; // more samples per cell when the drawing is being shrunk
  for (let j = 0; j < HI; j++) {
    for (let i = 0; i < HI; i++) {
      let hits = 0;
      for (let b = 0; b < sub; b++) {
        for (let a = 0; a < sub; a++) {
          const ux = -1 + (i + (a + 0.5) / sub) * step;
          const uy = 1 - (j + (b + 0.5) / sub) * step;
          const x = Math.floor(m.cx + k * ux);
          const y = Math.floor(m.cy - k * uy);
          if (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x]) hits++;
        }
      }
      canon[j * HI + i] = 2 * hits >= sub * sub ? 1 : 0;
    }
  }
  return { mask: canon, cx: m.cx, cy: m.cy, k, width: w, height: h };
}

// The canonical mask turned and optionally mirrored, at a lower resolution:
// out(u) = Q(Rot(angle) u), or with mirror Q(M Rot(angle) u) where M flips x. Each cell is a majority vote.
export function resample(canon, res, angle = 0, mirror = false, sub = 4) {
  const out = new Uint8Array(res * res);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const step = 2 / res;
  const need = (sub * sub) / 2;
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      let hits = 0;
      for (let b = 0; b < sub; b++) {
        const uy = 1 - (j + (b + 0.5) / sub) * step;
        for (let a = 0; a < sub; a++) {
          const ux = -1 + (i + (a + 0.5) / sub) * step;
          let rx = c * ux - s * uy;
          const ry = s * ux + c * uy;
          if (mirror) rx = -rx;
          const x = Math.floor(((rx + 1) / 2) * HI);
          const y = Math.floor(((1 - ry) / 2) * HI);
          if (x >= 0 && y >= 0 && x < HI && y < HI && canon[y * HI + x]) hits++;
        }
      }
      out[j * res + i] = hits >= need ? 1 : 0;
    }
  }
  return out;
}

// Row-major bits, least significant first: bit i of word w is cell 32 * w + i.
export function packBits(mask, out, offset = 0) {
  const words = Math.ceil(mask.length / 32);
  const target = out || new Uint32Array(words);
  for (let w = 0; w < words; w++) {
    let word = 0;
    const base = 32 * w;
    for (let i = 0; i < 32 && base + i < mask.length; i++) if (mask[base + i]) word |= 1 << i;
    target[offset + w] = word >>> 0;
  }
  return target;
}

// Every turn of the drawing and of its mirror image, as bit masks: [mirror][roll][word].
export function queryBits(canon, res, rolls) {
  const words = Math.ceil((res * res) / 32);
  const out = new Uint32Array(2 * rolls * words);
  for (let mirror = 0; mirror < 2; mirror++) {
    for (let r = 0; r < rolls; r++) {
      packBits(resample(canon, res, (2 * Math.PI * r) / rolls, mirror === 1), out, (mirror * rolls + r) * words);
    }
  }
  return out;
}

export function iou(a, b) {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    inter += a[i] & b[i];
    union += a[i] | b[i];
  }
  return union ? inter / union : 0;
}

function ellipseIou(mask, size, cx, cy, a, b, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let inter = 0;
  let union = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const u = (c * dx + s * dy) / a;
      const v = (-s * dx + c * dy) / b;
      const inside = u * u + v * v <= 1 ? 1 : 0;
      const m = mask[y * size + x];
      inter += inside & m;
      union += inside | m;
    }
  }
  return union ? inter / union : 0;
}

// IoU of a shape with its best-fit ellipse: how well a featureless blob does. Starts from the ellipse with
// the same second moments and improves it by a short pattern search.
export function ellipseBaseline(canon) {
  const size = 64;
  const small = resample(canon, size, 0, false, 2);
  const m = moments(small, size, size);
  if (!m) return 0;
  const tr = m.xx + m.yy;
  const det = m.xx * m.yy - m.xy * m.xy;
  const gap = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const p = [m.cx, m.cy, 2 * Math.sqrt(tr / 2 + gap), 2 * Math.sqrt(Math.max(1e-6, tr / 2 - gap)), 0.5 * Math.atan2(2 * m.xy, m.xx - m.yy)];
  let best = ellipseIou(small, size, ...p);
  const steps = [1.5, 1.5, 1.5, 1.5, 0.15];
  for (let round = 0; round < 40; round++) {
    let improved = false;
    for (let k = 0; k < 5; k++) {
      for (const dir of [1, -1]) {
        const q = p.slice();
        q[k] += dir * steps[k];
        if (q[2] < 1 || q[3] < 1) continue;
        const score = ellipseIou(small, size, ...q);
        if (score > best) {
          best = score;
          p[k] = q[k];
          improved = true;
        }
      }
    }
    if (!improved) {
      for (let k = 0; k < 5; k++) steps[k] /= 2;
      if (steps[0] < 0.1) break;
    }
  }
  return best;
}

// Run lengths (row-major, starting with a run of zeros) -> mask. Used by tests and the example shapes.
export function fromRuns(runs, size) {
  const mask = new Uint8Array(size * size);
  let at = 0;
  let value = 0;
  for (const run of runs) {
    if (value) mask.fill(1, at, at + run);
    at += run;
    value ^= 1;
  }
  return mask;
}
