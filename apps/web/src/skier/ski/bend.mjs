// Quasi-static bend of a ski pressed onto a flat, rigid floor by a load at
// the boot, rolled onto one edge. Each half of the ski is a cantilever from
// the boot centre with the real EI(x), stiffened under the binding (a
// rigid binding zone would leave a kink where the camber arch meets it, and
// pressing the camber out would take unbounded force); the floor pushes back at
// nodes along it (frictionless, unilateral contact, solved as an LCP by
// projected Gauss-Seidel). Enough to see camber pressed out, reverse camber
// when edged and the edge footprint; not a substitute for the snow model.
import { fitCircle, skiOf } from "./ski.mjs";

// Flexibility matrix of one cantilever half: C[i][j] = deflection at node i
// per newton at node j = integral over the shared span of
// (a_i - xi)(a_j - xi) / EI.
function flexibility(ski, sign, levers, stiffen) {
  const n = levers.length;
  const steps = 240;
  const aMax = levers[n - 1];
  const h = aMax / steps;
  const flex = new Float64Array(steps + 1);
  for (let k = 0; k <= steps; k++) flex[k] = 1 / (ski.EI(sign * k * h) * (k * h < ski.clamp ? stiffen : 1));
  const C = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const a = Math.min(levers[i], levers[j]);
      const m = Math.max(2, Math.ceil(a / h));
      const dh = a / m;
      let sum = 0;
      for (let k = 0; k <= m; k++) {
        const xi = k * dh;
        const w = k === 0 || k === m ? 0.5 : 1;
        const f = flex[Math.min(steps, Math.round(xi / h))];
        sum += w * (levers[i] - xi) * (levers[j] - xi) * f;
      }
      C[i][j] = C[j][i] = sum * dh;
    }
  }
  return C;
}

const prepared = new WeakMap();
function prepare(ski, perSide, stiffen) {
  const key = prepared.get(ski);
  if (key && key.perSide === perSide && key.stiffen === stiffen) return key;
  const halves = [1, -1].map((sign) => {
    const span = sign > 0 ? ski.ends.tip : -ski.ends.tail;
    const levers = Array.from({ length: perSide }, (_, i) => (span * (i + 1)) / perSide);
    const xs = levers.map((a) => sign * a);
    return { sign, levers, xs, C: flexibility(ski, sign, levers, stiffen), f: new Float64Array(perSide) };
  });
  const out = { perSide, stiffen, halves };
  prepared.set(ski, out);
  return out;
}

// The floor's normal in the ski frame is (0, cos theta, sin theta), so the
// lower edge is the left one (z = -halfWidth). A node's edge touches the
// floor at offset q when its upward deflection is q / cos theta + t(x), with
// t(x) = halfWidth tan theta - baseHeight - pitch x. The pitch lets the ski
// lie tangent to the floor at the boot: the waist rarely sits exactly under
// the boot, so the edge line has a slope there, and a ski held level at the
// boot could only follow it with unbounded force next to the boot.
const target = (ski, x, tan, pitch) => ski.halfWidth(x) * tan - ski.baseHeight(x) - pitch * x;

function solveHalf(ski, half, q, c, tan, pitch, iters) {
  const { xs, C, f } = half;
  const n = xs.length;
  // Deflection must keep each node's edge on or above the floor at q.
  const lb = xs.map((x) => q / c + target(ski, x, tan, pitch));
  const v = new Float64Array(n);
  for (let it = 0; it < iters; it++) {
    let change = 0;
    for (let i = 0; i < n; i++) {
      let vi = 0;
      for (let j = 0; j < n; j++) vi += C[i][j] * f[j];
      const next = Math.max(0, f[i] + (lb[i] - vi) / C[i][i]);
      change = Math.max(change, Math.abs(next - f[i]));
      f[i] = next;
    }
    if (change < 1e-6) break;
  }
  for (let i = 0; i < n; i++) {
    let vi = 0;
    for (let j = 0; j < n; j++) vi += C[i][j] * f[j];
    v[i] = vi;
  }
  return { v, total: f.reduce((a, b) => a + b, 0) };
}

