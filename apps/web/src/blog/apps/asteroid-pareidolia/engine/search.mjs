// The search: one drawing in, every body's best pose and score out, then the certainty.
//
//   1. coarse   every stored view of every body against every turn of the drawing (and its mirror image)
//   2. refine   per body, a few of its best coarse hits are improved by a small evolution strategy over
//               rotation, scale and shift, scoring exact triangle silhouettes
//   3. measure  every body's best pose is re-scored at full resolution, so all scores are on equal footing
//   4. certainty  is the winner an outlier among those scores? (stats.mjs)
//
// The backend (gpu.mjs or cpu.mjs) does the two heavy jobs: `coarse` and `score`. This file is the same for
// both. It is an async generator, so the page can show the search as it happens; nothing it yields is made up.

import { FLIP, makeRng, POSE, quatAngle, quatFromRotvec, quatMul, quatNormalize, rollQuat, viewLatLon } from "./math.mjs";
import { ellipseBaseline, queryBits } from "./shape2d.mjs";
import { lift, standout, verdict } from "./stats.mjs";

export const DEFAULTS = {
  gpu: { rolls: 72, seeds: 3, population: 64, iterations: 14, res: 64, finalRes: 256, batch: 16 },
  // Without a GPU the budget is smaller so a phone still answers in seconds; scores are a little lower and
  // noisier for it, for every body alike.
  cpu: { rolls: 72, seeds: 2, population: 20, iterations: 9, res: 40, finalRes: 128, batch: 8 },
};
const SIGMA = { rot: (4 * Math.PI) / 180, scale: 0.03, shift: 0.02, decay: 0.85 };
const SEED_GAP = 20; // degrees between a body's starting poses

// A coarse hit (stored view, roll, mirrored or not) as a pose in the drawing's canonical frame.
// The stored view v has u = s_v (R_v^T p).xy + t_v. The drawing turned by `angle` matched it, so the drawing
// itself matches the view rolled back; a mirrored match is the view from the far side (see FLIP).
export function seedPose(catalogue, view, roll, mirror, rolls) {
  const angle = (2 * Math.PI * roll) / rolls;
  const local = view % catalogue.views;
  let q = quatMul(catalogue.viewQuats[local], rollQuat(-angle));
  const s = catalogue.params[3 * view];
  const tx = catalogue.params[3 * view + 1];
  const ty = catalogue.params[3 * view + 2];
  let x = Math.cos(angle) * tx - Math.sin(angle) * ty;
  const y = Math.sin(angle) * tx + Math.cos(angle) * ty;
  if (mirror) {
    q = quatMul(q, FLIP);
    x = -x;
  }
  return [...quatNormalize(q), s, x, y];
}

function perturb(pose, sigma, rng, out, at) {
  const q = quatNormalize(
    quatMul(pose.slice(0, 4), quatFromRotvec(sigma.rot * rng.normal(), sigma.rot * rng.normal(), sigma.rot * rng.normal()))
  );
  out[at] = q[0];
  out[at + 1] = q[1];
  out[at + 2] = q[2];
  out[at + 3] = q[3];
  out[at + 4] = pose[4] * Math.exp(sigma.scale * rng.normal());
  out[at + 5] = pose[5] + sigma.shift * rng.normal();
  out[at + 6] = pose[6] + sigma.shift * rng.normal();
}

const aborted = (signal) => signal && signal.aborted;

