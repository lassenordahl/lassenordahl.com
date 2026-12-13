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

// Display meshes are the full shape models. Normals are smoothed across gentle slopes but not across a fold
// sharper than this, so ridges, boulders and crater rims keep their edge instead of melting into the surface.
// Coarse models (lightcurve inversions, a few thousand triangles) fold more between neighbours without any real
// edge there, so they get a wider angle.
const CREASE_DEG = 35;
const COARSE_CREASE_DEG = 60;
const COARSE_TRIS = 5000;
const SHADOW_MAP = 2048;

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Indexed triangles -> non-indexed geometry whose normals average only the faces around a vertex that bend
// less than `degrees` from the face being drawn. Uses the mesh's own connectivity (three's toCreasedNormals
// merges by rounded position, which welds neighbouring vertices of a dense mesh together).
export function creasedGeometry(positions, indices, degrees) {
  const m = indices.length / 3;
  const n = positions.length / 3;
  const fn = new Float32Array(3 * m); // area-weighted face normals
  const unit = new Float32Array(3 * m);
  for (let f = 0; f < m; f++) {
    const a = 3 * indices[3 * f], b = 3 * indices[3 * f + 1], c = 3 * indices[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    fn[3 * f] = x; fn[3 * f + 1] = y; fn[3 * f + 2] = z;
    unit[3 * f] = x / l; unit[3 * f + 1] = y / l; unit[3 * f + 2] = z / l;
  }
  // faces around each vertex (CSR)
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < 3 * m; i++) start[indices[i] + 1]++;
  for (let v = 0; v < n; v++) start[v + 1] += start[v];
  const fill = start.slice(0, n);
  const around = new Uint32Array(3 * m);
  for (let i = 0; i < 3 * m; i++) around[fill[indices[i]]++] = (i / 3) | 0;

  const cos = Math.cos((degrees * Math.PI) / 180);
  const pos = new Float32Array(9 * m);
  const nor = new Float32Array(9 * m);
  for (let f = 0; f < m; f++) {
    const fx = unit[3 * f], fy = unit[3 * f + 1], fz = unit[3 * f + 2];
    for (let k = 0; k < 3; k++) {
      const v = indices[3 * f + k];
      let x = 0, y = 0, z = 0;
      for (let j = start[v]; j < start[v + 1]; j++) {
        const g = around[j];
        if (unit[3 * g] * fx + unit[3 * g + 1] * fy + unit[3 * g + 2] * fz < cos) continue;
        x += fn[3 * g]; y += fn[3 * g + 1]; z += fn[3 * g + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      const o = 9 * f + 3 * k;
      nor[o] = x / l; nor[o + 1] = y / l; nor[o + 2] = z / l;
      pos[o] = positions[3 * v]; pos[o + 1] = positions[3 * v + 1]; pos[o + 2] = positions[3 * v + 2];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return g;
}

export function createStage(host, glowCanvas) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  // The body shadows itself: at a low sun this is what makes craters and boulders read.
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  key.castShadow = true;
  key.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(key.shadow.camera, { left: -1.05, right: 1.05, top: 1.05, bottom: -1.05, near: 28, far: 32 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.006;
  key.shadow.radius = 2;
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
      let g;
      if (smooth) {
        const coarse = data.indices.length / 3 < COARSE_TRIS;
        g = creasedGeometry(data.positions, data.indices, coarse ? COARSE_CREASE_DEG : CREASE_DEG);
      }
      else {
        g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
        g.setIndex(new THREE.BufferAttribute(data.indices, 1));
      }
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
