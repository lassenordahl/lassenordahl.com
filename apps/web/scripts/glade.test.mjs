import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { glade, constrainTarget } from "../src/glade/terrain.mjs";

test("the glade contains only the checkpoint surface, sloping downhill along +z", () => {
  const data = readFileSync(
    new URL("../static/tools/glade/heights.bin", import.meta.url),
  );
  const heights = new Float32Array(
    data.buffer,
    data.byteOffset,
    data.length / 4,
  );
  const tile = glade(heights);
  assert.ok(tile.isMesh);
  assert.equal(tile.children.length, 0);
  const { position, color } = tile.geometry.attributes;
  assert.equal(position.count, 145 ** 2);
  assert.ok(position.array.every(Number.isFinite));
  assert.ok(color.array.every(Number.isFinite));
  for (let i = 0; i < 145; i++) {
    assert.ok(position.getY(i) > position.getY(144 * 145 + i));
  }
  assert.throws(() => glade(heights.subarray(1)), /Incomplete tile/);
});

test("extreme pans keep the pivot on a triangle without changing the camera offset", () => {
  const geometry = glade(
    new Float32Array(145 ** 2).map((_, i) => Math.sin(i)),
  ).geometry;
  const mesh = new THREE.Mesh(geometry);
  const ray = new THREE.Raycaster();
  const offset = new THREE.Vector3(2.5, 7, 9);
  for (const x of [-50, 0.007, 0.022, 50]) {
    for (const z of [-50, 0.011, 50]) {
      const target = new THREE.Vector3(x, -20, z);
      const camera = target.clone().add(offset);
      constrainTarget(geometry, target, camera);
      assert.ok(camera.clone().sub(target).distanceTo(offset) < 1e-8);
      ray.set(target.clone().setY(10), new THREE.Vector3(0, -1, 0));
      assert.ok(ray.intersectObject(mesh)[0].point.distanceTo(target) < 1e-5);
    }
  }
});
