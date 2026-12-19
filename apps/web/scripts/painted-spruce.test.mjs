import assert from "node:assert/strict";
import test from "node:test";
import { spruceGeometry } from "../src/glade/painted-spruce.mjs";

test("seed controls the crown without changing its instance scale", () => {
  const tree = spruceGeometry();
  assert.deepEqual(
    tree.attributes.position.array,
    spruceGeometry(178).attributes.position.array,
  );
  assert.notDeepEqual(
    tree.attributes.position.array,
    spruceGeometry(179).attributes.position.array,
  );
  assert.equal(tree.boundingBox.max.y, 1);
  assert.equal(tree.attributes.position.getY(0), 0);
});

test("each triangle samples just one fan or bark, even when snow changes", () => {
  const tree = spruceGeometry();
  const { position, uv, branch } = tree.attributes;
  assert.ok(position.array.every(Number.isFinite));
  assert.ok(uv.array.every((value) => value >= 0 && value <= 1));
  assert.equal(branch.count, position.count);
  const indices = tree.index.array;
  for (let i = 0; i < indices.length; i++) {
    const vertex = indices[i];
    const start = indices[i - (i % 3)];
    assert.ok(vertex < position.count);
    assert.equal(branch.getZ(vertex), branch.getZ(start));
    assert.equal(branch.getW(vertex), branch.getW(start));
  }
});
