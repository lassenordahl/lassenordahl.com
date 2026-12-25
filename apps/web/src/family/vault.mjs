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

// Throws an OperationError when the password is wrong.
export async function open(password) {
  const k = await makeKey(password.trim().toLowerCase());
  const plain = await unlock("family.enc", k);
  key = k;
  remember.set(password);
  return JSON.parse(new TextDecoder().decode(plain));
}
const remember = {
  get: () => { try { return localStorage.getItem("family-password"); } catch { return null; } },
  set: (v) => { try { localStorage.setItem("family-password", v); } catch { /* private window: ask again next time */ } },
};

// The data, or null when someone has to type the password.
// A link can carry it: /tools/family/#password. It leaves the address bar once used.
export async function load(isRoute) {
  if (LOCAL) {
    const res = await fetch(`${BASE}data/family.json`, { cache: "no-store" });
    if (res.ok && res.headers.get("content-type")?.includes("json")) return res.json();
    throw new Error("static/tools/family/data/ is missing. Run scripts/family-lock.mjs unlock, or add ?locked to the address.");
  }
  let hash = location.hash.slice(1);
  try { hash = decodeURIComponent(hash); } catch { /* a stray % sign */ }
  const linked = isRoute(hash) ? null : hash;
  if (linked) history.replaceState(null, "", location.pathname + location.search);
  for (const password of [linked, remember.get()]) {
    if (!password) continue;
    const data = await open(password).catch(() => null);
    if (data) return data;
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

// On Lasse's machine: call back when the data file changes, so research shows up as it lands.
export function watch(changed) {
  if (!LOCAL) return;
  let seen;
  setInterval(async () => {
    const res = await fetch(`${BASE}data/family.json`, { method: "HEAD", cache: "no-store" }).catch(() => null);
    const stamp = res?.ok && res.headers.get("last-modified");
    if (!stamp) return;
    if (seen && stamp !== seen) changed();
    else seen ??= stamp;
  }, 5000);
}
