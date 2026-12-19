// three.js side of the ski mesh: meshData() as a BufferGeometry. The
// geometry is in the ski frame (x forward from the boot centre, y up from the
// unloaded base, z right); place it with a matrix whose columns are the
// ski's forward, up and right directions.
import * as THREE from "three";
import { meshData } from "./mesh.mjs";

export function skiGeometry(spec, opts) {
  const geometry = new THREE.BufferGeometry();
  return updateSkiGeometry(geometry, spec, opts);
}

// Rebuild in place (same topology for the same segment counts, so a bent
// ski updates its buffers rather than allocating new ones).
export function updateSkiGeometry(geometry, spec, opts) {
  const data = meshData(spec, opts);
  const pos = geometry.getAttribute("position");
  if (pos && pos.array.length === data.positions.length && geometry.index?.count === data.indices.length) {
    pos.array.set(data.positions);
    pos.needsUpdate = true;
    const nor = geometry.getAttribute("normal");
    nor.array.set(data.normals);
    nor.needsUpdate = true;
  } else {
    geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
