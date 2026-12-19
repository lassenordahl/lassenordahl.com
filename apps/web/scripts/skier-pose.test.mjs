import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { Quaternion } from "three";
import {
  BODIES, CYCLES, EASE, JOINTS, LENGTHS, LOCALS, TAGS,
  angle, between, blend, buildGraph, buildLibrary, distance, features, flows, forward, fromPositions, layout,
  mirror, mirrorJoints, mirrorKey, mirrorPose, sample, sequence, solveRoot, toPositions, toVectors,
} from "../src/skier/pose/index.mjs";

const data = JSON.parse(readFileSync(new URL("../static/tools/ski/poses/poses.json", import.meta.url), "utf8"));
const library = buildLibrary(data);
const graph = buildGraph(library);
const P = library.poses;

const finite = (pose) => [...LOCALS.map((n) => pose.local[n]), pose.root, pose.stance].filter(Boolean)
  .every((q) => [q.x, q.y, q.z, q.w].every(Number.isFinite) && Math.abs(q.length() - 1) < 1e-9);
const gap = (A, B) => Math.max(...JOINTS.map((j) => A[j].distanceTo(B[j])));
// Every bone of the canonical skeleton, from the pose file itself.
const boneError = (J) => Math.max(...data.bones.map(([a, b]) => Math.abs(J[a].distanceTo(J[b]) - data.lengths[`${a}-${b}`])));
const pairs = (keys, n) => {
  // A fixed spread of pairs, not all 5000.
  const out = [];
  for (let i = 0; i < n; i++) out.push([keys[(i * 37) % keys.length], keys[(i * 53 + 11) % keys.length]]);
  return out;
};

test("the skeleton is the one in poses.json", () => {
  const named = { hip: "pelvis-lhip", thigh: "lhip-lknee", shin: "lknee-lankle", foot: "lankle-ltoe", spine: "pelvis-neck",
    head: "neck-head", clavicle: "neck-lshoulder", upperarm: "lshoulder-lelbow", forearm: "lelbow-lwrist" };
  for (const k in named) assert.equal(LENGTHS[k], data.lengths[named[k]], k);
  assert.equal(data.poses.length, 55);
  assert.deepEqual(Object.keys(TAGS).sort(), data.poses.map((p) => p.id.split("-")[0]).sort());
  // One body per bone, apart from the two hip stubs the pelvis carries.
  assert.equal(BODIES.filter((b) => b.end).length, data.bones.length - 2);
});

test("positions -> rotations -> positions round-trips every pose", (t) => {
  let worst = 0, where = "";
  for (const p of data.poses) {
    const J = toVectors(p.joints);
    const pose = fromPositions(J);
    assert.ok(finite(pose), `${p.id} has a bad rotation`);
    const error = gap(forward(pose), J);
    if (error > worst) { worst = error; where = p.id; }
    // poses.json is rounded to 0.1 mm and its bones are off the canonical lengths by up to 0.11 mm.
    assert.ok(error < 3e-4, `${p.id} round-trips to ${(error * 1000).toFixed(3)} mm`);
  }
  t.diagnostic(`max round-trip error ${(worst * 1000).toFixed(3)} mm (${where})`);

  // And exactly, once the positions are on the canonical skeleton.
  let exact = 0;
  for (const p of data.poses) {
    const J = forward(fromPositions(toVectors(p.joints)));
    exact = Math.max(exact, gap(forward(fromPositions(J)), J));
  }
  t.diagnostic(`max round-trip error on canonical bone lengths ${exact.toExponential(2)} m`);
  assert.ok(exact < 1e-9);
});

