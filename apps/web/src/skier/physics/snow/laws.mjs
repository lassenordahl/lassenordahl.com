// The force laws. Each is a small pure function of a station context `c`
// (fields listed in README.md, "Station context"). The station loop in
// index.mjs owns geometry, the flex-spring solve, damping and stick/slip;
// a law only answers "how hard does this snow push here".
//
// Override any of them for the whole module (createSnow({ laws })) or for one
// snow type (snowType.laws = { edge: myEdge }).

const GPA = 1e9; // N/mm^3 -> N/m^3
const MPA = 1e6; // N/mm^2 -> N/m^2
const THETA_MAX = (80 * Math.PI) / 180; // keep tan() finite for a ski on its side

/**
 * normal(c, e) -> N. Firm snow reaction for an edge pushed e metres below the
 * firm surface. Mössner's F = H * displaced volume with Komissarov's wedge
 * cross-section (RESEARCH 2.2). The loop caps its stiffness; return Infinity
 * for "rigid" (no measured H).
 */
export function normal(c, e) {
  const H = c.snow.H;
  if (!(H > 0)) return Infinity;
  const th = Math.min(Math.abs(c.theta), THETA_MAX);
  const eW = c.w * Math.sin(th); // depth at which the whole base is engaged
  if (!(e > 0)) return 0;
  const area = e < eW ? (e * e) / (2 * Math.tan(th)) : c.w * Math.cos(th) * (e - eW / 2);
  return H * GPA * area * c.ds;
}
/** Inverse of the law above: the physical penetration that carries force F. */
normal.inverse = function (c, F) {
  const H = c.snow.H;
  if (!(H > 0) || !(F > 0)) return 0;
  const th = Math.min(Math.abs(c.theta), THETA_MAX);
  const area = F / (H * GPA * c.ds);
  const eW = c.w * Math.sin(th);
  // wedge while the displaced area is under the full-base wedge, w^2 sin cos / 2
  if (area < (c.w * eW * Math.cos(th)) / 2) return Math.sqrt(2 * area * Math.tan(th));
  return area / (c.w * Math.cos(th)) + eW / 2;
};

/**
 * soft(c, z) -> N. Static bearing force of the soft layer on the base at depth
 * z below the undisturbed surface: Bekker p = k z^n (RESEARCH 2.8). Acts along
 * the base normal, so a banked or pitched base gets side force and drag.
 */
export function soft(c, z) {
  const k = c.snow.k;
  if (!(k > 0)) return 0;
  return k * 1000 * Math.pow(z, c.snow.n) * c.w * c.dsSoft;
}

/**
 * momentum(c) -> N along the base normal (signed). Snow compacted from rho0 to
 * rhoF by a base moving into it at vInto gives dp = rho0 vInto^2 / (1 - rho0/rhoF)
 * (RESEARCH 2.7). A submerged ski moving top-first gets the same pressure on
 * its top sheet, which is what drives a diving tip down.
 */
export function momentum(c) {
  if (!(c.z > 0)) return 0;
  const { rho0, rhoF } = c.snow;
  if (!(rho0 > 0) || !(rhoF > rho0)) return 0;
  const q = ((rho0 * c.vInto * c.vInto) / (1 - rho0 / rhoF)) * c.w * c.dsSoft;
  if (c.vInto > 0) return q * Math.min(1, c.z / 0.02);
  return -q * Math.min(1, Math.max(0, (c.z - 0.02) / 0.05));
}

/**
 * edge(c, dir) -> N. The most lateral force the snow can put on this station
 * in direction dir (+1 = toward the ski's right in the snow plane, -1 = left).
 * RESEARCH 2.4: platform limit tan(theta + beta) on the side the base faces,
 * times the ledge strength; only base friction muT the other way.
 *
 * Strength is written as (ledge capacity) / (platform demand):
 * S * eShear * ds / (Fn tan theta). With eShear = e and Mössner's wedge that
 * is the doc's 2S / (H e); with groove memory (eShear > e) it goes up, as the
 * doc intends, where the printed 2S / (H eShear) would go down.
 */
export function edge(c, dir) {
  const muT = c.snow.muT ?? 0.2;
  let limit = 0;
  if (c.Fn > 0) {
    const bevel = c.ski?.bevel?.base || 0;
    const th = Math.min(Math.max(0, dir * c.theta - bevel), THETA_MAX); // the engaged edge only pushes one way
    const ratio = Math.tan(Math.min(th + Math.atan(muT), 1.5));
    let strength = 1;
    const S = c.snow.S;
    if (th > 1e-4 && S > 0 && c.snow.H > 0) {
      strength = Math.min(1, (S * MPA * c.eShear * c.ds) / (c.Fn * Math.tan(th)));
    }
    // A sheared ledge still rubs: never below plain base friction.
    limit = c.Fn * Math.max(ratio * strength, muT);
  }
  if (c.Fsoft > 0) {
    // In the soft layer: base friction, plus the ski's 2 cm sidewall bearing on the snow.
    limit += muT * c.Fsoft + (c.snow.k || 0) * 1000 * Math.pow(c.z, c.snow.n || 1) * 0.02 * c.dsSoft;
  }
  return limit;
}

/**
 * glide(c) -> friction coefficient along the ski (RESEARCH 2.6):
 * mu0 + muV * max(0, v - 5) / 15, blended to the breakaway value muS below
 * c.stickSpeed (0.3 m/s). The loop turns it into stick/slip.
 */
export function glide(c) {
  const v = Math.abs(c.vt);
  const kinetic = c.snow.mu0 + (c.snow.muV || 0) * Math.max(0, v - 5) / 15;
  const stat = c.snow.muS ?? kinetic;
  if (v >= c.stickSpeed) return kinetic;
  const u = v / c.stickSpeed;
  return stat + (kinetic - stat) * u * u * (3 - 2 * u);
}

/**
 * plough(c) -> N of resistance along the ski. Compaction work of the track
 * the shovel opens (RESEARCH 2.7): b k z^(n+1) / (n+1), charged at the leading
 * submerged station only. The part of the track a pitched base presses is
 * already in soft()'s force along the base normal.
 */
export function plough(c) {
  if (!c.leading || !(c.z > 0) || !(c.snow.k > 0)) return 0;
  const n = c.snow.n;
  return (c.w * c.snow.k * 1000 * Math.pow(c.z, n + 1)) / (n + 1);
}

export const DEFAULT_LAWS = { normal, soft, momentum, edge, glide, plough };
