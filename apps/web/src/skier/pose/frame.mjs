// The stance frame: the body-relative frame every pose is compared in.
//
//   +z  where the skis point (the mean of the two, each squared to its shin)
//   +y  the normal of the plane the two skis stand on
//   +x  the skier's left
//   origin: midway between the ankles
//
// The camera's frame, gravity, the slope and the heading are all gone: what is
// left is what the skier does relative to their skis. See README.md.
import { Quaternion, Vector3, Matrix4 } from "three";
import { forward, smoothstep, worldRotations } from "./skeleton.mjs";

const sub = (a, b) => new Vector3().subVectors(a, b);
const across = (a, n) => a.clone().addScaledVector(n, -a.dot(n));
const deg = (r) => (r * 180) / Math.PI;

// A boot holds the ski about 70° off the shin (rig.mjs uses the same number).
export const BOOT = 1.22;
// A knee is a hinge, so a ski can't point far from where its knee folds.
export const FOOT_YAW = Math.PI / 6;
// Ankle line narrower than this (metres, across the skis) says little about
// the snow: fade to the shins.
const STANCE = [0.1, 0.22];
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/**
 * The feet as a ski boot allows them. The toe reading is the least certain
 * joint (a 14 cm stub, often foreshortened, and twin tips hide which end is
 * the front), so: a ski pointing behind its knee is turned round, its yaw off
 * the knee's fold is squashed into ±30°, and its pitch is the boot's 70°.
 * Returns a new pose and what was changed, in degrees.
 */
export function settleFeet(pose) {
  const local = { ...pose.local };
  const report = {};
  for (const s of ["l", "r"]) {
    const toe = Z.clone().applyQuaternion(pose.local[s + "foot"]);
    let yaw = Math.atan2(toe.x, toe.z);
    const flipped = Math.abs(yaw) > Math.PI / 2;
    if (flipped) yaw -= Math.sign(yaw) * Math.PI;
    const settled = FOOT_YAW * Math.tanh(yaw / FOOT_YAW);
    local[s + "foot"] = new Quaternion().setFromAxisAngle(Y, settled)
      .multiply(new Quaternion().setFromAxisAngle(X, BOOT - Math.PI / 2));
    report[s] = { flipped, yaw: deg(yaw), settled: deg(settled), pitch: deg(Math.acos(Math.max(-1, Math.min(1, toe.y)))) };
  }
  return { pose: { root: pose.root, local }, report };
}

/** Each ski: its shin, its direction, and that direction's part across the shin. */
export function skis(J) {
  return ["l", "r"].map((s) => {
    const shin = sub(J[s + "knee"], J[s + "ankle"]).normalize();
    const dir = sub(J[s + "toe"], J[s + "ankle"]).normalize();
    const flat = across(dir, shin);
    return { shin, dir, flat, trust: flat.length() };
  });
}

/**
 * The stance frame of joint positions given in any frame, feet already settled.
 * `up` picks how the snow's normal is found:
 *   "flat"  the skis are taken as flat on the snow: up is the mean shin,
 *           squared to the skis. Smooth in the pose, with no thresholds, so
 *           this is the frame blends are solved in.
 *   "feet"  both ankles are on the snow: up is square to the skis and to the
 *           ankle line. This is the one that sees edge angle and lean, but
 *           only a wide stance can say; it fades to "flat" as the feet close.
 * Returns { q, origin, quality } where q takes stance axes to the input frame.
 */
export function stanceFrame(J, { up = "flat" } = {}) {
  const [l, r] = skis(J);
  const shins = l.shin.clone().add(r.shin).normalize();
  // Forward: the mean of the two skis.
  let F = l.dir.clone().add(r.dir);
  // Skis pointing opposite ways say nothing: use the legs' own front, hip line × shins.
  const legs = new Vector3().crossVectors(sub(J.lhip, J.rhip), shins).normalize();
  const agree = F.length() / 2;
  if (agree < 1e-3) F = legs.clone();
  F.normalize();

  const ankles = sub(J.lankle, J.rankle);
  const width = across(ankles, F).length();
  const flat = across(shins, F).normalize();
  let N = flat, wide = 0;
  if (up === "feet") {
    const snow = new Vector3().crossVectors(F, ankles).normalize();
    // Crossed legs, or a snow plane the shins lie in, can't be right.
    wide = smoothstep(...STANCE, width) * smoothstep(0, 0.35, snow.dot(flat));
    N = snow.multiplyScalar(wide).addScaledVector(flat, 1 - wide).normalize();
  }
  F = across(F, N).normalize();
  const x = new Vector3().crossVectors(N, F);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, N, F));
  const origin = J.lankle.clone().add(J.rankle).multiplyScalar(0.5);
  return { q, origin, quality: { wide, width, facing: F.dot(legs) } };
}

const IDENTITY = new Quaternion();

/**
 * The root of a pose: the pelvis' orientation in the stance frame. It is never
 * stored or blended on its own. It follows from the body every time: the flat
 * stance frame of the local rotations, turned by `pose.stance`. That
 * correction is the one thing not read off the body at this instant: for a
 * pose tagged to stand with both feet on the snow it is the roll from the
 * flat frame to that one (see stanceCorrection); otherwise identity. It blends
 * like any other rotation.
 */
