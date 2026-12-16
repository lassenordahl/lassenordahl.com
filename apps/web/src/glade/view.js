import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { glade, constrainTarget } from "./terrain.mjs";

const status = document.querySelector("output");
function message(text) {
  status.textContent = text;
  status.hidden = !text;
}

async function start() {
  const scene = new THREE.Scene();
  let ground;
  try {
    const response = await fetch("./heights.bin");
    if (!response.ok) throw Error("Terrain HTTP " + response.status);
    ground = glade(new Float32Array(await response.arrayBuffer()));
  } catch (error) {
    message("Terrain unavailable. Check your connection and reload.");
    console.error(error);
    return;
  }
  scene.add(ground);

  const canvas = document.querySelector("canvas");
  const context = canvas.getContext("webgl2", { antialias: true });
  if (!context) {
    message("WebGL 2 is required. Try a compatible browser or device.");
    return;
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  camera.position.set(2.5, 7, 9);
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.65;
  controls.maxZoom = 15;
  constrainTarget(ground.geometry, controls.target, camera.position);
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.rotateSpeed = 0.65;
  controls.update();
  controls.saveState();

  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", () => {
    constrainTarget(ground.geometry, controls.target, camera.position);
    render();
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    message("Graphics interrupted. Waiting for recovery…");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    render();
    message("");
  });
  document.querySelector("button").onclick = () => {
    controls.reset();
    controls.update();
    render();
  };

  // A sphere around the initial pivot fits every orbit, including portrait.
  let radius = 0;
  const vertex = new THREE.Vector3();
  const positions = ground.geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    radius = Math.max(radius, vertex.distanceTo(controls.target));
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const unit = (radius * 1.06) / Math.min(w, h);
    camera.left = -unit * w;
    camera.right = unit * w;
    camera.top = unit * h;
    camera.bottom = -unit * h;
    camera.updateProjectionMatrix();
    render();
  }
  resize();
  new ResizeObserver(resize).observe(canvas.parentElement);
  message("");
}

start().catch((error) => {
  message("Could not start the terrain viewer. Reload to try again.");
  console.error(error);
});
