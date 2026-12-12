// Eval for the asteroid pareidolia matcher, CPU backend, in node:
//   node scripts/pareidolia-eval.mjs [--blobs 20] [--self 20]
// Prints markdown tables: the known look-alikes, unseen views of real bodies, and random blobs (which should
// NOT come out certain). The same eval runs on the GPU backend in the browser: /post/asteroid-pareidolia/?eval=1

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { buildCatalogue, gunzip } from "../src/blog/apps/asteroid-pareidolia/engine/assets.mjs";
import { createCpuBackend } from "../src/blog/apps/asteroid-pareidolia/engine/cpu.mjs";
import { runEval, formatEval } from "../src/blog/apps/asteroid-pareidolia/engine/evaluate.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const manifest = JSON.parse(readFileSync(here("../src/blog/apps/asteroid-pareidolia/assets.json"), "utf8"));
const base = "../static/pareidolia/";
const doc = JSON.parse(readFileSync(here(base + manifest.bodies), "utf8"));
const [meshes, index] = await Promise.all([doc.meshes, doc.index].map((name) => gunzip(readFileSync(here(base + name)))));
const catalogue = buildCatalogue(doc, meshes, index);
const fixtures = JSON.parse(readFileSync(here("./fixtures/pareidolia.json"), "utf8"));

const report = await runEval(catalogue, createCpuBackend(catalogue), fixtures.drawings, {
  blobs: arg("blobs", 20),
  self: arg("self", 20),
  log: (line) => process.stderr.write(line + "\n"),
});
console.log(formatEval(report));
