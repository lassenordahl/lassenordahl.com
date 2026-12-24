import { Hono, type Context, type Next } from "hono";
import { cors } from "hono/cors";
import {
  getTrainsData,
  getTrainsStatus,
  normalizeMaxArrivals,
  DEFAULT_TRAINS_CONFIG,
  type TrainsConfig,
} from "./trains";
import {
  handleUpload,
  handleList,
  handleImage,
  handleDelete,
} from "./assets";
import { blogAdmin } from "./blog-admin";
import { tools } from "./tools";

export { PixelCanvas } from "./pixel-canvas";

type Bindings = {
  DISPLAY_STATE: KVNamespace;
  PIXEL_CANVAS: DurableObjectNamespace;
  ASSETS: R2Bucket;
  ASSETS_TOKEN?: string;
  /** "on" serves the pixel canvas (/pixels*). Unset in production; apps/api/.dev.vars sets it for wrangler dev. */
  PIXELS?: string;
  // Blog admin (see blog-admin.ts). Secrets, set with `wrangler secret put`.
  ADMIN_TOKEN?: string;
  GITHUB_TOKEN?: string;
  // Tool state (see tools.ts). Secret: guards writes; reads are public.
  TOOLS_TOKEN?: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", cors({
  origin: (origin) => {
    // www.lassenordahl.com serves the site directly (Pages custom domain, no
    // redirect to the apex), so visitors who arrive via a www link send that
    // origin and must be allowed explicitly.
    const allowed = [
      "https://lassenordahl.com",
      "https://www.lassenordahl.com",
      "https://lassenordahl-web.pages.dev",
      "http://localhost:8080",
    ];
    if (!origin) return allowed[0];
    if (allowed.includes(origin)) return origin;
    // Allow Cloudflare Pages branch preview URLs
    if (origin.endsWith(".lassenordahl-web.pages.dev")) return origin;
    // Unknown origin: send no header at all. Echoing back a *different*
    // allowed origin looks like a match to us but fails in the browser, which
    // is how the www breakage hid for so long.
    return null;
  },
}));

// ── Text mode ──────────────────────────────────────────────────────────────────
app.get("/display", async (c) => {
  const stored = await c.env.DISPLAY_STATE.get("state");
  if (stored) {
    return c.json(JSON.parse(stored));
  }
  return c.json({ mode: "text", text: "Hello World" });
});

app.post("/display", async (c) => {
  const body = await c.req.json();
  const state: { mode: string; text: string; segments?: unknown[] } = {
    mode: "text",
    text: body.text ?? "",
  };
  if (Array.isArray(body.segments) && body.segments.length > 0) {
    state.segments = body.segments;
  }
  await c.env.DISPLAY_STATE.put("state", JSON.stringify(state));
  return c.json({ ok: true });
});

// ── Trains mode ────────────────────────────────────────────────────────────────
// Config (address + feeds) is user-editable at lassenordahl.com/trains and
// stored in KV. KV-cached arrivals for 60s to avoid hammering MTA feeds.
async function loadTrainsConfig(kv: KVNamespace): Promise<TrainsConfig> {
  const raw = await kv.get("trains_config");
  if (!raw) return DEFAULT_TRAINS_CONFIG;
  try {
    const parsed = JSON.parse(raw) as TrainsConfig;
    if (parsed && Array.isArray(parsed.feeds)) return parsed;
  } catch {}
  return DEFAULT_TRAINS_CONFIG;
}

app.get("/trains", async (c) => {
  const cached = await c.env.DISPLAY_STATE.get("trains");
  if (cached) return c.json(JSON.parse(cached));
  try {
    const config = await loadTrainsConfig(c.env.DISPLAY_STATE);
    const data = await getTrainsData(config);
    c.executionCtx.waitUntil(
      c.env.DISPLAY_STATE.put("trains", JSON.stringify(data), { expirationTtl: 60 })
    );
    return c.json(data);
  } catch (e: any) {
    console.log("trains err:", e);
    return c.json({ text: "TRAINS ERR", segments: [{ kind: "text", value: "TRAINS ERR" }] }, 200);
  }
});

app.get("/trains/config", async (c) => {
  const config = await loadTrainsConfig(c.env.DISPLAY_STATE);
  return c.json({ config });
});

