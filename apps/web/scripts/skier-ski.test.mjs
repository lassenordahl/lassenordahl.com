import assert from "node:assert/strict";
import test from "node:test";
import {
  PRESETS, PRESET_NAMES, MEASURED, createSki, mergeSpec, normalizeSpec, floorContact, fitCircle, integrate,
  stations, snowSki, meshData, bendSki, cantileverFrequency, DEG,
} from "../src/skier/ski/index.mjs";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);
const between = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

test("presets name a real ski and resolve without warnings", () => {
  assert.deepEqual(PRESET_NAMES, ["gs", "slalom", "allMountain", "freerideTwin", "enforcer94", "bent110"]);
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    assert.ok(PRESETS[name].model, name);
    assert.deepEqual(ski.warnings, [], name);
  }
  near(createSki("allMountain").length, 1.75, 0.03, "default ski is about the rig's 1.75 m");
});

test("sidecut radius recovered from the outline matches the spec within 2%", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    const sc = ski.spec.sidecut;
    const { tail, tip } = ski.widest;
    const w = ski.waistAt;
    const arcs = sc.waistArc > 0
      ? [[tail, w - ski.sidecut.back.m, sc.tail], [w - ski.sidecut.back.m, w + ski.sidecut.front.m, sc.waist], [w + ski.sidecut.front.m, tip, sc.tip]]
      : [[tail, tip, sc.waist]];
    for (const [a, b, radius] of arcs) {
      const pts = between(a + 0.005, b - 0.005, 60).map((x) => [x, ski.halfWidth(x)]);
      const fit = fitCircle(pts);
      assert.ok(Math.abs(fit.radius / radius - 1) < 0.02, `${name}: fitted ${fit.radius} vs ${radius}`);
    }
    if (sc.waistArc === 0) near(ski.sidecutRadius, sc.waist, sc.waist * 0.02, `${name} 3-point radius`);
  }
  // FIS / ISO 6289 radius of the race skis lands near the quoted value.
  near(createSki("gs").isoRadius, 30, 0.6, "gs ISO radius");
  near(createSki("slalom").isoRadius, 12.4, 0.25, "slalom ISO radius");
});

test("widths at the tip, waist and tail match the spec", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    const { width } = ski.spec;
    const xs = between(ski.ends.tail, ski.ends.tip, 4000);
    const front = xs.filter((x) => x > ski.waistAt).map(ski.width);
    const back = xs.filter((x) => x < ski.waistAt).map(ski.width);
    const middle = xs.filter((x) => x > ski.widest.tail && x < ski.widest.tip).map(ski.width);
    near(Math.max(...front), width.tip, 2e-4, `${name} tip`);
    near(Math.max(...back), width.tail, 2e-4, `${name} tail`);
    near(Math.min(...middle), width.waist, 2e-5, `${name} waist`);
    near(ski.width(ski.widest.tip), width.tip, 1e-9, `${name} tip widest point`);
    near(ski.width(ski.widest.tail), width.tail, 1e-9, `${name} tail widest point`);
    near(ski.width(ski.waistAt), width.waist, 1e-9, `${name} waist point`);
  }
});

test("unloaded on a flat floor a cambered ski touches at exactly its two contact points", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    assert.ok(ski.spec.camber > 0, name);
    const { tail, tip } = ski.contactPoints;
    assert.equal(ski.baseHeight(tail), 0, `${name} tail contact`);
    assert.equal(ski.baseHeight(tip), 0, `${name} tip contact`);
    for (const x of between(ski.ends.tail, ski.ends.tip, 3000)) {
      const h = ski.baseHeight(x);
      assert.ok(h >= 0, `${name} below the floor at ${x}`);
      // Away from the contact points the base is clear of the floor.
      if (Math.abs(x - tail) > 0.01 && Math.abs(x - tip) > 0.01) assert.ok(h > 1e-7, `${name} touches at ${x}`);
    }
    const touching = floorContact(name);
    assert.ok(touching.every((x) => Math.min(Math.abs(x - tail), Math.abs(x - tip)) < 0.005), name);
    assert.ok(touching.some((x) => Math.abs(x - tail) < 0.005) && touching.some((x) => Math.abs(x - tip) < 0.005), name);
    // Tip and tail ends stand at their rise.
    near(ski.baseHeight(ski.ends.tip), ski.spec.tip.rise, 1e-9, `${name} tip rise`);
    near(ski.baseHeight(ski.ends.tail), ski.spec.tail.rise, 1e-9, `${name} tail rise`);
  }
});

