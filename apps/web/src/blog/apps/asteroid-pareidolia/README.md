# Asteroid pareidolia

The interactive piece of `/post/asteroid-pareidolia/`: draw a shape, find the small body whose outline matches it.
Embedded in the post with `<div class="blog-app" data-app="asteroid-pareidolia"></div>` (see `../index.js`).

- `engine/` is the matcher, plain ES modules with no DOM, so `node --test scripts/pareidolia.test.mjs` runs it.
  `search.mjs` is the algorithm; `gpu.mjs` (WebGPU) and `cpu.mjs` (fallback) do the heavy work behind one interface.
- `stage.js` is the three.js picture, with its own orthographic and perspective cameras.
- `index.js` is the UI: drawing on the stage, the search animation, the leaderboard.
- `locator.js` is the solar system map under the results: where the shown body is today. `engine/orbits.mjs`
  does the Kepler maths (planets from JPL's approximate elements; small bodies from elements baked into
  `bodies.*.json`; moons are drawn at what they orbit). Nothing is fetched for it at run time.
- `assets.json` names the catalogue file under `static/pareidolia/`.

## Data

`static/pareidolia/` is baked offline by the private `pareidolia-engine` repo (`run.ps1 bake`, then
`run.ps1 publish <this repo>`), which also writes `scripts/fixtures/pareidolia.json` for the tests. Do not edit
those files by hand. They are static files only, named by content hash and cached forever (`static/_headers`):
no Worker, Function, R2 or KV is involved, so serving them costs nothing.

- matching tier, loaded once: `bodies.*.json`, `meshes.*.bin`, `index.*.bin` (about 0.8 MB)
- display tier, one file per body, loaded only for bodies the stage shows: `d/<id>.*.bin`, the full shape model
  (up to 200,000 triangles; about 5.8 MB in total, largest about 0.96 MB). `run.ps1 redisplay <site>` re-bakes only
  these onto the catalogue already here. The stage draws them with creased normals and self-shadowing.

## Checking it

    pnpm --filter @lassenordahl/web test          # matcher against fixtures from the bake
    node scripts/pareidolia-eval.mjs               # eval on the CPU matcher
    # real GPU, in Edge (D:\dev\ln-win-pw): node pareidolia.js   (MOBILE=1, NOGPU=1, NET=4g, EVAL=1)

The post has no prose by choice. Credits live in the app: one line per result, and the data-sources line at the
bottom (DAMIT is CC BY 4.0, so that line has to stay).
