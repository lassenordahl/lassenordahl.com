import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { forest } from "./forest.mjs";
import { readView, shareURL } from "./link.mjs";
import { glade, constrainTarget, heightAt } from "./terrain.mjs";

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

  const slider = document.querySelector("#size");
  const toggle = document.querySelector("#toggle");
  const copy = document.querySelector("#copy");
  const grove = forest(ground, renderer);
  scene.add(grove.trees);
  const view = readView(location.search);
  let visible = view?.visible ?? true;
  if (view) {
    slider.value = view.size;
    const [x, z] = view.focus;
    const { width, widthSegments } = ground.geometry.parameters;
    if (
      Math.max(Math.abs(x), Math.abs(z)) <=
      width / 2 - width / widthSegments
    ) {
      controls.target.set(x, heightAt(ground.geometry, x, z), z);
      camera.position.fromArray(view.eye);
      camera.zoom = view.zoom;
      controls.update();
    }
  }

  const render = () => {
    grove.update(camera);
    renderer.render(scene, camera);
  };
  controls.addEventListener("change", () => {
    constrainTarget(ground.geometry, controls.target, camera.position);
    render();
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    message("Graphics interrupted. Waiting for recovery…");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    grove.bake();
    render();
    message("");
  });
  function updateTrees() {
    const count = grove.resize(visible ? slider.valueAsNumber : 0);
    document.querySelector("#value").textContent = slider.value + "×";
    slider.setAttribute(
      "aria-valuetext",
      slider.value + " times the reference height",
    );
    document.querySelector("#count").textContent = count + " trees";
    toggle.textContent = visible ? "Hide trees" : "Show trees";
    canvas.setAttribute(
      "aria-label",
      visible ? "Snow-covered spruce glade" : "Empty glade terrain",
    );
  }
  updateTrees();
  slider.oninput = () => {
    visible = true;
    updateTrees();
    render();
  };
  toggle.onclick = () => {
    visible = !visible;
    updateTrees();
    render();
  };
  let feedback;
  copy.onclick = async () => {
    const link = shareURL(
      location.href,
      slider.valueAsNumber,
      visible,
      camera,
      controls.target,
    );
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = "Copied";
      clearTimeout(feedback);
      feedback = setTimeout(() => {
        copy.textContent = "Copy link";
      }, 1600);
    } catch {
      window.prompt("Copy this Glade link", link);
    }
  };
  document.querySelector("#reset").onclick = () => {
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
    radius = Math.max(radius, vertex.distanceTo(controls.target0));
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
  document
    .querySelectorAll("button, input")
    .forEach((el) => (el.disabled = false));
  new ResizeObserver(resize).observe(canvas.parentElement);
  message("");
}

start().catch((error) => {
  message("Could not start the terrain viewer. Reload to try again.");
  console.error(error);
});
