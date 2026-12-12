// The 3D stage: one body, shown under the drawing in the drawing's own frame.
//
// It brings its own cameras (the shared blog sketch harness is perspective only). The orthographic camera is
// the one a match is defined by; the perspective one keeps the same orientation and framing and exists to
// look at, and to show, by dollying between the two, why orthographic is what the match means.

import * as THREE from "three";
import { dollyDistance, orthoWindow } from "./engine/camera.mjs";

export const PERSPECTIVE_FOV = 38;
const NEAR_ORTHO_FOV = 1.2;
const DOLLY_MS = 800;

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createStage(host, glowCanvas) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = "ap-gl";
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const persp = new THREE.PerspectiveCamera(PERSPECTIVE_FOV, 1, 0.05, 400);
  const key = new THREE.DirectionalLight(0xffffff, 3.1);
  const fill = new THREE.DirectionalLight(0xffffff, 0.2);
  scene.add(new THREE.AmbientLight(0xffffff, 0.1), key, key.target, fill, fill.target);
  const material = new THREE.MeshStandardMaterial({ color: 0xa39e96, roughness: 1, metalness: 0 });
  const flat = new THREE.MeshStandardMaterial({ color: 0xa39e96, roughness: 1, metalness: 0, flatShading: true });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), flat);
  mesh.visible = false;
  scene.add(mesh);

  const geometries = new Map(); // key -> BufferGeometry
  const glow = glowCanvas.getContext("2d");
  let size = { width: 1, height: 1 };
  let view = null; // { pose, frame }
  let mode = "ortho"; // what the reader asked for
  let fov = 0; // what is on screen: 0 = true orthographic
  let dolly = null;
  let raf = 0;
  let onFov = () => {};

  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();

  function geometryFor(id, data, smooth) {
    const name = `${id}:${smooth ? "display" : "match"}`;
    if (!geometries.has(name)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
      g.setIndex(new THREE.BufferAttribute(data.indices, 1));
      if (smooth) g.computeVertexNormals();
      geometries.set(name, g);
    }
    return geometries.get(name);
  }

  function place() {
    if (!view) return null;
    const w = orthoWindow(view.pose, view.frame, size);
    q.set(view.pose[0], view.pose[1], view.pose[2], view.pose[3]);
    let camera = ortho;
    if (fov > 0) {
      camera = persp;
      persp.fov = fov;
      persp.aspect = size.width / size.height;
      const d = dollyDistance(w.halfH, fov);
      persp.near = Math.max(0.05, d - 4);
      persp.far = d + 4;
      persp.position.set(w.x0, w.y0, d).applyQuaternion(q);
      persp.quaternion.copy(q);
      persp.updateProjectionMatrix();
    } else {
      ortho.left = w.left;
      ortho.right = w.right;
      ortho.top = w.top;
      ortho.bottom = w.bottom;
      ortho.position.set(0, 0, 20).applyQuaternion(q);
      ortho.quaternion.copy(q);
      ortho.updateProjectionMatrix();
    }
    // Light from the upper left of the picture, whatever the body's orientation.
    key.position.copy(v.set(-0.72, 0.6, 0.34).applyQuaternion(q).multiplyScalar(30));
    fill.position.copy(v.set(0.7, -0.3, 0.5).applyQuaternion(q).multiplyScalar(30));
    return camera;
  }

  function draw() {
    raf = 0;
    const camera = place();
    if (dolly) {
      const t = Math.min(1, (performance.now() - dolly.start) / DOLLY_MS);
      // interpolate the fov on a log scale, so the pull-back reads evenly
      const f = Math.exp(Math.log(dolly.from) + (Math.log(dolly.to) - Math.log(dolly.from)) * ease(t));
      fov = t >= 1 ? (dolly.to <= NEAR_ORTHO_FOV ? 0 : dolly.to) : f;
      if (t >= 1) dolly = null;
      onFov(fov);
      request();
    }
    if (camera && mesh.visible) renderer.render(scene, fov > 0 ? persp : ortho);
    else renderer.clear();
    // The glow is a small blurred copy of this very frame, so it turns with the body.
    glow.clearRect(0, 0, glowCanvas.width, glowCanvas.height);
    if (mesh.visible) glow.drawImage(renderer.domElement, 0, 0, glowCanvas.width, glowCanvas.height);
  }

  function request() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  return {
    canvas: renderer.domElement,
    resize(width, height) {
      size = { width, height };
      renderer.setSize(width, height, false);
      glowCanvas.width = Math.max(8, Math.round(width / 6));
      glowCanvas.height = Math.max(8, Math.round(height / 6));
      request();
    },
    // Show a body. `data` is { positions, indices }; smooth meshes are the nicer display ones.
    show(id, data, smooth) {
      mesh.geometry = geometryFor(id, data, smooth);
      mesh.material = smooth ? material : flat;
      mesh.visible = true;
      request();
    },
    hide() {
      mesh.visible = false;
      view = null;
      request();
    },
    setView(pose, frame) {
      view = { pose, frame };
      request();
    },
    get fov() {
      return fov;
    },
    get mode() {
      return mode;
    },
    onFov(fn) {
      onFov = fn;
    },
    // "ortho" or "perspective", with the dolly zoom between them. `instant` skips the animation.
    setMode(next, instant = false) {
      mode = next;
      const to = next === "ortho" ? NEAR_ORTHO_FOV : PERSPECTIVE_FOV;
      const from = fov > 0 ? fov : NEAR_ORTHO_FOV;
      if (instant || !view || !mesh.visible) {
        dolly = null;
        fov = next === "ortho" ? 0 : PERSPECTIVE_FOV;
        onFov(fov);
      } else if (from !== to) {
        dolly = { from, to, start: performance.now() };
      }
      request();
    },
    // Draw now and hand the frame to `use` before the browser clears it.
    snapshot(use) {
      if (raf) cancelAnimationFrame(raf);
      draw();
      use(renderer.domElement);
    },
    // Pixels that are covered right now, as a mask (for checking the camera against the matcher).
    coverage() {
      if (raf) cancelAnimationFrame(raf);
      draw();
      const gl = renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const px = new Uint8Array(4 * w * h);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const mask = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[(h - 1 - y) * w + x] = px[4 * (y * w + x) + 3] > 127 ? 1 : 0;
      return { mask, width: w, height: h };
    },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      for (const g of geometries.values()) g.dispose();
      material.dispose();
      flat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
