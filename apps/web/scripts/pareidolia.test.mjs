// Tests for the asteroid pareidolia matcher (src/blog/apps/asteroid-pareidolia/engine).
// The fixtures come from the offline bake (pareidolia-engine: `run.ps1 fixtures`), so the browser code and
// the Python that baked the data cannot drift apart.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { buildCatalogue, decodeMesh, gunzip } from "../src/blog/apps/asteroid-pareidolia/engine/assets.mjs";
import { coarseCpu, createCpuBackend } from "../src/blog/apps/asteroid-pareidolia/engine/cpu.mjs";
import { FLIP, quatMul, quatNormalize, rollQuat } from "../src/blog/apps/asteroid-pareidolia/engine/math.mjs";
import { searchAll, seedPose } from "../src/blog/apps/asteroid-pareidolia/engine/search.mjs";
import { canonicalise, ellipseBaseline, fromRuns, iou, queryBits, resample } from "../src/blog/apps/asteroid-pareidolia/engine/shape2d.mjs";
import { standout, studentSf, verdict } from "../src/blog/apps/asteroid-pareidolia/engine/stats.mjs";
import { bestView, dateOf, distance, earthDirection, eclipticToBody, julianDate, locate, longitude, nextClosest, planetPosition, solveKepler } from "../src/blog/apps/asteroid-pareidolia/engine/orbits.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const fixtures = JSON.parse(readFileSync(here("./fixtures/pareidolia.json"), "utf8"));
const base = "../static/pareidolia/";
const manifest = JSON.parse(readFileSync(here("../src/blog/apps/asteroid-pareidolia/assets.json"), "utf8"));

export async function loadFromDisk() {
  const doc = JSON.parse(readFileSync(here(base + manifest.bodies), "utf8"));
  const [meshes, index] = await Promise.all([doc.meshes, doc.index].map((name) => gunzip(readFileSync(here(base + name)))));
  return buildCatalogue(doc, meshes, index);
}

const catalogue = await loadFromDisk();
const cpu = createCpuBackend(catalogue);
const byId = (id) => catalogue.bodies.find((b) => b.id === id);

test("certainty matches scipy", () => {
  assert.ok(Math.abs(studentSf(2.0, 10) - 0.036694017) < 1e-7);
  assert.ok(Math.abs(studentSf(-1.0, 3) - 0.8044989) < 1e-6);
  for (const c of fixtures.stats) {
    const s = standout(c.scores);
    assert.ok(Math.abs(s.z - c.z) < 1e-6 * Math.max(1, Math.abs(c.z)), `z ${s.z} vs ${c.z}`);
    assert.ok(Math.abs(s.p - c.p) < 1e-6 + 1e-4 * c.p, `p ${s.p} vs ${c.p}`);
  }
});

test("verdicts say when nothing matches", () => {
  assert.equal(verdict({ iou: 0.5, certainty: 0.99, ellipseIou: 0.3 }).level, "none");
  assert.equal(verdict({ iou: 0.9, certainty: 0.99, ellipseIou: 0.89 }).level, "blob");
  assert.equal(verdict({ iou: 0.8, certainty: 0.97, ellipseIou: 0.6 }).level, "strong");
  assert.equal(verdict({ iou: 0.8, certainty: 0.5, ellipseIou: 0.6 }).level, "weak");
});

test("the catalogue loads and every mesh is sane", () => {
  assert.ok(catalogue.bodies.length >= 100);
  assert.equal(catalogue.masks.length, catalogue.bodies.length * catalogue.views * catalogue.words);
  for (const b of catalogue.bodies) {
    assert.ok(b.credit && b.name && b.url, `${b.id} has a credit`);
    let far = 0;
    for (let i = 0; i < b.vertexCount; i++) {
      const k = 3 * (b.firstVertex + i);
      far = Math.max(far, Math.hypot(catalogue.positions[k], catalogue.positions[k + 1], catalogue.positions[k + 2]));
    }
    assert.ok(far > 0.8 && far <= 1.05, `${b.id} fills the unit sphere (${far})`);
    for (let i = 0; i < b.indexCount; i++) {
      const v = catalogue.indices[b.firstIndex + i];
      assert.ok(v >= b.firstVertex && v < b.firstVertex + b.vertexCount);
    }
  }
});

test("display meshes decode, whole and at the matching meshes' scale", async () => {
  for (const body of catalogue.bodies) {
    const mesh = decodeMesh(await gunzip(readFileSync(here(base + body.display))), 0, catalogue.doc.quant);
    assert.equal(mesh.indices.length / 3, body.display_tris, body.id);
    let top = 0;
    for (const i of mesh.indices) top = Math.max(top, i);
    assert.equal(top, mesh.positions.length / 3 - 1, `${body.id} uses every vertex`);
    let far = 0;
    for (let i = 0; i < mesh.positions.length; i += 3) far = Math.max(far, Math.hypot(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]));
    assert.ok(far > 0.99 && far < 1.01, `${body.id} display mesh has bounding radius 1 (${far})`);
  }
});