test("a flat-camber rocker ski touches along its camber section; full rocker at one point", () => {
  const flat = createSki(mergeSpec(PRESETS.freerideTwin, { camber: 0 }));
  const { tail, tip } = flat.contactPoints;
  for (const x of between(tail, tip, 500)) assert.equal(flat.baseHeight(x), 0, `flat section at ${x}`);
  for (const x of between(flat.ends.tail, tail - 0.002, 50)) assert.ok(flat.baseHeight(x) > 0);
  for (const x of between(tip + 0.002, flat.ends.tip, 50)) assert.ok(flat.baseHeight(x) > 0);

  const rocker = createSki(mergeSpec(PRESETS.freerideTwin, { camber: -0.004 }));
  const touching = floorContact(rocker, 4000, 1e-9);
  assert.ok(touching.length >= 1 && touching.every((x) => Math.abs(x - rocker.camberPeak) < 0.002), "one low point");
  near(rocker.baseHeight(rocker.contactPoints.tip), 0.004, 1e-9, "contact points lifted by the reverse camber");
});

test("stations agree with the shape functions and carry RESEARCH 8.1's fields", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    const rec0 = snowSki(ski, 13);
    for (const span of ["full", "edge", "contact"]) {
      const st = stations(ski, 13, { span });
      assert.equal(st.length, 13);
      const total = st.reduce((s, q) => s + q.ds, 0);
      const [a, b] = span === "full" ? [ski.ends.tail, ski.ends.tip] : span === "edge" ? [ski.widest.tail, ski.widest.tip] : [ski.contactPoints.tail, ski.contactPoints.tip];
      near(total, b - a, 1e-9, `${name} ${span} span`);
      for (const s of st) {
        near(s.width, ski.width(s.x), 1e-12, "width");
        near(s.halfWidth * 2, s.width, 1e-12, "half width");
        near(s.edgeOffset, s.halfWidth, 1e-12, "edge offset");
        near(s.sidecutOffset, s.halfWidth - ski.spec.width.waist / 2, 1e-12, "sidecut offset");
        near(s.baseHeight, ski.baseHeight(s.x), 1e-12, "base height");
        // Snow module convention: z0 = camberOffset + rockerLift, relative to the base under the boot.
        near(s.camberOffset + s.rockerLift, s.baseHeight - ski.baseHeight(0), 1e-12, "height parts");
        assert.ok(s.rockerLift >= s.shovelRise && s.shovelRise >= 0);
        assert.equal(s.length, s.ds);
        assert.equal(s.stiffness, s.k);
        assert.ok(s.torsion <= 1 && s.torsion >= 1 - rec0.torsionFactor - 1e-12);
        near(s.thickness, ski.thickness(s.x), 1e-12, "thickness");
        near(s.EI, ski.EI(s.x), 1e-9, "EI");
        near(s.GJ, ski.GJ(s.x), 1e-9, "GJ");
        near(s.s, s.x - ski.ends.tail, 1e-12, "s from the tail");
        assert.equal(s.inContact, s.x >= ski.contactPoints.tail && s.x <= ski.contactPoints.tip);
        if (s.clamped) {
          assert.equal(s.k, Infinity);
          assert.ok(Math.abs(s.x) <= ski.clamp);
        } else {
          near(s.lever, Math.abs(s.x) - ski.clamp, 1e-12, "lever");
          near(s.k, 1 / ski.compliance(s.x), 1e-6 * s.k, "k");
          near(s.k, (3 * s.EIeff) / s.lever ** 3, 1e-6 * s.k, "EIeff");
          assert.ok(s.kTorsion > 0 && Number.isFinite(s.kTorsion));
        }
      }
    }
    const rec = snowSki(ski, 13);
    for (const key of ["length", "contactLength", "sidecutRadius", "waistWidth", "camber", "EI", "torsionFactor", "mountOffset", "stations"]) {
      assert.ok(key in rec, `${name} snowSki.${key}`);
    }
    near(rec.contactLength, ski.contactPoints.tip - ski.contactPoints.tail, 1e-12, "contact length");
    // mountOffset as the snow module reads it: boot behind the contact length's middle.
    near(rec.mountOffset, (ski.contactPoints.tail + ski.contactPoints.tip) / 2, 1e-12, "mount offset");
    assert.equal(rec.chordMountOffset, ski.spec.mountOffset);
    const camberAtContact = rec.stations.find((q) => Math.abs(q.x - ski.contactPoints.tip) < q.ds);
    if (camberAtContact) assert.ok(camberAtContact.camberOffset < 0, `${name}: contact points hang below the boot`);
    assert.ok(rec.EI > 100 && rec.EI < 450, `${name} mean EI ${rec.EI} inside the measured 113-369 range, give or take`);
    assert.ok(rec.torsionFactor >= 0.05 && rec.torsionFactor <= 0.3);
  }
});

