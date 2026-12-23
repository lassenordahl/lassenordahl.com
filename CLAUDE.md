# lassenordahl.com

Personal website and physical display platform monorepo.

## Vision

lassenordahl.com is more than a portfolio — it's the web interface for a physical display system. Interactions on the site and external API calls drive what's shown on a Raspberry Pi Pico 2 W + Pimoroni Pico Unicorn Pack (16x7 RGB LED matrix) running in the real world.

## Structure

```
apps/
  web/      - Personal site (Cloudflare Pages)
  api/      - Cloudflare Worker — display state + events API
packages/
  pico/     - MicroPython firmware for the Pico 2 W
```

## Hosting

- **Frontend**: Cloudflare Pages (`lassenordahl-web` project)
- **Backend**: Cloudflare Workers (`lassenordahl-api`)
- **Database**: Cloudflare D1 (pending setup)
- **Domain**: lassenordahl.com (DNS on Cloudflare, registered on Squarespace — nameservers propagating as of March 2026)
- Previously on Vercel — migrated to Cloudflare in March 2026

---

## apps/api

Cloudflare Worker (Hono) at `apps/api/`. Manages display state. Pico polls `GET /display`, clients push via `POST /display`.

Environments:
- **local**: `wrangler dev` → `http://localhost:8787`
- **staging**: `https://lassenordahl-api.lasseanordahl.workers.dev`
- **prod**: `https://api.lassenordahl.com` (once DNS propagates)

```bash
cd apps/api && wrangler dev      # local dev server
cd apps/api && wrangler deploy   # deploy to staging/prod workers.dev
```

Note: D1 binding is commented out in `wrangler.toml` until database is created. When ready:
```bash
wrangler d1 create lassenordahl  # get the database_id
# paste database_id into wrangler.toml, uncomment the [[d1_databases]] block
```

---

## apps/web

Portfolio site built with Webpack + Three.js + Markdown. Deployed to Cloudflare Pages.

```bash
cd apps/web && npm run dev        # local dev
cd apps/web && npm run build      # build → apps/web/public/
wrangler pages deploy public --project-name lassenordahl-web --branch main
```

### Deploying to prod (agents)

**To ship a change to prod, just commit and push to `master`.** You do NOT
need Cloudflare credentials and must not add any to the repo. The GitHub
Actions workflow at `.github/workflows/deploy.yml` builds `apps/web` and runs
the `wrangler pages deploy` above using credentials stored as GitHub repo
secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).

```bash
git add -A && git commit -m "..." && git push origin master
```

Watch/verify the deploy under the repo's GitHub → Actions tab (workflow
"Deploy web to prod"). It runs on pushes that touch `apps/web/**` and can also
be triggered manually via "Run workflow". Running `wrangler pages deploy`
directly is only for a maintainer on a machine with Cloudflare auth.

### Layout widths

Text sits in one column (`--column`, 608px, in `src/app.css`). Anything that needs more room breaks out of it,
centred on the column, with a class: `.wide` (up to `--wide`, 960px) or `.full` (the screen width less the
`--gutter`). On a phone both are just the column. Works in post markdown too: `<div class="wide">...</div>`.
Use `var(--column)` instead of a hard-coded 608px for new column-width pieces.

### Tools (/tools/<tool>/)

**"The ski game" means the Unity project, not this repo.** It lives in its own repo, `github.com/lassenordahl/yardsale`,
checked out beside this one at `../yardsale` (Unity 6, URP; start with its `AGENTS.md` and `docs/port-status.md`).
Questions about the ski game's architecture, performance or feel are about that code. The web game below is the
prototype it was ported from, kept as the spec (`../yardsale/reference/web/` is a frozen copy); only work on it when
the web tool itself is what was asked for.

The ski tools are one family: the main game is `/tools/ski/` (source `src/mountain/`), and the sub-tools (`poses`, `play`,
`skis`, `snow`, `ragdoll`) live under it at `/tools/ski/<name>/`, built from the same `src/skier/` modules the game uses.
Old `/tools/mountain`, `skigame`, `glade`, `skier` URLs redirect (`static/_redirects`).