test("JS silhouettes match the offline GPU renderer (camera convention)", () => {
  for (const f of fixtures.silhouettes) {
    const pose = [...f.quat, 1 / f.half, -f.cx / f.half, -f.cy / f.half];
    const mine = cpu.silhouette(byId(f.body), pose, f.size);
    const truth = fromRuns(f.rle, f.size);
    const score = iou(mine, truth);
    assert.ok(score > 0.985, `${f.body}: IoU ${score}`);
  }
});

test("a stored view's pose reproduces its stored mask; rolls and mirrors map back", () => {
  const body = byId("kleopatra");
  const { res, words, views } = catalogue;
  for (const local of [3, 77, 200]) {
    const view = body.index * views + local;
    const stored = new Uint8Array(res * res);
    for (let i = 0; i < res * res; i++) stored[i] = (catalogue.masks[view * words + (i >> 5)] >>> (i & 31)) & 1;
    assert.ok(iou(cpu.silhouette(body, seedPose(catalogue, view, 0, 0, 72), res), stored) > 0.85);

    // Draw this view, turned and flipped, and check the coarse hit's seed pose lands back on the drawing.
    for (const [turn, mirror] of [[0.7, false], [2.1, true]]) {
      let q = quatMul(catalogue.viewQuats[local], rollQuat(turn));
      if (mirror) q = quatMul(q, FLIP);
      const drawing = cpu.silhouette(body, [...quatNormalize(q), 0.8, 0.1, -0.05], 256);
      const canon = canonicalise(drawing, 256, 256);
      const coarse = coarseCpu(catalogue, queryBits(canon.mask, res, 72), 72);
      let best = { score: -1 };
      for (let v = body.index * views; v < (body.index + 1) * views; v++) {
        for (let m = 0; m < 2; m++) if (coarse.score[2 * v + m] > best.score) best = { score: coarse.score[2 * v + m], v, m };
      }
      const pose = seedPose(catalogue, best.v, coarse.roll[2 * best.v + best.m], best.m, 72);
      const again = cpu.silhouette(body, pose, 64);
      const score = iou(again, resample(canon.mask, 64));
      assert.ok(score > 0.8, `seed pose IoU ${score} (coarse ${best.score})`);
    }
  }
});

test("ellipse baseline is near the offline optimiser's", () => {
  for (const d of fixtures.drawings) {
    const canon = canonicalise(fromRuns(d.rle, d.size), d.size, d.size);
    const mine = ellipseBaseline(canon.mask);
    assert.ok(mine > d.ellipse_iou - 0.03 && mine < d.ellipse_iou + 0.08, `${d.name}: ${mine} vs ${d.ellipse_iou}`);
  }
});

test("an unseen view of a body finds that body and its pose (CPU matcher)", async () => {
  for (const [id, q] of [["67p", [0.3, -0.5, 0.2, 0.78]], ["itokawa", [-0.6, 0.1, 0.55, 0.57]]]) {
    const body = byId(id);
    const truth = [...quatNormalize(q), 0.9, 0.05, 0.02];
    const drawing = cpu.silhouette(body, truth, 256);
    const canon = canonicalise(drawing, 256, 256);
    const result = await searchAll(catalogue, cpu, canon);
    assert.equal(result.winner.body.id, id);
    assert.ok(result.iou > 0.9, `IoU ${result.iou}`);
    assert.ok(result.certainty > 0.9, `certainty ${result.certainty}`);
    // the pose in the drawing's own frame reproduces the drawing
    const again = cpu.silhouette(body, result.winner.pose, 128);
    assert.ok(iou(again, resample(canon.mask, 128, 0, false, 2)) > 0.9);
  }
});

