// The lowest-fidelity skier: a box per bone plus boxes for the head, elbows,
// knees and feet, driven by the joint positions in
// static/tools/ski/poses/poses.json. Units are metres on a 1.8 m body; scale the
// returned group to place it in a map (the mountain's trees are 0.15-0.43 units).
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { skiOf } from "./ski/ski.mjs";
import { skiGeometry } from "./ski/mesh-three.mjs";
import { paintedMaterial } from "./paint.mjs";

// Edge rounding as a share of a box's thinnest side.
const ROUND = 0.25;
const roundedBoxes = new Map();
// One rounded box per size, shared by every skier. Built at the part's real
// size so the corners stay round instead of stretching with the part.
function roundedBox(w, l, d) {
  const key = [w, l, d].map((n) => n.toFixed(3)).join();
  if (!roundedBoxes.has(key)) roundedBoxes.set(key, new RoundedBoxGeometry(w, l, d, 3, ROUND * Math.min(w, l, d)));
  return roundedBoxes.get(key);
}

const COLORS = {
  jacket: 0xff5a1f,
  pants: 0xb8622b,
  helmet: 0xf2f2f2,
  boot: 0xcfcfcf,
  left: 0xffffff, // joints and skeleton: left white, right yellow, as on the photo overlay
  right: 0xffd400,
  ski: 0xf2d14b,
  pole: 0x999999,
  hat: 0x2f6fd0,
  block: 0xff5a1f,
};

// Segment: [from joint, to joint, width, depth, colour]. Width runs across the
// body (shoulder line), depth front to back.
const LIMBS = [
  ["lshoulder", "lelbow", 0.1, 0.1, "jacket"],
  ["rshoulder", "relbow", 0.1, 0.1, "jacket"],
  ["lelbow", "lwrist", 0.085, 0.085, "jacket"],
  ["relbow", "rwrist", 0.085, 0.085, "jacket"],
  ["lhip", "lknee", 0.15, 0.15, "pants"],
  ["rhip", "rknee", 0.15, 0.15, "pants"],
  ["lknee", "lankle", 0.12, 0.12, "pants"],
  ["rknee", "rankle", 0.12, 0.12, "pants"],
];

// Boxes on the joints between the two halves of each limb.
const JOINTS = [
  ["lelbow", "lshoulder", "lwrist", 0.13, "left"],
  ["relbow", "rshoulder", "rwrist", 0.13, "right"],
  ["lknee", "lhip", "lankle", 0.17, "left"],
  ["rknee", "rhip", "rankle", 0.17, "right"],
];

// The bones drawn as lines, matching poses.json `bones`.
const BONES = [["pelvis", "lhip"], ["pelvis", "rhip"], ["lhip", "lknee"], ["rhip", "rknee"],
  ["lknee", "lankle"], ["rknee", "rankle"], ["lankle", "ltoe"], ["rankle", "rtoe"],
  ["pelvis", "neck"], ["neck", "head"], ["neck", "lshoulder"], ["neck", "rshoulder"],
  ["lshoulder", "lelbow"], ["rshoulder", "relbow"], ["lelbow", "lwrist"], ["relbow", "rwrist"]];

const FOOT = { back: 0.08, ahead: 0.22, width: 0.11, height: 0.1 };
// The ski is the default preset of ./ski/ (all-mountain, 1.77 m), one
// geometry shared by every skier. `ahead`: the chord centre's lead on the
// ankle; `thick`: the old box ski's thickness, which still sets the base
// plane (thick/2 below the sole line) and the boot's height.
const SKI = { thick: 0.025, ahead: 0.12 };
const SKI_SHAPE = skiOf("allMountain");
let skiShared;
const skiMesh = () => skiShared || (skiShared = skiGeometry(SKI_SHAPE));
const POLE = { length: 1.15, thick: 0.02 };

const v = () => new THREE.Vector3();
const at = (pose, name, out = v()) => out.fromArray(pose.joints[name]);

// Lay a box from `from` to `to` (its local y) with local x leaning toward
// `across`. The first call sizes the part's rounded box; later calls only
// stretch it by what differs, which is nothing for the canonical skeleton.
function place(mesh, from, to, width, depth, across) {
  const y = v().subVectors(to, from);
  const length = y.length() || 1e-4;
  y.divideScalar(length);
  let x = v().copy(across ?? new THREE.Vector3(1, 0, 0));
  x.addScaledVector(y, -x.dot(y));
  if (x.lengthSq() < 1e-6) x.set(0, 0, 1).addScaledVector(y, -y.z);
  x.normalize();
  const z = v().crossVectors(x, y);
  if (!mesh.userData.size) {
    mesh.userData.size = [width, length, depth];
    mesh.geometry = roundedBox(width, length, depth);
  }
  const [w, l, d] = mesh.userData.size;
  mesh.matrix.makeBasis(x, y, z);
  mesh.matrix.scale(new THREE.Vector3(width / w, length / l, depth / d));
  mesh.matrix.setPosition(v().addVectors(from, to).multiplyScalar(0.5));
  mesh.matrixWorldNeedsUpdate = true;
}

