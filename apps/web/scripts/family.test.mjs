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

test("related, but nobody knows how: joined to the rest, side by side, and said in words", () => {
  const m = buildModel({ ...data, people: [...data.people, p("aunt", "Aase Unknown", [], { spouses: ["ing"] }), p("ing", "Ingvar Unknown", [], { maybe: { q: "How?" } }), p("dad", "Dad Unknown"), p("ing2", "Kid Unknown", ["ing"])], kin: [{ a: "aunt", b: "g4", text: "related, not known how" }, { a: "aunt", b: "gone" }] });
  const t = layout(m), tie = t.ties.find((x) => [x.a, x.b].sort().join() === "aunt,g4");
  assert.equal(tie.text, "related, not known how");
  assert.equal(t.nodes.get("aunt").col, t.nodes.get("g4").col);
  assert.equal(m.pathHome("ing2").at(-1), "me");
  assert.equal(m.status(m.people.get("ing2")), "maybe");
  assert.deepEqual(m.relations("aunt"), ["Related to Gun Other, but nobody knows how"]);
  assert.deepEqual(m.parentsOf("aunt"), []);
  apart(t, "loose");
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

const sorted = (at, ids) => [...ids].sort((a, b) => at.nodes.get(a).y - at.nodes.get(b).y);
test("whoever married stands together, with a strip that says when", () => {
  const wed = buildModel({ ...data, people: [...data.people, p("w2", "Second Wife", [], { spouses: ["x1"] }), p("half", "Half Test", ["x1", "w2"])], documents: [{ id: "r1", title: "Wedding of Gus and Gerd", date: "4 May 1925", people: ["g1", "g2", "x1"] }] });
  const t = layout(wed), tie = (a, b) => t.ties.find((x) => [a, b].includes(x.a) && [a, b].includes(x.b));
  assert.equal(tie("g1", "g2").text, "married 1925");
  assert.equal(tie("x1", "x2").text, "and"); // parents of the same child, no word of a wedding
  for (const x of t.ties) { const [a, b] = [t.nodes.get(x.a), t.nodes.get(x.b)]; assert.ok(Math.abs(Math.abs(a.y - b.y) - Math.min(a.y < b.y ? a.h : b.h, 1e9) - x.h) < .1); }
  // Married twice: between the two of them, and each couple's children start at their own strip.
  assert.equal(sorted(t, ["x1", "x2", "w2"])[1], "x1");
  const from = (kid) => t.families.find((f) => f.kids.some((k) => k.id === kid)).port;
  assert.equal(from("bro"), tie("x1", "x2").y + tie("x1", "x2").h / 2);
  assert.equal(from("half"), tie("x1", "w2").y + tie("x1", "w2").h / 2);
});

test("brothers and sisters stand by age on one bracket, further from others than from each other", () => {
  const born = (y) => ({ born: { date: String(y) } }), kids = [1903, 1899, 1911, 1907].map((y) => p(`c${y}`, "Kid Test", ["f", "e"], { ...born(y), spouses: [`s${y}`] }));
  const t = layout(buildModel({ root: "a", people: [p("a", "A Test", ["c1907", "s1907"]), p("f", "F Test"), p("e", "E Test"), ...kids, ...kids.map((k) => p(`s${k.id.slice(1)}`, "In Law")), p("o", "Other Test", ["q"]), p("q", "Q Test")] }));
  const ids = ["c1899", "c1903", "c1907", "c1911"], gaps = ids.slice(1).map((id, i) => t.nodes.get(id).y - t.nodes.get(ids[i]).y);
  assert.deepEqual(sorted(t, ids), ids);
  assert.ok(gaps.every((g) => g > 0));
  const f = t.families.find((x) => x.kids.some((k) => k.id === "c1899"));
  assert.deepEqual(f.kids.map((k) => k.id).sort(), ids);
  for (const k of f.kids) { const n = t.nodes.get(k.id); assert.equal(k.y, n.y + n.h / 2); assert.equal(k.x, n.x + n.w); }
});

test("two brackets that pass each other do not share an upright", () => {
  const { families } = layout(m);
  for (const a of families) for (const b of families) if (a !== b && a.x === b.x && a.top < b.end && b.top < a.end) assert.ok(a.end - a.top < 1 || b.end - b.top < 1);
});

test("the direct line keeps the start and their ancestors, and nobody else", async () => {
  const { buildModel, directLine } = await import("../src/family/model.mjs");
  const { layout } = await import("../src/family/layout.mjs");
  const p = (id, more) => ({ id, name: id, ...more });
  const m = buildModel({ root: "me", people: [
    p("me", { parents: ["mum", "dad"] }), p("sis", { parents: ["mum", "dad"] }), p("mum"), p("dad", { parents: ["gran"], spouses: ["mum", "second"] }),
    p("second"), p("half", { parents: ["dad", "second"] }), p("gran"), p("uncle", { parents: ["gran"] }),
  ] });
  assert.deepEqual([...layout(directLine(m)).nodes.keys()].sort(), ["dad", "gran", "me", "mum"]);
  assert.equal(layout(m).nodes.size, 8);
});
