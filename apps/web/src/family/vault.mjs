// Where the family's data comes from. This repo is public, so the site only has locked/: the data encrypted
// with the family password (PBKDF2 + AES-GCM). data/ is the plain copy, on Lasse's machine only (gitignored).
// scripts/family-lock.mjs goes between the two and must use the same key and file names.
// On localhost the page reads data/; add ?locked to test the locked version there.
export const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname) && !location.search.includes("locked");
const BASE = "/tools/family/";
const bytes = (s) => new TextEncoder().encode(s);
let key;

async function makeKey(password) {
  const raw = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes("lassenordahl.com/tools/family"), iterations: 600000 },
    raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
async function unlock(file, withKey = key) {
  const res = await fetch(`${BASE}locked/${file}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  const buf = await res.arrayBuffer();
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, withKey, buf.slice(12));
}

const parse = (plain) => JSON.parse(new TextDecoder().decode(plain));

// Throws an OperationError when the password is wrong.
export async function open(password) {
  const k = await makeKey(password.trim().toLowerCase());
  const plain = await unlock("family.enc", k);
  key = k;
  remember.set(password);
  return parse(plain);
}
const remember = {
  get: () => { try { return localStorage.getItem("family-password"); } catch { return null; } },
  set: (v) => { try { localStorage.setItem("family-password", v); } catch { /* private window: ask again next time */ } },
};

// A file of the plain data. The dev server answers for a missing file with a page, which is not JSON.
async function local(name) {
  const res = await fetch(`${BASE}data/${name}`, { cache: "no-store" });
  return res.ok && res.headers.get("content-type")?.includes("json") ? res.json() : null;
}

// The Norwegian texts, { English: Norwegian }, read when first wanted. Null when there are none: the page is then in
// Norwegian with the family's texts in English.
let texts;
export function norwegian() {
  texts ??= (LOCAL ? local("nb.json") : unlock("nb.enc").then(parse)).catch(() => null).then((x) => { if (!x) texts = undefined; return x; });
  return texts;
}

// The data, or null when someone has to type the password. `linked` is a password that came with the address (link.mjs).
export async function load(linked) {
  if (LOCAL) {
    const data = await local("family.json");
    if (data) return data;
    throw new Error("static/tools/family/data/ is missing. Run scripts/family-lock.mjs unlock, or add ?locked to the address.");
  }
  for (const password of [linked, remember.get()]) {
    if (!password) continue;
    try { return await open(password); } catch (err) {
      if (err.name === "OperationError") continue;
      // No connection. The password is no longer in the address, so keep it for when the page is loaded again.
      if (!remember.get()) remember.set(password);
      throw new Error("offline");
    }
  }
  return null;
}

// Every picture has a small copy, s-<name>, except the handwritten names.
export const small = (file) => (file.startsWith("names/") ? file : file.replace(/([^/]+)$/, "s-$1"));
const urls = new Map();
export function pictureUrl(file) {
  if (LOCAL) return Promise.resolve(`${BASE}data/${file}`);
  if (!urls.has(file)) {
    const url = unlock(file.split("/").pop().replace(".webp", ".enc")).then((b) => URL.createObjectURL(new Blob([b], { type: "image/webp" })));
    url.catch(() => urls.delete(file));
    urls.set(file, url);
  }
  return urls.get(file);
}

// On Lasse's machine: call back when the data or its translation changes, so research shows up as it lands.
export function watch(changed) {
  if (!LOCAL) return;
  let seen;
  setInterval(async () => {
    const [data, words] = await Promise.all(["family.json", "nb.json"].map((f) => fetch(`${BASE}data/${f}`, { method: "HEAD", cache: "no-store" }).catch(() => null)));
    const at = (res) => (res.ok && res.headers.get("content-type")?.includes("json") && res.headers.get("last-modified")) || "";
    if (!data || !words || !at(data)) return;
    const stamp = `${at(data)} ${at(words)}`;
    if (seen && stamp !== seen) changed();
    else seen ??= stamp;
  }, 5000);
}
