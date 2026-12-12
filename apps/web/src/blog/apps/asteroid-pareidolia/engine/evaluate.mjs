// The eval, shared by node (CPU backend) and the browser (GPU backend):
//   known    drawings of things people say these bodies look like; does the expected body come out on top?
//   self     a real body's outline from a view that is not in the index; it must find itself
//   blobs    random smooth blobs; they must NOT come out certain (this is what keeps "certainty" honest)

import { createCpuBackend } from "./cpu.mjs";
import { makeRng, quatNormalize } from "./math.mjs";
import { searchAll } from "./search.mjs";
import { canonicalise, fromRuns } from "./shape2d.mjs";

// A random smooth blob: a few low harmonics around a circle.
export function blobMask(rng, size = 256) {
  const terms = [];
  for (let k = 2; k <= 5; k++) terms.push({ k, a: (0.28 * rng.next()) / (k - 1), ph: 2 * Math.PI * rng.next() });
  const stretch = 0.55 + 0.45 * rng.next();
  const mask = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - size / 2) / (size * 0.36);
      const dy = (y + 0.5 - size / 2) / (size * 0.36 * stretch);
      const th = Math.atan2(dy, dx);
      let r = 1;
      for (const t of terms) r += t.a * Math.cos(t.k * th + t.ph);
      if (Math.hypot(dx, dy) <= r) mask[y * size + x] = 1;
    }
  }
  return mask;
}

export async function runEval(catalogue, backend, drawings, { blobs = 20, self = 20, log = () => {} } = {}) {
  const rng = makeRng(99);
  const cpu = backend.kind === "cpu" ? backend : createCpuBackend(catalogue);
  const report = { backend: backend.kind, bodies: catalogue.bodies.length, known: [], self: [], blobs: [], ms: [] };
  const run = async (mask, size) => {
    const canon = canonicalise(mask, size, size);
    const result = await searchAll(catalogue, backend, canon);
    report.ms.push(result.ms);
    return result;
  };

  for (const d of drawings) {
    const r = await run(fromRuns(d.rle, d.size), d.size);
    const rank = d.expected.length ? r.ranking.findIndex((e) => d.expected.includes(e.body.id)) + 1 : null;
    report.known.push({
      name: d.name, expected: d.expected, rank, winner: r.winner.body.id, iou: r.iou, certainty: r.certainty,
      ellipse: r.ellipseIou, lift: r.lift, verdict: r.verdict.level, pose: r.winner.pose, view: r.view,
      top: r.ranking.slice(0, 3).map((e) => `${e.body.id} ${e.iou.toFixed(3)}`),
    });
    log(`${d.name}: ${r.winner.body.id} iou ${r.iou.toFixed(3)} certainty ${(100 * r.certainty).toFixed(1)}% rank ${rank} (${r.ms.toFixed(0)} ms)`);
  }

  const pool = catalogue.bodies.filter((b) => b.fidelity === "high" || b.fidelity === "medium");
  for (let i = 0; i < self; i++) {
    const body = pool[Math.floor(rng.next() * pool.length)];
    const q = quatNormalize([rng.normal(), rng.normal(), rng.normal(), rng.normal()]);
    const mask = cpu.silhouette(body, [...q, 0.85, 0, 0], 256);
    const r = await run(mask, 256);
    report.self.push({ id: body.id, hit: r.winner.body.id === body.id, winner: r.winner.body.id, iou: r.iou, certainty: r.certainty });
    log(`self ${body.id}: ${r.winner.body.id} iou ${r.iou.toFixed(3)} certainty ${(100 * r.certainty).toFixed(1)}%`);
  }

  for (let i = 0; i < blobs; i++) {
    const r = await run(blobMask(rng), 256);
    report.blobs.push({ winner: r.winner.body.id, iou: r.iou, certainty: r.certainty, lift: r.lift, verdict: r.verdict.level });
    log(`blob ${i}: ${r.winner.body.id} iou ${r.iou.toFixed(3)} certainty ${(100 * r.certainty).toFixed(1)}% ${r.verdict.level}`);
  }
  return report;
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function formatEval(report) {
  const lines = [];
  const withExpected = report.known.filter((k) => k.expected.length);
  lines.push(`Backend: ${report.backend}, ${report.bodies} bodies, mean query ${mean(report.ms).toFixed(0)} ms (max ${Math.max(...report.ms).toFixed(0)} ms).`, "");
  lines.push("| drawing | expected | winner | rank of expected | IoU | ellipse IoU | lift | certainty | verdict |", "|---|---|---|---|---|---|---|---|---|");
  for (const k of report.known) {
    lines.push(`| ${k.name} | ${k.expected.join(", ") || "-"} | ${k.winner} | ${k.rank ?? "-"} | ${k.iou.toFixed(3)} | ${k.ellipse.toFixed(3)} | ${k.lift.toFixed(2)} | ${pct(k.certainty)} | ${k.verdict} |`);
  }
  lines.push("", `Known look-alikes: rank 1 for ${withExpected.filter((k) => k.rank === 1).length}/${withExpected.length}, top 3 for ${withExpected.filter((k) => k.rank && k.rank <= 3).length}/${withExpected.length}, top 10 for ${withExpected.filter((k) => k.rank && k.rank <= 10).length}/${withExpected.length}.`);
  if (report.self.length) {
    lines.push("", `Unseen views of real bodies: ${report.self.filter((s) => s.hit).length}/${report.self.length} find their own body; mean IoU ${mean(report.self.map((s) => s.iou)).toFixed(3)}, mean certainty ${pct(mean(report.self.map((s) => s.certainty)))}.`);
    const missed = report.self.filter((s) => !s.hit).map((s) => `${s.id} -> ${s.winner}`);
    if (missed.length) lines.push(`Misses: ${missed.join("; ")}.`);
  }
  if (report.blobs.length) {
    const c = report.blobs.map((b) => b.certainty);
    lines.push("", `Random blobs (should not be certain): mean certainty ${pct(mean(c))}; above 95%: ${c.filter((x) => x > 0.95).length}/${c.length}; above 80%: ${c.filter((x) => x > 0.8).length}/${c.length}; verdicts: ${["none", "blob", "weak", "likely", "strong"].map((v) => `${v} ${report.blobs.filter((b) => b.verdict === v).length}`).join(", ")}.`);
  }
  return lines.join("\n");
}
