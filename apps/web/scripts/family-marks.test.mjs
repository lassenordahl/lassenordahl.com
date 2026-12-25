// Where names are written in a record: the workings of src/family/marks/, on made-up marks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cropOf, frameOf, mentions, nearest } from "../src/family/marks/marks.mjs";

const item = {
  size: [2000, 1500], box: [.1, .1, .8, .1],
  marks: [
    { person: "pa", role: "groom's father", box: [.5, .1, .1, .02], text: "Gus Han-" },
    { person: "pa", role: "groom's father", box: [.42, .125, .04, .02], text: "sen", sure: false },
    { person: "pa", role: "witness", box: [.8, .1, .1, .02], text: "Gus Hansen" },
    { person: "me", role: "groom", box: [.1, .1, .1, .02], text: "Me" },
    { person: "ghost", box: [0, 0, 0, 0] },
  ],
};

test("a name over two lines is one mention, and a second role is another", () => {
  const l = mentions(item);
  assert.deepEqual(l.map((x) => [x.person, x.text, x.boxes.length, x.sure]), [["pa", "Gus Hansen", 2, false], ["pa", "Gus Hansen", 1, true], ["me", "Me", 1, true]]);
  assert.deepEqual(mentions(item, (id) => id === "me").length, 1);
  assert.deepEqual(mentions({}), []);
});

test("the chosen person's name is shown first, then the older box", () => {
  assert.equal(frameOf(item, "me")[0], .1);
  assert.equal(frameOf(item, "nobody"), item.box);
  assert.equal(frameOf({ marks: item.marks }, null)[0], .1);
  assert.equal(frameOf({}, "me"), null);
  const [x, , w] = cropOf(item, "me");
  assert.ok(x >= 0 && x + w <= 1 && w >= .34);
  assert.deepEqual(cropOf({}, "me"), [0, 0, 1, 1]);
});

test("a tap takes the nearest name within reach", () => {
  const l = mentions(item);
  assert.equal(nearest(l, .15, .13, 1000, 750, 24), 2);
  assert.equal(nearest(l, .15, .5, 1000, 750, 24), null);
});
