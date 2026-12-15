/* Tool state client for lassenordahl.com/tools/<tool>/ pages.
 *
 * A plain script (no build step): <script src="/tools/_sdk/tool-state.js"></script>
 * then window.ToolState. Talks to the state API described at /tools/AGENTS.md.
 *
 *   const t = ToolState.open("skigame");
 *   await t.get();                    // current value, or null
 *   await t.put(value);               // needs the token
 *   await t.snapshots.list();         // [{ id, updatedAt, value }], newest first
 *   await t.snapshots.put(id, value); // needs the token
 *   await t.moves.get() / .put({ items })  // the log of how settings were moved
 *   await t.snapshots.del(id);        // needs the token
 *   t.doc("any/path").get() / .put(v) / .del(); t.collection("any").list()
 *
 * Reads are public. Writes need TOOLS_TOKEN, which this browser keeps in
 * localStorage after you unlock once (ToolState.mountBadge adds the button).
 *
 * ToolState.installClaudeShim(tool, aliases) gives a page written for a claude.ai
 * artifact (window.claude.use("db")) the same storage here, without editing
 * the page. It does nothing inside a real artifact.
 */
(function () {
  "use strict";
  const TOKEN_KEY = "ld-tools-token";
  const API_KEY = "ld-tools-api";
  const PROD_API = "https://lassenordahl-api.lasseanordahl.workers.dev/tools";
  const LOCAL_API = "http://localhost:8787/tools";

  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };

  function apiBase() {
    const meta = document.querySelector('meta[name="tools-api"]')?.content;
    const base = ls.get(API_KEY) || meta || (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? LOCAL_API : PROD_API);
    return base.replace(/\/+$/, "");
  }

  const token = () => ls.get(TOKEN_KEY);
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => { try { fn(!!token()); } catch {} });

  async function call(method, path, body) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET") {
      const t = token();
      if (!t) throw Object.assign(new Error("read-only: unlock with the tools token to save"), { status: 401 });
      headers.Authorization = "Bearer " + t;
    }
    const res = await fetch(apiBase() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 404 && method === "GET") return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
    return data;
  }

  const enc = (path) => String(path).split("/").map(encodeURIComponent).join("/");

  function open(tool) {
    const t = "/" + encodeURIComponent(tool);
    const doc = (path) => ({
      get: async () => (await call("GET", t + "/docs/" + enc(path)))?.value ?? null,
      put: (value) => call("PUT", t + "/docs/" + enc(path), value),
      del: () => call("DELETE", t + "/docs/" + enc(path)),
    });
    const collection = (path) => ({
      list: async () => (await call("GET", t + "/collections/" + enc(path)))?.docs ?? [],
    });
    const state = doc("state/current");
    return {
      tool, doc, collection,
      get: state.get, put: state.put, del: state.del,
      moves: doc("moves/current"), // { items: [{ t, how, changes: { key: [from, to] } }] }, oldest first
      snapshots: {
        list: collection("snapshots").list,
        get: (id) => doc("snapshots/" + id).get(),
        put: (id, value) => doc("snapshots/" + id).put(value),
        del: (id) => doc("snapshots/" + id).del(),
      },
    };
  }

  async function unlock(given) {
    const res = await fetch(apiBase() + "/auth", { headers: { Authorization: "Bearer " + given } });
    if (!res.ok) throw new Error(res.status === 401 ? "That token doesn't match." : `Couldn't check the token (HTTP ${res.status}).`);
    ls.set(TOKEN_KEY, given);
    emit();
  }
  function lock() { ls.set(TOKEN_KEY, null); emit(); }

  /** A subset of the artifact db API (doc().get/set/delete, collection().get) over open(tool).
   *  aliases renames paths, e.g. { "mountain/current": "state/current", "mountain-snapshots": "snapshots" }:
   *  a key that names a doc maps that doc, one that names a collection maps every doc in it.
   *  Any other path is stored as it is. */
  function claudeDb(tool, aliases = {}) {
    const t = open(tool);
    const rename = (path) => {
      if (aliases[path]) return aliases[path];
      const i = path.lastIndexOf("/"), col = path.slice(0, i);
      return i > 0 && aliases[col] ? aliases[col] + path.slice(i) : path;
    };
    const result = (value) => ({ exists: value !== null, data: () => value ?? undefined, metadata: { fromCache: false } });
    return {
      doc(path) {
        const d = t.doc(rename(path));
        return { get: async () => result(await d.get()), set: (v) => d.put(v), delete: () => d.del() };
      },
      collection(path) {
        const col = t.collection(rename(path));
        return { get: async () => ({ docs: (await col.list()).map((s) => ({ id: s.id, data: () => s.value })) }) };
      },
    };
  }

  function installClaudeShim(tool, aliases) {
    if (window.claude && typeof window.claude.use === "function") return false; // a real artifact
    const db = claudeDb(tool, aliases);
    window.claude = { use: async (name) => (name === "db" ? db : null) };
    return true;
  }

  /** A small fixed button: shows whether this browser can save, and unlocks or locks it. */
  function mountBadge() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ld-chip";
    b.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:50;min-height:24px;padding:2px 8px;font-size:10px;opacity:.75";
    const paint = () => {
      const on = !!token();
      b.textContent = on ? "saving to lassenordahl.com" : "read-only · unlock";
      b.title = on ? "This browser saves with the tools token. Click to forget it." : "Paste the tools token to save from this browser.";
    };
    b.addEventListener("click", async () => {
      if (token()) { if (confirm("Forget the tools token in this browser?")) lock(); return; }
      const given = (prompt("Tools token (TOOLS_TOKEN)") || "").trim();
      if (!given) return;
      try { await unlock(given); } catch (e) { alert(e.message); }
    });
    listeners.add(paint);
    paint();
    (document.body || document.documentElement).appendChild(b);
    return b;
  }

  window.ToolState = {
    open, unlock, lock, claudeDb, installClaudeShim, mountBadge,
    apiBase, hasToken: () => !!token(),
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
})();
