// Poses in time: keys on a timeline, and what the body is doing at time t.
//
// Every channel (each local rotation, and the stance correction) is
// interpolated on its own as a rotation, never as positions, so bones keep
// their length and nothing shears. Between two keys that is a slerp with an
// ease. Through a run of keys it is a Hermite curve in the rotation's tangent
// space, which is the same slerp when `flow` is 0 and carries the body's speed
// through each key when `flow` is 1 (no stop-and-go at every pose).
import { Quaternion, Vector3 } from "three";
import { LOCALS } from "./skeleton.mjs";
import { solveRoot } from "./frame.mjs";

const CHANNELS = [...LOCALS, "stance"];
const channel = (pose, name) => (name === "stance" ? pose.stance : pose.local[name]);

// Rotation vector of a unit quaternion, the short way round.
function log(q) {
  const s = q.w < 0 ? -1 : 1;
  const v = new Vector3(q.x * s, q.y * s, q.z * s);
  const n = v.length();
  if (n < 1e-9) return v.multiplyScalar(2);
  return v.multiplyScalar((2 * Math.atan2(n, q.w * s)) / n);
}
function exp(v) {
  const a = v.length();
  if (a < 1e-9) return new Quaternion(v.x / 2, v.y / 2, v.z / 2, 1).normalize();
  const s = Math.sin(a / 2) / a;
  return new Quaternion(v.x * s, v.y * s, v.z * s, Math.cos(a / 2));
}
const relative = (from, to) => log(from.clone().invert().multiply(to));

export const EASE = {
  linear: (u) => u,
  smooth: (u) => u * u * (3 - 2 * u),
  // Quick off the old edge, slow onto the new one.
  out: (u) => 1 - (1 - u) ** 2,
};

/**
 * Timeline from steps [[key, seconds to next], ...] (CYCLES[name].steps, or
 * graph.timed(path)). `speed` 2 plays it in half the time. A looping sequence
 * runs from its last key back to its first; a one-shot's last seconds are
 * ignored.
 */
export function sequence(library, steps, { loop = false, speed = 1 } = {}) {
  let t = 0;
  const keys = steps.map(([key, seconds]) => {
    const pose = library.poses[key];
    if (!pose) throw new Error(`No pose ${key}`);
    const k = { key, pose, t, seconds: seconds / speed };
    t += k.seconds;
    return k;
  });
  const duration = loop ? t : keys.at(-1).t;
  return { keys, loop, duration };
}

/** Two keys: A to B in `seconds`. */
export const between = (library, a, b, seconds = 1) => sequence(library, [[a, seconds], [b, 0]]);

/**
 * The body at time t (seconds) of a sequence.
 * Returns { local, stance, root, air, index, u, from, to }:
 *   local   {body: Quaternion}  the PD targets: each body's rotation in its parent
 *   root    Quaternion          pelvis orientation in the stance frame (solved, see frame.mjs)
 *   air     0..1                how far off the snow (1 between two airborne keys)
 *   index, u, from, to          which segment, how far through it, and its two keys
 * Options: flow 0..1 (default 1; 0 stops at every key), ease (for flow 0;
 * default EASE.smooth).
 */
export function sample(seq, t, { flow = 1, ease = EASE.smooth } = {}) {
  const { keys, loop, duration } = seq;
  const n = keys.length;
  const time = duration > 0 ? (loop ? ((t % duration) + duration) % duration : Math.min(Math.max(t, 0), duration)) : 0;
  const last = loop ? n - 1 : n - 2;
  let i = 0;
  while (i < last && time >= keys[i + 1].t) i++;
  const at = (j) => (loop ? keys[((j % n) + n) % n] : keys[Math.min(Math.max(j, 0), n - 1)]);
  const k0 = at(i - 1), k1 = at(i), k2 = at(i + 1), k3 = at(i + 2);
  const span = k1.seconds || 1;
  const u = n > 1 ? Math.min(1, Math.max(0, (time - k1.t) / span)) : 0;
  // Seconds of the segments either side, for speed through a key. A hold
  // (the same key twice) or the end of a one-shot stops the body.
  const before = !loop && i === 0 ? 0 : k0.seconds, after = !loop && i + 1 >= n - 1 ? 0 : k2.seconds;
  const still = (a, b) => a.key === b.key;
  const hold = still(k1, k2);
  // Hermite basis: h01 carries the pose, h10 and h11 the speeds at each end.
  const h10 = u ** 3 - 2 * u ** 2 + u, h11 = u ** 3 - u ** 2;
  const h01 = flow > 0 ? -2 * u ** 3 + 3 * u ** 2 : ease(u);

  const out = { local: {} };
  for (const name of CHANNELS) {
    const q1 = channel(k1.pose, name), q2 = channel(k2.pose, name);
    let q;
    if (hold) q = q1.clone();
    else {
      const v2 = relative(q1, q2);
      const v = v2.clone().multiplyScalar(h01);
      if (flow > 0) {
        // Velocity through each key: the mean of the speeds either side
        // (rotation vectors per second), as Catmull-Rom does for uneven keys.
        if (before > 0 && !still(k0, k1)) {
          const m1 = relative(q1, channel(k0.pose, name)).multiplyScalar(-1 / before).add(v2.clone().multiplyScalar(1 / span)).multiplyScalar(0.5);
          v.addScaledVector(m1, h10 * span * flow);
        }
        if (after > 0 && !still(k2, k3)) {
          const m2 = relative(q2, channel(k3.pose, name)).multiplyScalar(1 / after).add(v2.clone().multiplyScalar(1 / span)).multiplyScalar(0.5);
          v.addScaledVector(m2, h11 * span * flow);
        }
      }
      q = q1.clone().multiply(exp(v));
    }
    if (name === "stance") out.stance = q;
    else out.local[name] = q;
  }
  out.root = solveRoot(out).root;
  const off = (k) => (k.pose.tag.phase === "air" ? 1 : 0);
  const s = EASE.smooth(u);
  out.air = off(k1) * (1 - s) + off(k2) * s;
  Object.assign(out, { index: i, u, from: k1.key, to: k2.key, time });
  return out;
}
