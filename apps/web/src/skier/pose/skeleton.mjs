// The skier as a tree of rigid bodies with one rotation each.
//
// Every body frame uses the same axes in the rest pose (standing to attention,
// arms hanging, skis flat): +x the skier's left, +y up, +z forward. A pose is
// { root, local }: `root` is the pelvis' orientation in whatever frame the
// pose lives in (the stance frame for library poses, see frame.mjs), and
// `local[body]` is that body's rotation relative to its parent body. All
// rotations are THREE.Quaternion. No scene code: this runs headless in Node.
import { Quaternion, Vector3, Matrix4 } from "three";

// Bone lengths in metres on the canonical 1.8 m skeleton (poses.json `lengths`).
export const LENGTHS = {
  hip: 0.1, thigh: 0.44, shin: 0.43, foot: 0.14,
  spine: 0.52, head: 0.22, clavicle: 0.19, upperarm: 0.29, forearm: 0.26,
};

const side = (s, sign) => [
  { name: `${s}clavicle`, parent: "spine", at: "neck", end: `${s}shoulder`, offset: [sign * LENGTHS.clavicle, 0, 0] },
  { name: `${s}upperarm`, parent: "spine", at: `${s}shoulder`, end: `${s}elbow`, offset: [0, -LENGTHS.upperarm, 0] },
  { name: `${s}forearm`, parent: `${s}upperarm`, at: `${s}elbow`, end: `${s}wrist`, offset: [0, -LENGTHS.forearm, 0] },
  { name: `${s}thigh`, parent: "pelvis", at: `${s}hip`, end: `${s}knee`, offset: [0, -LENGTHS.thigh, 0] },
  { name: `${s}shin`, parent: `${s}thigh`, at: `${s}knee`, end: `${s}ankle`, offset: [0, -LENGTHS.shin, 0] },
  { name: `${s}foot`, parent: `${s}shin`, at: `${s}ankle`, end: `${s}toe`, offset: [0, 0, LENGTHS.foot] },
];

// Parents come before children. `parent` is the body the rotation is relative
// to; `at` is the joint the body hangs from; `end` is the joint at its far end,
// `offset` from `at` in the body's own frame. The pelvis carries both hips.
export const BODIES = [
  { name: "pelvis", parent: null, at: "pelvis", end: null, offset: [0, 0, 0] },
  { name: "spine", parent: "pelvis", at: "pelvis", end: "neck", offset: [0, LENGTHS.spine, 0] },
  { name: "head", parent: "spine", at: "neck", end: "head", offset: [0, LENGTHS.head, 0] },
  ...side("l", 1),
  ...side("r", -1),
];
export const BODY = Object.fromEntries(BODIES.map((b) => [b.name, b]));
// Bodies that carry a local rotation (everything but the root).
export const LOCALS = BODIES.filter((b) => b.parent).map((b) => b.name);
export const JOINTS = ["pelvis", "lhip", "rhip", "lknee", "rknee", "lankle", "rankle", "ltoe", "rtoe",
  "neck", "head", "lshoulder", "rshoulder", "lelbow", "relbow", "lwrist", "rwrist"];

const HIPS = { lhip: new Vector3(LENGTHS.hip, 0, 0), rhip: new Vector3(-LENGTHS.hip, 0, 0) };
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const EPS = 1e-6;

export const vec = (a) => new Vector3(a[0], a[1], a[2]);
const sub = (a, b) => new Vector3().subVectors(a, b);
const unit = (a) => a.clone().normalize();
// The part of `a` across unit `n`.
const across = (a, n) => a.clone().addScaledVector(n, -a.dot(n));
export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// A right-handed frame from two of its axes. `fixed` is kept exactly; `hint`
// is squared off against it; `fallbacks` stand in when the hint runs along it.
function frame(fixedAxis, fixed, hintAxis, hint, ...fallbacks) {
  const f = unit(fixed);
  let h = across(hint, f);
  for (const alt of fallbacks) {
    if (h.lengthSq() > EPS) break;
    h = across(alt, f);
  }
  if (h.lengthSq() <= EPS) h = across(Math.abs(f.x) < 0.9 ? X : Y, f);
  h.normalize();
  const axes = { [fixedAxis]: f, [hintAxis]: h };
  const third = "xyz".replace(fixedAxis, "").replace(hintAxis, "");
  // x = y × z, y = z × x, z = x × y
  const [a, b] = { x: ["y", "z"], y: ["z", "x"], z: ["x", "y"] }[third];
  axes[third] = new Vector3().crossVectors(axes[a], axes[b]);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axes.x, axes.y, axes.z));
}

