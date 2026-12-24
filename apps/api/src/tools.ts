// Tool state API: saved settings for the small interactive pages under
// lassenordahl.com/tools/<tool>/, readable by any agent with a plain HTTP call.
//
// Mounted at /tools and /api/tools (the second so a lassenordahl.com/api/*
// route can point here later without a code change). Doc: /tools/AGENTS.md
// on the site (apps/web/static/tools/AGENTS.md).
//
// A tool stores JSON documents at paths like "state/current" or
// "snapshots/s1": every path is <collection>/<id>, where the collection may
// itself have several segments. Three conventional names get short URLs:
//
//   GET    /tools                               tools that have saved anything
//   GET    /tools/auth                          200 if the bearer token is valid
//   GET    /tools/:tool                         { tool, collections, state, moves }: the current settings and
//                                               the log of how they were moved, in one read
//   GET    /tools/:tool/state                   = docs/state/current
//   GET    /tools/:tool/moves                   = docs/moves/current: { items: [{ t, how, changes: { key: [from, to] } }] },
//                                               a rolling log the page caps (the server keeps the last MAX_MOVES)
//   GET    /tools/:tool/snapshots               = collections/snapshots
//   GET    /tools/:tool/snapshots/:id           = docs/snapshots/:id
//   GET    /tools/:tool/collections/<col>       { tool, collection, docs: [{ id, path, updatedAt, value }] }, newest first
//   GET    /tools/:tool/docs/<col>/<id>         { tool, path, updatedAt, value } or 404
//   PUT    (state | moves | snapshots/:id | docs/...)   body = the value, any JSON   [token]
//   DELETE (state | moves | snapshots/:id | docs/...)                                [token]
//
// Reads are public. Writes need `Authorization: Bearer <TOOLS_TOKEN>`
// (wrangler secret put TOOLS_TOKEN; at least 32 characters, or writes are off).
//
// Storage is the DISPLAY_STATE KV namespace, one key per collection:
// tool:<tool>:col:<collection> holds { <id>: { value, updatedAt } }. Listing a
// collection is then one read, and never misses a doc that was just written.
// Writes to one collection are read-modify-write, so two writers racing on the
// same collection can lose one write; fine for one person's settings.

import { Hono, type Context, type Next } from "hono";
import { remember } from "./auth";

export type ToolsEnv = {
  DISPLAY_STATE: KVNamespace;
  TOOLS_TOKEN?: string;
};

type ToolsContext = Context<{ Bindings: ToolsEnv }>;

type Stored = { value: unknown; updatedAt: string };
type Collection = Record<string, Stored>;
type DocPath = { collection: string; id: string };

const TOOL_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SEGMENT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_DEPTH = 8;
const MAX_VALUE_BYTES = 64 * 1024;
const MAX_DOCS_PER_COLLECTION = 200;
const MAX_MOVES = 500;

const colKey = (tool: string, collection: string) => `tool:${tool}:col:${collection}`;

const STATE: DocPath = { collection: "state", id: "current" };
const MOVES: DocPath = { collection: "moves", id: "current" };

/** The moves log is { items: [...] }, oldest first; keep only the newest MAX_MOVES. */
function capMoves(value: unknown): unknown {
  const v = value as { items?: unknown };
  if (!v || typeof v !== "object" || !Array.isArray(v.items)) {
    throw new HttpError(400, "moves is { items: [{ t, how, changes }] }");
  }
  return v.items.length > MAX_MOVES ? { ...v, items: v.items.slice(-MAX_MOVES) } : v;
}

class HttpError extends Error {
  constructor(public status: 400 | 401 | 404 | 413 | 503, message: string) {
    super(message);
  }
}

// ── Auth ──────────────────────────────────────────────────────────────────────

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

async function tokenMatches(given: string, expected: string): Promise<boolean> {
  // Hash first so the comparison is constant-time and length-independent.
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return (crypto.subtle as any).timingSafeEqual(a, b);
}