test("the stage's orthographic camera reproduces the matcher's silhouette; perspective does not", async () => {
  const { projector, orthoWindow, dollyDistance } = await import("../src/blog/apps/asteroid-pareidolia/engine/camera.mjs");
  const { silhouetteWith } = await import("../src/blog/apps/asteroid-pareidolia/engine/cpu.mjs");
  const body = byId("67p");
  const pose = [...quatNormalize([0.48, -0.76, 0.27, -0.34]), 0.93, 0.04, -0.03];
  // a drawing whose canonical frame sits off-centre in a 608 x 456 stage
  const frame = { cx: 331, cy: 204, k: 190 };
  const stage = { width: 608, height: 456 };
  const res = 512;
  const engine = cpu.silhouette(body, pose, res); // the matcher's picture, canonical square
  const viaStage = (fov) => {
    const project = projector(pose, frame, stage, fov);
    const out = [0, 0];
    return silhouetteWith(catalogue, body, res, (x, y, z, px) => {
      project(x, y, z, out); // stage pixels -> back to the canonical square
      px[0] = (((out[0] - frame.cx) / frame.k + 1) / 2) * res;
      px[1] = ((1 - (frame.cy - out[1]) / frame.k) / 2) * res;
    });
  };
  assert.ok(iou(viaStage(0), engine) >= 0.99, `ortho IoU ${iou(viaStage(0), engine)}`);
  assert.ok(iou(viaStage(38), engine) < 0.97, "a 38 degree lens visibly changes the outline");
  assert.ok(iou(viaStage(1.2), engine) > iou(viaStage(38), engine), "and it converges as the lens narrows");
  // the dolly keeps the framing at the body's centre: half the stage height at distance d spans the same units
  const w = orthoWindow(pose, frame, stage);
  for (const fov of [2, 10, 38]) assert.ok(Math.abs(dollyDistance(w.halfH, fov) * Math.tan((fov * Math.PI) / 360) - w.halfH) < 1e-9);
});

// ---------------------------------------------------------------- solar system locator
// Reference: JPL Horizons, heliocentric (@sun) ecliptic J2000 state vectors at 2026-Dec-12 00:00 TDB
// (JD 2461386.5), in km.
const AU_KM = 149597870.7;
const HORIZONS_JD = 2461386.5;
const HORIZONS = {
  Earth: [2.66287820851714e7, 1.448796331967279e8, -8.986461789116263e3],
  Jupiter: [-5.816094170956616e8, 5.452718277362301e8, 1.074769220234203e7],
  eros: [1.106916799230039e8, -2.415962736219497e8, -8.522667247394934e6],
  bennu: [3.449198819131657e7, -1.910897337923251e8, -2.030872445931742e7],
};
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test("locator: planets and asteroids land where JPL Horizons puts them", () => {
  assert.ok(Math.abs(solveKepler(1, 0) - 1) < 1e-12);
  for (const e of [0.1, 0.64, 0.967]) {
    for (const M of [-3, 0.01, 1, 3.1, 40]) {
      const E = solveKepler(M, e);
      const back = E - e * Math.sin(E);
      assert.ok(Math.abs(Math.sin(back - M)) < 1e-9 && Math.cos(back - M) > 0, `Kepler e ${e} M ${M}`);
    }
  }
  const check = (name, got, degrees, au) => {
    const want = HORIZONS[name].map((v) => v / AU_KM);
    const dLon = apart(longitude(got), longitude(want));
    const dR = Math.abs(distance(got) - distance(want));
    assert.ok(dLon < degrees, `${name}: longitude off by ${dLon.toFixed(3)} deg`);
    assert.ok(dR < au, `${name}: distance off by ${dR.toFixed(4)} au`);
    return `${name} ${dLon.toFixed(3)} deg, ${dR.toFixed(4)} au`;
  };
  const notes = [
    check("Earth", planetPosition("Earth", HORIZONS_JD), 0.1, 0.001),
    check("Jupiter", planetPosition("Jupiter", HORIZONS_JD), 0.5, 0.02),
    check("eros", locate(byId("eros"), catalogue.bodies, HORIZONS_JD).at, 1, 0.01),
    check("bennu", locate(byId("bennu"), catalogue.bodies, HORIZONS_JD).at, 1, 0.01),
  ];
  console.log(`    off from Horizons: ${notes.join("; ")}`);
  // 2026-12-12 00:00 UTC is that Julian date (TDB is 69 s ahead, which is nothing here)
  assert.ok(Math.abs(julianDate(new Date(Date.UTC(2026, 11, 12))) - HORIZONS_JD) < 1e-9);
});

test("locator: every body has an orbit or a parent, and moons sit at what they orbit", () => {
  for (const body of catalogue.bodies) {
    const found = locate(body, catalogue.bodies, HORIZONS_JD);
    assert.ok(found, `${body.id} has nowhere to be drawn`);
    const r = distance(found.at);
    assert.ok(r > 0.2 && r < 60 && found.at.every(Number.isFinite), `${body.id} at ${r} au`);
    // elements are baked near the present, so a fixed ellipse has not had years to drift
    if (found.epoch) assert.ok(Math.abs(found.epoch - HORIZONS_JD) < 3 * 365.25, `${body.id}: stale elements`);
  }
  const at = (id) => locate(byId(id), catalogue.bodies, HORIZONS_JD);
  assert.equal(at("hyperion").moonOf, "Saturn");
  assert.deepEqual(at("hyperion").at, planetPosition("Saturn", HORIZONS_JD));
  assert.equal(at("dimorphos").moonOf, byId("didymos").name);
  assert.deepEqual(at("dimorphos").at, at("didymos").at);
  assert.equal(locate({ name: "x" }, catalogue.bodies, HORIZONS_JD), null);
  assert.equal(locate({ name: "x", orbit: { a: -3, e: 1.2 } }, catalogue.bodies, HORIZONS_JD), null);
  const far = distance(at("arrokoth").at);
  assert.ok(far > 40 && far < 48, `Arrokoth at ${far} au`);
});