test("mirroring swaps sides, and twice is the identity", () => {
  for (const p of data.poses) {
    const J = toVectors(p.joints);
    const pose = fromPositions(J);
    const twice = mirrorPose(mirrorPose(pose));
    for (const n of LOCALS) assert.ok(angle(twice.local[n], pose.local[n]) < 1e-9, `${p.id} ${n}`);
    assert.ok(angle(twice.root, pose.root) < 1e-9);
    assert.ok(gap(mirrorJoints(mirrorJoints(J)), J) === 0);
    // Mirroring the rotations is mirroring the body...
    assert.ok(gap(forward(mirrorPose(pose)), mirrorJoints(forward(pose))) < 1e-9, `${p.id} mirrors in rotation space`);
    // ...and the twist rules don't know left from right.
    const again = fromPositions(mirrorJoints(J)), flipped = mirrorPose(pose);
    for (const n of LOCALS) assert.ok(angle(again.local[n], flipped.local[n]) < 1e-6, `${p.id} ${n} twist is mirror-fair`);
  }
  for (const key of library.keys) {
    const a = P[key], b = P[mirrorKey(key)];
    assert.equal(mirrorKey(mirrorKey(key)), key);
    assert.ok(gap(toVectors(b.joints), mirrorJoints(toVectors(a.joints))) < 1e-6, `${key} stands mirrored in its stance frame`);
    const back = mirror(mirror(a));
    for (const n of LOCALS) assert.ok(angle(back.local[n], a.local[n]) < 1e-9);
    assert.ok(angle(back.stance, a.stance) < 1e-9);
  }
  // A left turn mirrored is a right turn.
  assert.ok(P["16"].features.lean > 30 && P["16m"].features.lean < -30);
  assert.equal(P["16"].tag.side, "L");
  assert.equal(P["16m"].tag.side, "R");
});

test("every library pose is finite, on the skeleton and stood in its stance frame", () => {
  assert.equal(library.keys.length, 55 * 2 + 11);
  for (const key of library.keys) {
    const e = P[key];
    assert.ok(finite(e), key);
    const J = toVectors(e.joints);
    assert.ok(JOINTS.every((j) => J[j].toArray().every(Number.isFinite)), key);
    assert.ok(boneError(J) < 1e-9, `${key} bones`);
    assert.ok(Object.values(e.features).every(Number.isFinite), `${key} features`);
    // Origin midway between the ankles; the two skis' mean heading is +z, level.
    assert.ok(J.lankle.clone().add(J.rankle).length() < 1e-9, key);
    const ski = ["l", "r"].map((s) => J[s + "toe"].clone().sub(J[s + "ankle"]).normalize());
    const heading = ski[0].add(ski[1]).normalize();
    assert.ok(Math.abs(heading.x) < 1e-6 && heading.z > 0.9, `${key} heading ${heading.toArray()}`);
    // Skis: on the snow plane (but for three poses whose shins lean too far apart for one
    // ankle), each within the ankle's range of its shin and within reach of its knee.
    for (const s of ["l", "r"]) {
      const shin = J[s + "knee"].clone().sub(J[s + "ankle"]), toe = J[s + "toe"].clone().sub(J[s + "ankle"]).normalize();
      const pitch = Math.abs(Math.asin(toe.y)) * 180 / Math.PI, ankle = shin.angleTo(toe) * 180 / Math.PI;
      assert.ok(ankle > 45 - 1e-6 && ankle < 100 + 1e-6, `${key} ${s} ankle ${ankle.toFixed(0)}°`);
      assert.ok(pitch < (["11", "21", "29"].includes(e.base) ? 14 : 1e-4), `${key} ${s} ski ${pitch.toFixed(1)}° off the snow`);
      // The foot's rotation in the shin's frame: the ankle's pitch and at most 30° of yaw.
      assert.ok(angle(e.local[s + "foot"], new Quaternion()) < (30 + 45 + 1) * Math.PI / 180, `${key} ${s} ski within its knee's reach`);
    }
    // Wide stances tagged as edged stand with both ankles on the snow.
    if (e.tag.up === "feet" && e.quality.width > 0.3 && !e.tag.out && !e.doubts.length) {
      assert.ok(Math.abs(e.features.lift) < 0.02, `${key} lift ${e.features.lift}`);
    }
    if (e.variant === "s") {
      assert.ok(gap(mirrorJoints(J), J) < 1e-6, `${key} is symmetric`);
      assert.ok(Math.abs(e.features.lean) < 1e-4 && Math.abs(e.features.lift) < 1e-6);
    }
  }
});

