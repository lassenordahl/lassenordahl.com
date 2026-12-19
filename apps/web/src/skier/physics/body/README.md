# Body ↔ skis physics module (`src/skier/physics/body/`)

Active ragdoll skier in Jolt Physics (`jolt-physics/wasm-compat`), implementing sections 3, 4, 5, 6 and 8 of `../RESEARCH.md`. Runs headless in Node (`node --test scripts/skier-body.test.mjs`) and in the browser (`/tools/skier/ragdoll/`).

## Files

| File | Role |
|---|---|
| `jolt.mjs` | Thin Jolt wrapper; lazy wasm loader, plain-array API, deterministic `SaveState`/`RestoreState` |
| `math.mjs` | Vector/quaternion helpers (plain arrays, no Three.js dependency) |
| `spec.mjs` | 13 body segments + 2 skis (de Leva masses/inertias + gear), joint limits, motor gains, boot cuff, ISO 11088 binding DIN table |
| `pose-map.mjs` | Maps 15-body pose-library poses onto the 13-body sim skeleton, applies §3.6 task-space offsets, exports 17-joint positions for `rig.mjs` |
| `aero.mjs` | Posture-dependent drag area (Majerič et al.) while skiing; per-segment box drag when ragdolling |
| `stub-snow.mjs` | Rigid-plane spring/damper + anisotropic friction stub behind the §8 snow interface |
| `index.mjs` | `createSkierBody(...)` — builds the Jolt world, runs the 1/60 s × 8 substep loop, manages binding release and ragdoll transitions |
| `view.js` | Interactive Ragdoll Lab page at `/tools/skier/ragdoll/` |

## Skeleton mapping (15 pose bodies → 13 sim bodies)

- **Frames**: All body frames share the pose library's rest axes (`+x` left, `+y` up, `+z` forward). When talking to the snow module (`+x` forward, `+y` up, `+z` right), ski orientation is rotated by `-90°` about `+y`.
- **Trunk**: Pose `pelvis` → sim `pelvis`; pose `spine` → sim `torso` via the `lumbar` swing/twist joint at `27%` of `pelvis→neck` (`0.140 m`).
- **Clavicles**: Pose `lclavicle`/`rclavicle` are folded into fixed shoulder sockets at `[±0.19, TORSO_LEN, 0]` on `torso`; `lupperarm`/`rupperarm` track `pose.local.lupperarm`/`rupperarm` directly.
- **Hinges**: `lelbow`/`relbow` (`-145°..0°` about `+x`), `lknee`/`rknee` (`0°..140°` about `+x`), `lankle`/`rankle` (passive boot cuff spring, rest lean `15°` forward, `+20°/-10°` hard stops).
- **Bindings**: `lbinding`/`rbinding` are `SixDOF` joints between `foot` and `ski` with translation and roll locked, backward pitch rigidly blocked, and breakable springs in twist (`4.5°` elastic travel) and forward pitch (`2.4°` elastic travel). On release, the joint is disabled, ski collision moves from layer 2 (no terrain/body collision) to layer 3 (collides with terrain and body), and ski brake friction (`0.40`) turns on.

## Plugging in the real snow module

`createSkierBody` accepts any `snow` object implementing §8 (`step(records)`, optional `bodyInSnow`, `saveState`, `restoreState`):

```js
import { createSnow, plane } from "../snow/index.mjs";
import { snowSki } from "../../ski/index.mjs";
import { createSkierBody } from "./index.mjs";

const terrain = plane({ angle: 15 });
const ski = snowSki("allMountain", 13);
const snow = createSnow({ terrain, skis: [ski, ski] });
const skier = await createSkierBody({ terrain, snow, din: 7.0 });
```

## Known weaknesses

- **No active balance controller yet**: unpinned static poses whose CoM falls outside the narrow ski support polygon will tip over; `setPoseTarget(pose, controls)` exposes the §3.6 task-space hooks for a balance controller to drive.
- **Maximal-coordinate joint stretch**: under high ski loads (2–3 BW) Jolt constraints stretch by a few millimetres; `velocitySteps = 14`, `positionSteps = 4`, and 480 Hz substeps keep it bounded.
- **WASM bundle size**: `jolt-physics/wasm-compat` is ~3.1 MB and loaded lazily via dynamic `import()`.