Small interactive pages at `lassenordahl.com/tools/<tool>/` live in
`apps/web/static/tools/`, styled by `/tools/_ld/ld.css` (the design language;
fonts come from `/fonts/`). Their saved settings go through the worker's
`/tools/*` routes (`apps/api/src/tools.ts`, KV `tool:<tool>:col:*`): reads are
public, writes need the `TOOLS_TOKEN` worker secret. Each tool saves its
current settings (`state`) and a capped log of how Lasse moved them (`moves`). Pages talk to it with
`/tools/_sdk/tool-state.js`. Pages from other repos would be copied in by
`apps/web/scripts/sync-tool.mjs`; edit them in their own repo. The agent-facing
doc is `apps/web/static/tools/AGENTS.md`, served at `/tools/AGENTS.md`.

```bash
cd apps/api && npx wrangler secret put TOOLS_TOKEN   # once, long random string
node apps/web/scripts/sync-tool.mjs <tool>            # re-copy a page from its own repo
```

The API worker deploys like the site: a push to `master` touching `apps/api/**`
runs `.github/workflows/deploy-api.yml` (`wrangler deploy` with the repo's
Cloudflare secrets). Worker secrets such as `TOOLS_TOKEN` stay on the worker.

### Blog posts and /admin

A post is one file, `apps/web/content/blog/<slug>.md`. Its frontmatter
(`title`, `date`, optional `icon`, `thumbnail`, `thumbnailInPost`, `titleLinks`, `previewVideo`, `originalUrl`,
`isOwnProject`, `hasAuthor`, `hidden`) is the source of truth. `thumbnailInPost: false`
keeps the thumbnail in the feed but leaves the header picture off the post page
(for posts whose interactive piece should sit at the top). `titleLinks: true` puts a link icon after
each `## Title` that copies a link straight to it (`src/blog/title-links.js`). `src/blog/posts.json` is
generated from it at build time and gitignored. The format rules live in
`apps/web/scripts/post-format.mjs` (`pnpm --filter @lassenordahl/web test`).

The feed shows thumbnails at 120 x 80. Put a small copy beside a post's
thumbnail as `<name>.thumb.webp` (about 240 x 160, covering) and the feed uses
it instead of the full picture; without one it falls back to the full picture.

`lassenordahl.com/admin` is a browser editor for posts. It calls the API
worker's `/admin/*` routes (`apps/api/src/blog-admin.ts`) with a bearer
`ADMIN_TOKEN`. Drafts autosave to KV (`blog-draft:<slug>` in `DISPLAY_STATE`)
and never touch the public repo. Publish commits the `.md` file to `master`
with the worker's `GITHUB_TOKEN`, and the deploy workflow ships it. Images
uploaded there go to R2 (`assets.lassenordahl.com`).

One-time setup (worker secrets, then deploy the worker):

```bash
cd apps/api
npx wrangler secret put ADMIN_TOKEN    # long random string, used to sign in at /admin
npx wrangler secret put GITHUB_TOKEN   # fine-grained PAT, this repo only: Contents RW, Actions R
npx wrangler deploy
```

---

## packages/pico — Pico dev cycle

MicroPython firmware for Raspberry Pi Pico 2 W + Pico Unicorn Pack (16×7 RGB LEDs).

### Files

| File | Description | Committed? |
|------|-------------|------------|
| `main.py` | Entry point — calls `display.run()` | yes |
| `display.py` | WiFi + polling + render logic | yes |
| `config.py` | Environment config (env + API URL) | **no** — copy from `config.example.py` |
| `config.example.py` | Template for config.py | yes |
| `secrets.py` | WiFi credentials | **no** — copy from `secrets.py.example` |
| `secrets.py.example` | Template for secrets.py | yes |

### Environments

Three environments, controlled by `config.py` on the device:

| ENV | API URL | When to use |
|-----|---------|-------------|
| `local` | `http://<your-LAN-IP>:8787/display` | Fast local iteration, no deploy needed |
| `staging` | `https://lassenordahl-api.lasseanordahl.workers.dev/display` | Testing against deployed worker |
| `prod` | `https://api.lassenordahl.com/display` | Production device, once DNS is live |

### First-time device setup

```bash
# 1. Create secrets.py
cp packages/pico/secrets.py.example packages/pico/secrets.py
# edit secrets.py with your WiFi SSID + password

# 2. Create config.py
cp packages/pico/config.example.py packages/pico/config.py
# edit ENV and LOCAL_HOST as needed

# 3. Upload all files to Pico
cd packages/pico
mpremote cp main.py :main.py
mpremote cp display.py :display.py
mpremote cp config.py :config.py
mpremote cp secrets.py :secrets.py
```

### Switching environments

