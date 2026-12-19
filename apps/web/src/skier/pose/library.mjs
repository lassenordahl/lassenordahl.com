// poses.json -> the pose library: every pose as local rotations, stood in its
// stance frame, tagged, with its mirror image and (for a few neutral poses) a
// symmetrised copy.
import { Quaternion } from "three";
import { LOCALS, fromPositions, mirrorPose, toPositions, toVectors } from "./skeleton.mjs";
import { features, plantSkis, settleFeet, solveRoot } from "./frame.mjs";
import { SYMMETRIC, TAGS, mirrorTag, upFor } from "./tags.mjs";

const deg = (r) => (r * 180) / Math.PI;
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
// How far a rotation turns about one of its own axes (swing-twist split).
const about = (q, axis) => deg(wrap(2 * Math.atan2(q[axis], q.w)));

export const flipQ = (q) => new Quaternion(q.x, -q.y, -q.z, q.w);

/** Shortest-way slerp of every channel of two poses (local rotations and the stance correction). */
export function blend(a, b, t) {
  const local = {};
  for (const name of LOCALS) local[name] = a.local[name].clone().slerp(b.local[name], t);
  return { local, stance: a.stance.clone().slerp(b.stance, t) };
}

export function mirror(pose) {
  return { local: mirrorPose({ root: new Quaternion(), local: pose.local }).local, stance: flipQ(pose.stance) };
}

/** A pose slerped halfway to its mirror: exactly symmetric. */
export const symmetrise = (pose) => blend(pose, mirror(pose), 0.5);

// Signs that the 3D lift, not the skier, made a pose. Read off the stance frame.
function doubts(pose, f, feet, rig, quality) {
  const out = [];
  if (quality.facing < 0.3) out.push("skis point across or behind the hips");
  if (Math.abs(f.roll) > 60) out.push(`torso rolled ${f.roll.toFixed(0)}°`);
  if (rig === "hand") out.push("hand rig");
  if (f.height < 0.12) out.push(`pelvis ${f.height.toFixed(2)} m above the snow`);
  if (f.pitch < -25 || f.pitch > 100) out.push(`torso pitched ${f.pitch.toFixed(0)}°`);
  if (Math.abs(f.lean) > 65) out.push(`leaning ${f.lean.toFixed(0)}°`);
  if (Math.abs(f.lead) > 0.7) out.push(`feet ${Math.abs(f.lead).toFixed(2)} m apart fore-aft`);
  if (f.width > 1) out.push(`feet ${f.width.toFixed(2)} m apart`);
  if (Math.abs(f.splay) > 40) out.push(`skis ${Math.abs(f.splay).toFixed(0)}° apart`);
  const twist = about(pose.local.spine, "y");
  if (Math.abs(twist) > 75) out.push(`spine twisted ${twist.toFixed(0)}°`);
  for (const s of ["l", "r"]) {
    const knee = about(pose.local[s + "shin"], "x");
    if (knee < -10) out.push(`${s === "l" ? "left" : "right"} knee bent ${(-knee).toFixed(0)}° backward`);
    if (feet?.[s].flipped) out.push(`${s === "l" ? "left" : "right"} ski read tail-first`);
  }
  return out;
}

function entry(key, base, pose, tag, meta, extra = {}) {
  const { root, quality } = solveRoot(pose);
  const full = { local: pose.local, stance: pose.stance, root };
  const joints = toPositions(full);
  const f = features(toVectors(joints));
  return {
    key, base, ...meta, tag, ...full, joints, features: f, quality,
    doubts: extra.doubts ?? doubts(full, f, extra.feet, meta.rig, quality),
    variant: extra.variant ?? "",
  };
}

/**
 * Build the library from the parsed poses.json.
 * Returns { poses, keys, get }: `poses[key]` where key is "16" (as shot),
 * "16m" (mirrored) or "15s" (symmetrised). Each entry has:
 *   local   {body: Quaternion}   rotation of each body relative to its parent
 *   stance  Quaternion           stance-frame correction (see frame.mjs)
 *   root    Quaternion           pelvis orientation in the stance frame
 *   joints  {joint: [x, y, z]}   positions in the stance frame, origin between the ankles
 *   tag     {phase, side, up, out?}
 *   features, doubts, quality, label, style, athlete, rig, frame, id
 */
