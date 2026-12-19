// Print the feel table: what the rider does on the test strips, per ski.
// Run from apps/web: node scripts/ski-feel.mjs [key=value ...]   (feel overrides)
import { report } from "../src/skier/ride/strips.mjs";
import { SKI_IDS } from "../src/skier/ride/skis.mjs";

const feel = Object.fromEntries(process.argv.slice(2).map((a) => a.split("=")).map(([k, v]) => [k, Number(v)]));
const tables = SKI_IDS.map((ski) => report({ ski, feel }));
const keys = Object.keys(tables[0]);
const pad = Math.max(...keys.map((k) => k.length));
console.log("".padEnd(pad), ...SKI_IDS.map((s) => s.padStart(18)));
for (const k of keys) console.log(k.padEnd(pad), ...tables.map((t) => String(t[k]).padStart(18)));
