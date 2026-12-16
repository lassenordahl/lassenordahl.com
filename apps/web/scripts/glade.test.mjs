import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { glade } from "../src/glade/terrain.mjs";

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
