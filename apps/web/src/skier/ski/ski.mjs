// A ski's shape, stiffness and mass along its length, from a small spec.
// Plain JS (no three.js), so the physics, the tests and the pages share it.
// Conventions (README.md): metres, kilograms, newtons, radians unless a name
// says otherwise; x runs along the ski from the boot centre, forward (toward
// the tip) positive; y is up from the base; z is lateral, to the skier's
// right (x, y, z right-handed).
import { PRESETS, DEFAULT_PRESET, MATERIALS } from "./presets.mjs";

export const DEG = Math.PI / 180;
const clampTo = (v, a, b) => Math.min(b, Math.max(a, v));
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Simpson's rule on [a, b] with n (even) intervals.
export function integrate(f, a, b, n = 64) {
  if (b <= a) return 0;
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return (sum * h) / 3;
}

// ------------------------------------------------------------------ spec

// `{ radius }` is shorthand for one circle: tip, waist and tail arcs equal.
function normSidecut(sc) {
  if (!isObject(sc)) return sc;
  if (sc.radius != null) return { tip: sc.radius, waist: sc.radius, tail: sc.radius, waistArc: 0 };
  return sc;
}

// Deep merge for specs: objects merge, arrays and scalars replace.
export function mergeSpec(base, patch) {
  if (!isObject(patch)) return patch === undefined ? base : patch;
  const out = isObject(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (k === "sidecut") out[k] = { ...normSidecut(out[k]), ...normSidecut(v) };
    else out[k] = isObject(v) && isObject(out[k]) ? mergeSpec(out[k], v) : v;
  }
  return out;
}

// A preset name, a full spec, or a partial spec laid over the default preset.
export function normalizeSpec(spec) {
  if (typeof spec === "string") {
    if (!PRESETS[spec]) throw new Error(`Unknown ski preset "${spec}"`);
    spec = PRESETS[spec];
  }
  const s = mergeSpec(PRESETS[DEFAULT_PRESET], spec ?? {});
  s.sidecut = normSidecut(s.sidecut);
  return s;
}

// --------------------------------------------------------------- sidecut

// One side of the sidecut (forebody or afterbody), as distance u from the
// waist. A middle arc of radius rw spans |u| <= m; an outer arc of radius ro
// continues it with the same tangent until the edge is `depth` out from the
// waist line, at u = reach (the widest point).
function sideArc(rw, ro, m, depth) {
  if (depth <= 0) return { reach: 0, depth: () => 0, rw, ro, m: 0 };
  const ym = m > 0 ? rw - Math.sqrt(Math.max(0, rw * rw - m * m)) : 0;
  if (m <= 0 || depth <= ym || m >= rw) {
    const reach = Math.sqrt(Math.max(0, 2 * rw * depth - depth * depth));
    return { reach, rw, ro: rw, m: reach, depth: (u) => rw - Math.sqrt(Math.max(0, rw * rw - u * u)) };
  }
  const sinA = m / rw, cosA = Math.sqrt(1 - sinA * sinA);
  const uc = m - ro * sinA, yc = ym + ro * cosA;
  const reach = uc + Math.sqrt(Math.max(0, ro * ro - (yc - depth) ** 2));
  return {
    reach, rw, ro, m,
    depth: (u) => (u <= m ? rw - Math.sqrt(Math.max(0, rw * rw - u * u)) : yc - Math.sqrt(Math.max(0, ro * ro - (u - uc) ** 2))),
  };
}

// Radius of the circle through three points.
export function circleRadius([x1, y1], [x2, y2], [x3, y3]) {
  const a = Math.hypot(x2 - x1, y2 - y1), b = Math.hypot(x3 - x2, y3 - y2), c = Math.hypot(x3 - x1, y3 - y1);
  const area2 = Math.abs((x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1));
  return area2 > 0 ? (a * b * c) / (2 * area2) : Infinity;
}