test("blends keep every bone's length and never go NaN", (t) => {
  let worst = 0, frames = 0;
  const check = (pose, what) => {
    assert.ok(finite(pose), `${what} has a bad rotation`);
    const J = toVectors(toPositions(pose));
    assert.ok(JOINTS.every((j) => J[j].toArray().every(Number.isFinite)), what);
    worst = Math.max(worst, boneError(J));
    frames++;
  };
  for (const [a, b] of pairs(library.keys, 400)) {
    for (const u of [0, 0.13, 0.5, 0.77, 1]) {
      const pose = blend(P[a], P[b], u);
      pose.root = solveRoot(pose).root;
      check(pose, `${a}>${b}@${u}`);
    }
  }
  for (const name in CYCLES) {
    const seq = sequence(library, CYCLES[name].steps, { loop: CYCLES[name].loop });
    for (const flow of [0, 1]) for (let s = -0.3; s < seq.duration + 0.3; s += 1 / 60) check(sample(seq, s, { flow }), `${name}@${s.toFixed(2)}`);
  }
  t.diagnostic(`max bone length drift over ${frames} blended frames: ${worst.toExponential(2)} m`);
  assert.ok(worst < 1e-9);
  // A raw position lerp of the same pair does shrink: that's what this replaces.
  const A = toVectors(P["16"].joints), B = toVectors(P["16m"].joints);
  const lerped = Object.fromEntries(JOINTS.map((j) => [j, A[j].clone().lerp(B[j], 0.5)]));
  assert.ok(boneError(lerped) > 0.02);
});

test("a pose blended with its mirror stays symmetric", () => {
  for (const key of library.keys) {
    const a = P[key], b = P[mirrorKey(key)];
    const mid = blend(a, b, 0.5);
    mid.root = solveRoot(mid).root;
    const J = toVectors(toPositions(mid));
    assert.ok(gap(mirrorJoints(J), J) < 1e-6, `${key} halfway to its mirror is symmetric`);
    assert.ok(Math.abs(features(J).lean) < 1e-4);
    // And either side of halfway are each other's mirror images.
    for (const u of [0.2, 0.35]) {
      const near = blend(a, b, u), far = blend(a, b, 1 - u);
      near.root = solveRoot(near).root; far.root = solveRoot(far).root;
      assert.ok(gap(mirrorJoints(toVectors(toPositions(near))), toVectors(toPositions(far))) < 1e-6, `${key}@${u}`);
    }
  }
  // Through the sampler too: the GS cycle's second half is its first, mirrored.
  const gs = sequence(library, CYCLES.gs.steps, { loop: true });
  for (let s = 0; s < gs.duration / 2; s += 0.05) {
    const left = toVectors(toPositions(sample(gs, s))), right = toVectors(toPositions(sample(gs, s + gs.duration / 2)));
    assert.ok(gap(mirrorJoints(left), right) < 1e-6, `gs@${s.toFixed(2)}`);
  }
});

test("sampling hits its keys, loops, clamps and moves without popping", (t) => {
  for (const name in CYCLES) {
    const { steps, loop } = CYCLES[name];
    const seq = sequence(library, steps, { loop });
    for (const flow of [0, 0.5, 1]) {
      for (const k of seq.keys) {
        const s = sample(seq, k.t, { flow });
        for (const n of LOCALS) assert.ok(angle(s.local[n], k.pose.local[n]) < 1e-6, `${name} ${k.key} ${n} at its key`);
        assert.ok(angle(s.root, k.pose.root) < 1e-6, `${name} ${k.key} root at its key`);
      }
    }
    const wrap = toVectors(toPositions(sample(seq, seq.duration + 0.4))), start = toVectors(toPositions(sample(seq, loop ? 0.4 : seq.duration)));
    assert.ok(gap(wrap, start) < 1e-9, `${name} ${loop ? "loops" : "clamps"}`);
    // No joint outruns a skier's hands: a pop would be tens of m/s.
    let fastest = 0, prev = null;
    const dt = 1 / 240;
    for (let s = 0; s <= seq.duration + (loop ? 0.2 : 0); s += dt) {
      const J = toVectors(toPositions(sample(seq, s)));
      if (prev) fastest = Math.max(fastest, gap(J, prev) / dt);
      prev = J;
    }
    t.diagnostic(`${name}: ${seq.duration.toFixed(2)} s, fastest joint ${fastest.toFixed(1)} m/s`);
    assert.ok(fastest < 16, `${name} fastest joint ${fastest.toFixed(1)} m/s`);
  }
  // Speed scales time, not shape.
  const slow = sequence(library, CYCLES.gs.steps, { loop: true, speed: 0.5 }), gs = sequence(library, CYCLES.gs.steps, { loop: true });
  assert.ok(Math.abs(slow.duration - 2 * gs.duration) < 1e-9);
  assert.ok(gap(toVectors(toPositions(sample(slow, 1.3))), toVectors(toPositions(sample(gs, 0.65)))) < 1e-9);
  // Two keys with an ease: the ends are the poses, the middle is the slerp.
  const ab = between(library, "41", "16", 0.8);
  assert.equal(sample(ab, 0.4, { flow: 0, ease: EASE.linear }).u, 0.5);
  const half = sample(ab, 0.4, { flow: 0, ease: EASE.linear }), direct = blend(P["41"], P["16"], 0.5);
  for (const n of LOCALS) assert.ok(angle(half.local[n], direct.local[n]) < 1e-9);
  assert.equal(sample(ab, 0).air, 0);
  const air = sequence(library, CYCLES.air.steps, { loop: true });
  assert.equal(sample(air, air.keys[3].t - 0.1).air, 1);
});

