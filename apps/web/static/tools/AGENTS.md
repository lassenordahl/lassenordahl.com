# lassenordahl.com/tools — for agents

Small interactive pages ("tools") live at `https://lassenordahl.com/tools/<tool>/`.
Each one can save Lasse's settings to a state API that any agent can read with
plain HTTP. This file is served at `https://lassenordahl.com/tools/AGENTS.md`.

## Tools

| Tool | Page | Source of truth |
|------|------|-----------------|
| `skigame` | https://lassenordahl.com/tools/skigame/ | github.com/lassenordahl/skigame `lookbook/` |
| `mountain` | https://lassenordahl.com/tools/mountain/ | This repo: `apps/web/static/tools/mountain/` and `apps/web/src/mountain/` (share links only) |
| `glade` | https://lassenordahl.com/tools/glade/ | This repo: `apps/web/static/tools/glade/` and `apps/web/src/glade/` (share links only, no saved state) |
| `skier` | https://lassenordahl.com/tools/skier/ | This repo: `apps/web/static/tools/skier/` (`poses.json` is the pose set) and `apps/web/src/skier/` (`rig.mjs` builds the box character). No saved state |
| `skier-play` | https://lassenordahl.com/tools/skier/play/ | This repo: `apps/web/static/tools/skier/play/`, `apps/web/src/skier/play.js` (the page) and `apps/web/src/skier/pose/` (the headless pose layer: rotations, mirroring, transition graph, sampler; see its `README.md`). Share links only, no saved state |
| `skier-ski` | https://lassenordahl.com/tools/skier/ski/ | This repo: `apps/web/static/tools/skier/ski/`, `apps/web/src/skier/ski/view.js` (the page) and `apps/web/src/skier/ski/` (the ski geometry module: presets, shape, EI/GJ, snow stations, mesh; see its `README.md`). Share links only, no saved state |
| `skier-snow` | https://lassenordahl.com/tools/skier/snow/ | This repo: `apps/web/static/tools/skier/snow/`, `apps/web/src/skier/physics/snow/view.js` (the page) and `apps/web/src/skier/physics/snow/` (the ski–snow contact module: laws, snow types, terrain slices, validation scenarios; see its `README.md`). Share links only, no saved state |
| `skier-ragdoll` | https://lassenordahl.com/tools/skier/ragdoll/ | This repo: `apps/web/static/tools/skier/ragdoll/`, `apps/web/src/skier/physics/body/view.js` (the page) and `apps/web/src/skier/physics/body/` (the Jolt active ragdoll: boots, ISO bindings, pose tracking, aero, stub/real snow; see its `README.md`). Share links only, no saved state |

## Read saved settings (no secret needed)

API base: `https://lassenordahl-api.lasseanordahl.workers.dev/tools`
(it also answers under `/api/tools`). Locally, `wrangler dev` in `apps/api`
serves it at `http://localhost:8787/tools`.

```bash
API=https://lassenordahl-api.lasseanordahl.workers.dev/tools
curl -s $API/skigame                 # current settings + the log of how Lasse moved them, in one read
curl -s $API/skigame/state           # just the current settings
curl -s $API/skigame/moves           # just the moves log
curl -s $API/skigame/snapshots       # named snapshots, newest first
```

A tool stores JSON documents at paths `<collection>/<id>` (the collection may
have several segments; each segment is letters, digits, `_`, `-`, up to 64).
Three names are conventional and get short URLs: the current settings are
`state/current`, the moves log is `moves/current`, and snapshots are the
`snapshots` collection.

## The moves log

Every tool keeps a capped, rolling log of how Lasse adjusts it, not just
where he ended up. Read it next to the state: it says which levers he
reaches for, in what order, and what he undoes.

```json
{ "items": [
  { "t": 1797306661586, "how": "orbit-drag", "changes": { "yaw": [45, 123], "pitch": [35.3, 41] } },
  { "t": 1797306662100, "how": "undo",       "changes": { "yaw": [123, 45], "pitch": [41, 35.3] } }
] }
```

- `items` is oldest first. The page keeps the last 200; the API keeps at most 500.
- `t`: time in ms since the epoch. `changes`: `{ key: [from, to] }`, one entry per setting that changed.
- `how`: the gesture: `orbit-drag`, `sun-drag`, `pinch`, `wheel`, `lever`, `scrub`,
  `preset`, `toggle`, `undo`, `redo`, `reset`, `snapshot`. Some carry a detail after a
  colon, e.g. `preset:top`; match on the part before it. A new tool may add its own.
