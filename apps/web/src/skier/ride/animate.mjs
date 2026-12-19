// What the body is doing, from what the rider is doing.
//
// The rider (rider.mjs) says where the skier is and how hard they are turning;
// this picks poses from the library (../pose/) and blends between them, then
// fixes up the legs so both skis run parallel and both feet reach the snow.
// Output is joint positions in the stance frame (+x the skier's left, +y off
// the snow, +z where the skis point, origin between the ankles), in metres.
//
// The pose keys are listed per style below; ../pose/tags.mjs says what each
// one is. Left-turn poses are listed; a right turn uses the mirror image.
import { blend } from "../pose/library.mjs";
import { mirrorKey } from "../pose/library.mjs";
import { solveRoot } from "../pose/frame.mjs";
import { forward, LENGTHS } from "../pose/skeleton.mjs";

// Per style: neutral stances, then left-turn poses by phase. Several per
// phase, so consecutive turns do not repeat the same shape.
export const STYLES = {
  race: {
    neutral: ["15s", "48s"],
    init: ["18m", "09m", "10m"],
    apex: ["16", "11", "12", "19m", "21m", "13m", "22m", "14m"],
    release: ["20"],
  },
  allMountain: {
    neutral: ["41s", "45s", "49s", "48s", "50s"],
    init: ["46", "36", "47m", "18m"],
    apex: ["38", "43", "12", "16"],
    release: ["37", "20"],
  },
  powder: {
    neutral: ["07s", "03s", "01s"],
    init: ["05", "42", "46"],
    apex: ["02", "43", "38"],
    release: ["06", "07m", "03"],
  },
};
const KEY = {
  stand: "49s", tuck: "40s", crouch: "31s", takeoff: "26", land: ["27", "32"],
  air: ["33", "29", "35"], slide: "04m", // 04 is a slash to the right; its mirror is the left one
  skate: ["24", "41s", "51m", "41s", "51", "41s", "24m", "41s"], push: "23", backseat: "06",
};

// Clearing a race gate, pole on the left: the reach, then the hit. Authored skeletons
// (scripts/author-gate-poses.mjs): slalom after Mikaela Shiffrin's cross-block, giant slalom after
// Ted Ligety's forearm-first line through a panel.
export const GATE = { slalom: ["52", "53"], gs: ["54", "55"] };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Ankle above the ski's base, and limits on where a boot can be.
export const ANKLE_HEIGHT = 0.11;
const WIDTH = [0.2, 0.42];
const LEAD = 0.32;
const LEG = LENGTHS.thigh + LENGTHS.shin;
const UPPER = ["pelvis", "lhip", "rhip", "neck", "head", "lshoulder", "rshoulder", "lelbow", "relbow", "lwrist", "rwrist"];
const TRUNK = ["neck", "head", "lshoulder", "rshoulder", "lelbow", "relbow", "lwrist", "rwrist"];
// Posture. The library's poses are racers folded over their skis, and the stance frame is square to the
// slope, so on a pitch the skier would dive downhill. These stand them up.
const STAND = 0.62; // share of the slope's pitch the body leans back out of, toward upright (0 square to the snow, 1 plumb)
const LEAN_MAX = [0.42, 1.15]; // most the trunk may lean forward of that, radians: skiing, and in a full tuck
const HEAD_UP = 0.85; // how far the head is brought level, whatever the trunk is doing

/** Turn the named joints about the left-right axis through `pivot` by `angle` (positive tips the top forward). */
function pitchAbout(J, names, pivot, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (const k of names) {
    const y = J[k].y - pivot.y, z = J[k].z - pivot.z;
    J[k].y = pivot.y + y * c - z * s;
    J[k].z = pivot.z + y * s + z * c;
  }
}