// bendSki(spec, { load, edgeAngle }) -> {
//   x, v (base deflection up, m, relative to the boot), force (N per node),
//   floor (floor offset in the rolled frame), carried (N taken by the ski
//   away from the boot), bootContact (N the boot carries straight into the
//   floor), pressed (true once the boot's edge reaches the floor),
//   pressLoad (N needed to get there; on a rigid floor, so an upper bound:
//   snow gives way first), footprintRadius (m, circle through the edge
//   contact points in the floor plane; Infinity when flat), pitch (rad, the
//   ski's rigid nose-down rotation relative to the floor plane, not in v)
// }
// bindingStiffening multiplies EI under the binding (|x| < clamp) [D].
export function bendSki(spec, { load = 0, edgeAngle = 0, nodes = 40, iters = 400, bindingStiffening = 3 } = {}) {
  const ski = skiOf(spec);
  const prep = prepare(ski, nodes, bindingStiffening);
  const c = Math.cos(edgeAngle), s = Math.sin(edgeAngle), tan = s / c;
  const d = 1e-4;
  const pitch = (target(ski, d, tan, 0) - target(ski, -d, tan, 0)) / (2 * d);
  // First touch: the node whose edge is lowest. Full press: the edge under
  // the boot reaches the floor.
  const all = [...prep.halves[1].xs, 0, ...prep.halves[0].xs];
  const q0 = -Math.max(...all.map((x) => target(ski, x, tan, pitch))) * c;
  const qMax = -target(ski, 0, tan, pitch) * c;
  for (const h of prep.halves) h.f.fill(0);
  const at = (q) => {
    const r = prep.halves.map((h) => solveHalf(ski, h, q, c, tan, pitch, iters));
    return { r, total: r[0].total + r[1].total };
  };
  let q = qMax, sol = at(qMax);
  const pressLoad = sol.total;
  if (load < pressLoad) {
    let lo = q0, hi = qMax;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      sol = at(mid);
      if (sol.total < load) lo = mid; else hi = mid;
      if (hi - lo < 1e-7) break;
    }
    q = (lo + hi) / 2;
    sol = at(q);
  }
  const [front, back] = sol.r;
  const x = [...prep.halves[1].xs.slice().reverse(), 0, ...prep.halves[0].xs];
  const v = [...Array.from(back.v).reverse(), 0, ...front.v];
  const force = [...Array.from(prep.halves[1].f).reverse(), Math.max(0, load - sol.total), ...prep.halves[0].f];
  // Edge footprint: contacting nodes' lower-edge points, in the floor plane.
  const touch = [];
  for (let i = 0; i < x.length; i++) {
    if (x[i] < ski.widest.tail || x[i] > ski.widest.tip) continue;
    if (force[i] <= 1e-9) continue;
    const yb = ski.baseHeight(x[i]) + v[i] + pitch * x[i], hw = ski.halfWidth(x[i]);
    touch.push([x[i], -yb * s - hw * c]);
  }
  const footprintRadius = edgeAngle > 1e-3 && touch.length >= 3 ? fitCircle(touch).radius : Infinity;
  return {
    x, v, force,
    floor: q,
    carried: Math.min(load, sol.total),
    bootContact: Math.max(0, load - sol.total),
    pressed: load >= pressLoad,
    pressLoad,
    footprintRadius,
    pitch,
  };
}

// First bending frequency (Hz) of the forebody ("tip") or afterbody
// ("tail") as a cantilever clamped at the boot centre, the way
// ISO 6267-style tests ring a ski: Rayleigh's quotient on the static
// self-weight deflection (good to a few per cent for a first mode).
// Measured forebody values: 9.9-13.6 Hz across 144 skis (AT403992B),
// 11.4-12.0 Hz for a 165 cm slalom ski (Schwanitz et al. 2018).
export function cantileverFrequency(spec, side = "tip", { nodes = 60 } = {}) {
  const ski = skiOf(spec);
  const sign = side === "tip" ? 1 : -1;
  const span = sign > 0 ? ski.ends.tip : -ski.ends.tail;
  const levers = Array.from({ length: nodes }, (_, i) => (span * (i + 1)) / nodes);
  const C = flexibility(ski, sign, levers, 1);
  const m = levers.map((a) => ski.massPerLength(sign * a) * (span / nodes));
  const v = levers.map((_, i) => m.reduce((sum, mj, j) => sum + C[i][j] * mj, 0));
  let num = 0, den = 0;
  for (let i = 0; i < nodes; i++) { num += m[i] * v[i]; den += m[i] * v[i] * v[i]; }
  return Math.sqrt(num / den) / (2 * Math.PI);
}