// Least-squares circle (Kasa fit) through points [[x, y], ...]: { radius, cx, cy }.
export function fitCircle(points) {
  const n = points.length;
  let mx = 0, my = 0;
  for (const [x, y] of points) { mx += x; my += y; }
  mx /= n; my /= n;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of points) {
    const u = x - mx, v = y - my;
    suu += u * u; svv += v * v; suv += u * v;
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const r1 = (suuu + suvv) / 2, r2 = (svvv + svuu) / 2;
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-18) return { radius: Infinity, cx: NaN, cy: NaN };
  const uc = (r1 * svv - r2 * suv) / det, vc = (r2 * suu - r1 * suv) / det;
  return { radius: Math.sqrt(uc * uc + vc * vc + (suu + svv) / n), cx: uc + mx, cy: vc + my };
}

// ---------------------------------------------------------------- layup

function material(m) {
  if (typeof m === "string") {
    if (!MATERIALS[m]) throw new Error(`Unknown ski material "${m}"`);
    return MATERIALS[m];
  }
  return m;
}

// Cross-section at total thickness h and full width b: bending stiffness EI
// (Euler-Bernoulli, transformed section about its own neutral axis),
// torsional stiffness GJ (Bredt closed shell of the face laminates and
// sidewalls, plus the core's own St Venant term) and mass per length.
function section(layup, h, b) {
  const layers = layup.layers.map((l) => ({ ...l, m: material(l.material) }));
  const faces = layers.filter((l) => !l.core).reduce((t, l) => t + l.t, 0);
  // Thin ends: when the faces alone are thicker than the ski, they shrink
  // together and the core runs out.
  const squeeze = faces > h ? h / faces : 1;
  const core = Math.max(0, h - faces * squeeze);
  const edge = layup.edge, side = layup.sidewall;
  const em = material(edge.material), sm = material(side.material);
  let y = 0, EA = 0, ES = 0, EI0 = 0, rhoA = 0;
  let below = 0, gtBelow = 0, gtAbove = 0, seenCore = false, coreG = 0, coreY0 = 0;
  const add = (E, w, t, y0) => {
    EA += E * w * t;
    ES += E * w * t * (y0 + t / 2);
    EI0 += E * w * (t ** 3 / 12 + t * (y0 + t / 2) ** 2);
  };
  for (const l of layers) {
    const t = l.core ? core : l.t * squeeze;
    // Steel edges take the base's place at its two sides; sidewalls take
    // the core's.
    let w = b;
    if (l.base) w = Math.max(0, b - 2 * edge.width);
    if (l.core) w = Math.max(0, b - 2 * side.width);
    add(l.m.E, w, t, y);
    rhoA += l.m.rho * w * t;
    if (l.core) { seenCore = true; coreG = l.m.G; coreY0 = y; if (side.width > 0) { add(sm.E, 2 * side.width, t, y); rhoA += sm.rho * 2 * side.width * t; } }
    else if (!seenCore) { gtBelow += l.m.G * t; below += t; }
    else gtAbove += l.m.G * t;
    y += t;
  }
  const eh = Math.min(edge.height, h);
  add(em.E, 2 * edge.width, eh, 0);
  rhoA += em.rho * 2 * edge.width * eh;
  const yn = ES / EA;
  const EI = EI0 - EA * yn * yn;
  // Torsion: the face laminates and the sidewalls form a closed box.
  const above = h - below - core;
  const bm = Math.max(1e-6, b - side.width), hm = core + (below + above) / 2;
  const loop = bm / Math.max(gtBelow, 1e-9) + bm / Math.max(gtAbove, 1e-9) + (2 * hm) / Math.max(sm.G * side.width, 1e-9);
  const cell = (4 * (bm * hm) ** 2) / loop;
  const coreTerm = (coreG * b * core ** 3) / 3;
  return { EI, GJ: cell + coreTerm, rhoA, core, neutral: yn, coreY0 };
}

// ------------------------------------------------------------------ ski

const cache = new WeakMap();