test("skis stay together and feet stay under the body through the cycles", (t) => {
  for (const name in CYCLES) {
    const { steps, loop } = CYCLES[name];
    const seq = sequence(library, steps, { loop });
    const keys = steps.map(([k]) => P[k]);
    const at = (fn) => keys.map((e) => fn(e.features, toVectors(e.joints)));
    const splayKeys = Math.max(...at((f) => Math.abs(f.splay))), liftKeys = Math.max(...at((f) => Math.abs(f.lift)));
    const ankleKeys = Math.min(...at((f, J) => J.lankle.distanceTo(J.rankle)));
    let splay = 0, lift = 0, ankles = Infinity, off = 0;
    for (let s = 0; s <= seq.duration; s += 1 / 120) {
      const J = toVectors(toPositions(sample(seq, s))), f = features(J);
      splay = Math.max(splay, Math.abs(f.splay)); lift = Math.max(lift, Math.abs(f.lift));
      ankles = Math.min(ankles, J.lankle.distanceTo(J.rankle));
      // Pelvis over the feet: inside the reach of a leg, above the snow.
      off = Math.max(off, Math.hypot(J.pelvis.x, J.pelvis.z));
      assert.ok(J.pelvis.y > 0.05, `${name}@${s.toFixed(2)} pelvis ${J.pelvis.y.toFixed(2)} m up`);
    }
    t.diagnostic(`${name}: skis ≤ ${splay.toFixed(0)}° apart (keys ${splayKeys.toFixed(0)}°), ankles ≥ ${ankles.toFixed(2)} m apart (keys ${ankleKeys.toFixed(2)}), one foot ≤ ${lift.toFixed(2)} m above the other (keys ${liftKeys.toFixed(2)})`);
    assert.ok(splay < splayKeys + 12, `${name} skis ${splay.toFixed(0)}° apart`);
    assert.ok(ankles > ankleKeys - 0.06, `${name} ankles ${ankles.toFixed(2)} m apart`);
    assert.ok(lift < liftKeys + 0.12, `${name} lift ${lift.toFixed(2)}`);
    assert.ok(off < 0.75, `${name} pelvis ${off.toFixed(2)} m off the feet`);
  }
});

test("distance is a distance", () => {
  for (const [a, b] of pairs(library.keys, 300)) {
    const d = distance(P[a], P[b]);
    assert.ok(Number.isFinite(d) && d >= 0);
    assert.ok(Math.abs(d - distance(P[b], P[a])) < 1e-12, "symmetric");
    assert.ok(Math.abs(d - distance(P[mirrorKey(a)], P[mirrorKey(b)])) < 1e-6, `${a} ${b} unchanged by mirroring both`);
    if (a !== b && P[a].base !== P[b].base) assert.ok(d > 0.05);
  }
  for (const key of library.keys) assert.equal(distance(P[key], P[key]), 0);
  // Like sits nearer like: the two tall neutral stances, against a laid-over carve.
  assert.ok(distance(P["41"], P["45"]) < distance(P["41"], P["16"]));
  assert.ok(distance(P["14"], P["19"]) < distance(P["14"], P["16"]), "two right apexes are nearer than a right and a left");
});

