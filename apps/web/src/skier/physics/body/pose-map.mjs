// Maps poses from src/skier/pose/ (15 bodies, THREE.Quaternion) onto the
// 13-body Jolt skeleton, applies RESEARCH 3.6 task-space control offsets, and
// converts Jolt body transforms back into the 17-joint format rig.mjs draws.

import { LENGTHS } from "../../pose/skeleton.mjs";
import {
  QID, qfrom, qmul, qconj, qaxis, qrot, add, clamp, DEG, twistAbout,
} from "./math.mjs";
import { LUMBAR_Y, TORSO_LEN, BOOT } from "./spec.mjs";

const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];

// Convert a pose-library pose ({ root, local }) + optional task-space controls
// (RESEARCH 3.6) into per-joint local target orientations/angles for the sim.
//
// Task-space controls (all optional, default 0):
//   lean         rad, lateral inclination offset (positive = lean left)
//   angulation   rad, hip/lumbar counter-angulation (positive = hip left, torso upright)
//   foreAft      rad, fore-aft hip/ankle pitch bias (positive = forward)
//   stanceHeight m,   leg extension offset (positive = taller, negative = deeper crouch)
//   legRotation  rad, internal/external hip yaw of both legs (positive = tips left)
//   loadShare    -1..1, differential leg extension (+1 = load left/outside leg)
//   upperBodyYaw rad, lumbar twist (counter-rotation)
export function poseToTargets(pose, controls = {}) {
  const loc = pose?.local || {};
  const qOf = (name) => (loc[name] ? qfrom(loc[name]) : QID);

  const {
    lean = 0,
    angulation = 0,
    foreAft = 0,
    stanceHeight = 0,
    legRotation = 0,
    loadShare = 0,
    upperBodyYaw = 0,
  } = controls;

  // Lumbar: pose.local.spine + angulation side-bend + upperBodyYaw + foreAft
  let lumbar = qOf("spine");
  if (angulation || upperBodyYaw || foreAft) {
    const off = qmul(
      qaxis(Y, upperBodyYaw),
      qmul(qaxis(Z, -angulation * 0.6), qaxis(X, foreAft * 0.5)),
    );
    lumbar = qmul(lumbar, off);
  }

  const neck = qOf("head");
  const lshoulder = qOf("lupperarm");
  const rshoulder = qOf("rupperarm");

  // Elbows: hinge about +x, flexion is negative angle (-145..0 deg).
  const lelbow = clamp(twistAbout(qOf("lforearm"), X), -145 * DEG, 0);
  const relbow = clamp(twistAbout(qOf("rforearm"), X), -145 * DEG, 0);

  // Legs: stanceHeight and loadShare adjust knee & hip flexion together.
  const kneeBias = -stanceHeight * 2.2; // lower stance -> more knee bend
  const diffBias = loadShare * 0.18;

  const legTarget = (s, sign) => {
    let hip = qOf(`${s}thigh`);
    let knee = clamp(twistAbout(qOf(`${s}shin`), X), 0, 140 * DEG);

    const kDelta = kneeBias - sign * diffBias - sign * lean * 0.35;
    knee = clamp(knee + kDelta, 0, 140 * DEG);

    // Compensate hip flexion for knee bend so trunk pitch stays steady, plus
    // angulation (hip ab/adduction about Z) and legRotation (twist about Y).
    const hipFlexOff = -kDelta * 0.55 - foreAft * 0.6;
    const hipAbdOff = (lean + angulation) * 0.5;
    if (hipFlexOff || hipAbdOff || legRotation) {
      const off = qmul(
        qaxis(Y, legRotation),
        qmul(qaxis(Z, hipAbdOff), qaxis(X, hipFlexOff)),
      );
      hip = qmul(hip, off);
    }
    return { hip, knee };
  };

  const L = legTarget("l", 1);
  const R = legTarget("r", -1);

  return {
    lumbar,
    neck,
    lshoulder,
    rshoulder,
    lelbow,
    relbow,
    lhip: L.hip,
    rhip: R.hip,
    lknee: L.knee,
    rknee: R.knee,
    // Boot rest lean bias (optional, small)
    lankle: -BOOT.restLean - foreAft * 0.4,
    rankle: -BOOT.restLean - foreAft * 0.4,
  };
}

// Protective ragdoll target pose (RESEARCH 4.6: arms forward, chin tucked, slight curl).
export function protectiveTargets() {
  return {
    lumbar: qaxis(X, 15 * DEG),
    neck: qaxis(X, 20 * DEG),
    lshoulder: qmul(qaxis(X, -55 * DEG), qaxis(Z, -15 * DEG)),
    rshoulder: qmul(qaxis(X, -55 * DEG), qaxis(Z, 15 * DEG)),
    lelbow: -75 * DEG,
    relbow: -75 * DEG,
    lhip: qaxis(X, -30 * DEG),
    rhip: qaxis(X, -30 * DEG),
    lknee: 45 * DEG,
    rknee: 45 * DEG,
    lankle: -BOOT.restLean,
    rankle: -BOOT.restLean,
  };
}

// Convert current Jolt body transforms ({ name -> { position(), rotation() } })
// into the 17-joint dictionary rig.mjs's `pose(joints, { settled: true })` expects.
export function bodiesToRigJoints(bodyMap) {
  const worldPt = (name, local) => {
    const b = bodyMap[name];
    return add(b.position(), qrot(b.rotation(), local));
  };
  return {
    pelvis: bodyMap.pelvis.position(),
    neck: worldPt("torso", [0, TORSO_LEN, 0]),
    head: worldPt("head", [0, LENGTHS.head, 0]),
    lshoulder: worldPt("torso", [LENGTHS.clavicle, TORSO_LEN, 0]),
    rshoulder: worldPt("torso", [-LENGTHS.clavicle, TORSO_LEN, 0]),
    lelbow: bodyMap.lforearm.position(),
    relbow: bodyMap.rforearm.position(),
    lwrist: worldPt("lforearm", [0, -LENGTHS.forearm, 0]),
    rwrist: worldPt("rforearm", [0, -LENGTHS.forearm, 0]),
    lhip: bodyMap.lthigh.position(),
    rhip: bodyMap.rthigh.position(),
    lknee: bodyMap.lshin.position(),
    rknee: bodyMap.rshin.position(),
    lankle: bodyMap.lfoot.position(),
    rankle: bodyMap.rfoot.position(),
    ltoe: worldPt("lfoot", [0, 0, LENGTHS.foot]),
    rtoe: worldPt("rfoot", [0, 0, LENGTHS.foot]),
  };
}

export { LUMBAR_Y };
