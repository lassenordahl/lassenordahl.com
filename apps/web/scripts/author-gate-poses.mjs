// The four gate-clearing skeletons in static/tools/ski/poses/poses.json (52 to 55).
//
// Unlike poses 01 to 51 these were not lifted from a video frame. Each is
// built here from a description of the move: where the feet and pelvis are,
// which way the spine, hip line and shoulder line run, and where each arm
// points. Bone lengths are the canonical skeleton's, exactly. They are drawn
// after two racers' well-known ways through a gate, and marked `authored` and
// rig "hand" so nothing mistakes them for a measurement:
//
//   52, 53  Mikaela Shiffrin's slalom cross-block: the outside hand punches
//           the pole away across the body while the shins run over its foot.
//   54, 55  Ted Ligety's giant slalom line: hip to the snow, inside arm folded
//           in so the forearm and shoulder take the panel.
//
// All four are left turns (pole on the skier's left); the library mirrors them.
// Frame: +x the skier's left, +y off the snow, +z where the skis point.
//
// Run from apps/web: node scripts/author-gate-poses.mjs   (rewrites poses.json in place)
import { readFileSync, writeFileSync } from "node:fs";
import { Vector3 } from "three";

const file = new URL("../static/tools/ski/poses/poses.json", import.meta.url);
const V = (a) => new Vector3(...a);
const dir = (a) => V(a).normalize();
const L = { hip: 0.1, thigh: 0.44, shin: 0.43, foot: 0.14, spine: 0.52, head: 0.22, clavicle: 0.19, upperarm: 0.29, forearm: 0.26 };

// Where the knee is, given a hip and an ankle: on the circle both bones allow, as far forward as it goes.
function knee(hip, ankle) {
  const axis = ankle.clone().sub(hip), d = axis.length();
  if (d > L.thigh + L.shin) throw new Error(`leg cannot reach: ${d.toFixed(3)} m`);
  axis.normalize();
  const a = (L.thigh ** 2 - L.shin ** 2 + d * d) / (2 * d), r = Math.sqrt(L.thigh ** 2 - a * a);
  const out = V([0, 0.15, 1]);
  out.addScaledVector(axis, -out.dot(axis)).normalize();
  return hip.clone().addScaledVector(axis, a).addScaledVector(out, r);
}

function build({ width, lead, pelvis, hips, spine, shoulders, head, left, right }) {
  const J = {};
  J.lankle = V([width / 2, 0, lead / 2]);
  J.rankle = V([-width / 2, 0, -lead / 2]);
  J.ltoe = J.lankle.clone().add(V([0, 0, L.foot]));
  J.rtoe = J.rankle.clone().add(V([0, 0, L.foot]));
  J.pelvis = V(pelvis);
  const h = dir(hips);
  J.lhip = J.pelvis.clone().addScaledVector(h, L.hip);
  J.rhip = J.pelvis.clone().addScaledVector(h, -L.hip);
  J.lknee = knee(J.lhip, J.lankle);
  J.rknee = knee(J.rhip, J.rankle);
  J.neck = J.pelvis.clone().addScaledVector(dir(spine), L.spine);
  J.head = J.neck.clone().addScaledVector(dir(head), L.head);
  const s = dir(shoulders);
  J.lshoulder = J.neck.clone().addScaledVector(s, L.clavicle);
  J.rshoulder = J.neck.clone().addScaledVector(s, -L.clavicle);
  for (const [k, arm] of [["l", left], ["r", right]]) {
    J[k + "elbow"] = J[k + "shoulder"].clone().addScaledVector(dir(arm[0]), L.upperarm);
    J[k + "wrist"] = J[k + "elbow"].clone().addScaledVector(dir(arm[1]), L.forearm);
  }
  return J;
}

const SHIFFRIN = { athlete: "after Mikaela Shiffrin", source: "Authored by hand after her slalom cross-block. Not lifted from footage." };
const LIGETY = { athlete: "after Ted Ligety", source: "Authored by hand after his giant slalom line through a panel. Not lifted from footage." };