// Weld by position, then every undirected edge must be shared by exactly
// two triangles that walk it in opposite directions.
function checkClosed(mesh, label) {
  const { positions, indices } = mesh;
  assert.ok(positions.every(Number.isFinite), `${label}: NaN in positions`);
  assert.ok(mesh.normals.every(Number.isFinite), `${label}: NaN in normals`);
  const ids = new Map(), weld = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const key = [0, 1, 2].map((k) => Math.round(positions[3 * i + k] * 1e6)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    weld.push(ids.get(key));
  }
  const edges = new Map();
  let volume = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [weld[indices[t]], weld[indices[t + 1]], weld[indices[t + 2]]];
    assert.ok(new Set(tri).size === 3, `${label}: degenerate triangle`);
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const entry = edges.get(key) ?? { n: 0, dir: 0 };
      entry.n++;
      entry.dir += a < b ? 1 : -1;
      edges.set(key, entry);
    }
    const p = [indices[t], indices[t + 1], indices[t + 2]].map((i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]);
    volume += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6;
  }
  for (const [key, { n, dir }] of edges) {
    assert.equal(n, 2, `${label}: edge ${key} used ${n} times`);
    assert.equal(dir, 0, `${label}: edge ${key} walked the same way twice`);
  }
  return volume;
}

test("the mesh is closed and watertight, wound outward, with no NaN; also bent and twisted", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    const volume = checkClosed(meshData(ski), name);
    const solid = integrate((x) => ski.width(x) * ski.thickness(x), ski.ends.tail, ski.ends.tip, 400);
    assert.ok(volume > 0.85 * solid && volume < 1.02 * solid, `${name}: volume ${volume} vs ${solid}`);

    const bend = bendSki(ski, { load: 800, edgeAngle: 40 * DEG });
    const bent = meshData(ski, { deflection: { x: bend.x, v: bend.v }, twist: { edgeAngle: 40 * DEG, torsionFactor: 0.15 } });
    const bentVolume = checkClosed(bent, `${name} bent`);
    near(bentVolume, volume, 0.03 * volume, `${name} bending keeps the volume`);
    const perStation = meshData(ski, { deflection: stations(ski, 13).map((s) => 0.002 * Math.abs(s.x)) });
    checkClosed(perStation, `${name} station deflections`);
  }
});

test("mass integrates to the spec", () => {
  for (const name of PRESET_NAMES) {
    const ski = createSki(name);
    const spec = ski.spec.mass;
    const integral = integrate(ski.massPerLength, ski.ends.tail, ski.ends.tip, 1000);
    if (spec) near(integral, spec, 1e-3 * spec, `${name} mass`);
    near(ski.mass, integral, 1e-3 * integral, `${name} reported mass`);
    const fromStations = stations(ski, 25).reduce((s, q) => s + q.mass, 0);
    near(fromStations, integral, 0.01 * integral, `${name} station masses`);
    assert.ok(ski.mass > 1.5 && ski.mass < 2.6, `${name} ${ski.mass} kg`);
  }
  // A spec without a mass gets the laminate's.
  const derived = createSki(mergeSpec(PRESETS.allMountain, { mass: null }));
  near(derived.mass, derived.calibration.laminateMass, 1e-9, "laminate mass");
});