export async function* search(catalogue, backend, canon, options = {}) {
  const cfg = { ...DEFAULTS[backend.kind === "gpu" ? "gpu" : "cpu"], ...options };
  const { signal } = options;
  const rng = makeRng(options.seed ?? 20261211);
  const started = performance.now();
  const { bodies, views } = catalogue;

  backend.setQuery(canon.mask);
  const ellipseIou = ellipseBaseline(canon.mask);

  // 1. coarse
  const bits = queryBits(canon.mask, catalogue.res, cfg.rolls);
  const coarse = await backend.coarse(bits, cfg.rolls);
  if (aborted(signal)) return;
  const entries = bodies.map((body) => {
    const hits = [];
    for (let v = 0; v < views; v++) {
      for (let mirror = 0; mirror < 2; mirror++) {
        const view = body.index * views + v;
        hits.push({ view, mirror, score: coarse.score[2 * view + mirror], roll: coarse.roll[2 * view + mirror] });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const seeds = [];
    for (const hit of hits) {
      const pose = seedPose(catalogue, hit.view, hit.roll, hit.mirror, cfg.rolls);
      if (seeds.every((s) => quatAngle(s.pose, pose) >= SEED_GAP)) seeds.push({ pose, score: hit.score });
      if (seeds.length === cfg.seeds) break;
    }
    return { body, coarse: hits[0].score, seeds, pose: seeds[0].pose, iou: hits[0].score, stage: "coarse" };
  });
  const order = entries.slice().sort((a, b) => b.coarse - a.coarse);
  yield { type: "coarse", entries: order, ms: performance.now() - started };

  // 2. refine, best coarse candidates first
  for (let b0 = 0; b0 < order.length; b0 += cfg.batch) {
    const batch = order.slice(b0, b0 + cfg.batch);
    const states = batch.flatMap((entry) => entry.seeds.map((seed) => ({ entry, pose: seed.pose, score: -1 })));
    const sigma = { ...SIGMA };
    for (let iter = 0; iter < cfg.iterations; iter++) {
      const tasks = states.map((state) => {
        const poses = new Float32Array(cfg.population * POSE);
        poses.set(state.pose, 0); // the parent competes too
        for (let k = 1; k < cfg.population; k++) perturb(state.pose, sigma, rng, poses, k * POSE);
        return { body: state.entry.body, poses };
      });
      const scores = await backend.score(tasks, cfg.res);
      if (aborted(signal)) return;
      states.forEach((state, i) => {
        let best = 0;
        for (let k = 1; k < cfg.population; k++) if (scores[i * cfg.population + k] > scores[i * cfg.population + best]) best = k;
        state.score = scores[i * cfg.population + best];
        state.pose = Array.from(tasks[i].poses.subarray(best * POSE, (best + 1) * POSE));
      });
      for (const key of ["rot", "scale", "shift"]) sigma[key] *= SIGMA.decay;
      for (const entry of batch) {
        const top = states.filter((s) => s.entry === entry).reduce((a, s) => (s.score > a.score ? s : a));
        entry.pose = top.pose;
        entry.iou = top.score;
        entry.stage = "refining";
      }
      yield { type: "iteration", batch, iteration: iter, iterations: cfg.iterations, done: b0, total: order.length };
    }
    for (const entry of batch) {
      entry.finalists = states.filter((s) => s.entry === entry).map((s) => s.pose);
      entry.stage = "refined";
    }
    yield { type: "batch", batch, done: Math.min(order.length, b0 + cfg.batch), total: order.length, ms: performance.now() - started };
  }

  // 3. measure every body's finalists at full resolution
  const tasks = order.map((entry) => ({ body: entry.body, poses: new Float32Array(entry.finalists.flat()) }));
  const exact = await backend.score(tasks, cfg.finalRes);
  if (aborted(signal)) return;
  let at = 0;
  for (const entry of order) {
    let best = 0;
    for (let k = 1; k < entry.finalists.length; k++) if (exact[at + k] > exact[at + best]) best = k;
    entry.iou = exact[at + best];
    entry.pose = entry.finalists[best];
    entry.stage = "final";
    at += entry.finalists.length;
  }

  // 4. certainty
  const ranking = order.slice().sort((a, b) => b.iou - a.iou);
  const test = standout(ranking.map((e) => e.iou));
  const winner = ranking[0];
  const result = {
    winner,
    ranking,
    iou: winner.iou,
    certainty: test.certainty,
    p: test.p,
    z: test.z,
    ellipseIou,
    lift: lift(winner.iou, ellipseIou),
    runnerUp: ranking[1],
    bodies: ranking.length,
    view: viewLatLon(winner.pose),
    backend: backend.kind,
    ms: performance.now() - started,
  };
  result.verdict = verdict(result);
  yield { type: "final", result };
}

// Run a search to the end and return the result (tests, eval).
export async function searchAll(catalogue, backend, canon, options) {
  let last = null;
  for await (const event of search(catalogue, backend, canon, options)) last = event;
  return last && last.type === "final" ? last.result : null;
}
