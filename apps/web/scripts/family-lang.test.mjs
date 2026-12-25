// Norwegian, links that carry the password, and the locked copy, on made-up data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { digest, knownAfter, newsIn } from "../src/family/fresh.mjs";
import { HISTORY } from "../src/family/history.mjs";
import { layout } from "../src/family/layout.mjs";
import { date, nameText, origin, placeText, setLang, t, tr } from "../src/family/lang.mjs";
import { readLink, takeLink } from "../src/family/link.mjs";
import { buildModel, CONFIDENCE } from "../src/family/model.mjs";
import { NORSK } from "../src/family/norsk.mjs";

const here = dirname(fileURLToPath(import.meta.url)), src = join(here, "../src/family");
afterEach(() => setLang("en", {}));

test("every word of the page has its Norwegian, and none is left over", () => {
  const used = new Set([...HISTORY.map((h) => h.text), ...Object.values(CONFIDENCE).flatMap((c) => [c.short, c.long])]);
  const files = [...readdirSync(src), "marks/marks.jsx"].filter((f) => /\.(jsx|mjs)$/.test(f) && f !== "norsk.mjs"), texts = files.map((f) => readFileSync(join(src, f), "utf8"));
  for (const s of texts) for (const [, key] of s.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) used.add(key);
  assert.deepEqual([...used].filter((k) => !NORSK[k]), []);
  // The rest are named in a list and looked up later, but they must be somewhere.
  assert.deepEqual(Object.keys(NORSK).filter((k) => !used.has(k) && !texts.some((s) => s.includes(`"${k}"`))), []);
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [en, no] of Object.entries(NORSK)) assert.equal(holes(no), holes(en), en);
});

test("dates, places and sources in Norwegian", () => {
  const dates = {
    "3 May 1970": "3. mai 1970", "about 9 Sept 1884": "omkring 9. september 1884", "before 1884": "før 1884", "Oct-Nov 1900": "oktober–november 1900", "1870s": "1870-årene", "1870s and 1880s": "1870- og 1880-årene",
    "between 1870 and 1880s": "mellom 1870 og 1880-årene", "about 1870 to 1880": "omkring 1870 til 1880", "mid-1890s": "midt i 1890-årene", "late 1890s": "sent i 1890-årene", "1870s onwards": "fra 1870-årene og utover", "date unknown": "dato ukjent", "December 1900": "desember 1900", "1914–1918": "1914–1918",
  };
  for (const [en, no] of Object.entries(dates)) { setLang("en"); assert.equal(date(en), en); setLang("no"); assert.equal(date(en), no); }
  assert.deepEqual(["Skagen, Denmark", "Norway, Illinois", "Fåberg, by Lillehammer", "Somewhere, near Warsaw", "Big farm, Oslo", "Arendal"].map(placeText), ["Skagen, Danmark", "Norway, Illinois", "Fåberg, ved Lillehammer", "Somewhere, ved Warszawa", "Big gård, Oslo", "Arendal"]);
  assert.deepEqual(["Ola Test (born about 1787)", "Ola Test the younger", "Ola of Farm", "Kari Test, born Holm"].map(nameText), ["Ola Test (født omkring 1787)", "Ola Test den yngre", "Ola fra Farm", "Kari Test, født Holm"]);
  assert.equal(origin("1900 census"), "Folketellingen 1900");
  assert.equal(date(undefined), undefined);
});

const p = (id, name, parents = [], more = {}) => ({ id, name, parents, spouses: [], living: false, ...more });
const data = {
  root: "me",
  people: [p("me", "Mia Test", ["pa", "ma"]), p("pa", "Pal Test", ["g1", "g2"]), p("ma", "Mari Holm", ["g3", "g4"]), p("g1", "Gus Test", ["x1", "x2"], { born: { date: "about 1870" }, bio: "He built boats.", spouses: ["g2"] }), p("g2", "Gerd Test"), p("g3", "Gorm Holm"), p("g4", "Gun Holm"),
    p("x1", "Xan Test", ["z1", "z2"]), p("x2", "Xenia Test"), p("z1", "Zakarias Test", ["q1", "q2"]), p("z2", "Zara Test"), p("q1", "Q Test"), p("q2", "Qa Test"), p("bro", "Bo Test", ["x1", "x2"], { sex: "m" }), p("kid", "Kid Test", ["bro"], { spouses: ["wife"] }), p("wife", "Vi Test")],
  events: [{ date: "1930", title: "Built a boat", people: ["g1"], text: "A big one." }],
  documents: [{ id: "r1", title: "Wedding", date: "3 May 1925", people: ["g1", "g2"] }],
};

test("relatives in Norwegian, with far- and mor- where they differ", () => {
  setLang("no");
  const m = buildModel(data);
  const words = { pa: "Mias far", g1: "Mias farfar", g2: "Mias farmor", g3: "Mias morfar", g4: "Mias mormor", x1: "Mias oldefar", z2: "Mias tippoldemor", q1: "Mias 2 × tippoldefar", bro: "Mias grandonkel", kid: "fetter eller kusine til Mias far", wife: "Gift med fetter eller kusine til Mias far" };
  for (const [id, said] of Object.entries(words)) assert.equal(m.relation(id), said);
  assert.equal(m.life(m.people.get("g1")), "Født omkring 1870");
  assert.equal(layout(m).ties.find((x) => [x.a, x.b].includes("g1")).text, "gift 1925");
  assert.deepEqual(m.sides.map((s) => s.name), ["Gus' slekt", "Gerds slekt", "Gorms slekt", "Guns slekt"]);
});