const POSES = [
  {
    id: "52-slalom", label: "Reaching for the pole", ...SHIFFRIN,
    // Between gates: tall, feet close, both hands driven forward, the outside (right) hand rising to punch.
    shape: {
      width: 0.26, lead: 0.06, pelvis: [0.2, 0.68, 0], hips: [1, -0.08, 0.1], spine: [-0.05, 0.86, 0.5],
      shoulders: [1, 0.02, -0.15], head: [0, 0.93, 0.36],
      left: [[0.3, -0.55, 0.78], [0.05, 0.15, 1]], right: [[-0.15, -0.3, 0.94], [0.25, 0.55, 0.8]],
    },
  },
  {
    id: "53-slalom", label: "Cross-block, shins over the pole", ...SHIFFRIN,
    // At the pole: hips inside, trunk upright over them, outside shoulder and fist punched across to the
    // pole's side, inside hand held low and forward out of the way.
    shape: {
      width: 0.28, lead: 0.12, pelvis: [0.4, 0.54, -0.02], hips: [0.96, -0.2, 0.18], spine: [-0.14, 0.8, 0.58],
      shoulders: [0.9, 0.08, -0.42], head: [0, 0.92, 0.38],
      left: [[0.35, -0.5, 0.79], [0, -0.4, 0.9]], right: [[0.5, -0.3, 0.81], [0.8, 0.3, 0.52]],
    },
  },
  {
    id: "54-gs", label: "Arm drawn in ahead of the panel", ...LIGETY,
    // Coming onto the panel: wide feet, long outside leg, inside shoulder dropping forward, inside arm folding in.
    shape: {
      width: 0.4, lead: 0.16, pelvis: [0.46, 0.47, -0.03], hips: [0.94, -0.28, 0.2], spine: [-0.2, 0.62, 0.76],
      shoulders: [0.86, -0.2, 0.3], head: [-0.05, 0.85, 0.52],
      left: [[0.15, -0.6, 0.78], [-0.2, 0.2, 0.96]], right: [[-0.55, -0.35, 0.76], [-0.2, -0.15, 0.97]],
    },
  },
  {
    id: "55-gs", label: "Through the panel, forearm first", ...LIGETY,
    // In the panel: hip a hand off the snow, inside forearm up in front of the chest taking the cloth,
    // outside arm reaching down the hill for balance.
    shape: {
      width: 0.42, lead: 0.2, pelvis: [0.56, 0.38, -0.05], hips: [0.92, -0.32, 0.22], spine: [-0.28, 0.52, 0.8],
      shoulders: [0.8, -0.38, 0.46], head: [-0.1, 0.8, 0.58],
      left: [[0.05, -0.45, 0.89], [-0.45, 0.45, 0.77]], right: [[-0.6, -0.25, 0.76], [-0.25, -0.1, 0.96]],
    },
  },
];

const round = (x) => Math.round(x * 1e4) / 1e4 || 0;
const data = JSON.parse(readFileSync(file, "utf8"));
const authored = new Set(POSES.map((p) => p.id));
data.poses = data.poses.filter((p) => !authored.has(p.id));
for (const { shape, ...meta } of POSES) {
  const J = build(shape);
  const joints = {}, image = {};
  for (const name of Object.keys(data.poses[0].joints)) {
    // Stored like the rest: pelvis at the origin, z toward a camera standing down the hill.
    joints[name] = J[name].clone().sub(J.pelvis).toArray().map(round);
    // And as that camera would see it, for the card on the poses page.
    image[name] = [round(0.42 + J[name].x * 0.55), round(0.88 - J[name].y * 0.55)];
  }
  data.poses.push({ ...meta, style: "racing", rig: "hand", authored: true, image, joints });
}
if (!data.about.includes("52 to 55")) {
  data.about += " Poses 52 to 55 are the exception: authored by hand (scripts/author-gate-poses.mjs) after how Mikaela Shiffrin and Ted Ligety clear a gate, with no frame behind them.";
}
writeFileSync(file, JSON.stringify(data));
console.log(`wrote ${POSES.length} authored poses; ${data.poses.length} in all`);