export function createSkier() {
  const group = new THREE.Group();
  const box = roundedBox(1, 1, 1);
  const materials = Object.fromEntries(
    // Painted, like the mountain's cabins: brush strokes, an ink line, flat tones of light (paint.mjs).
    Object.entries(COLORS).map(([k, c], i) => [k, paintedMaterial(c, { seed: i + 1 })]),
  );
  const part = (color) => {
    const mesh = new THREE.Mesh(box, materials[color]);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };
  const parts = {
    torso: part("jacket"),
    hips: part("pants"),
    head: part("helmet"),
    limbs: LIMBS.map((l) => part(l[4])),
    joints: JOINTS.map((j) => part(j[4])),
    feet: [part("boot"), part("boot")],
    skis: [part("ski"), part("ski")],
    poles: [part("pole"), part("pole")],
    hat: part("hat"),
    block: part("block"),
  };
  // The single box changes size with every pose, so it stays a unit box
  // scaled to fit, with a fixed rounding.
  parts.block.geometry = new RoundedBoxGeometry(1, 1, 1, 3, 0.07);
  parts.block.userData.size = [1, 1, 1];
  for (const ski of parts.skis) ski.geometry = skiMesh();
  const meshes = [...group.children];

  // Skeleton lines, drawn through the boxes so both read at once.
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BONES.length * 6), 3));
  const colors = new Float32Array(BONES.length * 6);
  BONES.forEach(([, b], i) => {
    const c = new THREE.Color(b[0] === "r" ? COLORS.right : COLORS.left);
    colors.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
  });
  lineGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const skeleton = new THREE.LineSegments(lineGeometry,
    new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }));
  skeleton.renderOrder = 10;
  skeleton.frustumCulled = false;
  group.add(skeleton);

  let mode = "segments";
  let skisVisible = [true, true];
  // Gear that can come off: poles, and a hat nobody wears unless asked.
  let polesVisible = true, hatVisible = false;

  // `settled`: the ankle->toe directions are already the skis as they should
  // lie (the pose layer in ./pose/ has dealt with them), so use them as given
  // instead of pulling them together and setting them 70° off the shin.
  function pose(p, { settled = false } = {}) {
    const J = (n) => at(p, n);
    const shoulders = v().subVectors(J("rshoulder"), J("lshoulder"));
    const hipsAxis = v().subVectors(J("rhip"), J("lhip"));
    const pelvis = J("pelvis"), neck = J("neck");
    const up = v().subVectors(neck, pelvis).normalize();

    // Torso from a little below the hips to the shoulder line.
    place(parts.torso, v().copy(pelvis).addScaledVector(up, 0.05), neck, 0.38, 0.22, shoulders);
    place(parts.hips, v().copy(pelvis).addScaledVector(up, -0.08), v().copy(pelvis).addScaledVector(up, 0.08), 0.32, 0.2, hipsAxis);
    const head = J("head"), headUp = v().subVectors(head, neck).normalize();
    place(parts.head, v().copy(head).addScaledVector(headUp, -0.12), v().copy(head).addScaledVector(headUp, 0.12), 0.22, 0.24, shoulders);
    place(parts.hat, v().copy(head).addScaledVector(headUp, 0.07), v().copy(head).addScaledVector(headUp, 0.2), 0.25, 0.27, shoulders);
    LIMBS.forEach(([a, b, w, d], i) => place(parts.limbs[i], J(a), J(b), w, d, shoulders));
    // Joint boxes sit square to the bone above them.
    JOINTS.forEach(([name, above, , size], i) => {
      const c = J(name), along = v().subVectors(c, J(above)).normalize();
      place(parts.joints[i], v().copy(c).addScaledVector(along, -size / 2), v().copy(c).addScaledVector(along, size / 2), size, size, shoulders);
    });

    const down = v().addVectors(J("lankle"), J("rankle")).multiplyScalar(0.5).sub(neck).normalize();
    // Foot direction is the noisiest thing the detector gives. Skis mostly run
    // together, so pull each one most of the way toward the pair's average.
    const feet = ["l", "r"].map((s) => v().subVectors(J(s + "toe"), J(s + "ankle")).normalize());
    const together = v().addVectors(feet[0], feet[1]).normalize();
    const forward = v().crossVectors(up, hipsAxis).normalize();
    ["l", "r"].forEach((s, i) => {
      const ankle = J(s + "ankle"), knee = J(s + "knee");
      let shin = v().subVectors(knee, ankle).normalize();
      // A boot holds the ski about 70° off the shin. Keep only the foot
      // reading's part across the shin; if there's none, use the body's front.
      const ahead = v().copy(feet[i]);
      if (!settled) {
        ahead.multiplyScalar(0.35).addScaledVector(together, 0.65).normalize();
        ahead.addScaledVector(shin, -ahead.dot(shin));
        if (ahead.lengthSq() < 0.04) ahead.copy(forward).addScaledVector(shin, -forward.dot(shin));
        ahead.normalize().multiplyScalar(Math.sin(1.22)).addScaledVector(shin, Math.cos(1.22)).normalize();
      }
      // Ski "up" is the shin, squared off against the ski.
      shin = v().copy(shin).addScaledVector(ahead, -shin.dot(ahead)).normalize();
      const side = v().crossVectors(ahead, shin);
      const sole = v().copy(ankle).addScaledVector(shin, -0.1);
      // Ski frame: x along `ahead` from the boot centre (the mount sits
      // mountOffset from the chord centre), y up the shin from the base, z
      // across `side`.
      const ski = parts.skis[i];
      ski.matrix.makeBasis(ahead, shin, side);
      ski.matrix.setPosition(v().copy(sole).addScaledVector(ahead, SKI.ahead + SKI_SHAPE.mountOffset).addScaledVector(shin, -SKI.thick / 2));
      ski.matrixWorldNeedsUpdate = true;
      // Foot: heel to toe along the ski, sitting on it under the ankle.
      const foot = v().copy(ankle).addScaledVector(shin, -0.1 + SKI.thick / 2 + FOOT.height / 2);
      place(parts.feet[i], v().copy(foot).addScaledVector(ahead, -FOOT.back), v().copy(foot).addScaledVector(ahead, FOOT.ahead), FOOT.width, FOOT.height, side);

      const wrist = J(s + "wrist"), elbow = J(s + "elbow");
      const fore = v().subVectors(wrist, elbow).normalize();
      const dir = v().copy(fore).multiplyScalar(0.3).add(down).normalize();
      place(parts.poles[i], v().copy(wrist).addScaledVector(dir, -0.08), v().copy(wrist).addScaledVector(dir, POLE.length), POLE.thick, POLE.thick, shoulders);
    });

    // One box: the body's bounds in its own frame (hips across, torso up).
    const x = v().copy(hipsAxis).normalize();
    const y = v().copy(up).addScaledVector(x, -up.dot(x)).normalize();
    const z = v().crossVectors(x, y);
    const lo = v().setScalar(Infinity), hi = v().setScalar(-Infinity), q = v();
    for (const name in p.joints) {
      at(p, name, q);
      const local = v().set(q.dot(x), q.dot(y), q.dot(z));
      lo.min(local); hi.max(local);
    }
    lo.subScalar(0.1); hi.addScalar(0.1);
    const size = v().subVectors(hi, lo), mid = v().addVectors(hi, lo).multiplyScalar(0.5);
    parts.block.matrix.makeBasis(x, y, z).scale(size);
    parts.block.matrix.setPosition(v().copy(x).multiplyScalar(mid.x).addScaledVector(y, mid.y).addScaledVector(z, mid.z));
    const line = lineGeometry.attributes.position;
    BONES.forEach(([a, b], i) => {
      line.setXYZ(2 * i, ...p.joints[a]);
      line.setXYZ(2 * i + 1, ...p.joints[b]);
    });
    line.needsUpdate = true;
    setMode(mode);
  }

  function setMode(next) {
    mode = next;
    for (const mesh of meshes) mesh.visible = (mesh === parts.block) === (mode === "block");
    if (mode !== "block") {
      parts.skis[0].visible = skisVisible[0];
      parts.skis[1].visible = skisVisible[1];
      parts.poles[0].visible = parts.poles[1].visible = polesVisible;
      parts.hat.visible = hatVisible;
    }
  }

  function showGear({ poles = polesVisible, hat = hatVisible } = {}) {
    polesVisible = !!poles;
    hatVisible = !!hat;
    setMode(mode);
  }

  function showSkis(left = true, right = left) {
    skisVisible = [!!left, !!right];
    if (mode !== "block") {
      parts.skis[0].visible = skisVisible[0];
      parts.skis[1].visible = skisVisible[1];
    }
  }

  function showSkeleton(on) {
    skeleton.visible = on;
  }

  // Lowest point of the visible body, for standing it on the snow.
  function floor() {
    group.updateMatrixWorld(true);
    let min = Infinity;
    const corner = v();
    for (const child of meshes) {
      if (!child.visible) continue;
      if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
      const { min: lo, max: hi } = child.geometry.boundingBox;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).applyMatrix4(child.matrix);
        min = Math.min(min, corner.y);
      }
    }
    return min;
  }

  return { group, pose, setMode, showSkis, showGear, showSkeleton, floor, colors: COLORS };
}
