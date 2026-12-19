# Ski ↔ snow contact module (`src/skier/physics/snow/`)

Plain-JS, deterministic contact model between loaded skis and snow, implementing sections 2 and 8 of `../RESEARCH.md`. Runs headless in Node (`node --test scripts/skier-snow.test.mjs`) and in the browser (`/tools/skier/snow/`). No physics engine and no Three.js scene dependencies.

## Conventions

- **World frame**: `+y` up, fall line along `+x` in terrain helpers (`plane()`, `bump()`, `powderPit()`, `mixed()`).
- **Ski frame**: `+x` forward (tail → tip), `+y` base normal (up out of the top sheet), `+z` right. Origin is the boot centre (`rec.position`). Quaternions are `[x, y, z, w]` (local → world).
- **Edge angle `theta`**: signed roll of the ski base relative to the snow normal (`+` = right edge down).
- **Units**: SI everywhere except snow-type preset fields `H` (N/mm³), `S` (N/mm²), and `k` (kN/m^(n+2)), which keep the papers' own units from `RESEARCH.md` §2.9.
- **`mountOffset`**: positive = boot centre behind the middle of the contact length (`x = s + mountOffset`). `snowSki()` from `src/skier/ski/` converts its chord-centre spec to this meaning.

## Files

| File | Role |
|---|---|
| `index.mjs` | `createSnow({ terrain, snowTypeAt, skis, laws, numerics })`, the 3-pass station loop, `bodyInSnow()`, `saveState()` / `restoreState()` |
| `laws.mjs` | Pure per-station force laws: `normal`, `soft`, `momentum`, `edge`, `glide`, `plough` |
| `types.mjs` | Named snow presets (`SNOW`: `ice`, `hardpack`, `softGroomer`, `slush`, `crud`, `powder`) and `snowType(base, changes)` |
| `ski.mjs` | Ski geometry seam: `normaliseSki()`, `sidecutStations()`, `DEFAULT_SKI` |
| `terrain.mjs` | Heightfield/snow-map helpers: `flat`, `plane`, `powderPit`, `bump`, `patchy`, `strip`, `mixed` |
| `sled.mjs` | Rigid-body sled test harness (symplectic Euler, `RESEARCH.md` §8.5) |
| `scenarios.mjs` | Shared validation scenarios (`RESEARCH.md` §7 + invariants), used by both Node tests and `/tools/skier/snow/` |
| `view.js` | Interactive Snow Lab page at `/tools/skier/snow/` |

## Station loop (`createSnow`)

Each substep (`dt = 1/480 s` default) runs three passes per ski:

1. **Normal & flex solve**: for each station, queries `terrain.heightAt`, `terrain.normalAt`, and `snowTypeAt`. Solves the ski cantilever flex spring (`k_i`) in series with the capped snow spring (`normal` + `soft`) via Illinois regula falsi, adds plastic normal damping, recovers physical penetration `e` via `normal.inverse`, and computes `momentum` pressure.
2. **Groove memory & edge footprint**: sweeps front-to-back while carving (`attackAngle < 5°`) to carry the deepest upstream groove (`eShear`), and fits a load-weighted quadratic `Y(x)` across pressed stations to obtain each station's local carved tangent yaw `psi` and emergent `turnRadius`.
3. **Stick/slip & wrench**: evaluates `edge`, `glide`, and `plough` laws, updates lateral and longitudinal bristle anchors (`uL`, `uT`) with travel relaxation (`relaxLength = 0.5 m`), clamps to grip limits (marking `carve` vs `skid`), and sums station forces into `force` and `torque` about the boot centre.

## Programming snow

### Adding or editing a snow type

```js
import { snowType, createSnow, plane } from "./index.mjs";

const boilerplate = snowType("ice", { name: "boilerplate", H: 0.25, S: 0.6, mu0: 0.025 });
const snow = createSnow({ terrain: plane({ angle: 20, snow: boilerplate }), skis: [ski, ski] });
```

### Overriding a single force law

Each law receives the station context `c` (`snow`, `ski`, `i`, `x`, `w`, `ds`, `dsSoft`, `k`, `theta`, `pitch`, `speed`, `vt`, `vl`, `vs`, `vInto`, `depth`, `zMax`, `z`, `e`, `eShear`, `Fn`, `Fsoft`, `Fmom`, `load`, `leading`, `dt`, `kNum`, `stickSpeed`):

```js
const sticky = snowType("hardpack", {
  name: "sticky",
  laws: { glide: () => 0.25 },
});
```

## Ski geometry seam & findings from `src/skier/ski/`

`normaliseSki(spec)` accepts either a RESEARCH §8.1 record with an integer `stations` count (falling back to circular-sidecut discretisation) or a precomputed `stations` array (such as `snowSki(spec, n)` from `src/skier/ski/`). It reads `x`, `length`, `width`, `edgeOffset`, `camberOffset`, `rockerLift`, `stiffness`, `lever`, `torsion`, and `bevel.base`.

Notes from integrating `src/skier/ski/`:
- **Rocker & full-length stations**: `snowSki()` covers the full ski length with `rockerLift` so shovel/tail stations engage naturally when flexed or sunk in powder, while staying airborne on flat firm snow.
- **Measured EI(x) stiffness**: when `station.stiffness` is provided (from integrating real `EI(x)`), `normaliseSki()` uses it directly instead of the uniform `EI = 200` cantilever approximation.
- **Base bevel**: `laws.edge()` subtracts `c.ski?.bevel?.base || 0` from the engaged edge angle so the steel edge does not bite below the base bevel angle.

## Tuned parameters & deviations from `RESEARCH.md`

- **Groove memory strength**: `laws.edge()` writes ledge strength as `min(1, S * eShear * ds / (Fn * tan(theta)))` rather than `2 S / (H eShear)`, so a deeper upstream groove (`eShear > e`) increases ledge capacity as intended.
- **Pitched powder drag (test 7f)**: a ski base pitched 8° carries normal load on a tilted normal, adding `load * tan(8°)` (~63 N) on top of shovel compaction (~18 N) and glide friction.

## Known weaknesses

- **Snow is stateless in world space**: groove memory is carried along the ski within a substep rather than persisted in a terrain grid, so a second ski does not ride in the first ski's track.
- **No temperature law**: `snow.temperature` is carried on presets for callers but not yet read by `laws.glide()`.
- **Quasi-static flex**: stations solve cantilever deflection instantaneously each substep without ski bending inertia.
