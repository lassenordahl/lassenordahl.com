// Ski geometry seam. createSnow reads a ski through normaliseSki() only, which
// accepts either RESEARCH.md 8.1's record with a station *count* (then the
// circular-sidecut discretisation of section 2.1 below is used) or the same
// record with `stations` as an *array* of per-station records computed
// elsewhere (see README "Ski and stations").

export const DEFAULT_SKI = {
  length: 1.75,          // m
  contactLength: 1.55,   // m, running length
  sidecutRadius: 15,     // m (Infinity = straight edges)
  waistWidth: 0.085,     // m
  camber: 0.005,         // m, height of the unloaded waist over the contact ends
  EI: 200,               // N m^2, one effective bending stiffness
  torsionFactor: 0.1,    // tau in theta_i = theta (1 - tau a_i / a_max). Sourced range 0.1-0.2
  mountOffset: 0.075,    // m, boot centre behind the middle of the contact length
  clampHalfLength: 0.16, // m, rigid under boot and binding, each way from the boot centre
  stations: 13,
};

export function defaultSki(changes) {
  return { ...DEFAULT_SKI, ...changes };
}

/**
 * Section 2.1 / 2.3 discretisation: N stations along the contact length of a
 * circular sidecut, cantilever flex springs outside the binding clamp.
 * Returns the station records normaliseSki() reads.
 */
export function sidecutStations(ski) {
  const N = Math.max(3, Math.round(ski.stations || DEFAULT_SKI.stations));
  const C = ski.contactLength;
  const ds = C / N;
  const clamp = ski.clampHalfLength ?? DEFAULT_SKI.clampHalfLength;
  const mount = ski.mountOffset || 0;
  const R = ski.sidecutRadius;
  const frontEnd = Math.max(1e-6, C / 2 + mount - clamp); // clamp end to front contact end
  const rearEnd = Math.max(1e-6, C / 2 - mount - clamp);
  const out = [];
  for (let i = 0; i < N; i++) {
    const s = (i + 0.5) * ds - C / 2; // from the waist (middle of the contact length), + forward
    const x = s + mount;              // from the boot centre
    const a = Math.max(0, Math.abs(x) - clamp); // cantilever length from the clamp end
    const aEnd = x >= 0 ? frontEnd : rearEnd;
    const width = ski.waistWidth + (isFinite(R) && R > 0 ? (s * s) / R : 0);
    out.push({
      x,
      length: ds,
      width,
      // Unloaded base height over the clamped section's plane. Camber: the
      // ends hang below the clamp, so an unloaded ski stands on tip and tail.
      camberOffset: -(ski.camber || 0) * (a / aEnd) * (a / aEnd),
      lever: a,
    });
  }
  return out;
}

/**
 * The one place the snow module learns a ski's shape. Station fields read
 * (all optional except x):
 *   x            m, along the ski from the boot centre, + toward the tip
 *   length       m of edge this station stands for (default contactLength / N)
 *   width        m, full width at the station (default waistWidth)
 *   edgeOffset   m, centreline to edge (default width / 2)
 *   camberOffset m, unloaded base height relative to the clamped section, + up
 *   rockerLift   m, added to camberOffset (tip/tail rise)
 *   stiffness    N/m flex spring; Infinity = rigid. Or:
 *   EI           N m^2 at the station (default ski.EI), with
 *   lever        m from the clamp end (default from x and clampHalfLength); k = 3 EI / lever^3
 *   torsion      edge-angle factor 0..1 (default 1 - torsionFactor * lever / max lever)
 * Stations must be ordered tail to tip.
 */
export function normaliseSki(spec) {
  const ski = { ...DEFAULT_SKI, ...spec };
  const given = Array.isArray(ski.stations) ? ski.stations : sidecutStations(ski);
  const N = given.length;
  if (N < 2) throw new Error("a ski needs at least 2 stations");
  const clamp = ski.clampHalfLength;
  const x = new Float64Array(N), ds = new Float64Array(N), w = new Float64Array(N);
  const yEdge = new Float64Array(N), z0 = new Float64Array(N), k = new Float64Array(N);
  const lever = new Float64Array(N), torsion = new Float64Array(N);
  let aMax = 0;
  for (let i = 0; i < N; i++) {
    const g = given[i];
    x[i] = g.x;
    if (i && !(x[i] > x[i - 1])) throw new Error("stations must run tail to tip");
    ds[i] = g.length ?? ski.contactLength / N;
    w[i] = g.width ?? ski.waistWidth;
    yEdge[i] = g.edgeOffset ?? w[i] / 2;
    z0[i] = (g.camberOffset || 0) + (g.rockerLift || 0);
    lever[i] = g.lever ?? Math.max(0, Math.abs(g.x) - clamp);
    aMax = Math.max(aMax, lever[i]);
  }
  for (let i = 0; i < N; i++) {
    const g = given[i];
    const a = lever[i];
    if (g.stiffness != null) k[i] = g.stiffness;
    else if (ski.stiffnessAt) k[i] = ski.stiffnessAt(a, g, ski);
    else k[i] = a > 1e-3 ? (3 * (g.EI ?? ski.EI)) / (a * a * a) : Infinity;
    torsion[i] = g.torsion ?? 1 - (ski.torsionFactor || 0) * (aMax > 0 ? a / aMax : 0);
  }
  // Soft snow bears on the whole ski, not only the running length.
  const softScale = Array.isArray(spec.stations) ? 1 : Math.max(1, ski.length / ski.contactLength);
  return { spec: ski, N, x, ds, w, yEdge, z0, k, lever, torsion, softScale };
}
