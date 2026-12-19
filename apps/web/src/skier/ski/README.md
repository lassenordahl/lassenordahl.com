# Ski geometry

The ski's shape, stiffness and mass along its length, defined by a small spec. The physics (`../physics/snow/`) and
the renderer (`../rig.mjs`, `/tools/skier/ski/`) both use it. Plain JS, no three.js except `mesh-three.mjs`; runs in
Node and the browser. Tests: `node --test scripts/skier-ski.test.mjs` from `apps/web`.

| File | What |
|---|---|
| `index.mjs` | Re-exports everything below |
| `presets.mjs` | `PRESETS` (gs, slalom, allMountain, freerideTwin), `LAYUPS`, `MATERIALS`, `MEASURED` (one measured EI/GJ profile) |
| `ski.mjs` | `createSki(spec)`: the shape functions, contact points, stiffness, mass; spec helpers |
| `stations.mjs` | `stations(spec, n)`, `snowSki(spec, n)` (the snow module's `skis[i]` record), `torsionFactor` |
| `mesh.mjs` | `meshData(spec, opts)`: a closed ski surface, optionally bent and twisted |
| `bend.mjs` | `bendSki(spec, { load, edgeAngle })`: quasi-static bend onto a flat floor; `cantileverFrequency` |
| `mesh-three.mjs` | `skiGeometry(spec, opts)` / `updateSkiGeometry(geometry, spec, opts)`: three.js `BufferGeometry` |
| `view.js` | The `/tools/skier/ski/` page |

Tags on numbers follow `../physics/RESEARCH.md`: **[P]** standard or paper read, **[P2]** quoted second-hand,
**[S]** search excerpt only, **[W]** manufacturer/retailer/review page read, **[T]** student thesis read, **[Pat]**
patent read, **[R]** recalled, unverified, **[D]** derived here.

## Conventions

- SI units: metres, kilograms, newtons, radians. Exceptions: the spec's bevels are in degrees, and the page shows mm
  and cm.
- **x** runs along the ski from the **boot centre** (the boot's mid-sole mark), forward (toward the tip) positive. The
  tail end is at `ski.ends.tail < 0` and the tip end at `ski.ends.tip > 0`. `s = x - ends.tail` is the distance from
  the tail end.
- The ski frame is right-handed: **x** forward, **y** up from the base (base normal), **z** lateral to the skier's
  right (`x × y = z`). This is RESEARCH's t, n, b. The rig maps it onto `ahead`, `shin`, `side`.
- `length` is the straight (projected) tail-to-tip length of the unloaded ski on a flat floor. The arc length along
  the base is 2-4 mm longer for these rises, which is ignored.
- Heights are measured on the **unloaded, weightless ski resting on a flat floor**: `baseHeight(x) >= 0`, and it is 0
  at the contact points.
- Widths are full widths in the spec. `halfWidth(x)` is the edge line's distance from the centreline.

## Spec

```js
{
  name, model,                 // labels
  length: 1.77,                // m, tail end to tip end
  mountOffset: -0.11,          // m, boot centre minus chord centre (negative: behind the middle)
  width: { tip, waist, tail }, // m, at the two widest points and the waist
  sidecut: { radius: 17.2 },   // one circle, or
  // sidecut: { tip: 20, waist: 19, tail: 20, waistArc: 0.6 }:
  //   middle arc of radius `waist` over `waistArc` m around the waist; outer arcs continue it tangentially
  tailWidest: 0.05,            // m from the tail end to the tail's widest point
  tipShape: 2.2, tailShape: 3.5, // superellipse exponents of the planform beyond the widest points (2 round, 5+ square)
  camber: 0.006,               // m, arch height; 0 flat; < 0 rocker underfoot
  camberPeak: 0,               // x of the arch's peak
  tip:  { contact: 0.177, rise: 0.059, rocker: 0.012 }, // m from the tip end to the contact point; end height; gradual part of it
  tail: { contact: 0.05,  rise: 0.009, rocker: 0 },
  thickness: { max: 0.0145, plateau: 0.5, taper: 1.3, tip: 0.004, tail: 0.005 }, // m (taper is an exponent)
  layup: LAYUPS.titanal,       // laminate from the base up; one layer is the core, which takes the remaining thickness
  stiffness: null,             // or { EI, GJ } mean targets (scale the laminate), or { profile: { x, EI, GJ } } measured
  mass: 2.13,                  // kg, ski alone; null for the laminate's own mass
  binding: { clamp: 0.16, mass: 1.2, standHeight: 0.03 }, // binding zone half-length (m), kg, base to boot sole (m)
  bevel: { base: 0.7, side: 2 }, // degrees
}
```

`createSki()` takes a preset name, a full spec, or a partial spec laid over the default (`allMountain`) with
`mergeSpec`. `{ radius }` is shorthand for three equal arcs.

How the shape follows from the spec:

- **Planform.** The tail's widest point is set by `tailWidest`. The waist and the tip's widest point follow from the
  widths and the arcs: each side reaches its depth `(width - waist) / 2` where the arc does. With a single radius R,
  the waist-to-widest distances are `sqrt(2 R d - d^2)`, so the waist sits toward the narrower tail. Beyond the widest
  points the outline is a superellipse that closes at the end. A spec whose sidecut is longer than the ski gets a
  warning, and its shovel is cut short.
- **Profile.** The camber arch is `camber (1 - u^2)^2` between the contact points, with u = 0 at the peak. Its slope is
  zero at the contact points, so the ski meets the floor tangentially. Beyond each contact point the lift is
  `rocker t^2 + (rise - rocker) t^4`, with t = 0 at the contact point and 1 at the end. A traditional ski has
  `rocker = 0` and a short contact distance. A rockered ski has a long one (the rocker length) and some gradual rocker.
- **Thickness.** It is `max` over `plateau` (centred on the boot), then
  `end + (max - end) (1 - u)^taper` toward each end.
- **Stiffness and mass.** These come from the laminate cross-section at each x (width `2 halfWidth(x)`, thickness
  `thickness(x)`):
  - EI: transformed-section Euler-Bernoulli, with the steel edges and sidewalls included.
  - GJ: a Bredt closed cell of the face laminates and sidewalls, plus the core's St Venant term.
  - Mass: the sum of rho A. It is scaled to `mass` when given.

## API

```js
import { createSki, stations, snowSki, meshData, bendSki, cantileverFrequency, PRESETS } from "./index.mjs";

const ski = createSki("gs");                 // or a spec
ski.halfWidth(x); ski.width(x);              // edge line
ski.baseHeight(x); ski.profile(x);           // unloaded base height; { camberOffset, rockerLift, rise, baseHeight } above the floor
ski.slope(x); ski.thickness(x);
ski.EI(x); ski.GJ(x); ski.massPerLength(x);  // N m^2, N m^2, kg/m
ski.section(x);                              // all of the above, plus neutral axis and core thickness
ski.compliance(x); ski.torsionCompliance(x); // cantilever from the binding zone: m/N, rad/(N m)
ski.contactPoints, ski.widest, ski.waistAt, ski.ends, ski.clamp      // x positions
ski.contactLength, ski.sidecutLength, ski.effectiveEdge             // m
ski.sidecutRadius   // circle through the widest points and the waist (= R for one circle)
ski.isoRadius       // as FIS / ISO 6289 measure it; NaN when the widest points sit inside the measuring stations
ski.mass, ski.centreOfMass, ski.inertia, ski.EImean, ski.GJmean, ski.warnings

floorContact(spec)                      // sampled x where the unloaded ski touches a flat floor
stations(spec, n, { span: "full" | "edge" | "contact" })
snowSki(spec, n)                        // RESEARCH 8.1's skis[i], ready for createSnow
meshData(spec, { deflection, twist, segments, sidewall })   // { positions, normals, indices, rings, xs }
bendSki(spec, { load, edgeAngle })      // { x, v, force, floor, pressed, pressLoad, footprintRadius, pitch, ... }
cantileverFrequency(spec, "tip" | "tail")   // Hz
```

`meshData` options:
- `deflection`: base displacement along +y relative to the boot. Give it as a function of x, as `{ x: [], v: [] }`
  (for example `bendSki`'s output), or as one number per station of `stations(spec, n)`; the last is the snow
  module's `stations[i].deflection`.
- `twist`: rotation of the cross-section about +x. Give it as a function, as `{ x: [], phi: [] }`, or as
  `{ edgeAngle, torsionFactor }`, which twists the ends back toward flat by `edgeAngle * tau * lever / maxLever`.

The mesh is closed and wound outward. Its vertices are split at the four long creases (base, sidewalls, top) and the
two end caps, so the creases shade sharp. It has about 500 vertices.

## Stations and the snow module

`snowSki(spec, n)` returns RESEARCH 8.1's record, `{ length, contactLength, sidecutRadius, waistWidth, camber, EI,
torsionFactor, mountOffset, stations }`. It uses the meanings that `../physics/snow/ski.mjs` `normaliseSki()` gives
those fields, and adds `clampHalfLength`, `chordMountOffset`, `tipWidth`, `tailWidth`, `isoRadius`, `sidecutDepth`,
`sidecutLength`, `effectiveEdge`, `contactPoints`, `widest`, `waistAt`, `ends`, `GJ`, `mass`, `bindingMass`,
`centreOfMass`, `inertia`, `standHeight`, `tipRise`, `tailRise`, `baseBevel` and `sideBevel` (radians).

Two of the record's fields have meanings that differ from the spec:
- `mountOffset` in the record is the snow module's: how far the boot centre sits behind the middle of the contact
  length. The spec's own value is passed through as `chordMountOffset`.
- `EI` in the record is the mean over the contact length. Each station carries its own spring.

`stations` is an array, tail to tip, n cells covering the whole ski by default (`span: "full"`). The stations past the
contact points carry their lift, so they stay off a firm floor until the ski bends or sinks, and powder sees the
shovel.

The fields `normaliseSki()` reads (the snow module should keep reading these; a test runs `normaliseSki(snowSki(...))`):

| Field | Meaning |
|---|---|
| `x` | m from the boot centre, + forward |
| `length` | m of ski the station stands for (`ds`, same value) |
| `width`, `edgeOffset` | m, full width; centreline to edge |
| `camberOffset` | m, unloaded base height from the camber arch, relative to the base under the boot (negative toward the contact points) |
| `rockerLift` | m, the lift from rocker and shovel/tail rise (>= 0). `camberOffset + rockerLift = baseHeight(x) - baseHeight(0)` |
| `stiffness` | N/m: deflection per newton at the station, for a cantilever from the binding zone, from the real EI(x) (`1 / integral (a - xi)^2 / EI`). Infinity under the binding. |
| `lever` | m from the binding zone's end (RESEARCH a_i) |
| `torsion` | share of the boot's edge angle held here: `1 - tau * twistCompliance(x) / twistCompliance(end)`, from GJ(x) [D] |

Fields the snow module could start reading:

| Field | Why |
|---|---|
| `baseHeight`, `slope` | Height above a flat floor and the base's pitch. Use them for planing in powder: the shovel's angle of attack. |
| `shovelRise` | The steep part of `rockerLift`. |
| `sidecutOffset` | `halfWidth - waist/2`: the edge's stand-out that makes reverse camber when edged (RESEARCH 2.3). |
| `inContact`, `clamped` | Whether the station lies between the unloaded contact points, and whether it is under the binding. |
| `mass`, `massPerLength` | For station damping (RESEARCH 2.3: ratio of critical damping for the ski mass). |
| `EI`, `GJ`, `EIeff`, `kTorsion` | Local values. `EIeff` is the uniform EI giving the same `stiffness` (`3 EIeff / a^3`). |
| record `baseBevel` | The edge only bites once the edge angle exceeds it (0.4-1 degree). |
| record `inertia`, `mass` | For the ski body: pitch/yaw inertia about its centre of mass, and the ski's mass without the binding. |

## Presets

### `gs`: HEAD WCR e-GS Rebel FIS, 193 cm

This is the men's World Cup GS ski, the line that continues the i.GS RD / e-GS RD Ted Ligety raced.

| Value | Source |
|---|---|
| 101 / 65 / 83 mm, R 30 m, 193 cm | [W] HEAD Racing Guideline 23/24, https://cdn.shopify.com/s/files/1/0585/5254/9537/files/HEAD_Race_Equipment_Guide.pdf |
| Mount −13.5 cm from the chord centre | HEAD's "MP 83.0 cm", read as measured from the tail [W, D] |
| Base bevel 0.4°, side 88° (2° side bevel) | Factory angles [W] |
| Tip rise 55 mm, tail rise 8 mm | FIS: tip ≥ 50 mm, tail ≤ 10 mm [P] |
| Camber 8 mm | [R] |
| Thickness, layup | [D] |
| Mass 1.96 kg | Laminate [D]; not published |

Alternative ski: Atomic Redster G9 FIS RVSK 193, 101.9/65/84.6 mm, R 30 m [W]
(https://www.skiessentials.com/products/2027-atomic-redster-g9-fis-revoshock-skis-aa0031046).

FIS 2026/27 men's GS rules [P] (https://assets.fis-ski.com/f/252177/x/f4c2a79dc8/specifications_for_alpine_competition_equipment_06-07-2026.pdf):
- Length 193-200 cm; R ≥ 30 m.
- Waist ≤ 65 mm; shoulder ≤ 103 mm.
- Snow to boot sole ≤ 50 mm.
- Ski, plate and binding ≤ 5.1 kg.

### `slalom`: HEAD WCR e-SL Rebel FIS, 165 cm

| Value | Source |
|---|---|
| 119 / 66.5 / 103.5 mm, R 12.4 m | HEAD lists 118-120 / 66.5-67 / 103-104 mm, R 12.3-12.5 m [W] |
| Mount −9 cm | MP 73.5 [W, D] |
| Mass 1.84 kg | Nordica Dobermann SL WC 165, 3680 g a pair [W] |
| Base bevel 0.6°, side 86° | Factory [W] |
| FIS SL: ≥ 165 cm, waist ≥ 63 mm | [P] |

Atomic Redster S9 FIS 165: 119/66.1/103.5 mm, R 12.1 m [S].

The thickness was tuned [D] so that two measured values land close:
- 3-point stiffness over 1.37 m: 323 N m² here, against 294 measured (5.49 N/mm).
- Forebody frequency: 11.5 Hz here, against 11.4-12.0 Hz measured.

Both are for a Völkl SL 165, Schwanitz et al. 2018, *Proceedings* 2:305, https://www.mdpi.com/2504-3900/2/6/305 [P].

### `allMountain` (default): HEAD Supershape e-Titan, 177 cm

The rig's ski. The e-Titan comes in 177 cm; the rig used to draw 175.

| Value | Source |
|---|---|
| 129 / 84 / 113 mm, R 17.2 m | HEAD [S]; Blister measured 128.5/83.5/112.5 |
| Tip rocker 10%, camber 90%, tail 0% | HEAD [S] |
| Splay 59 mm tip / 9 mm tail | Blister [S] |
| Mass 2.13 kg with the system plate | Blister measured 2121/2147 g [S] |
| Mount −11 cm | Blister puts traditional all-mountain mounts at −10.9 to −11.5 cm [S] |
| Camber 6 mm | [D] between Blister's ~9 mm on the 22/23 model [S] and Salomon's 3-5 mm typical [S] |
| Thickness | Tuned to the measured EI shape below [D] |

Blister review: https://blisterreview.com/gear-reviews/ski-reviews/2024-2025-head-supershape-e-titan

### `freerideTwin`: Völkl Revolt 121, 184 cm

Markus Eder rides Völkl and co-developed this ski [S] (https://www.volkl.com/en-us/built-together).

| Value | Source |
|---|---|
| 143 / 121 / 135 mm, R 19.1-19.2 m | [W] https://www.freeride.com/gear/skis/volkl-revolt-121.html |
| "Triple radius" 20/19/20 m | Newschoolers [S]; modelled as a 3-arc sidecut, with the 0.6 m underfoot arc [D] |
| Splay 87 mm tip / 54 mm tail | Blister [S] |
| Mass 2.245 kg | Blister measured 2240/2250 g [S] |
| Mount −2.8 cm | 88.3 cm from the tail [S] |
| Slight camber underfoot, 2 mm | [S] |
| Rocker lengths 405 mm tip / 325 mm tail | From the Faction Prodigy 3, whose figures are published [S]; Völkl's are not |
| Layup: glass, no metal | [R]; the Revolt's titanal binding plate is ignored |

Blister review: https://blisterreview.com/gear-reviews/2019-2020-volkl-revolt-121

## Measured and derived

**Measured or published.**
- Lengths, widths, radii, splay, masses and mount marks, sourced in the tables above.
- FIS limits.
- One EI(x) and GJ(x) distribution: `MEASURED.xalibu171`.
  - Source: Brousseau & Lussier Desbiens 2018, *Proceedings* 2(6):316, Fig. 1a, https://www.mdpi.com/2504-3900/2/6/316.
    It was digitised from the figure, good to about ±5 N m², with x from mid-sole and + assumed toward the tip
    [P, digitised].
  - The ski is an all-mountain ski: 171 cm, 94 mm waist, R 18 m, tip rocker, 1.57 kg.
  - EI is flat-topped at about 300-337 N m² over ±0.25 m, then falls roughly linearly to 60-85 at the ends of the
    measured span (±0.45-0.65 m).
  - GJ/EI is about 0.6 underfoot and about 0.9-1.0 toward the ends.
  - The paper's 11 other skis peak at EI 240-420 and GJ 90-400.
- A second, bell-shaped EI(x) peaking at 439 N m², from a Stöckli bachelor thesis [T] (Walker, HSLU 2023,
  https://sites.hslu.ch/ta-bachelorarbeiten/wp-content/uploads/sites/6/2023/06/BAT_M_FS23_Walker_Manuel.pdf). It is
  not in the code.

**Derived: EI(x), GJ(x) and the thickness profile of every preset.**
No manufacturer publishes a ski's thickness or stiffness profile. Each preset's EI(x), GJ(x) and mass distribution
come from a laminate (`LAYUPS`) and a thickness profile. The thickness was chosen so that:
- EI has the measured shape: the all-mountain preset is 420-440 N m² over the binding zone. At +0.45 m it is 50% of that
  (measured 44%) and at +0.65 m 19% (measured 18%).
- The level falls inside the measured range. Mean EI over the contact length is 234-317 N m² across the presets,
  against a 2010s-decade average of about 260 [P] (Truong et al. 2020, https://www.mdpi.com/2504-3900/49/1/135) and a
  179-ski mean of 200 (range 113-369) [P] (RESEARCH).
- GJ/EI comes out at about 0.45-0.65 underfoot and 0.6-0.9 at ±0.45 m, near the measured ratio.
- The first forebody bending mode, clamped at the boot, comes out at 10.1-12.3 Hz. Measured forebody modes are
  9.9-13.6 Hz across 144 skis [Pat] (AT403992B, https://patents.google.com/patent/AT403992B/de).
- Thickness under the foot comes out at 14-16 mm. The patents give 10.9-16.3 mm of centre thickness [Pat]
  (US4858945, https://patents.google.com/patent/US4858945A/en).

The race skis' extra stiffness, and the GS and freeride thicknesses, are modelling choices [D].

To use measured stiffness instead, set `stiffness: { profile: { x, EI, GJ } }`. Inside the measured span the values
are used as given; outside it the laminate's shape continues, scaled to meet them.

Material constants:
- Titanal E 70-72 GPa [Pat]/[P].
- Glass/epoxy E 20-35 GPa [Pat]/[P]/[T].
- Poplar E 10.9 GPa, 455 kg/m³ [P]. Source: Borenius et al. 2020, https://www.mdpi.com/2504-3900/49/1/157.
- UHMW-PE base E 0.85-0.9 GPa [P].
- Steel edges E 206 GPa [T], 2.16 mm square [Pat].
- Shear moduli and the top sheet: [R].

**Not found.**
- Race-ski camber height: 8 mm is [R].
- Where the widest points sit: the presets' `tailWidest` values are [R].
- A FIS GS ski's own mass: the gs preset uses the laminate's.
- Edge-load torques: the torsion factor scales RESEARCH's 0.15 by `150 / GJmean` [D].

**FIS radius.** FIS and ISO 6289 measure R as `lkR² / (2000 (bHR + bVR - 2 bM))`. The widths bHR and bVR are taken
at 0.9 of the waist-to-tail distance and 0.8 of the waist-to-tip distance. This model's R is the circle through the
widest points and the waist. For the race presets the two agree within 2% (`ski.isoRadius`: GS 29.4 m, SL 12.3 m).

## Quasi-static bend (`bendSki`)

Each half of the ski is a cantilever from the boot centre:
- EI(x) is multiplied by `bindingStiffening` (3, [D]) under the binding.
- The ski is pressed onto a rigid, flat floor rolled to `edgeAngle`, with frictionless unilateral contact at about 40
  nodes per half, solved by projected Gauss-Seidel. The floor offset is found by bisection so that the contact
  forces add up to `load`.
- The ski may pitch so that it lies tangent to the floor at the boot. Without that, the waist's offset from the boot
  gives the edge line a slope there that a level-held ski could only follow with unbounded force.

Results, for the all-mountain ski:
- Flat (θ = 0), 488 N presses the camber out.
- Edged at 30°, 45° and 60°, the edge under the boot reaches a rigid floor at 0.86, 1.13 and 1.60 kN. The edge
  footprint's radius then equals `R cos θ` (12.2 m at 45°), as RESEARCH 2.5 expects.
- Near the contact points the pressed ski stands about 1 mm proud of a flat floor. The unloaded arch meets the floor
  tangentially and curves the other way there, and upward forces can't unbend that.