// ---------------------------------------------------------------- nearest Earth, and when Earth sees the match
// Reference: JPL Horizons geocentric distance (QUANTITIES=20), daily from 2026-12-13: the first local minimum.
test("next closest approach lands on the day JPL Horizons gives", () => {
  const from = julianDate(new Date(Date.UTC(2026, 11, 13)));
  const want = { eros: ["2028-05-26", 0.6267], bennu: ["2027-05-26", 1.9037], phobos: ["2027-02-20", 0.6779], halley: ["2027-01-27", 34.0439] };
  for (const [id, [date, au]] of Object.entries(want)) {
    const got = nextClosest(byId(id), catalogue.bodies, from);
    const days = Math.abs(got.jd - julianDate(new Date(`${date}T00:00:00Z`)));
    assert.ok(days < 1.5, `${id}: ${dateOf(got.jd).toISOString()} vs ${date}`);
    assert.ok(Math.abs(got.au - au) < 0.003, `${id}: ${got.au} au vs ${au}`);
  }
});

test("spin state: the pole points at (lambda, beta) and the matrix is a rotation", () => {
  const spin = { lambda: 103, beta: 55, period_h: 6.421418, t0: 2461000, phi0: 0 };
  const m = eclipticToBody(spin, 2461123.4);
  const rad = Math.PI / 180;
  const pole = [Math.cos(103 * rad) * Math.cos(55 * rad), Math.sin(103 * rad) * Math.cos(55 * rad), Math.sin(55 * rad)];
  const z = m[6] * pole[0] + m[7] * pole[1] + m[8] * pole[2];
  assert.ok(Math.abs(z - 1) < 1e-12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const dot = m[3 * r] * m[3 * c] + m[3 * r + 1] * m[3 * c + 1] + m[3 * r + 2] * m[3 * c + 2];
    assert.ok(Math.abs(dot - (r === c ? 1 : 0)) < 1e-12);
  }
});

test("best view finds the moment Earth looks along the matched camera", () => {
  // Juno with its DAMIT spin state (model 4395 era values are not needed: any spin will do for this check)
  const body = { ...byId("3-juno"), spin: { lambda: 105, beta: 21, period_h: 7.209531, t0: 2443000, phi0: 0 } };
  const near = nextClosest(body, catalogue.bodies, julianDate(new Date(Date.UTC(2026, 11, 13))));
  const planted = near.jd + 3.2171;
  const d = earthDirection(body, catalogue.bodies, planted);
  // the rotation taking +Z to d, as a quaternion [x, y, z, w]
  const half = Math.acos(Math.max(-1, Math.min(1, d[2]))) / 2;
  const axis = [-d[1], d[0], 0];
  const n = Math.hypot(...axis) || 1;
  const quat = [(axis[0] / n) * Math.sin(half), (axis[1] / n) * Math.sin(half), 0, Math.cos(half)];
  const got = bestView(body, catalogue.bodies, quat, near.jd);
  assert.ok(got.degrees < 0.05, `${got.degrees} degrees off, ${((got.jd - planted) * 1440).toFixed(2)} min`);
  assert.ok(Math.abs(got.jd - planted) * 1440 < 1, `${((got.jd - planted) * 1440).toFixed(2)} minutes from the planted time`);
  assert.equal(bestView(byId("eros"), catalogue.bodies, quat, near.jd), null);
});

test("baked spin states are complete, and a real one gives a best view", () => {
  const spun = catalogue.bodies.filter((b) => b.spin);
  assert.ok(spun.length >= 60, `${spun.length} bodies with a spin state`);
  for (const b of spun) for (const k of ["lambda", "beta", "period_h", "t0", "phi0"]) assert.ok(Number.isFinite(b.spin[k]), `${b.id}.spin.${k}`);
  const urania = byId("30-urania");
  const near = nextClosest(urania, catalogue.bodies, julianDate(new Date(Date.UTC(2026, 11, 13))));
  const view = bestView(urania, catalogue.bodies, [0.4632, -0.0102, -0.5696, 0.6789], near.jd);
  assert.ok(view && view.degrees >= 0 && view.degrees <= 180 && Math.abs(view.jd - near.jd) <= 15.01);
});
