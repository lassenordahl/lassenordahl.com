// The family tool's workings, on a made-up family.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildModel } from "../src/family/model.mjs";
import { layout } from "../src/family/layout.mjs";

const p = (id, name, parents = [], more = {}) => ({ id, name, parents, spouses: [], living: false, confidence: "documented", ...more });
const data = {
  root: "me",
  people: [
    p("me", "Me Test", ["pa", "ma"], { living: true }), p("sis", "Sis Test", ["pa", "ma"], { living: true }),
    p("pa", "Pa Test", ["g1", "g2"], { living: true }), p("ma", "Ma Other", ["g3", "g4"], { living: true }),
    p("g1", "Gus Test", ["x1", "x2"], { spouses: ["g2"], born: { date: "1900", place: "north" }, died: { date: "3 May 1970", place: "south" } }),
    p("g2", "Gerd Hansdatter"), p("g3", "Gorm Other"), p("g4", "Gun Other"),
    p("x1", "Xan Test", [], { maybe: { q: "Is it?" }, born: { date: "about 1870" } }), p("x2", "Xenia Test"),
    p("bro", "Bo Test", ["x1", "x2"]), p("wife", "Vi Test", [], { spouses: ["bro"] }), p("cousin", "Cis Test", ["bro", "wife"]),
    p("lost", "Lost Person", ["nobody"]),
  ],
  places: [{ id: "north", name: "North", lat: 68, lon: 14 }, { id: "south", name: "South", lat: 59, lon: 10 }],
  documents: [{ id: "r1", title: "Wedding", date: "1925", place: "south", people: ["g1", "x1"], there: ["g1"] }],
  events: [{ date: "1930", title: "Built a boat", place: "north", people: ["g1"], maybe: true }, { date: "1905", title: "A storm", place: "north", people: [] }],
};
const m = buildModel(data);

test("relations are named from the grandparent and the root", () => {
  assert.deepEqual(m.relations("x2"), ["Gus' mother", "Me's great-grandmother"]);
  assert.match(m.relations("bro")[0], /^Gus' brother/);
  assert.deepEqual(m.relations("wife"), ["Married to Bo Test"]);
  assert.deepEqual(m.sides.map((s) => s.id), ["g1", "g2", "g3", "g4"]);
});

test("a doubtful link makes everyone past it a maybe", () => {
  assert.equal(m.status(m.people.get("x1")), "maybe");
  assert.equal(m.status(m.people.get("g1")), "documented");
});

test("a life is followed place by place, and being named is not being there", () => {
  assert.deepEqual(m.tracks.get("g1").map((s) => [s.place, s.year, s.maybe]), [["north", 1900, false], ["south", 1925, false], ["north", 1930, true], ["south", 1970, false]]);
  assert.equal(m.tracks.has("x1"), false);
});

test("missing lists and unknown parents do no harm", () => {
  const bare = buildModel({ root: "a", people: [p("a", "A B", ["gone"])] });
  assert.equal(bare.sides.length, 0);
  assert.ok(layout(bare).nodes.has("a"));
});

const apart = (at, why) => {
  const l = [...at.nodes.values()];
  for (const n of l) assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= at.W && n.y + n.h <= at.H, why);
  for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) { const a = l[i], b = l[j]; assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y + .1 || b.y + b.h <= a.y + .1, why); }
};

test("everyone is on the chart, and nobody stands on top of another", () => {
  for (const fs of [1, 1.3]) { const t = layout(m, { fs }); assert.equal(t.nodes.size, m.people.size); apart(t, `at ${fs}`); }
});

test("a column is a generation, whoever is in it", () => {
  const { nodes } = layout(m), col = (id) => nodes.get(id).col;
  assert.deepEqual([col("sis"), col("ma"), col("cousin"), col("bro"), col("wife"), col("x1")].map((c) => c - col("me")), [0, 1, 1, 2, 2, 3]);
});

test("big families, second marriages and in-laws all fit", () => {
  const kids = Array.from({ length: 14 }, (_, i) => [p(`k${i}`, `Kid Number ${i}`, ["x1", "x2"], { spouses: [`s${i}`] }), p(`s${i}`, `Spouse Number ${i}`, [`f${i}`]), p(`f${i}`, "In Law"), ...Array.from({ length: i % 4 }, (_, n) => p(`g${i}.${n}`, "Grand Child", [`k${i}`, `s${i}`]))]).flat();
  const more = buildModel({ ...data, people: [...data.people, ...kids, p("w2", "Second Wife", [], { spouses: ["x1"] }), p("half", "Half Test", ["x1", "w2"]), p("son", "Son Test", ["me"]), p("grandson", "Grandson Test", ["son"])] });
  const t = layout(more), col = (id) => t.nodes.get(id).col;
  assert.equal(t.nodes.size, more.people.size);
  assert.deepEqual([col("half"), col("k3"), col("g3.0"), col("f3")].map((c) => c - col("g1")), [0, 0, -1, 1]);
  assert.equal(col("grandson"), 0);
  apart(t, "many");
});