const axis = (q, a) => a.clone().applyQuaternion(q);

// Twist that can't be read from a bone gets the least rotation that takes the
// parent's rest direction onto the bone: swing, no twist.
function swing(parent, rest, direction) {
  const local = direction.clone().applyQuaternion(parent.clone().invert());
  return parent.clone().multiply(new Quaternion().setFromUnitVectors(rest, local));
}

// How far a hinge (knee, elbow) is from straight, 0..1, as a weight for
// trusting the plane it bends in.
const BENT = [0.12, 0.4]; // sin of the bend: about 7° to 24°
const HIP_TWIST = (40 * Math.PI) / 180;

/**
 * World rotation of every body from joint positions ({name: Vector3}), in the
 * frame the joints are given in. See README.md for how twist is settled.
 */
export function bodyFrames(J) {
  const R = {};
  const spine = sub(J.neck, J.pelvis);
  // Pelvis: x along the hip line, y as near the spine as that allows. Waist
  // flexion therefore shows up at the hips, and the spine joint only bends
  // sideways and twists.
  R.pelvis = frame("x", sub(J.lhip, J.rhip), "y", spine, Y, Z);
  // Spine: y along it, x as near the shoulder line as that allows.
  R.spine = frame("y", spine, "x", sub(J.lshoulder, J.rshoulder), axis(R.pelvis, X));
  // Head: no face joints, so no twist: it looks where the chest does.
  R.head = swing(R.spine, Y, unit(sub(J.head, J.neck)));
  const up = axis(R.spine, Y), fwd = axis(R.spine, Z);
  R.lclavicle = frame("x", sub(J.lshoulder, J.neck), "y", up, fwd);
  R.rclavicle = frame("x", sub(J.neck, J.rshoulder), "y", up, fwd);

  for (const s of ["l", "r"]) {
    // Upper arm: the elbow is a hinge that folds the forearm toward +z, so the
    // plane of the bent arm sets the twist. A straight arm has no plane; it
    // fades to swing-only from the chest.
    const upper = unit(sub(J[s + "shoulder"], J[s + "elbow"]));
    const fore = unit(sub(J[s + "wrist"], J[s + "elbow"]));
    const rest = swing(R.spine, Y, upper);
    const bend = across(fore, upper);
    const w = smoothstep(...BENT, bend.length());
    const ahead = axis(rest, Z).multiplyScalar(1 - w).addScaledVector(bend.normalize(), w);
    R[s + "upperarm"] = frame("y", upper, "z", ahead, axis(rest, Z));
    // Forearm: a pure hinge about the upper arm's x.
    R[s + "forearm"] = frame("y", fore.clone().negate(), "x", axis(R[s + "upperarm"], X), axis(R[s + "upperarm"], Z));
  }

  // Legs. The knee folds the shin toward -z, so a bent leg's plane sets the
  // thigh's twist. Which way is the front is put to a vote first: both knee
  // folds, by how bent they are, and the hip line crossed with the shins.
  const legs = ["l", "r"].map((s) => {
    const thigh = unit(sub(J[s + "hip"], J[s + "knee"]));
    const shin = unit(sub(J[s + "knee"], J[s + "ankle"]));
    const fold = across(shin, thigh); // shin is knee <- ankle, so this points to the front of a bent knee
    return { s, thigh, shin, fold, ski: unit(sub(J[s + "toe"], J[s + "ankle"])) };
  });
  const front = new Vector3().crossVectors(axis(R.pelvis, X), legs[0].shin.clone().add(legs[1].shin)).normalize().multiplyScalar(0.5);
  for (const leg of legs) front.add(leg.fold);
  for (const { s, thigh, shin, fold, ski } of legs) {
    const bent = smoothstep(...BENT, fold.length());
    const hipRest = swing(R.pelvis, Y, thigh);
    // A knee the lift bent backward stays a knee that faces front: the hinge
    // angle goes negative instead of the hip turning right round.
    const knee = fold.clone().normalize();
    if (knee.dot(front) < 0) knee.negate();
    // A straight leg takes its twist from its ski. The reading gives the
    // ski's line; twin tips hide which end is the front, so the vote picks.
    // A hip only turns so far, and the toe is the least certain joint, so the
    // turn off the pelvis' own front is squashed into ±HIP_TWIST.
    const rest = axis(hipRest, Z);
    const toes = across(ski, thigh);
    if (toes.dot(front) < 0) toes.negate();
    let straight = rest;
    if (toes.lengthSq() > 0.09) {
      const turn = Math.atan2(new Vector3().crossVectors(rest, toes).dot(thigh), rest.dot(toes));
      straight = rest.clone().applyAxisAngle(thigh, HIP_TWIST * Math.tanh(turn / HIP_TWIST));
    }
    R[s + "thigh"] = frame("y", thigh, "z", straight.multiplyScalar(1 - bent).addScaledVector(knee, bent), rest);
    // Shin: a pure hinge about the thigh's x.
    R[s + "shin"] = frame("y", shin, "x", axis(R[s + "thigh"], X), axis(R[s + "thigh"], Z));
    // Foot: z is the ski. A boot can't roll on the shin, so the ski's normal
    // (y) stays in the plane of the shin and the ski.
    const back = axis(R[s + "shin"], Z).multiplyScalar(ski.dot(shin) > 0 ? -1 : 1);
    R[s + "foot"] = frame("z", ski, "y", shin, back);
  }
  return R;
}