// Live per-feed health. Not cached — always hits the MTA feeds so you get the
// real current state when debugging a blank display.
app.get("/trains/status", async (c) => {
  try {
    const config = await loadTrainsConfig(c.env.DISPLAY_STATE);
    const feeds = await getTrainsStatus(config);
    return c.json({ ok: feeds.every((f) => f.ok), feeds });
  } catch (e: any) {
    console.log("trains status err:", e);
    return c.json({ ok: false, feeds: [], error: String(e?.message ?? e) }, 200);
  }
});

app.post("/trains/config", async (c) => {
  const body = (await c.req.json().catch(() => null)) as TrainsConfig | null;
  if (!body || !Array.isArray(body.feeds)) {
    return c.json({ ok: false, error: "invalid config" }, 400);
  }
  const sanitized: TrainsConfig = {
    address: typeof body.address === "string" ? body.address.slice(0, 200) : "",
    maxArrivals: normalizeMaxArrivals(body.maxArrivals),
    feeds: body.feeds
      .filter((f) => f && typeof f.line === "string" && Array.isArray(f.stopIds))
      .map((f) => ({
        line: f.line.toUpperCase().slice(0, 2),
        stopIds: f.stopIds
          .filter((s) => typeof s === "string")
          .map((s) => s.toUpperCase().slice(0, 8)),
        walkMinutes:
          typeof f.walkMinutes === "number" && Number.isFinite(f.walkMinutes)
            ? Math.min(30, Math.max(0, Math.round(f.walkMinutes)))
            : undefined,
      }))
      .filter((f) => f.line.length > 0 && f.stopIds.length > 0),
  };
  await c.env.DISPLAY_STATE.put("trains_config", JSON.stringify(sanitized));
  // Invalidate cached arrivals so the new config shows up on the next poll.
  await c.env.DISPLAY_STATE.delete("trains");
  return c.json({ ok: true, config: sanitized });
});

// ── Pixels mode ────────────────────────────────────────────────────────────────
// State lives in the PixelCanvas Durable Object — single instance keyed by "main".
// HTTP GET/POST/DELETE /pixels → DO fetch. WebSocket at /pixels/ws for real-time
// broadcast; HTTP POST still works for non-WS clients (e.g. Pico if we ever write
// from it). The DO serializes writes so fast drags no longer clobber each other.
//
// Off in production. The public /draw page is gone (e0314e9), and these routes have no auth: anyone could set,
// clear, restore or delete the canvas the Pico shows. They answer 404 unless PIXELS=on, which only local
// `wrangler dev` sets (apps/api/.dev.vars). The canvas and its saves stay stored in the Durable Object.
const pixelsOff = async (c: Context<{ Bindings: Bindings }>, next: Next) => {
  if (c.env.PIXELS !== "on") return c.notFound();
  await next();
};
app.use("/pixels", pixelsOff);
app.use("/pixels/*", pixelsOff);

app.all("/pixels", async (c) => {
  const stub = c.env.PIXEL_CANVAS.get(c.env.PIXEL_CANVAS.idFromName("main"));
  return stub.fetch(c.req.raw);
});

app.all("/pixels/saves", async (c) => {
  const stub = c.env.PIXEL_CANVAS.get(c.env.PIXEL_CANVAS.idFromName("main"));
  return stub.fetch(c.req.raw);
});

app.all("/pixels/restore", async (c) => {
  const stub = c.env.PIXEL_CANVAS.get(c.env.PIXEL_CANVAS.idFromName("main"));
  return stub.fetch(c.req.raw);
});

app.get("/pixels/ws", async (c) => {
  const stub = c.env.PIXEL_CANVAS.get(c.env.PIXEL_CANVAS.idFromName("main"));
  return stub.fetch(c.req.raw);
});

// ── Assets ───────────────────────────────────────────────────────────────────
// POST an image (auth'd) -> resized WebP stored in R2. GET lists them; a page
// renders from /assets/img/:name. Metadata lives on the R2 objects.
app.post("/assets", (c) => handleUpload(c.req.raw, c.env));
app.get("/assets", (c) => handleList(c.env));
app.get("/assets/img/:name", (c) => handleImage(c.req.param("name"), c.env));
app.delete("/assets/img/:name", (c) => handleDelete(c.req.raw, c.req.param("name"), c.env));

// ── Blog admin ──────────────────────────────────────────────────────────────
// Backs lassenordahl.com/admin: drafts in KV, publish = commit to GitHub.
app.route("/admin", blogAdmin);

// ── Tools ───────────────────────────────────────────────────────────────────
// Saved settings for lassenordahl.com/tools/<tool>/ pages; doc at /tools/AGENTS.md.
app.route("/tools", tools);
app.route("/api/tools", tools);

export default app;
