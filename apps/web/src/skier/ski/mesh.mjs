// A closed ski surface (base, top sheet, two sidewalls, end caps) as plain
// arrays, in the ski frame: x forward from the boot centre, y up, z right,
// the unloaded base resting on y = 0. Optionally bent by deflections along
// the ski and twisted about its length. No three.js here; see mesh-three.mjs.
import { DEG, skiOf } from "./ski.mjs";
import { stations as stationList } from "./stations.mjs";

// Turn {x, v} samples (or a function) into a function of x, linear between
// samples and continued with the end slopes past them.
export function sampled(input, key = "v") {
  if (!input) return () => 0;
  if (typeof input === "function") return input;
  const xs = input.x, vs = input[key];
  const n = xs.length;
  if (n === 0) return () => 0;
  if (n === 1) return () => vs[0];
  return (x) => {
    let i = 0;
    if (x <= xs[0]) i = 0;
    else if (x >= xs[n - 1]) i = n - 2;
    else {
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
      i = lo;
    }
    const t = (x - xs[i]) / (xs[i + 1] - xs[i] || 1);
    return vs[i] + t * (vs[i + 1] - vs[i]);
  };
}

function deflectionFn(ski, d) {
  if (Array.isArray(d) || ArrayBuffer.isView(d)) {
    // One value per station of stations(spec, d.length).
    const st = stationList(ski, d.length);
    return sampled({ x: st.map((s) => s.x), v: Array.from(d) });
  }
  return sampled(d, "v");
}

function twistFn(ski, t) {
  if (!t) return () => 0;
  if (typeof t === "function") return t;
  if (t.x) return sampled(t, "phi");
  // { edgeAngle, torsionFactor }: the tip and tail hold a smaller edge
  // angle than the boot (RESEARCH 2.3), twisting back toward flat by
  // edgeAngle * tau * lever / maxLever.
  const amax = Math.max(ski.lever(ski.ends.tail), ski.lever(ski.ends.tip));
  return (x) => (t.edgeAngle || 0) * (t.torsionFactor || 0) * (ski.lever(x) / amax);
}

// x positions of the cross-sections: dense at the rounded ends.
function samplesAlong(ski, { tail = 8, body = 40, tip = 12 } = {}) {
  const { ends, widest } = ski;
  const xs = [];
  for (let i = 0; i < tail; i++) xs.push(ends.tail + (widest.tail - ends.tail) * (1 - Math.cos((i / tail) * Math.PI / 2)));
  for (let i = 0; i < body; i++) xs.push(widest.tail + ((widest.tip - widest.tail) * i) / body);
  for (let i = 0; i <= tip; i++) xs.push(widest.tip + (ends.tip - widest.tip) * Math.sin((i / tip) * Math.PI / 2));
  return xs;
}

// { positions, normals, indices, rings, xs }. Options:
//   deflection  displacement of the base along +y (up) relative to the boot:
//               a function of x, { x: [...], v: [...] }, or one number per
//               station of stations(spec, n) (snow output stations[i].deflection)
//   twist       rotation of the section about +x, radians: a function of x,
//               { x: [...], phi: [...] }, or { edgeAngle, torsionFactor }
//   segments    { tail, body, tip } cross-section counts
//   sidewall    sidewall lean from vertical, degrees (top narrower than base)
export function meshData(spec, opts = {}) {
  const ski = skiOf(spec);
  const defl = deflectionFn(ski, opts.deflection);
  const twist = twistFn(ski, opts.twist);
  const lean = Math.tan((opts.sidewall ?? 10) * DEG);
  const xs = samplesAlong(ski, opts.segments);
  const n = xs.length;
  const y = (x) => ski.baseHeight(x) + defl(x);

  // Four corners per section: base left, top left, top right, base right.
  const rings = [];
  for (let k = 0; k < n; k++) {
    const x = xs[k];
    const h = 1e-4;
    let tx = 2 * h, ty = y(x + h) - y(x - h);
    const tl = Math.hypot(tx, ty);
    tx /= tl; ty /= tl;
    const nx = -ty, ny = tx; // base normal, up
    const phi = twist(x), c = Math.cos(phi), s = Math.sin(phi);
    // Rotate the section's normal N = (nx, ny, 0) and side Z = (0, 0, 1)
    // about the tangent by phi.
    const N = [c * nx, c * ny, s];
    const Z = [-s * nx, -s * ny, c];
    const hw = ski.halfWidth(x), t = ski.thickness(x);
    const top = Math.max(hw * 0.6, hw - t * lean);
    const B = [x, y(x), 0];
    const at = (up, side) => [B[0] + up * N[0] + side * Z[0], B[1] + up * N[1] + side * Z[1], B[2] + up * N[2] + side * Z[2]];
    rings.push([at(0, -hw), at(t, -top), at(t, top), at(0, hw)]);
  }

  const positions = [], indices = [];
  let count = 0;
  const vertex = (p) => { positions.push(p[0], p[1], p[2]); return count++; };
  // Strips between consecutive sections: left side, top, right side, base.
  for (let f = 0; f < 4; f++) {
    const a = f, b = (f + 1) % 4;
    const first = count;
    for (let k = 0; k < n; k++) { vertex(rings[k][a]); vertex(rings[k][b]); }
    for (let k = 0; k < n - 1; k++) {
      const p0 = first + 2 * k, q0 = p0 + 1, p1 = p0 + 2, q1 = p0 + 3;
      indices.push(p0, q0, q1, p0, q1, p1);
    }
  }
  // End caps.
  const tail = rings[0].map(vertex), tip = rings[n - 1].map(vertex);
  indices.push(tail[0], tail[2], tail[1], tail[0], tail[3], tail[2]);
  indices.push(tip[0], tip[1], tip[2], tip[0], tip[2], tip[3]);

  const P = new Float32Array(positions);
  const normals = new Float32Array(P.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [ia, ib, ic] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const ux = P[ib] - P[ia], uy = P[ib + 1] - P[ia + 1], uz = P[ib + 2] - P[ia + 2];
    const vx = P[ic] - P[ia], vy = P[ic + 1] - P[ia + 1], vz = P[ic + 2] - P[ia + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    for (const j of [ia, ib, ic]) { normals[j] += cx; normals[j + 1] += cy; normals[j + 2] += cz; }
  }
  for (let j = 0; j < normals.length; j += 3) {
    const l = Math.hypot(normals[j], normals[j + 1], normals[j + 2]) || 1;
    normals[j] /= l; normals[j + 1] /= l; normals[j + 2] /= l;
  }
  return {
    positions: P,
    normals,
    indices: count > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
    rings: n,
    xs,
  };
}
