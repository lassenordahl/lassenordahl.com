// What is new since the last visit: the workings of src/family/fresh.mjs, on a made-up family.
import assert from "node:assert/strict";
import { test } from "node:test";
import { digest, knownAfter, newsIn, pack, unpack, wholeOf } from "../src/family/fresh.mjs";
import { buildModel } from "../src/family/model.mjs";

const p = (id, name, parents = [], more = {}) => ({ id, name, parents, spouses: [], living: false, ...more });
const start = () => ({
  root: "me",
  people: [p("me", "Me Test", ["pa", "ma"]), p("pa", "Pa Test"), p("ma", "Ma Other"), p("bro", "Bo Test")],
  places: [{ id: "north", name: "North", lat: 68, lon: 14 }],
  documents: [{ id: "r1", title: "Wedding", date: "1925", people: ["pa", "ma"] }],
  photos: [{ id: "p1", title: "Pa", people: ["pa"] }],
  events: [{ date: "1930", title: "Built a boat", place: "north", people: ["pa"] }, { date: "1931", title: "A storm", place: "north", people: [] }],
});
const seen = (data) => { const m = buildModel(data); return unpack(pack(knownAfter(m, null, newsIn(m, null)))); };
const news = (change, known = seen(start())) => { const d = start(); change(d); const m = buildModel(d); return { m, known, n: newsIn(m, known) }; };

test("a first visit marks nothing, and nothing changed is nothing new", () => {
  assert.equal(newsIn(buildModel(start()), null).size, 0);
  assert.equal(news(() => {}).n.size, 0);
  for (const bad of [null, "", "{}", "1", "1short", "0abcdefg"]) assert.equal(unpack(bad), null);
});

test("no name, id or title is kept", () => {
  const kept = pack(seen(start()));
  assert.match(kept, /^1[0-9a-z]+$/);
  assert.equal(unpack(kept).size, (kept.length - 1) / 7);
});

test("changed words, dates and order are not new", () => {
  const { n } = news((d) => {
    d.people.reverse();
    d.people.find((x) => x.id === "pa").name = "Paul Test";
    d.documents[0].title = "The wedding"; d.photos[0].title = "Paul";
    d.events.reverse();
    d.events[1].title = "Built a big boat"; d.events[0].date = "1932";
  });
  assert.deepEqual([...n], []);
});

test("a new story is told from a corrected one, even with the same year and place", () => {
  const { n, m } = news((d) => d.events.unshift({ date: "1930", title: "Sold the boat", place: "north", people: ["pa"] }));
  assert.deepEqual([...n].map((t) => m.events.find((e) => `story:${e.key}` === t).title), ["Sold the boat"]);
  // Once it is seen, putting both right again brings nothing back.
  const known = knownAfter(m, seen(start()), new Set());
  assert.equal(news((d) => { d.events[0].title = "The boat"; d.events.push({ date: "1930", title: "The sale", place: "north", people: ["pa"] }); }, known).n.size, 0);
});

test("someone who drops out and comes back is not new", () => {
  const known = seen(start()), less = start();
  less.people.pop();
  const m = buildModel(less), after = knownAfter(m, known, newsIn(m, known));
  assert.equal(news(() => {}, after).n.size, 0);
});

const grow = (d) => {
  d.people.push(p("g1", "Gus Test", ["x1", "x2"]), p("g2", "Gerd Test"), p("x1", "Xan Test", [], { born: { date: "about 1790" } }), p("x2", "Xenia Test"), p("kid", "Kid Test", ["bro"]));
  d.people.find((x) => x.id === "pa").parents = ["g1", "g2"];
  d.people.find((x) => x.id === "bro").parents = ["g1", "g2"];
  d.people.find((x) => x.id === "ma").spouses = ["pa"];
  d.documents.push({ id: "r2", title: "Baptism", people: ["pa"] }, { id: "r3", title: "Census", people: ["g1"] });
  d.photos.push({ id: "p2", title: "The harbour", place: "north" }, { id: "p3", title: "The pier", place: "north" });
};

test("the list is in plain words, the direct line first", () => {
  const { n, m } = news(grow), l = digest(m, n);
  assert.equal(l.family[0].title, "4 of Me's ancestors, through Pa Test");
  assert.equal(l.family[0].sub, "Gus Test, Gerd Test and 2 more, back to 1790");
  assert.equal(l.family[0].person, "g1");
  assert.deepEqual(l.family.slice(1).map((x) => [x.title, x.sub]), [["Ma Other and Pa Test", "Now shown as married"], ["Kid Test", "Me's first cousin"]]);
  // The census is about someone new, and comes with him.
  assert.deepEqual(l.items.map((x) => [x.title, x.sub, x.person ?? x.place]), [["Baptism", "Record, Pa Test", "pa"], ["North", "2 pictures", "north"]]);
  assert.equal(l.total, "5 people, 1 family link, 2 records and 2 pictures");
});

test("a link between two who were here before is told of", () => {
  const { n, m } = news((d) => { d.people[1].parents = ["bro"]; });
  assert.deepEqual([...n], ["link:pa>bro"]);
  assert.deepEqual(digest(m, n).family.map((x) => [x.person, x.title, x.sub]), [["pa", "Bo Test", "Now shown as the parent of Pa Test"]]);
});

test("two who are related without knowing how is a link like the others", () => {
  const { n, m } = news((d) => { d.kin = [{ a: "pa", b: "bro", text: "perhaps related" }]; });
  assert.deepEqual([...n], ["kin:bro+pa"]);
  assert.equal(digest(m, n).family[0].sub, "Now shown as related, but nobody knows how");
});

test("what was looked at is gone next time, and the rest is still there", () => {
  const { n, m, known } = news(grow), whole = wholeOf(m, "g1");
  const left = new Set([...n].filter((t) => !whole.includes(t)));
  const next = newsIn(m, unpack(pack(knownAfter(m, known, left))));
  assert.deepEqual(next, left);
  assert.ok(!next.has("person:g1") && !next.has("doc:r3") && !next.has("link:pa>g1") && next.has("person:g2"));
  assert.equal(newsIn(m, knownAfter(m, known, new Set())).size, 0);
});

test("hundreds at once are a few lines", () => {
  const { n, m } = news((d) => {
    d.people[1].parents = ["a0"];
    for (let i = 0; i < 400; i++) d.people.push(p(`a${i}`, `Anc${i} Test`, i < 399 ? [`a${i + 1}`] : []));
    for (let i = 0; i < 300; i++) d.documents.push({ id: `n${i}`, title: `Record ${i}`, people: ["ma"] });
  });
  const l = digest(m, n);
  assert.equal(l.family.length, 1);
  assert.deepEqual(l.items.map((x) => x.sub), ["300 records"]);
});
