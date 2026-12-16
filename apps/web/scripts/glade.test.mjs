import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { standSites } from "../src/glade/forest.mjs";
import { readView, shareURL } from "../src/glade/link.mjs";
import { glade, constrainTarget, heightAt } from "../src/glade/terrain.mjs";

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

test("larger crowns thin the same seeded glade without moving surviving trees", () => {
  const data = readFileSync(
    new URL("../static/tools/glade/heights.bin", import.meta.url),
  );
  const geometry = glade(
    new Float32Array(data.buffer, data.byteOffset, data.length / 4),
  ).geometry;
  const sites = standSites(geometry);
  assert.deepEqual(standSites(geometry), sites);
  assert.equal(sites.filter((s) => s.maxSize >= 1).length, 215);
  assert.equal(sites.filter((s) => s.maxSize >= 2).length, 84);
  assert.equal(sites[0].maxSize, 4);
  assert.equal(sites.at(-1).maxSize, 0.5);
  for (const [i, site] of sites.entries()) {
    assert.equal(site.y, heightAt(geometry, site.x, site.z));
    assert.ok(site.edge >= site.maxSize * 0.2 * 0.21);
    for (let j = 0; j < i; j++) {
      const other = sites[j];
      assert.ok(other.maxSize >= site.maxSize);
      assert.ok(
        Math.hypot(site.x - other.x, site.z - other.z) >=
          site.maxSize * 0.2 * (site.spacing + other.spacing),
      );
    }
  }
});

test("share links preserve full camera precision and hidden tree size", () => {
  const camera = new THREE.OrthographicCamera();
  camera.position.set(-1.141519283, 7.94, 4.1518274);
  camera.zoom = 3.552017;
  const target = new THREE.Vector3(0.1234, 0, -0.8923);
  for (const visible of [false, true]) {
    const url = new URL(
      shareURL(
        "https://example.org/tools/glade/?extra=test#old",
        2.5,
        visible,
        camera,
        target,
      ),
    );
    assert.equal(url.hash, "");
    assert.ok(!url.searchParams.has("extra"));
    assert.deepEqual(readView(url.search), {
      size: 2.5,
      visible,
      eye: camera.position.toArray(),
      focus: [target.x, target.z],
      zoom: camera.zoom,
    });
    for (const [field, value] of [
      ["eye", "NaN,2,3"],
      ["zoom", "Infinity"],
      ["size", "0"],
      ["focus", "1"],
    ]) {
      const params = new URLSearchParams(url.search);
      params.set(field, value);
      assert.equal(readView(params), null);
    }
  }
});