test("the graph holds the named cycles and is connected", (t) => {
  assert.ok(graph.nodes.length > 90);
  for (const key of graph.nodes) assert.ok(!P[key].tag.out);
  for (const key of library.keys) if (P[key].tag.out) assert.ok(!graph.nodes.includes(key));
  for (const e of graph.edges) {
    assert.ok(e.cost > 0 && e.cost < Infinity && e.seconds > 0, `${e.from}>${e.to}`);
    assert.ok(flows(P[e.from].tag, P[e.to].tag) > 0, `${e.from}>${e.to} is allowed`);
    // The graph doesn't know left from right.
    assert.ok(graph.from[mirrorKey(e.from)].some((m) => m.to === mirrorKey(e.to)), `${e.from}>${e.to} has its mirror`);
  }
  // Every step of every cycle is an edge the phase rules allow.
  const natural = {};
  for (const name in CYCLES) {
    const { steps, loop } = CYCLES[name];
    natural[name] = [0, 0];
    steps.forEach(([a], i) => {
      const b = (steps[i + 1] ?? (loop ? steps[0] : null))?.[0];
      if (!b || a === b) return;
      const e = graph.from[a].find((x) => x.to === b);
      assert.ok(e, `${name}: ${a} > ${b} is an edge`);
      assert.ok(e.cycles.includes(name));
      natural[name][e.kind === "near" ? 0 : 1]++;
    });
    // A loop's poses can all reach each other without leaving the graph.
    const keys = [...new Set(steps.map(([k]) => k))];
    for (const a of keys) for (const b of keys) if (a !== b && loop) assert.ok(graph.path(a, b), `${name}: ${a} reaches ${b}`);
    // The loop runs edge to edge in a plausible time.
    if (name === "gs") assert.ok(Math.abs(steps.reduce((s, [, x]) => s + x, 0) / 2 - 1.4) < 0.21);
  }
  t.diagnostic(`cycle steps among a node's nearest: ${Object.entries(natural).map(([n, [near, forced]]) => `${n} ${near}/${near + forced}`).join(", ")}`);
  // One strongly connected piece: any pose can be walked to from any other.
  const reach = (a) => { const seen = new Set([a]), todo = [a]; while (todo.length) for (const e of graph.from[todo.pop()]) if (!seen.has(e.to)) { seen.add(e.to); todo.push(e.to); } return seen; };
  const out = reach("41s");
  const stranded = graph.nodes.filter((n) => !out.has(n) || !reach(n).has("41s"));
  t.diagnostic(`${graph.nodes.length} nodes, ${graph.edges.length} edges, ${stranded.length} stranded`);
  assert.deepEqual(stranded, []);
  // From any cycle into any other, timed.
  const starts = Object.values(CYCLES).map((c) => c.steps[0][0]);
  for (const a of starts) for (const b of starts) {
    if (a === b) continue;
    const path = graph.path(a, b);
    assert.ok(path && path[0] === a && path.at(-1) === b);
    const timed = graph.timed(path);
    assert.ok(timed.slice(0, -1).every(([, s]) => s > 0.15 && s < 2));
    assert.ok(sequence(library, timed).duration > 0);
  }
  // A turn never runs backward, and sides change only through a release or a neutral stance.
  const tag = (phase, side = "-") => ({ phase, side });
  assert.equal(flows(tag("apex", "L"), tag("init", "L")), 0);
  assert.equal(flows(tag("apex", "L"), tag("apex", "R")), 0);
  assert.equal(flows(tag("release", "L"), tag("init", "R")), 1);
  assert.equal(flows(tag("release", "L"), tag("init", "L")), 0);
  assert.equal(flows(tag("neutral"), tag("air")), 0);
  assert.equal(flows(tag("air"), tag("neutral")), 0);
  assert.ok(graph.path("16", "16m").length >= 3, "left apex to right apex goes through something");

  const where = layout(library, graph.nodes);
  for (const key of graph.nodes) {
    const [x, y] = where[key], [mx, my] = where[mirrorKey(key)];
    assert.ok(x >= -1 && x <= 1 && y >= 0 && y <= 1);
    assert.ok(Math.abs(x + mx) < 0.02 && Math.abs(y - my) < 0.02, `${key} and its mirror are drawn mirrored`);
  }
  assert.ok(where["16"][0] < where["16m"][0], "left turns on the left");
});

test("the pose layer runs headless", () => {
  const dir = new URL("../src/skier/pose/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs"))) {
    const source = readFileSync(new URL(file, dir), "utf8");
    assert.ok(!/three\/addons|document\.|window\.|\bScene\b|\bMesh\b/.test(source), `${file} touches the scene or the DOM`);
  }
});
