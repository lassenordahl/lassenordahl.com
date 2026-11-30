// Where on screen the arm is. The outline pass costs GPU time per pixel it
// covers, so each view draws only the rectangle the arm can touch, and skips
// drawing altogether when the arm is out of shot.

import * as THREE from "three";

const rect = () => ({ any: false, full: false, x0: 1, y0: 1, x1: -1, y1: -1 });
const reset = (r) => {
  r.any = false;
  r.full = false;
  r.x0 = r.y0 = 1;
  r.x1 = r.y1 = -1;
};

export function createBounds(root) {
  const meshes = [];
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry.computeBoundingBox();
    meshes.push(node);
  });

  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const toClip = new THREE.Matrix4();
  const world = new THREE.Box3();
  const corner = new THREE.Vector4();

  // Rectangles are in screen units from -1 to 1, y up. `below` covers the
  // parts with x under the plane, `above` the parts over it, `all` both.
  const out = { below: rect(), above: rect(), all: rect() };

  // World matrices of the arm and the camera must be current.
  const measure = (camera, planeX) => {
    reset(out.below);
    reset(out.above);
    reset(out.all);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);

    for (const mesh of meshes) {
      const box = mesh.geometry.boundingBox;
      world.copy(box).applyMatrix4(mesh.matrixWorld);
      if (!frustum.intersectsBox(world)) continue;

      let x0 = 1;
      let y0 = 1;
      let x1 = -1;
      let y1 = -1;
      let full = false;
      toClip.multiplyMatrices(viewProjection, mesh.matrixWorld);
      for (let i = 0; i < 8 && !full; i++) {
        corner
          .set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z, 1)
          .applyMatrix4(toClip);
        // A corner beside or behind the camera has no place on screen.
        if (corner.w <= 1e-4) full = true;
        else {
          x0 = Math.min(x0, corner.x / corner.w);
          x1 = Math.max(x1, corner.x / corner.w);
          y0 = Math.min(y0, corner.y / corner.w);
          y1 = Math.max(y1, corner.y / corner.w);
        }
      }

      for (const r of [out.all, world.min.x < planeX && out.below, world.max.x > planeX && out.above]) {
        if (!r) continue;
        r.any = true;
        if (full) r.full = true;
        r.x0 = Math.max(-1, Math.min(r.x0, x0));
        r.y0 = Math.max(-1, Math.min(r.y0, y0));
        r.x1 = Math.min(1, Math.max(r.x1, x1));
        r.y1 = Math.min(1, Math.max(r.y1, y1));
      }
    }
    return out;
  };

  return { measure };
}