test("stiffness: laminate profile has the measured shape; a measured profile can replace it", () => {
  const ski = createSki("allMountain");
  const ref = MEASURED.xalibu171;
  // Same shape as the measured all-mountain ski: flat-topped under the foot,
  // falling to about a fifth of the peak 0.65 m ahead.
  const peak = ski.EI(0);
  assert.ok(peak > 240 && peak < 480, `peak EI ${peak}`);
  near(ski.EI(0.45) / peak, 147 / 337, 0.1, "EI at +0.45 m, share of the peak");
  near(ski.EI(0.65) / peak, 62 / 337, 0.06, "EI at +0.65 m, share of the peak");
  near(ski.GJ(0) / ski.EI(0), 0.6, 0.1, "GJ/EI under the foot");
  // First bending mode of the forebody, against 9.9-13.6 Hz measured.
  for (const name of PRESET_NAMES) {
    const f = cantileverFrequency(name, "tip");
    assert.ok(f > 9 && f < 14, `${name} forebody ${f} Hz`);
  }
  const measured = createSki(mergeSpec(PRESETS.allMountain, { stiffness: { profile: ref } }));
  ref.x.forEach((x, i) => {
    near(measured.EI(x), ref.EI[i], 1e-9, `measured EI at ${x}`);
    near(measured.GJ(x), ref.GJ[i], 1e-9, `measured GJ at ${x}`);
  });
  assert.ok(measured.EI(0.8) > 0 && measured.EI(0.8) < ref.EI.at(-1), "laminate shape continues past the measured span");
  // A mean-EI target scales the laminate.
  const scaled = createSki(mergeSpec(PRESETS.allMountain, { stiffness: { EI: 200 } }));
  near(scaled.EImean, 200, 0.5, "EI target");
});

test("pressed onto a floor: camber goes flat; edged, the footprint tends to R cos(theta)", () => {
  const ski = createSki("allMountain");
  const flat = bendSki(ski, { load: 1e5, edgeAngle: 0 });
  assert.ok(flat.pressed);
  const { tail, tip } = ski.contactPoints;
  flat.x.forEach((x, i) => {
    const gap = ski.baseHeight(x) + flat.v[i] - flat.floor;
    assert.ok(gap > -1e-6, `through the floor at ${x}`);
    // Flat over the middle of the contact length. Near the contact points
    // the unloaded arch curves the other way (it meets the floor
    // tangentially), and forces pushing up cannot unbend that, so the ends
    // stand a millimetre or so proud, as a real ski does.
    if (x > tail + 0.15 * (tip - tail) && x < tip - 0.15 * (tip - tail)) assert.ok(gap < 1e-4, `flat at ${x}: ${gap}`);
    if (x > tail && x < tip) assert.ok(gap < 2e-3, `near flat at ${x}: ${gap}`);
  });
  const light = bendSki(ski, { load: 100, edgeAngle: 0 });
  assert.ok(!light.pressed && light.carried > 99);
  for (const deg of [30, 45, 60]) {
    const e = deg * DEG;
    const b = bendSki(ski, { load: 1e6, edgeAngle: e });
    near(b.footprintRadius, ski.sidecutRadius * Math.cos(e), 0.03 * ski.sidecutRadius * Math.cos(e), `${deg} deg`);
    // Reverse camber: the widest points sit sidecut-depth * tan(theta) above the boot.
    const i = b.x.findIndex((x) => x >= ski.widest.tip - 0.05);
    assert.ok(b.v[i] > 0.5 * (ski.halfWidth(b.x[i]) - ski.halfWidth(0)) * Math.tan(e), `${deg} deg reverse camber`);
  }
});

test("spec helpers: presets by name, partial specs over the default, radius shorthand", () => {
  assert.throws(() => createSki("nope"), /Unknown ski preset/);
  const s = normalizeSpec({ length: 1.6 });
  assert.equal(s.length, 1.6);
  assert.equal(s.width.waist, PRESETS.allMountain.width.waist);
  assert.deepEqual(normalizeSpec({ sidecut: { radius: 14 } }).sidecut, { tip: 14, waist: 14, tail: 14, waistArc: 0 });
  const short = createSki({ length: 1.5, sidecut: { radius: 30 } });
  assert.ok(Array.isArray(short.warnings));
  checkClosed(meshData(short), "odd spec");
});

test("the snow module takes snowSki() as is", async (t) => {
  let normaliseSki;
  try {
    ({ normaliseSki } = await import("../src/skier/physics/snow/ski.mjs"));
  } catch {
    t.skip("snow module not present");
    return;
  }
  for (const name of PRESET_NAMES) {
    const rec = snowSki(name, 15);
    const n = normaliseSki(rec);
    assert.equal(n.N, 15);
    for (let i = 0; i < n.N; i++) {
      const s = rec.stations[i];
      near(n.z0[i], s.baseHeight - createSki(name).baseHeight(0), 1e-12, `${name} z0`);
      assert.equal(n.k[i], s.stiffness);
      near(n.yEdge[i], s.halfWidth, 1e-12, "edge offset");
      near(n.ds[i], s.length, 1e-12, "length");
      near(n.torsion[i], s.torsion, 1e-12, "torsion");
    }
  }
});