export function createAnimator(library) {
  const P = library.poses;
  const get = (key, right) => P[right ? mirrorKey(key) : key] || P[key] || P["15s"];
  let shown = null;
  let turn = 0; // counts turns, to walk the variant lists
  let wasTurning = false;
  let release = 0;
  let lastEdge = 0;
  let airPick = 0;
  let airSide = false;
  let landPick = 0;
  let wasGrounded = true;

  const pick = (list, i) => list[((i % list.length) + list.length) % list.length];

  function target(s, style, cue) {
    const S = STYLES[style] || STYLES.allMountain;
    const deep = clamp(s.sink / 0.2, 0, 1);
    const St = deep > 0.5 && style !== "powder" ? STYLES.powder : S;
    const right = s.edge > 0 || (Math.abs(s.edge) < 0.02 && s.turnSign > 0);
    const moving = smooth(1.2, 5, s.speed);

    if (!s.grounded) {
      // The side is chosen once per jump (and again only for a real spin): following the sign of a
      // spin rate that hovers round zero swapped the legs back and forth, a walk in mid-air.
      if (Math.abs(s.spinRate) > 1.5) airSide = s.spinRate < 0;
      const pop = get(KEY.takeoff, false), air = get(pick(KEY.air, airPick), airSide);
      const t = smooth(0.05, 0.3, s.airTime);
      let pose = blend(pop, air, t);
      if (s.tuck > 0.05) pose = blend(pose, get(KEY.air[0], false), s.tuck * 0.8);
      return pose;
    }

    let neutral = blend(get(KEY.stand, false), get(pick(St.neutral, turn >> 1), false), moving);
    let pose = neutral;
    const I = Math.abs(s.edge) * (0.35 + 0.65 * moving);
    if (I > 0.02) {
      const init = get(pick(St.init, turn), right), apex = get(pick(St.apex, turn), right);
      pose = I < 0.4 ? blend(neutral, init, I / 0.4) : blend(init, apex, (I - 0.4) / 0.6);
    }
    if (release > 0.02) pose = blend(pose, get(pick(St.release, turn), !right), release * 0.55 * moving);
    if (s.slide > 0.03 || s.skid > 0.25) {
      const side = s.beta > 0; // travel left of the skis: skis thrown right
      pose = blend(pose, get(KEY.slide, side), Math.max(s.slide, (s.skid - 0.25) * 0.8) * (0.4 + 0.6 * moving));
    }
    if (s.pushing > 0.03) {
      const ph = (s.skatePhase / (Math.PI * 2)) * 2; // two pushes a cycle
      const i = Math.floor(ph) * 2, u = ph - Math.floor(ph);
      const a = get(pick(KEY.skate, i), false), b = get(pick(KEY.skate, i + 1), false), c = get(pick(KEY.skate, i + 2), false);
      const sk = u < 0.55 ? blend(a, b, smooth(0.25, 0.55, u)) : blend(b, c, smooth(0.55, 1, u));
      pose = blend(pose, sk, s.pushing * (1 - s.slide));
    }
    if (s.poling > 0.03) pose = blend(pose, get(KEY.push, false), s.poling * 0.9);
    if (s.tuck > 0.02) pose = blend(pose, get(s.crouchTime > 0 ? KEY.crouch : KEY.tuck, false), s.tuck * 0.9);
    if (s.landT < 0.4) pose = blend(pose, get(pick(KEY.land, landPick), false), (1 - smooth(0.08, 0.4, s.landT)) * 0.85);
    if (s.stumble > 0 || Math.abs(s.backseat) > 0.05) {
      pose = blend(pose, get(KEY.backseat, s.turnSign > 0), clamp(Math.max(s.stumble * 1.2, Math.abs(s.backseat)), 0, 0.8));
    }
    // A gate coming: reach for it, then block it. A pole about to go under the skis is braced for, not punched.
    if (cue && cue.w > 0.02 && GATE[cue.kind]) {
      const [reach, hit] = GATE[cue.kind];
      const shape = blend(get(reach, cue.right), get(hit, cue.right), clamp(cue.punch, 0, 1));
      pose = blend(pose, shape, clamp(cue.w, 0, 1) * (cue.how === "over" ? 0.5 : 0.92));
    }
    return pose;
  }

  /**
   * Advance and return { J, drop }: J the joints as Vector3 in the stance
   * frame; `drop` how far the upper body was lowered to keep the legs in reach.
   * footLift(side) -> metres the snow under that foot sits above the stance
   * plane (so each foot can find its own ground); omit in the air.
   * up: straight up, in the stance frame ([x, y, z]); the body stands toward it.
   * cue: a race gate about to be met, { w, punch, right, kind, how } (mountain/skier.mjs); omit for none.
   */
  function update(s, style, dt, footLift, up = [0, 1, 0], cue = null) {
    // Turn bookkeeping: a new turn picks the next variants; coming off an edge fires a release.
    const turning = Math.abs(s.edge) > 0.12;
    if (turning && !wasTurning) turn++;
    if ((!turning && wasTurning) || s.edge * lastEdge < 0) release = 1;
    wasTurning = turning;
    lastEdge = s.edge;
    release = Math.max(0, release - dt * 3.2);
    if (s.grounded !== wasGrounded) {
      if (!s.grounded) { airPick++; airSide = s.spinRate < 0; }
      else landPick++;
      wasGrounded = s.grounded;
    }

    const want = target(s, style, cue);
    // A block is thrown, not eased into.
    const tau = !s.grounded ? 0.1 : s.landT < 0.3 || (cue && cue.w > 0.3) ? 0.06 : 0.12;
    shown = shown ? blend(shown, want, 1 - Math.exp(-dt / tau)) : { local: { ...want.local }, stance: want.stance.clone() };

    const root = solveRoot(shown).root;
    const J = forward({ root, local: shown.local });
    const mid = J.lankle.clone().add(J.rankle).multiplyScalar(0.5);
    for (const k in J) J[k].sub(mid);

    // --- feet: where a pair of boots can be, each on its own snow ---
    let w = J.lankle.x - J.rankle.x;
    const width = clamp(Math.abs(w), WIDTH[0], WIDTH[1]) * (w < 0 ? -1 : 1) || WIDTH[0];
    const lead = clamp(J.lankle.z - J.rankle.z, -LEAD, LEAD);
    const lift = clamp(J.lankle.y - J.rankle.y, -0.25, 0.25) * (s.grounded ? 0.35 : 1);
    const pose = { l: J.lankle.clone(), r: J.rankle.clone() };
    J.lankle.set(width / 2, lift / 2, lead / 2);
    J.rankle.set(-width / 2, -lift / 2, -lead / 2);
    if (s.grounded && footLift) {
      J.lankle.y += clamp(footLift("l", J.lankle), -0.45, 0.5);
      J.rankle.y += clamp(footLift("r", J.rankle), -0.45, 0.5);
    }

    // --- body: sat down by load, back by a bad landing, then lowered until both legs reach ---
    const squat = s.grounded ? clamp((s.load - 1) * 0.1, -0.03, 0.22) : 0;
    const back = -0.16 * s.backseat;
    for (const k of UPPER) { J[k].y -= squat; J[k].z += back; }

    // --- posture: stand up out of the slope, unfold the trunk, level the head ---
    if (s.grounded) {
      const pitch = Math.atan2(up[2], up[1]); // negative pointing downhill
      pitchAbout(J, UPPER, { y: 0, z: 0 }, clamp(STAND * pitch, -0.5, 0.5));
    }
    const spine = J.neck.clone().sub(J.pelvis);
    const lean = Math.atan2(spine.z, spine.y);
    const most = LEAN_MAX[0] + (LEAN_MAX[1] - LEAN_MAX[0]) * clamp(Math.max(s.tuck, s.grounded ? 0 : 0.5), 0, 1);
    if (lean > most) pitchAbout(J, TRUNK, J.pelvis, -(lean - most) * 0.85);
    {
      const head = J.head.clone().sub(J.neck), len = head.length();
      // Level, and a little ahead of plumb: looking down the hill.
      head.normalize().multiplyScalar(1 - HEAD_UP);
      head.x += HEAD_UP * up[0];
      head.y += HEAD_UP * up[1];
      head.z += HEAD_UP * (up[2] + 0.12);
      J.head.copy(J.neck).addScaledVector(head.normalize(), len);
    }
    let drop = 0;
    for (const side of ["l", "r"]) {
      const d = J[side + "hip"].distanceTo(J[side + "ankle"]);
      if (d > LEG * 0.985) drop = Math.max(drop, d - LEG * 0.985);
    }
    if (drop > 0) for (const k of UPPER) J[k].y -= drop * 1.15;

    // --- knees: two-bone IK, bending the way the pose's knee did ---
    for (const side of ["l", "r"]) {
      const hip = J[side + "hip"], ankle = J[side + "ankle"];
      const hint = J[side + "knee"].clone().sub(pose[side]).add(ankle); // the pose's knee, carried with the foot
      const axis = ankle.clone().sub(hip);
      const d = Math.min(axis.length(), LEG * 0.999);
      axis.normalize();
      const a = (LENGTHS.thigh ** 2 - LENGTHS.shin ** 2 + d * d) / (2 * d);
      const r = Math.sqrt(Math.max(0, LENGTHS.thigh ** 2 - a * a));
      const out = hint.sub(hip);
      out.addScaledVector(axis, -out.dot(axis));
      if (out.lengthSq() < 1e-6) out.set(0, 0, 1).addScaledVector(axis, -axis.z);
      out.normalize();
      J[side + "knee"].copy(hip).addScaledVector(axis, a).addScaledVector(out, r);
      // --- skis: parallel, along the stance frame's forward ---
      J[side + "toe"].set(ankle.x, ankle.y, ankle.z + LENGTHS.foot);
    }
    return { J, drop: drop + squat };
  }

  function reset() {
    shown = null;
    release = 0;
    wasTurning = false;
    wasGrounded = true;
  }

  return { update, reset };
}
