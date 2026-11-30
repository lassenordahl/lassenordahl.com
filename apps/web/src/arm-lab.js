// Arm lab: the robot arm on its own, for working on its shape and joints.
// Local dev only (see bundler/webpack.dev.js).

import "./style.css";
import "./arm-lab.css";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createArm } from "./arm/arm.js";
import { createOutlineView, tagSurfaces } from "./arm/outline.js";
import { HOME } from "./arm/spec.js";

const scene = new THREE.Scene();
const arm = createArm();
scene.add(arm.root);

// Something for the arm camera to look at: a floor tile and a frame standing
// where the site content will float.
const prop = (geometry, position) => {
  const m = new THREE.Mesh(tagSurfaces(geometry), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  m.position.set(...position);
  scene.add(m);
  return m;
};
prop(new THREE.BoxGeometry(1.2, 0.01, 1.2), [0, -0.005, 0]);
prop(new THREE.BoxGeometry(0.02, 0.45, 0.7), [1.5, 0.7, 0]);

// --- views ------------------------------------------------------------------

const mainCanvas = document.getElementById("lab-view");
const main = createOutlineView(mainCanvas);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
camera.position.set(1.5, 0.95, 1.9);
const controls = new OrbitControls(camera, mainCanvas);
controls.target.set(0.25, 0.5, 0);
controls.enableDamping = true;
controls.minDistance = 0.4;
controls.maxDistance = 8;

const headCanvas = document.getElementById("lab-head-view");
const head = createOutlineView(headCanvas);

// --- joint axes overlay -------------------------------------------------------

const overlay = new THREE.Scene();
const axisMaterial = new THREE.LineDashedMaterial({
  color: 0x888888,
  dashSize: 0.02,
  gapSize: 0.015,
  depthTest: false,
});
const axisLines = arm.joints.map(() => {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const line = new THREE.Line(g, axisMaterial);
  line.frustumCulled = false;
  overlay.add(line);
  return line;
});
let showAxes = false;

const updateAxes = () => {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const d = new THREE.Vector3();
  arm.joints.forEach((j, i) => {
    j.group.getWorldPosition(p);
    j.group.getWorldQuaternion(q);
    d.copy(j.axis).applyQuaternion(q).multiplyScalar(0.3);
    const pos = axisLines[i].geometry.attributes.position;
    pos.setXYZ(0, p.x - d.x, p.y - d.y, p.z - d.z);
    pos.setXYZ(1, p.x + d.x, p.y + d.y, p.z + d.z);
    pos.needsUpdate = true;
    axisLines[i].computeLineDistances();
  });
};

// --- panel --------------------------------------------------------------------

const angles = [...HOME];
const toDeg = (r) => Math.round((r * 180) / Math.PI);
const rows = [];
const jointsEl = document.getElementById("lab-joints");

arm.joints.forEach((j, i) => {
  const row = document.createElement("label");
  row.className = "lab-joint";
  const name = document.createElement("span");
  name.textContent = j.name;
  const input = document.createElement("input");
  input.type = "range";
  input.min = toDeg(j.min);
  input.max = toDeg(j.max);
  input.step = 1;
  const out = document.createElement("output");
  input.addEventListener("input", () => {
    angles[i] = (Number(input.value) * Math.PI) / 180;
    apply();
  });
  row.append(name, input, out);
  jointsEl.append(row);
  rows.push({ input, out });
});

function apply() {
  arm.setAngles(angles);
  rows.forEach(({ input, out }, i) => {
    input.value = toDeg(angles[i]);
    out.textContent = `${toDeg(angles[i])}°`;
  });
}

document.getElementById("lab-home").addEventListener("click", () => {
  HOME.forEach((a, i) => (angles[i] = a));
  apply();
});
document.getElementById("lab-zero").addEventListener("click", () => {
  angles.fill(0);
  apply();
});
const axesBtn = document.getElementById("lab-axes");
axesBtn.addEventListener("click", () => {
  showAxes = !showAxes;
  axesBtn.setAttribute("aria-pressed", String(showAxes));
});

// A pose and viewpoint can be given in the URL, for comparing shots:
// /arm-lab?pose=0,25,20,0,-45,0&cam=1.5,0.95,1.9&target=0.25,0.5,0
const params = new URLSearchParams(window.location.search);
if (params.has("pose")) {
  params.get("pose").split(",").forEach((d, i) => (angles[i] = (Number(d) * Math.PI) / 180));
}
if (params.has("cam")) camera.position.set(...params.get("cam").split(",").map(Number));
if (params.has("target")) controls.target.set(...params.get("target").split(",").map(Number));

apply();

// --- loop ---------------------------------------------------------------------

const resize = () => {
  main.resize();
  head.resize();
  camera.aspect = mainCanvas.clientWidth / mainCanvas.clientHeight;
  camera.updateProjectionMatrix();
  arm.head.aspect = headCanvas.clientWidth / headCanvas.clientHeight;
  arm.head.updateProjectionMatrix();
};
window.addEventListener("resize", resize);
resize();

const tick = () => {
  controls.update();
  scene.updateMatrixWorld();
  if (showAxes) updateAxes();
  main.render(scene, camera, { overlay: showAxes ? overlay : null });
  head.render(scene, arm.head);
  requestAnimationFrame(tick);
};
tick();

// Handy from the console while modelling.
window.arm = arm;