export function solveRoot(pose) {
  const { q, quality } = stanceFrame(forward({ root: IDENTITY, local: pose.local }));
  if (pose.stance) q.multiply(pose.stance);
  return { root: q.invert().normalize(), quality };
}

/** The correction that stands these local rotations in the `up` kind of frame. */
export function stanceCorrection(local, up = "flat") {
  if (up === "flat") return new Quaternion();
  const J = forward({ root: IDENTITY, local });
  return stanceFrame(J).q.invert().multiply(stanceFrame(J, { up }).q).normalize();
}

// How far a boot lets the ski pitch on the shin, either side of BOOT. Wider
// than a real boot flexes: the lift's shins are not that good, and a ski on
// the snow matters more here than an honest ankle (which physics will hold
// near rigid anyway).
const ANKLE = [(45 * Math.PI) / 180, (100 * Math.PI) / 180];

/**
 * Lay both skis on the snow. settleFeet gives each ski its heading and the
 * boot's stock pitch; but two shins that lean differently then point two skis
 * at different slopes. Here each ski is dropped into the pose's own snow
 * plane (the `up` kind of stance frame), as far as the ankle allows.
 * Returns { local, stance }: the new foot rotations and the stance correction.
 */
export function plantSkis(local, up = "flat") {
  const J = forward({ root: IDENTITY, local });
  const R = worldRotations({ root: IDENTITY, local });
  const N = Y.clone().applyQuaternion(stanceFrame(J, { up }).q);
  const out = { ...local };
  for (const s of ["l", "r"]) {
    const shin = sub(J[s + "knee"], J[s + "ankle"]).normalize();
    const dir = sub(J[s + "toe"], J[s + "ankle"]).normalize();
    let ski = across(dir, N);
    if (ski.lengthSq() < 1e-6) ski = dir.clone();
    ski.normalize();
    // Keep the ankle in range: turn the ski toward or away from the shin, in the plane of the two.
    const flat = across(ski, shin);
    if (flat.lengthSq() > 1e-6) {
      const pitch = Math.min(ANKLE[1], Math.max(ANKLE[0], ski.angleTo(shin)));
      ski = flat.normalize().multiplyScalar(Math.sin(pitch)).addScaledVector(shin, Math.cos(pitch));
    }
    // The ski's normal stays in the plane of the shin and the ski: a boot can't roll.
    const y = across(shin, ski).normalize();
    const x = new Vector3().crossVectors(y, ski);
    const world = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, ski));
    out[s + "foot"] = R[s + "shin"].clone().invert().multiply(world).normalize();
  }
  return { local: out, stance: stanceCorrection(out, up) };
}

/**
 * Velocity-free numbers read off joints that are already in the stance frame.
 * Angles in degrees; positive lean/edge/turn is toward the skier's left,
 * which is a left turn.
 */
export function features(J) {
  const knee = (s) => 180 - deg(sub(J[s + "hip"], J[s + "knee"]).angleTo(sub(J[s + "ankle"], J[s + "knee"])));
  const hip = (s) => deg(sub(J[s + "knee"], J[s + "hip"]).angleTo(sub(J.pelvis, J.neck)));
  const [l, r] = skis(J);
  // Roll of a ski about the forward axis: its normal is the shin squared to it.
  const edge = (k) => { const n = across(k.shin, k.dir.clone().normalize()); return deg(Math.atan2(n.x, n.y)); };
  const spine = sub(J.neck, J.pelvis).normalize();
  const hips = sub(J.lhip, J.rhip).normalize(), shoulders = sub(J.lshoulder, J.rshoulder).normalize();
  const p = J.pelvis;
  const lean = deg(Math.atan2(p.x, p.y));
  const f = {
    kneeL: knee("l"), kneeR: knee("r"),
    hipL: hip("l"), hipR: hip("r"),
    edgeL: edge(l), edgeR: edge(r),
    lean, // pelvis off the feet, sideways
    height: p.y, // pelvis above the ankles, along the snow normal
    fore: p.z, // pelvis ahead of the ankles
    width: Math.abs(J.lankle.x - J.rankle.x),
    lead: J.lankle.z - J.rankle.z, // left foot ahead
    lift: J.lankle.y - J.rankle.y,
    pitch: deg(Math.atan2(spine.z, spine.y)), // torso forward of the snow normal
    roll: deg(Math.asin(Math.max(-1, Math.min(1, spine.x)))), // torso tipped left
    counter: deg(Math.atan2(hips.z, hips.x)), // pelvis turned: + is left hip forward (facing right)
    twist: deg(Math.atan2(shoulders.z, shoulders.x)) - deg(Math.atan2(hips.z, hips.x)),
    splay: deg(Math.atan2(l.dir.x, l.dir.z) - Math.atan2(r.dir.x, r.dir.z)), // + is a V, tips apart
    hands: (J.lwrist.y + J.rwrist.y) / 2 - p.y,
  };
  f.knee = (f.kneeL + f.kneeR) / 2;
  f.edge = (f.edgeL + f.edgeR) / 2;
  // Left knee more bent than the right: the left leg is the inside one.
  f.inside = f.kneeL - f.kneeR;
  // Hips inside the turn and torso level: lean minus torso roll.
  f.angulation = f.lean - f.roll;
  return f;
}