- New tools should keep a log of the same shape (`ToolState.open(name).moves`).

| Method | Path | Returns |
|--------|------|---------|
| GET | `/tools` | `{ tools: [...] }`, the tools that have saved anything |
| GET | `/tools/<tool>` | `{ tool, collections, state, moves }`: `state` and `moves` are `{ updatedAt, value }` or null |
| GET | `/tools/<tool>/state` | `{ tool, path, updatedAt, value }`, or 404 if nothing is saved |
| GET | `/tools/<tool>/moves` | `{ tool, path, updatedAt, value: { items: [...] } }`, or 404 |
| GET | `/tools/<tool>/snapshots` | `{ tool, collection, docs: [{ id, path, updatedAt, value }] }`, newest first |
| GET | `/tools/<tool>/snapshots/<id>` | `{ tool, path, updatedAt, value }`, or 404 |
| GET | `/tools/<tool>/collections/<collection>` | like `/snapshots`, for any collection |
| GET | `/tools/<tool>/docs/<collection>/<id>` | like `/state`, for any doc |

`value` is whatever JSON the page saved; each tool documents its own shape.
For skigame: `state` is `{ v: 2, g: { yaw, pitch, zoom, … }, savedAt }`,
each snapshot is `{ id, name, at, s: { v, g } }`, and `moves` is the log
above. `g` keys and ranges are the `GROUPS` table in the
page source.

## Write (needs the token)

Writes send `Authorization: Bearer $TOOLS_TOKEN`. Ask Lasse for the token and
keep it in your environment; never commit it, log it, or put it in a URL. The
body is the value itself: any JSON up to 64 KB. A collection holds at most
200 docs.

```bash
curl -s -X PUT $API/skigame/state \
  -H "Authorization: Bearer $TOOLS_TOKEN" -H "Content-Type: application/json" \
  --data '{"v":2,"g":{"yaw":45},"savedAt":1797300000000}'
```

| Method | Path |
|--------|------|
| PUT / DELETE | `/tools/<tool>/state`, `/tools/<tool>/moves`, `/tools/<tool>/snapshots/<id>`, `/tools/<tool>/docs/<collection>/<id>` |
| GET | `/tools/auth` → 200 if your token is valid |

Prefer changing settings through the page or by telling Lasse. If you do
write, read first and change only what you mean to: the page merges what it
loads onto its defaults, and it only takes a remote `state` whose `savedAt`
is newer than the copy in that browser.

## Add a tool

1. Build the page in its own repo (or straight in `apps/web/static/tools/<tool>/`),
   styled with Lasse's design language: link `/tools/_ld/ld.css` (black,
   Berkeley Mono, 1px white rules). Never copy Berkeley Mono into a public
   repo; the site already serves it at `/fonts/`.
2. For state, load the client. Keep localStorage as the first copy, so the
   page still works offline and for visitors, who can read but not save.
   ```html
   <script src="/tools/_sdk/tool-state.js"></script>
   <script type="module">
     const t = ToolState.open("mytool");
     ToolState.mountBadge();                 // corner button: read-only / unlock
     const saved = await t.get();            // state/current, or null
     await t.put({ ... });                   // rejects until this browser is unlocked
     await t.moves.put({ items: log.slice(-200) }); // how settings were moved
     await t.snapshots.put("s1", { ... });   // also t.snapshots.list/get/del
     await t.doc("any/path").put({ ... });   // and t.collection("any").list()
   </script>
   ```
3. If the page lives in another repo, add an entry to `TOOLS` in
   `apps/web/scripts/sync-tool.mjs` and run
   `node apps/web/scripts/sync-tool.mjs <tool> [local/source/dir]`. It copies
   the files into `apps/web/static/tools/<tool>/` and applies only the checked
   text edits listed in that entry; fix the page in its own repo, then sync
   again. A page written for a claude.ai artifact (`window.claude.use("db")`)
   can keep that code: the entry's `shim` stores its docs here, renaming its
   state doc, moves doc and snapshots collection to the conventional names, as skigame does.
   `node apps/web/scripts/sync-tool.mjs --design-language [dir]` refreshes `/tools/_ld/ld.css`.
4. Add the tool to the table above and to `/tools/index.html`.
5. Shipping: push to `master` in github.com/lassenordahl/lassenordahl.com.
   GitHub Actions deploys the site when `apps/web/**` changes and the API
   worker when `apps/api/**` changes; no Cloudflare credentials needed.
   Ask Lasse before pushing.
