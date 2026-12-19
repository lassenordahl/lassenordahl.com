// Aerodynamic drag on the skier (RESEARCH.md section 5).
// Active skiing: Majerič et al. (2022) regression from normalized shoulder
// height h_n = shoulderHeight / 1.8 m, applied at the torso CoM.
// Ragdoll: per-body projected box drag (Cd = 1.0).

import { clamp, len, qrot, sub, dot } from "./math.mjs";
import { LENGTHS } from "../../pose/skeleton.mjs";
import { TORSO_LEN } from "./spec.mjs";

export const DEFAULT_AIR_DENSITY = 1.05; // kg/m^3 (~1800 m altitude, RESEARCH 5.4)

/** Drag area CdA (m^2) for an upright/carving skier from current body transforms. */
export function postureCdA(bodyMap) {
  const torso = bodyMap.torso;
  const tp = torso.position();
  const tq = torso.rotation();
  const up = qrot(tq, [0, 1, 0]);
  const shL = [tp[0] + up[0] * TORSO_LEN, tp[1] + up[1] * TORSO_LEN, tp[2] + up[2] * TORSO_LEN];
  const footL = bodyMap.lfoot.position();
  const footR = bodyMap.rfoot.position();
  const midFoot = [0.5 * (footL[0] + footR[0]), 0.5 * (footL[1] + footR[1]), 0.5 * (footL[2] + footR[2])];
  const h = Math.max(0.4, dot(sub(shL, midFoot), up));
  const hn = h / 1.8;
  // Majerič high/middle regression clamped to 0.22..0.70
  let cda = clamp(1.795 * hn - 0.760, 0.22, 0.70);

  // +0.04 m^2 per arm held out to the side (RESEARCH 5.1)
  const right = qrot(tq, [-1, 0, 0]);
  for (const [s, sign] of [["l", -1], ["r", 1]]) {
    const u = bodyMap[`${s}upperarm`];
    const dir = qrot(u.rotation(), [0, -1, 0]);
    if (dot(dir, right) * sign > 0.5) cda += 0.04;
  }
  return cda;
}

/** Apply aerodynamic drag to the skier for one substep. */
export function applyAero(bodyMap, { ragdoll = false, rho = DEFAULT_AIR_DENSITY, wind = [0, 0, 0] } = {}) {
  if (!(rho > 0)) return 0;
  if (!ragdoll) {
    const torso = bodyMap.torso;
    const v = sub(torso.velocity(), wind);
    const spd = len(v);
    if (spd < 1e-4) return 0;
    const cda = postureCdA(bodyMap);
    const k = -0.5 * rho * cda * spd;
    torso.addForce([k * v[0], k * v[1], k * v[2]]);
    return -k * spd;
  }

  // Ragdoll mode: per-segment projected box drag (Cd = 1.0)
  let total = 0;
  for (const name in bodyMap) {
    const b = bodyMap[name];
    if (b.isSki) continue;
    const v = sub(b.velocity(), wind);
    const spd = len(v);
    if (spd < 1e-4) continue;
    const area = b._dragArea || 0.06;
    const k = -0.5 * rho * area * spd;
    b.addForce([k * v[0], k * v[1], k * v[2]]);
    total += -k * spd;
  }
  return total;
}

// Approximate cross-sectional area per segment for ragdoll drag (sums to ~0.8 m^2 broadside).
export const SEGMENT_DRAG_AREA = {
  pelvis: 0.11,
  torso: 0.24,
  head: 0.04,
  lupperarm: 0.04, rupperarm: 0.04,
  lforearm: 0.03, rforearm: 0.03,
  lthigh: 0.08, rthigh: 0.08,
  lshin: 0.05, rshin: 0.05,
  lfoot: 0.03, rfoot: 0.03,
};

export { LENGTHS };
