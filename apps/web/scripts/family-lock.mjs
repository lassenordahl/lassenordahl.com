// The family tool's data is kept plain in static/tools/family/data/ (gitignored) and committed only
// encrypted, in locked/. This goes between the two.
//   FAMILY_PASSWORD=... node scripts/family-lock.mjs unlock   locked/ -> data/
//   FAMILY_PASSWORD=... node scripts/family-lock.mjs lock     data/ -> locked/
// family.json, the Norwegian texts nb.json (if there are any) and every picture family.json names.
// Must match the key and file naming in src/family/vault.mjs.
import { webcrypto as crypto } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// FAMILY_DIR is for the tests, which must not touch the real files.
const tool = process.env.FAMILY_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../static/tools/family");
const data = join(tool, "data"), locked = join(tool, "locked");
const mode = process.argv[2], password = process.env.FAMILY_PASSWORD?.trim().toLowerCase();
if (!["lock", "unlock"].includes(mode) || !password) {
  console.error("usage: FAMILY_PASSWORD=... node scripts/family-lock.mjs lock|unlock");
  process.exit(1);
}

const bytes = (s) => new TextEncoder().encode(s);
const raw = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
const key = await crypto.subtle.deriveKey(
  { name: "PBKDF2", hash: "SHA-256", salt: bytes("lassenordahl.com/tools/family"), iterations: 600000 },
  raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

async function open(path) {
  const buf = readFileSync(path);
  return Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, key, buf.subarray(12)));
}
async function seal(plain, path) {
  // Every seal uses a new iv, so leave a file alone when its contents have not changed.
  if (existsSync(path) && (await open(path).catch(() => null))?.equals(plain)) return false;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  writeFileSync(path, Buffer.concat([iv, Buffer.from(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain))]));
  return true;
}

// Every picture path named anywhere in family.json, each with its small copy.
function pictures(value, out = new Set()) {
  if (typeof value === "string") {
    if (value.endsWith(".webp")) {
      out.add(value);
      // Handwritten names are shown as they are; every other picture also has a small copy.
      if (!value.startsWith("names/")) out.add(value.replace(/([^/]+)$/, "s-$1"));
    }
  } else if (value && typeof value === "object") Object.values(value).forEach((v) => pictures(v, out));
  return out;
}
const sealedName = (file) => basename(file).replace(".webp", ".enc");

if (mode === "unlock") {
  const json = await open(join(locked, "family.enc"));
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "family.json"), json);
  const words = existsSync(join(locked, "nb.enc"));
  if (words) writeFileSync(join(data, "nb.json"), await open(join(locked, "nb.enc")));
  let n = 0;
  for (const file of pictures(JSON.parse(json))) {
    const from = join(locked, sealedName(file));
    if (!existsSync(from)) { console.warn(`no locked copy of ${file}`); continue; }
    mkdirSync(dirname(join(data, file)), { recursive: true });
    writeFileSync(join(data, file), await open(from));
    n++;
  }
  console.log(`unlocked family.json, ${words ? "nb.json" : "no nb.json"} and ${n} pictures`);
  const used = new Set([...pictures(JSON.parse(json))].map(sealedName).concat("family.enc", "nb.enc"));
  const extra = readdirSync(locked).filter((f) => !used.has(f));
  if (extra.length) console.warn(`${extra.length} locked files are not named in family.json: ${extra.join(" ")}`);
} else {
  const json = readFileSync(join(data, "family.json"));
  const files = [...pictures(JSON.parse(json))];
  const missing = files.filter((f) => !existsSync(join(data, f)));
  if (missing.length) {
    console.error(`missing from data/: ${missing.join(" ")}`);
    process.exit(1);
  }
  if (new Set(files.map(sealedName)).size !== files.length) {
    console.error("two pictures share a file name; locked/ is flat, so names must be unique");
    process.exit(1);
  }
  const nb = join(data, "nb.json"), words = existsSync(nb) && readFileSync(nb);
  if (words) JSON.parse(words); // half a file must not go out
  mkdirSync(locked, { recursive: true });
  let n = Number(await seal(json, join(locked, "family.enc")));
  if (words) n += Number(await seal(words, join(locked, "nb.enc")));
  else console.warn(existsSync(join(locked, "nb.enc")) ? "no data/nb.json: the locked Norwegian texts are left as they were" : "no data/nb.json: the page will have no Norwegian texts");
  for (const file of files) n += Number(await seal(readFileSync(join(data, file)), join(locked, sealedName(file))));
  const used = new Set(files.map(sealedName).concat("family.enc", "nb.enc"));
  const stale = readdirSync(locked).filter((f) => !used.has(f));
  for (const f of stale) rmSync(join(locked, f));
  console.log(`sealed ${n} changed files, removed ${stale.length}`);
}