/** Joint positions ({name: Vector3}) -> { root, local }. */
export function fromPositions(J) {
  const R = bodyFrames(J);
  const local = {};
  for (const b of BODIES) {
    if (b.parent) local[b.name] = R[b.parent].clone().invert().multiply(R[b.name]).normalize();
  }
  return { root: R.pelvis.normalize(), local };
}

/** World rotation of every body of a pose. */
export function worldRotations(pose) {
  const R = { pelvis: pose.root.clone() };
  for (const b of BODIES) if (b.parent) R[b.name] = R[b.parent].clone().multiply(pose.local[b.name]);
  return R;
}

/**
 * { root, local } -> joint positions as {name: Vector3}, pelvis at the origin,
 * in the frame `root` is expressed in.
 */
export function forward(pose) {
  const R = worldRotations(pose);
  const J = { pelvis: new Vector3() };
  for (const h in HIPS) J[h] = HIPS[h].clone().applyQuaternion(R.pelvis);
  for (const b of BODIES) {
    if (b.end) J[b.end] = vec(b.offset).applyQuaternion(R[b.name]).add(J[b.at]);
  }
  return J;
}

// Mirror across the sagittal plane (x -> -x), swapping left and right.
const other = (name) => (name[0] === "l" ? "r" + name.slice(1) : name[0] === "r" ? "l" + name.slice(1) : name);
const flip = (q) => new Quaternion(q.x, -q.y, -q.z, q.w);

export function mirrorPose(pose) {
  const local = {};
  for (const name of LOCALS) local[other(name)] = flip(pose.local[name]);
  return { root: flip(pose.root), local };
}

export function mirrorJoints(J) {
  const out = {};
  for (const name in J) out[other(name)] = new Vector3(-J[name].x, J[name].y, J[name].z);
  return out;
}

const IDENTITY = new Quaternion();

/**
 * A pose's joints as plain arrays, the format rig.mjs takes: `{ joints }`.
 * anchor "feet" (default) puts the origin midway between the ankles, where the
 * stance frame has it; "pelvis" leaves the pelvis at the origin.
 */
export function toPositions(pose, { anchor = "feet" } = {}) {
  const J = forward(pose.root ? pose : { root: IDENTITY, local: pose.local });
  if (anchor === "feet") {
    const mid = J.lankle.clone().add(J.rankle).multiplyScalar(0.5);
    for (const name in J) J[name].sub(mid);
  }
  return toArrays(J);
}

export const toVectors = (joints) => Object.fromEntries(Object.entries(joints).map(([k, a]) => [k, vec(a)]));
export const toArrays = (J) => Object.fromEntries(JOINTS.map((k) => [k, J[k].toArray()]));