async function checkToken(c: ToolsContext): Promise<void> {
  const expected = c.env.TOOLS_TOKEN;
  if (!expected || expected.length < 32) {
    // Fail closed: no (or a weak) token configured means nobody can write.
    throw new HttpError(503, "writes are off: TOOLS_TOKEN is not configured");
  }
  const given = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!given || !(await tokenMatches(given, expected))) {
    throw new HttpError(401, "unauthorized: send Authorization: Bearer <TOOLS_TOKEN>");
  }
}

const requireTokenForWrites = async (c: ToolsContext, next: Next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") return next();
  await checkToken(c);
  return next();
};

// ── Paths and storage ─────────────────────────────────────────────────────────

function toolOf(c: ToolsContext): string {
  const tool = c.req.param("tool") ?? "";
  if (!TOOL_RE.test(tool)) throw new HttpError(400, "tool names are lowercase letters, digits and dashes, up to 40");
  return tool;
}

/** The part of the URL after /<tool>/<marker>/, split into checked segments. */
function segmentsAfter(c: ToolsContext, tool: string, marker: string): string[] {
  const path = decodeURIComponent(c.req.path);
  const at = path.indexOf(`/${tool}/${marker}/`);
  const rest = at < 0 ? "" : path.slice(at + tool.length + marker.length + 3);
  const segs = rest.split("/").filter(Boolean);
  if (!segs.length || segs.length > MAX_DEPTH || !segs.every((s) => SEGMENT_RE.test(s))) {
    throw new HttpError(400, `paths are 1 to ${MAX_DEPTH} segments of letters, digits, _ and -, up to 64 each`);
  }
  return segs;
}

function docPath(segs: string[]): DocPath {
  if (segs.length < 2) throw new HttpError(400, "a doc path is <collection>/<id>, e.g. state/current");
  return { collection: segs.slice(0, -1).join("/"), id: segs[segs.length - 1] };
}

/** The request body, parsed: any JSON value up to MAX_VALUE_BYTES. */
async function readValue(c: ToolsContext): Promise<unknown> {
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > MAX_VALUE_BYTES) {
    throw new HttpError(413, `values are at most ${MAX_VALUE_BYTES / 1024} KB`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "the body must be JSON");
  }
}

async function readCollection(kv: KVNamespace, tool: string, collection: string): Promise<Collection> {
  return ((await kv.get(colKey(tool, collection), "json")) as Collection | null) ?? {};
}

async function getDoc(c: ToolsContext, tool: string, p: DocPath) {
  const s = (await readCollection(c.env.DISPLAY_STATE, tool, p.collection))[p.id];
  const path = `${p.collection}/${p.id}`;
  if (!s) return c.json({ ok: false, error: `nothing saved at ${path} for ${tool}` }, 404);
  return c.json({ tool, path, updatedAt: s.updatedAt, value: s.value });
}

async function putDoc(c: ToolsContext, tool: string, p: DocPath) {
  let value = await readValue(c);
  if (p.collection === MOVES.collection && p.id === MOVES.id) value = capMoves(value);
  const col = await readCollection(c.env.DISPLAY_STATE, tool, p.collection);
  if (!col[p.id] && Object.keys(col).length >= MAX_DOCS_PER_COLLECTION) {
    throw new HttpError(413, `a collection holds at most ${MAX_DOCS_PER_COLLECTION} docs; delete some first`);
  }
  col[p.id] = { value, updatedAt: new Date().toISOString() };
  await c.env.DISPLAY_STATE.put(colKey(tool, p.collection), JSON.stringify(col));
  keyLists.clear();
  return c.json({ ok: true, tool, path: `${p.collection}/${p.id}`, updatedAt: col[p.id].updatedAt });
}

async function deleteDoc(c: ToolsContext, tool: string, p: DocPath) {
  const col = await readCollection(c.env.DISPLAY_STATE, tool, p.collection);
  if (p.id in col) {
    delete col[p.id];
    const key = colKey(tool, p.collection);
    if (Object.keys(col).length) await c.env.DISPLAY_STATE.put(key, JSON.stringify(col));
    else await c.env.DISPLAY_STATE.delete(key);
    keyLists.clear();
  }
  return c.json({ ok: true, tool, path: `${p.collection}/${p.id}` });
}

