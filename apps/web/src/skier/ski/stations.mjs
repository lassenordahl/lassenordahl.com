// The ski as the snow model sees it: stations along the length, and the
// per-ski record of ../physics/RESEARCH.md section 8.1 (`skis[i]`).
import { DEG, integrate, skiOf } from "./ski.mjs";

// n stations at the middles of n equal cells, tail to tip. span:
//   "full"    tail end to tip end (default; stations past the contact points
//             carry their rocker/rise, so they are off the snow until the
//             ski bends or sinks)
//   "edge"    between the widest points (the sidecut)
//   "contact" between the unloaded contact points (RESEARCH 2.1)
// Field names and meanings follow what ../physics/snow/ski.mjs
// normaliseSki() reads (x, length, width, edgeOffset, camberOffset,
// rockerLift, stiffness, lever, torsion); the rest are extra.
export function stations(spec, n = 13, { span = "full" } = {}) {
  const ski = skiOf(spec);
  const [a, b] = span === "contact" ? [ski.contactPoints.tail, ski.contactPoints.tip]
    : span === "edge" ? [ski.widest.tail, ski.widest.tip]
    : [ski.ends.tail, ski.ends.tip];
  const ds = (b - a) / n;
  const halfWaist = ski.spec.width.waist / 2;
  const boot = ski.profile(0);
  const tau = torsionFactor(ski);
  const twistMax = Math.max(ski.torsionCompliance(ski.ends.tail), ski.torsionCompliance(ski.ends.tip));
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = a + (i + 0.5) * ds;
    const hw = ski.halfWidth(x);
    const p = ski.profile(x);
    const lever = ski.lever(x);
    const c = ski.compliance(x), ct = ski.torsionCompliance(x);
    const k = c > 0 ? 1 / c : Infinity;
    out.push({
      i,
      x, // m from the boot centre, forward +
      s: ski.toS(x), // m from the tail end
      length: ds, // m of ski this station stands for
      ds, // same
      width: 2 * hw, // m, edge to edge (RESEARCH w_i)
      halfWidth: hw, // m, centreline to each edge
      edgeOffset: hw, // m, lateral offset of each edge from the centreline (= halfWidth)
      sidecutOffset: hw - halfWaist, // m, how far the edge stands out past the waist's edge line
      // Unloaded base height relative to the base under the boot, + up
      // (the snow module's z0 = camberOffset + rockerLift):
      camberOffset: p.camberOffset - boot.camberOffset, // from the camber arch: -camber at the contact points
      rockerLift: p.rockerLift + p.rise, // from the end lifts (rocker and shovel/tail rise), >= 0
      shovelRise: p.rise, // the steep shovel/tail part of rockerLift
      baseHeight: p.baseHeight, // m above a flat floor the ski rests on, unloaded (RESEARCH c_i plus lifts)
      slope: ski.slope(x), // d baseHeight / dx: unloaded pitch of the base here
      thickness: ski.thickness(x), // m
      EI: ski.EI(x), // N m^2, local bending stiffness (not the cantilever's effective EI: see EIeff)
      GJ: ski.GJ(x), // N m^2, local torsional stiffness
      massPerLength: ski.massPerLength(x), // kg/m
      mass: integrate(ski.massPerLength, x - ds / 2, x + ds / 2, 4), // kg
      inContact: x >= ski.contactPoints.tail && x <= ski.contactPoints.tip,
      clamped: lever === 0, // under the boot and binding
      lever, // m from the end of the binding zone (RESEARCH a_i)
      stiffness: k, // N/m, cantilever spring for a point load here, from EI(x); Infinity when clamped
      k, // same
      EIeff: lever > 0 ? (k * lever ** 3) / 3 : ski.EI(x), // uniform EI giving the same spring, k = 3 EIeff / a^3
      kTorsion: ct > 0 ? 1 / ct : Infinity, // N m/rad, twist spring from the binding zone, from GJ(x)
      // Share of the boot's edge angle held here: 1 - tau * (twist
      // compliance here / at the farther end), from GJ(x) [D].
      torsion: 1 - tau * (twistMax > 0 ? ct / twistMax : 0),
    });
  }
  return out;
}

// The `skis[i]` record for createSnow (RESEARCH 8.1), plus extra fields.
export function snowSki(spec, n = 13, opts = {}) {
  const ski = skiOf(spec);
  const st = stations(ski, n, opts);
  const s = ski.spec;
  return {
    name: s.name,
    // RESEARCH 8.1 fields, with the meanings ../physics/snow/ski.mjs gives them:
    length: ski.length, // m
    contactLength: ski.contactLength, // m, between the unloaded contact points
    sidecutRadius: ski.sidecutRadius, // m, circle through the widest points and the waist
    waistWidth: s.width.waist, // m
    camber: Math.max(0, s.camber), // m, unloaded height of the base under the boot over the contact points
    EI: ski.EImean, // N m^2, mean over the contact length (stations carry their own stiffness)
    torsionFactor: torsionFactor(ski), // tau in theta_i = theta (1 - tau a_i / a_max)
    // m, boot centre behind the middle of the contact length (the snow
    // module's meaning; the spec's own mountOffset is against the chord centre)
    mountOffset: (ski.contactPoints.tail + ski.contactPoints.tip) / 2,
    clampHalfLength: ski.clamp, // m, binding zone each way from the boot centre
    stations: st,
    // Added:
    chordMountOffset: ski.mountOffset, // m, boot centre minus chord centre (negative: behind), as in the spec
    tipWidth: s.width.tip,
    tailWidth: s.width.tail,
    isoRadius: ski.isoRadius, // m, the radius as FIS / ISO 6289 measure it (NaN if not applicable)
    sidecutDepth: ski.sidecutDepth, // m
    sidecutLength: ski.sidecutLength, // m, between the widest points
    effectiveEdge: ski.effectiveEdge, // m, edge length between the contact points
    contactPoints: { ...ski.contactPoints }, // x of the unloaded contact points
    widest: { ...ski.widest }, // x of the widest points
    waistAt: ski.waistAt, // x of the waist
    ends: { ...ski.ends }, // x of the tail and tip ends
    clamp: ski.clamp, // m, half-length of the rigid binding zone about x = 0
    GJ: ski.GJmean, // N m^2, mean over the contact length
    mass: ski.mass, // kg, ski alone
    bindingMass: s.binding.mass, // kg, binding (+ plate)
    centreOfMass: ski.centreOfMass, // x, ski alone
    inertia: ski.inertia, // kg m^2, pitch/yaw about the ski's centre of mass (slender rod)
    standHeight: s.binding.standHeight, // m, base to boot sole
    tipRise: s.tip.rise, // m, tip end above the floor, unloaded
    tailRise: s.tail.rise, // m
    baseBevel: s.bevel.base * DEG, // rad
    sideBevel: s.bevel.side * DEG, // rad
  };
}

// RESEARCH 2.3 suggests tau = 0.1-0.2 with nothing measured behind it. Scale
// 0.15 by how soft the ski is in torsion against the 179-ski mean GJ of
// 150 N m^2 (Truong & Lussier Desbiens 2018) [D].
export function torsionFactor(spec) {
  const ski = skiOf(spec);
  return Math.min(0.3, Math.max(0.05, 0.15 * (150 / ski.GJmean)));
}
