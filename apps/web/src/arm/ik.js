// Inverse kinematics: given where the camera head should be and which way it
// should face, find joint angles that put it there.
//
// Solved by small repeated corrections from the arm's current pose (damped
// least squares). That keeps the motion continuous, respects joint limits by
// simply stopping at them, and stays calm near poses where the arm is fully
// stretched.

import * as THREE from "three";

// How much one radian of aim error counts against one metre. High, so that
// when the arm cannot do both it gives up position before it tilts the camera.
const ROT_WEIGHT = 1.0;
// A faint pull of the forearm roll (A4) toward zero. With the wrist nearly
// straight, A4 and A6 turn about the same line and could otherwise wind
// against each other for no visible gain.
const POSTURE = { joint: 3, weight: 0.03 };
const ROWS = 7;
const DAMPING = 0.04;
const MAX_POS_STEP = 0.05;
const MAX_ROT_STEP = 0.2;

// Solve the n x n system A x = b in place; returns x in b.
function solve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    const d = A[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * b[k];
    b[r] = s / (A[r][r] || 1e-12);
  }
  return b;
}

export function createSolver(arm) {
  const n = arm.joints.length;
  const headPos = new THREE.Vector3();
  const headQuat = new THREE.Quaternion();
  const qErr = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const lever = new THREE.Vector3();
  const jq = new THREE.Quaternion();
  const J = Array.from({ length: ROWS }, () => new Array(n).fill(0));
  J[6][POSTURE.joint] = POSTURE.weight;
  // Scratch space, reused every step.
  const A = Array.from({ length: ROWS }, () => new Array(ROWS).fill(0));
  const e = new Array(ROWS).fill(0);

  // Where the head is now (world space).
  const headPose = (outPos, outQuat) => {
    arm.root.updateWorldMatrix(true, true);
    arm.head.getWorldPosition(outPos);
    arm.head.getWorldQuaternion(outQuat);
  };

  // One correction. Changes `angles` in place.
  const step = (targetPos, targetQuat, angles) => {
    arm.setAngles(angles);
    headPose(headPos, headQuat);

    e.fill(0);
    e[6] = -angles[POSTURE.joint] * POSTURE.weight;
    lever.copy(targetPos).sub(headPos);
    if (lever.length() > MAX_POS_STEP) lever.setLength(MAX_POS_STEP);
    e[0] = lever.x;
    e[1] = lever.y;
    e[2] = lever.z;

    qErr.copy(headQuat).invert().premultiply(targetQuat);
    if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);
    const s = Math.hypot(qErr.x, qErr.y, qErr.z);
    if (s > 1e-9) {
      const angle = Math.min(2 * Math.atan2(s, qErr.w), MAX_ROT_STEP);
      const k = (angle / s) * ROT_WEIGHT;
      e[3] = qErr.x * k;
      e[4] = qErr.y * k;
      e[5] = qErr.z * k;
    }

    arm.joints.forEach((j, i) => {
      j.group.getWorldPosition(pos);
      j.group.getWorldQuaternion(jq);
      axis.copy(j.axis).applyQuaternion(jq);
      lever.copy(headPos).sub(pos);
      lever.crossVectors(axis, lever);
      J[0][i] = lever.x;
      J[1][i] = lever.y;
      J[2][i] = lever.z;
      J[3][i] = axis.x * ROT_WEIGHT;
      J[4][i] = axis.y * ROT_WEIGHT;
      J[5][i] = axis.z * ROT_WEIGHT;
    });

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < ROWS; c++) {
        let v = r === c ? DAMPING * DAMPING : 0;
        for (let i = 0; i < n; i++) v += J[r][i] * J[c][i];
        A[r][c] = v;
      }
    }
    const y = solve(A, e);
    arm.joints.forEach((j, i) => {
      let d = 0;
      for (let r = 0; r < ROWS; r++) d += J[r][i] * y[r];
      angles[i] = THREE.MathUtils.clamp(angles[i] + d, j.min, j.max);
    });
  };

  const solveFor = (targetPos, targetQuat, angles, iterations = 8) => {
    for (let i = 0; i < iterations; i++) step(targetPos, targetQuat, angles);
    return angles;
  };

  return { solve: solveFor, headPose };
}
