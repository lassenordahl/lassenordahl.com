import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { glade } from "./terrain.mjs";

async function start() {
  const response = await fetch("./heights.bin");
  if (!response.ok) throw Error("Could not load terrain");
  const data = await response.arrayBuffer();
  const scene = new THREE.Scene();
  const ground = glade(new Float32Array(data));
  scene.add(ground);

  const canvas = document.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);
  camera.position.set(2.5, 7, 9);
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.65;
  controls.maxZoom = 15;
  controls.maxTargetRadius = 3;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.rotateSpeed = 0.65;
  controls.update();
  controls.saveState();

  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);
  document.querySelector("button").onclick = () => {
    controls.reset();
    controls.update();
    render();
  };

  // Frame the projected surface, not its much larger axis-aligned bounding box.
  camera.updateMatrixWorld();
  const bounds = new THREE.Box3();
  const p = new THREE.Vector3();
  const positions = ground.geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    bounds.expandByPoint(
      p
        .fromBufferAttribute(positions, i)
        .applyMatrix4(camera.matrixWorldInverse),
    );
  }
  const width = 2.22 * Math.max(-bounds.min.x, bounds.max.x);
  const height = 2.22 * Math.max(-bounds.min.y, bounds.max.y);
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const unit = Math.max(width / w, height / h) / 2;
    camera.left = -unit * w;
    camera.right = unit * w;
    camera.top = unit * h;
    camera.bottom = -unit * h;
    camera.updateProjectionMatrix();
    render();
  }
  resize();
  new ResizeObserver(resize).observe(canvas.parentElement);
  document.querySelector("output").hidden = true;
}

start().catch((error) => {
  document.querySelector("output").textContent =
    "Could not load the tile. Reload with WebGL enabled.";
  console.error(error);
});