Edit `config.py` locally, re-upload just that file:
```bash
# edit packages/pico/config.py → change ENV = "staging" / "prod" / "local"
mpremote cp packages/pico/config.py :config.py
mpremote reset
```

### Local dev loop

```bash
# Terminal 1 — run the worker locally
cd apps/api && wrangler dev

# Find your machine's LAN IP
ipconfig getifaddr en0   # macOS WiFi

# Set config.py: ENV = "local", LOCAL_HOST = "<your LAN IP>"
# Upload config.py to device, reset

# Terminal 2 — watch Pico output
mpremote repl
```

The Pico polls every 2s in local mode (vs 5s for staging/prod), so iteration is fast.

### Uploading changed display code

```bash
mpremote cp packages/pico/display.py :display.py && mpremote reset
```

### Useful mpremote commands

```bash
mpremote connect list              # find device port
mpremote repl                      # open REPL (Ctrl+X to exit)
mpremote reset                     # soft reset (reruns main.py)
mpremote ls :                      # list files on device
mpremote rm :filename.py           # delete file from device
```

---

## Display Modes

The Pico cycles through 3 modes via buttons A (next) / B (prev):

| Mode | Button | Color | API endpoint | Status |
|------|--------|-------|--------------|--------|
| `text` | — | cyan | `GET/POST /display` | ✅ working |
| `trains` | A once | orange | `GET /trains` | 🚧 stub — needs MTA integration |
| `pixels` | A twice | raw RGB | `GET/POST /pixels` | 🚧 stub — needs draw UI |

---

## Incomplete Tasks

### 🚧 Trains mode — MTA L/G arrivals
**Goal**: Show next few L and G train arrivals (e.g. "L 3m  G 8m  L 12m") scrolling in orange on the display.

**What's needed**:
- Sign up for MTA API key at https://api.mta.info
- Add `MTA_API_KEY` secret to the Cloudflare Worker (`wrangler secret put MTA_API_KEY`)
- Implement `GET /trains` in `apps/api/src/index.ts`:
  - Fetch GTFS-RT feed for L train (stop: `L17` = DeKalb Av, Brooklyn) and G train (stop: `G35` = Flushing Av or nearest)
  - Parse next 3 arrivals, format as scrollable string like `"L 3m  G 8m  L 12m"`
  - Cache result in KV with 30s TTL to avoid hammering the feed
- The Pico already polls `/trains` and scrolls `data.text` in orange — no Pico changes needed

**Suggested stop IDs** (confirm with MTA GTFS stop_times):
- L train near apartment: `L17` (DeKalb Av) or `L16` (Myrtle-Wyckoff)
- G train near apartment: `G35` (Flushing Av) or `G36` (Nassau Av)

---

### 🔒 Pixels mode — collaborative pixel draw (local only)
**Goal**: A page at `lassenordahl.com/draw` where anyone can click pixels on a 16×7 grid and it updates the physical display in real time.

**Off in production (2026-11-09)**: the routes had no auth, so anyone could draw on, clear or restore the canvas the Pico
shows. The prod web build leaves `/draw` out (it redirects home), and the Worker answers 404 on every `/pixels*` route,
WebSocket included, unless `PIXELS=on`. Only local `wrangler dev` sets it, from the gitignored `apps/api/.dev.vars`
(create it with `PIXELS=on`). The canvas and its saves stay in the Durable Object. Turn it back on only with auth on the
writes.

**What's built**:
- `apps/web/src/draw.html` + `draw.js` + `draw.css` — functional stub (grid renders, polls API, click-to-paint works)
- `GET /pixels`, `POST /pixels`, `DELETE /pixels` endpoints in the Worker
- Pico polls `/pixels` and renders raw RGB values

**What needs polish**:
- Visual style: match `lassenordahl.com` aesthetic — square outlines like site SVGs, dark background, Poppins font (already in stub)
- Palette: user wants square outline swatches (not filled squares) to match SVG style elsewhere on the site
- Touch support: add touch events so mobile works
- Add a link/button to the draw page from the main site (or leave as a secret URL for friends)
- Consider Cloudflare Durable Objects for true real-time sync instead of 2s polling (optional)

---

## Common Commands

```bash
# API
cd apps/api && wrangler dev        # local API server
cd apps/api && wrangler deploy     # deploy API worker

# Web
cd apps/web && npm run dev
cd apps/web && npm run build
wrangler pages deploy public --project-name lassenordahl-web --branch main

# Pico (from repo root)
mpremote cp packages/pico/display.py :display.py && mpremote reset
```