async function listCollection(c: ToolsContext, tool: string, collection: string) {
  const col = await readCollection(c.env.DISPLAY_STATE, tool, collection);
  const docs = Object.entries(col)
    .map(([id, s]) => ({ id, path: `${collection}/${id}`, updatedAt: s.updatedAt, value: s.value }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return c.json({ tool, collection, docs });
}

const keyLists = remember<string[]>(30_000);
const listKeys = (kv: KVNamespace, prefix: string) => keyLists.get(prefix, () => loadKeys(kv, prefix));

async function loadKeys(kv: KVNamespace, prefix: string): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix, cursor });
    names.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return names;
}

// ── Routes ────────────────────────────────────────────────────────────────────

export const tools = new Hono<{ Bindings: ToolsEnv }>();

tools.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ ok: false, error: err.message }, err.status);
  console.log("tools error:", err);
  return c.json({ ok: false, error: "internal error" }, 500);
});

tools.get("/", async (c) => {
  const keys = await listKeys(c.env.DISPLAY_STATE, "tool:");
  return c.json({ tools: [...new Set(keys.map((k) => k.split(":")[1]))].sort() });
});

tools.get("/auth", async (c) => {
  await checkToken(c);
  return c.json({ ok: true });
});

tools.use("/:tool/*", requireTokenForWrites);

tools.get("/:tool", async (c) => {
  const tool = toolOf(c);
  const prefix = `tool:${tool}:col:`;
  const kv = c.env.DISPLAY_STATE;
  const [keys, state, moves] = await Promise.all([
    listKeys(kv, prefix),
    readCollection(kv, tool, STATE.collection),
    readCollection(kv, tool, MOVES.collection),
  ]);
  const doc = (s?: Stored) => (s ? { updatedAt: s.updatedAt, value: s.value } : null);
  return c.json({
    tool,
    collections: keys.map((k) => k.slice(prefix.length)).sort(),
    state: doc(state[STATE.id]),
    moves: doc(moves[MOVES.id]),
  });
});

// Short names: state = docs/state/current, moves = docs/moves/current, snapshots = collections/snapshots.
tools.get("/:tool/state", (c) => getDoc(c, toolOf(c), STATE));
tools.put("/:tool/state", (c) => putDoc(c, toolOf(c), STATE));
tools.delete("/:tool/state", (c) => deleteDoc(c, toolOf(c), STATE));
tools.get("/:tool/moves", (c) => getDoc(c, toolOf(c), MOVES));
tools.put("/:tool/moves", (c) => putDoc(c, toolOf(c), MOVES));
tools.delete("/:tool/moves", (c) => deleteDoc(c, toolOf(c), MOVES));
tools.get("/:tool/snapshots", (c) => listCollection(c, toolOf(c), "snapshots"));
const snapshot = (c: ToolsContext): DocPath => docPath(["snapshots", ...segmentsAfter(c, toolOf(c), "snapshots")]);
tools.get("/:tool/snapshots/:id", (c) => getDoc(c, toolOf(c), snapshot(c)));
tools.put("/:tool/snapshots/:id", (c) => putDoc(c, toolOf(c), snapshot(c)));
tools.delete("/:tool/snapshots/:id", (c) => deleteDoc(c, toolOf(c), snapshot(c)));

// Any path.
tools.get("/:tool/collections/*", (c) => {
  const tool = toolOf(c);
  return listCollection(c, tool, segmentsAfter(c, tool, "collections").join("/"));
});
const doc = (c: ToolsContext) => {
  const tool = toolOf(c);
  return [tool, docPath(segmentsAfter(c, tool, "docs"))] as const;
};
tools.get("/:tool/docs/*", (c) => getDoc(c, ...doc(c)));
tools.put("/:tool/docs/*", (c) => putDoc(c, ...doc(c)));
tools.delete("/:tool/docs/*", (c) => deleteDoc(c, ...doc(c)));
