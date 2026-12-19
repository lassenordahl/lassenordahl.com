// Vectors [x, y, z] and quaternions [x, y, z, w] as plain arrays. Everything
// the body module computes outside the engine goes through here, so nothing
// in it depends on three or on Jolt's own types.

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const lerp = (a, b, t) => a + (b - a) * t;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

export const QID = Object.freeze([0, 0, 0, 1]);
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const qaxis = (axis, angle) => {
  const u = unit(axis), s = Math.sin(angle / 2);
  return [u[0] * s, u[1] * s, u[2] * s, Math.cos(angle / 2)];
};
export const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
/** Rotation angle of q, the short way, radians. */
export const qangle = (q) => 2 * Math.atan2(Math.hypot(q[0], q[1], q[2]), Math.abs(q[3]));
/** Angle between two orientations, radians. */
export const qbetween = (a, b) => qangle(qmul(qconj(a), b));
/** Rotation vector (axis * angle) of q, the short way. */
export const qlog = (q) => {
  const s = q[3] < 0 ? -1 : 1;
  const n = Math.hypot(q[0], q[1], q[2]);
  if (n < 1e-12) return [2 * q[0] * s, 2 * q[1] * s, 2 * q[2] * s];
  const k = (2 * Math.atan2(n, q[3] * s) * s) / n;
  return [q[0] * k, q[1] * k, q[2] * k];
};
export const qexp = (v) => {
  const a = len(v);
  if (a < 1e-12) return qnorm([v[0] / 2, v[1] / 2, v[2] / 2, 1]);
  const s = Math.sin(a / 2) / a;
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(a / 2)];
};
export const qslerp = (a, b, t) => qnorm(qmul(a, qexp(scale(qlog(qmul(qconj(a), b)), t))));
/** The least rotation taking unit vector a onto unit vector b. */
export const qfromTo = (a, b) => {
  const d = dot(a, b);
  if (d < -0.999999) {
    const p = unit(cross(Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], a));
    return [p[0], p[1], p[2], 0];
  }
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
};
/** Quaternion whose columns are the orthonormal axes x, y, z. */
export const qbasis = (x, y, z) => {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qnorm(q);
};
/**
 * q = swing * twist, twist about the x axis (the engine's swing/twist
 * convention). Returns { swing, twist, angle } with `angle` the twist angle.
 */
export const swingTwistX = (q) => {
  const n = Math.hypot(q[0], q[3]);
  const twist = n > 1e-12 ? [q[0] / n, 0, 0, q[3] / n] : [0, 0, 0, 1];
  const swing = qmul(q, qconj(twist));
  let angle = 2 * Math.atan2(twist[0], twist[3]);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return { swing, twist, angle };
};
/** Signed angle of q about a unit axis (the twist part), radians in -pi..pi. */
export const twistAbout = (q, axis) => {
  const p = q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2];
  let a = 2 * Math.atan2(p, q[3]);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
/** Accepts [x,y,z,w] or any {x,y,z,w} (a THREE.Quaternion). */
export const qfrom = (q) => (Array.isArray(q) ? q : [q.x, q.y, q.z, q.w]);