test("the data stays in English underneath: same sexes, same chart, and nothing new by changing language", () => {
  const en = buildModel(data), known = knownAfter(en, null, new Set()), chart = layout(en);
  setLang("no", { "He built boats.": "Han bygde båter.", "Built a boat": "Bygde en båt", "Wedding": "Bryllup" });
  const no = buildModel(data);
  assert.equal(tr("Built a boat"), "Bygde en båt");
  assert.equal(tr("A big one."), "A big one.");
  assert.equal(tr("constructor"), "constructor");
  assert.equal(newsIn(no, known).size, 0);
  assert.equal(digest(no, new Set(["story:e0"])).items[0].title, "Bygde en båt");
  assert.deepEqual([...no.people.keys()].map(no.isMan), [...en.people.keys()].map(en.isMan));
  assert.deepEqual([...layout(no).nodes].map(([id, n]) => [id, n.x, n.col]), [...chart.nodes].map(([id, n]) => [id, n.x, n.col]));
  assert.equal(t("Show all {n}", { n: 3 }), "Vis alle 3");
});

test("a link can carry the language and the password, and still lead somewhere", () => {
  assert.deepEqual(readLink("#no&key=made-up%20words"), { lang: "no", key: "made-up words", route: "" });
  assert.deepEqual(readLink("#no&person/nils&key=a&b=c"), { lang: "no", key: "a&b=c", route: "person/nils" });
  assert.deepEqual(readLink("#key=x"), { lang: null, key: "x", route: "" });
  assert.deepEqual(readLink("#en"), { lang: "en", key: null, route: "" });
  assert.deepEqual(readLink("#made-up"), { lang: null, key: "made-up", route: "" });
  for (const route of ["", "person/nils", "place/north", "timeline/photo:p1/person:nils", "tree"]) assert.deepEqual(readLink(`#${route}`), { lang: null, key: null, route });
  assert.equal(readLink("#key=100%").key, "100%");
});

test("the password leaves the address at once, and a plain route is left alone", () => {
  const go = (hash) => { const out = []; takeLink({ hash, pathname: "/tools/family/", search: "" }, { replaceState: (...a) => out.push(a[2]) }); return out; };
  assert.deepEqual(go("#no&key=made-up"), ["/tools/family/"]);
  assert.deepEqual(go("#no&person/nils&key=made-up"), ["/tools/family/#person/nils"]);
  assert.deepEqual(go("#key="), ["/tools/family/"]);
  assert.deepEqual(go("#person/nils"), []);
});

// The real script and the real vault, on a folder of their own.
const dir = mkdtempSync(join(tmpdir(), "family-")), PASSWORD = "Made-Up Words";
after(() => rmSync(dir, { recursive: true }));
const lock = (mode) => execFileSync(process.execPath, [join(here, "family-lock.mjs"), mode], { env: { ...process.env, FAMILY_DIR: dir, FAMILY_PASSWORD: PASSWORD }, stdio: "pipe" });
test("the Norwegian texts are locked and unlocked with the rest, and may be missing", async () => {
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data/family.json"), JSON.stringify(data));
  lock("lock");
  assert.deepEqual(readdirSync(join(dir, "locked")), ["family.enc"]);

  let hits = [];
  globalThis.location = { hostname: "example.com", search: "" };
  globalThis.fetch = async (url) => { hits.push(url); const f = join(dir, url.replace("/tools/family/", "")); return existsSync(f) ? new Response(readFileSync(f)) : new Response("", { status: 404 }); };
  const vault = await import("../src/family/vault.mjs");
  assert.equal(await vault.load("wrong"), null);
  assert.equal(await vault.load(null), null);
  assert.deepEqual(await vault.load(PASSWORD), data);
  assert.equal(await vault.norwegian(), null);

  const nb = { "Built a boat": "Bygde en båt" };
  writeFileSync(join(dir, "data/nb.json"), JSON.stringify(nb));
  lock("lock");
  assert.ok(!readFileSync(join(dir, "locked/nb.enc")).includes("Bygde"));
  assert.deepEqual(await vault.norwegian(), nb);
  assert.ok(hits.every((u) => !/made/i.test(u)));

  // Without data/nb.json the locked one is kept, and unlock brings it back.
  rmSync(join(dir, "data"), { recursive: true });
  lock("unlock");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "data/nb.json"))), nb);
  rmSync(join(dir, "data/nb.json"));
  lock("lock");
  assert.ok(existsSync(join(dir, "locked/nb.enc")));

  // No connection is not a wrong password.
  globalThis.fetch = async () => { throw new TypeError("no network"); };
  await assert.rejects(vault.load(PASSWORD), /offline/);
});