export function buildLibrary(data) {
  const poses = {};
  for (const p of data.poses) {
    const base = p.id.split("-")[0];
    const tag = { ...TAGS[base] };
    if (!tag.phase) throw new Error(`No tag for pose ${p.id}`);
    tag.up = upFor(tag);
    const meta = { id: p.id, label: p.label, style: p.style, athlete: p.athlete, rig: p.rig, frame: p.frame };
    // As shot: exact rotations from the positions, then the feet as a boot
    // holds them, then both skis laid on the pose's own snow plane.
    const raw = fromPositions(toVectors(p.joints));
    const { pose: settled, report } = settleFeet(raw);
    const pose = plantSkis(settled.local, tag.up);
    const shot = (poses[base] = entry(base, base, pose, tag, meta, { feet: report }));
    poses[base + "m"] = entry(base + "m", base, mirror(pose), mirrorTag(tag), meta, { doubts: shot.doubts, variant: "m" });
    if (SYMMETRIC.includes(base)) {
      // Symmetric, so it stands flat and has no side.
      const sym = plantSkis(symmetrise(pose).local, "flat");
      poses[base + "s"] = entry(base + "s", base, sym, { ...tag, side: "-", up: "flat" }, meta, { doubts: shot.doubts, variant: "s" });
    }
  }
  const keys = Object.keys(poses).sort();
  return { poses, keys, get: (key) => poses[key] };
}

/** The key of a pose's mirror image. */
export function mirrorKey(key) {
  if (key.endsWith("s")) return key;
  return key.endsWith("m") ? key.slice(0, -1) : key + "m";
}

// --- distance ---------------------------------------------------------------

// What a pose is made of, by how much it matters to the skiing. The root
// (pelvis against the stance frame) is the lean; legs and spine are the turn;
// arms follow; feet are locked in boots and near constant.
export const WEIGHTS = {
  root: 2, spine: 1.5, head: 0.25,
  lthigh: 1.5, rthigh: 1.5, lshin: 1.5, rshin: 1.5, lfoot: 0.25, rfoot: 0.25,
  lclavicle: 0.1, rclavicle: 0.1, lupperarm: 0.5, rupperarm: 0.5, lforearm: 0.25, rforearm: 0.25,
};
// Features on top of the rotations, scaled to sit beside angles in radians.
const EDGE = 1, HEIGHT = 1; // weight of mean edge angle (rad), pelvis height (rad per 0.44 m: a thigh)

// Angle between two rotations, the short way. Exact at zero, where acos of the dot is not.
export function angle(a, b) {
  const s = a.dot(b) < 0 ? -1 : 1;
  const minus = Math.hypot(a.x - s * b.x, a.y - s * b.y, a.z - s * b.z, a.w - s * b.w);
  const plus = Math.hypot(a.x + s * b.x, a.y + s * b.y, a.z + s * b.z, a.w + s * b.w);
  return 4 * Math.atan2(minus, plus);
}

/**
 * Distance between two library entries: the weighted RMS of the angle between
 * each pair of local rotations and between the roots, plus the difference in
 * edge angle and pelvis height. Radians; 0 for the same pose, symmetric,
 * unchanged by mirroring both.
 */
export function distance(a, b) {
  let sum = WEIGHTS.root * angle(a.root, b.root) ** 2, total = WEIGHTS.root;
  for (const name of LOCALS) {
    sum += WEIGHTS[name] * angle(a.local[name], b.local[name]) ** 2;
    total += WEIGHTS[name];
  }
  const rad = Math.PI / 180;
  sum += EDGE * ((a.features.edge - b.features.edge) * rad) ** 2 + HEIGHT * ((a.features.height - b.features.height) / 0.44) ** 2;
  return Math.sqrt(sum / (total + EDGE + HEIGHT));
}

/** The largest single joint angle between two entries, radians: what limits how fast one can become the other. */
export function reach(a, b) {
  let max = angle(a.root, b.root);
  for (const name of LOCALS) if (WEIGHTS[name] >= 0.5) max = Math.max(max, angle(a.local[name], b.local[name]));
  return max;
}