// The resolved ski. Accepts a spec, a preset name or a ski (returned as is).
export function skiOf(spec) {
  if (spec && spec.isSki) return spec;
  if (isObject(spec) && cache.has(spec)) return cache.get(spec);
  const ski = createSki(spec);
  if (isObject(spec)) cache.set(spec, ski);
  return ski;
}

export function createSki(input) {
  const spec = normalizeSpec(input);
  const warnings = [];
  const L = spec.length;
  const mount = spec.mountOffset;
  const xTail = -(L / 2 + mount), xTip = L / 2 - mount;

  // Planform. Widest points and waist come from the widths and the arcs.
  const hwTip = spec.width.tip / 2, hwWaist = spec.width.waist / 2, hwTail = spec.width.tail / 2;
  const sc = spec.sidecut;
  const front = sideArc(sc.waist, sc.tip, (sc.waistArc ?? 0) / 2, hwTip - hwWaist);
  const back = sideArc(sc.waist, sc.tail, (sc.waistArc ?? 0) / 2, hwTail - hwWaist);
  const xTailWidest = xTail + clampTo(spec.tailWidest, 0.005, L / 2);
  const xWaist = xTailWidest + back.reach;
  let xTipWidest = xWaist + front.reach;
  const minTip = 0.03;
  let hwTipEdge = hwTip;
  if (xTipWidest > xTip - minTip) {
    warnings.push(`Sidecut (R ${sc.waist} m, widths ${spec.width.tip}/${spec.width.waist}/${spec.width.tail}) is longer than the ski: the shovel is cut short`);
    xTipWidest = xTip - minTip;
    hwTipEdge = hwWaist + front.depth(Math.max(0, xTipWidest - xWaist));
  }
  const tipShape = spec.tipShape, tailShape = spec.tailShape;
  // The very ends keep a small width so the mesh never degenerates.
  const minHalf = 0.0015;
  function halfWidth(x) {
    if (x <= xTail || x >= xTip) return minHalf;
    if (x > xTipWidest) {
      const t = (x - xTipWidest) / (xTip - xTipWidest);
      return Math.max(minHalf, hwTipEdge * Math.pow(1 - Math.pow(t, tipShape), 1 / tipShape));
    }
    if (x < xTailWidest) {
      const t = (xTailWidest - x) / (xTailWidest - xTail);
      return Math.max(minHalf, hwTail * Math.pow(1 - Math.pow(t, tailShape), 1 / tailShape));
    }
    const u = x - xWaist;
    return hwWaist + (u >= 0 ? front.depth(u) : back.depth(-u));
  }

  // Side profile, unloaded and weightless on a flat floor.
  const xTipContact = xTip - clampTo(spec.tip.contact, 0.01, L * 0.6);
  const xTailContact = xTail + clampTo(spec.tail.contact, 0.0, L * 0.6);
  if (xTipContact - xTailContact < 0.2) warnings.push("Contact points less than 0.2 m apart");
  const camber = spec.camber;
  const xPeak = clampTo(spec.camberPeak ?? 0, xTailContact + 0.05, xTipContact - 0.05);
  function arch(x) {
    if (x <= xTailContact || x >= xTipContact) return 0;
    const u = x < xPeak ? (x - xPeak) / (xPeak - xTailContact) : (x - xPeak) / (xTipContact - xPeak);
    return camber * (1 - u * u) ** 2;
  }
  const endLift = (t, e) => ({ rocker: e.rocker * t * t, rise: Math.max(0, e.rise - e.rocker) * t ** 4 });
  function lifts(x) {
    if (x > xTipContact) return endLift(Math.min(1, (x - xTipContact) / (xTip - xTipContact)), spec.tip);
    if (x < xTailContact) return endLift(Math.min(1, (xTailContact - x) / Math.max(1e-6, xTailContact - xTail)), spec.tail);
    return { rocker: 0, rise: 0 };
  }
  const archMin = Math.min(0, camber);
  function profile(x) {
    const c = arch(x) - archMin, l = lifts(x);
    return { camberOffset: c, rockerLift: l.rocker, rise: l.rise, baseHeight: c + l.rocker + l.rise };
  }
  const baseHeight = (x) => profile(x).baseHeight;
  const slope = (x, h = 1e-4) => (baseHeight(x + h) - baseHeight(x - h)) / (2 * h);

  // Thickness: a plateau under the binding, then a taper to each end,
  // (1 - u)^taper of the way from the end thickness to the maximum (u = 0
  // at the plateau's edge, 1 at the end). taper 1 is a straight wedge;
  // about 2 gives the measured shape of EI(x) (README).
  const th = spec.thickness;
  const taper = th.taper ?? 2;
  function thickness(x) {
    const p = th.plateau / 2;
    if (Math.abs(x) <= p) return th.max;
    const end = x > 0 ? th.tip : th.tail;
    const span = x > 0 ? xTip - p : -xTail - p;
    const u = clampTo((Math.abs(x) - p) / span, 0, 1);
    return end + (th.max - end) * Math.pow(1 - u, taper);
  }

  const rawSection = (x) => section(spec.layup, thickness(x), 2 * halfWidth(x));
  // Optional calibration: scale the laminate's EI and GJ so their means over
  // the contact length hit measured values.
  const meanOverContact = (f) => integrate(f, xTailContact, xTipContact, 96) / (xTipContact - xTailContact);
  const rawEImean = meanOverContact((x) => rawSection(x).EI);
  const rawGJmean = meanOverContact((x) => rawSection(x).GJ);
  const kEI = spec.stiffness?.EI && !spec.stiffness?.profile?.EI ? spec.stiffness.EI / rawEImean : 1;
  const kGJ = spec.stiffness?.GJ && !spec.stiffness?.profile?.GJ ? spec.stiffness.GJ / rawGJmean : 1;
  const rawMass = integrate((x) => rawSection(x).rhoA, xTail, xTip, 256);
  const kMass = spec.mass ? spec.mass / rawMass : 1;
  // A measured profile, if given, replaces the laminate inside its span;
  // outside it the laminate's shape continues, scaled to meet it.
  const profile0 = spec.stiffness?.profile;
  const fromProfile = (key, laminate) => {
    if (!profile0?.[key]) return laminate;
    const xs = profile0.x, vs = profile0[key], n = xs.length;
    const s0 = vs[0] / laminate(xs[0]), s1 = vs[n - 1] / laminate(xs[n - 1]);
    return (x) => {
      if (x <= xs[0]) return s0 * laminate(x);
      if (x >= xs[n - 1]) return s1 * laminate(x);
      let i = 0;
      while (xs[i + 1] < x) i++;
      const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return vs[i] + t * (vs[i + 1] - vs[i]);
    };
  };
  const EI = fromProfile("EI", (x) => kEI * rawSection(x).EI);
  const GJ = fromProfile("GJ", (x) => kGJ * rawSection(x).GJ);
  const massPerLength = (x) => kMass * rawSection(x).rhoA;

  // The boot and binding hold the middle of the ski straight.
  const clampHalf = spec.binding.clamp;
  function lever(x) {
    return Math.max(0, Math.abs(x) - clampHalf);
  }
  // Deflection per newton at x for a point load at x, the ski a cantilever
  // from the end of the binding zone: integral of (x - xi)^2 / EI(xi).
  function compliance(x) {
    const a = lever(x);
    if (a <= 0) return 0;
    const sgn = Math.sign(x);
    return integrate((xi) => (a - xi) ** 2 / EI(sgn * (clampHalf + xi)), 0, a, 32);
  }
  function torsionCompliance(x) {
    const a = lever(x);
    if (a <= 0) return 0;
    const sgn = Math.sign(x);
    return integrate((xi) => 1 / GJ(sgn * (clampHalf + xi)), 0, a, 16);
  }

  const contactLength = xTipContact - xTailContact;
  const edgeLengthBetween = (a, b) => integrate((x) => {
    const dw = (halfWidth(x + 1e-4) - halfWidth(x - 1e-4)) / 2e-4;
    return Math.sqrt(1 + dw * dw + slope(x) ** 2);
  }, a, b, 128);
  const mass = integrate(massPerLength, xTail, xTip, 256);
  const xCOM = integrate((x) => x * massPerLength(x), xTail, xTip, 256) / mass;
  const inertia = integrate((x) => (x - xCOM) ** 2 * massPerLength(x), xTail, xTip, 256);
  const EImean = meanOverContact(EI), GJmean = meanOverContact(GJ);

  // Radius as ISO 6289 / FIS measure it: chord lkR = 0.9 l1 + 0.8 l2 and the
  // widths there, l1 and l2 the waist's distances to the tail and tip ends.
  const l1 = xWaist - xTail, l2 = xTip - xWaist;
  const bHR = 2 * halfWidth(xWaist - 0.9 * l1), bVR = 2 * halfWidth(xWaist + 0.8 * l2);
  const lkR = 0.9 * l1 + 0.8 * l2;
  // Only defined when both measuring points lie on the sidecut (race and
  // carving skis); a rockered ski's widest points sit inside them.
  const isoApplies = xWaist - 0.9 * l1 >= xTailWidest - 1e-9 && xWaist + 0.8 * l2 <= xTipWidest + 1e-9;
  const isoRadius = isoApplies ? lkR ** 2 / (2 * (bHR + bVR - 4 * hwWaist)) : NaN;
  const threePointRadius = circleRadius([xTailWidest, hwTail], [xWaist, hwWaist], [xTipWidest, hwTipEdge]);

  const ski = {
    isSki: true,
    spec,
    warnings,
    length: L,
    mountOffset: mount,
    ends: { tail: xTail, tip: xTip },
    widest: { tail: xTailWidest, tip: xTipWidest },
    waistAt: xWaist,
    contactPoints: { tail: xTailContact, tip: xTipContact },
    camberPeak: xPeak,
    clamp: clampHalf,
    sidecut: { ...sc, front: { reach: front.reach, m: front.m }, back: { reach: back.reach, m: back.m } },
    contactLength,
    sidecutLength: xTipWidest - xTailWidest,
    effectiveEdge: edgeLengthBetween(xTailContact, xTipContact),
    sidecutRadius: threePointRadius,
    isoRadius,
    sidecutDepth: (hwTip + hwTail) / 2 - hwWaist,
    mass,
    centreOfMass: xCOM,
    inertia,
    EImean,
    GJmean,
    calibration: { EI: kEI, GJ: kGJ, mass: kMass, laminateEImean: rawEImean, laminateGJmean: rawGJmean, laminateMass: rawMass },
    halfWidth,
    width: (x) => 2 * halfWidth(x),
    profile,
    baseHeight,
    slope,
    thickness,
    EI,
    GJ,
    massPerLength,
    lever,
    compliance,
    torsionCompliance,
    toX: (s) => s + xTail,
    toS: (x) => x - xTail,
    section: (x) => {
      const r = rawSection(x);
      return { ...r, EI: EI(x), GJ: GJ(x), rhoA: kMass * r.rhoA, thickness: thickness(x), width: 2 * halfWidth(x) };
    },
  };
  return ski;
}

// Contact with a flat floor, unloaded: where the base height is (near) zero.
// Two points for a cambered ski, an interval for a flat one, one point for
// full rocker.
export function floorContact(spec, n = 2000, tol = 1e-7) {
  const ski = skiOf(spec);
  const { tail, tip } = ski.ends;
  const touching = [];
  for (let i = 0; i <= n; i++) {
    const x = tail + ((tip - tail) * i) / n;
    if (ski.baseHeight(x) <= tol) touching.push(x);
  }
  return touching;
}
