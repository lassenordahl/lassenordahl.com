// Camera convention, shared with the offline bake:
// a unit quaternion [x, y, z, w] is the camera's rotation in the body's frame, three.js style (the camera
// looks down its own -Z, +Y is up, +X is right). The view is orthographic: a body point p lands at
// (R^T p).xy on the camera plane.
//
// A pose is seven numbers: the quaternion, then scale s and shift (tx, ty), which place the camera plane in
// the drawing's canonical square: u = s * (R^T p).xy + t, with u in [-1, 1]^2 and y up.

export const POSE = 7;

export function quatMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatNormalize(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

// axis * angle -> quaternion
export function quatFromRotvec(x, y, z) {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-9) return [x / 2, y / 2, z / 2, 1];
  const k = Math.sin(angle / 2) / angle;
  return [x * k, y * k, z * k, Math.cos(angle / 2)];
}

// Turn about the camera's own viewing axis.
export const rollQuat = (angle) => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];

// Half a turn about the camera's own up axis: the view from the far side, which is the mirror image.
export const FLIP = [0, 1, 0, 0];

// Rows of R^T (body -> camera) as nine numbers: cam = M * p.
export function bodyToCamera(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
}

// Degrees between two orientations.
export function quatAngle(a, b) {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
}

// Unit vector from the body to the camera, as latitude and longitude in the body's frame (degrees).
export function viewLatLon(q) {
  const m = bodyToCamera(q);
  const [x, y, z] = [m[6], m[7], m[8]];
  return { lat: (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI, lon: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 };
}

// Small seeded generator, so a search is repeatable.
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  const normal = () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u < 1e-12) u = next();
    const r = Math.sqrt(-2 * Math.log(u));
    const th = 2 * Math.PI * next();
    spare = r * Math.sin(th);
    return r * Math.cos(th);
  };
  return { next, normal };
}
