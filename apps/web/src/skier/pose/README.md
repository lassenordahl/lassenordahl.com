# Skier poses as rotations

The kinematic layer under the skier: the 55 still poses in
`static/tools/ski/poses/poses.json` turned into a rest pose plus joint rotations,
stood in one body-relative frame, mirrored, measured against each other,
joined into a graph and blended. No scene code: it imports only three's math
classes and runs in Node. The playground at `/tools/ski/play/`
(`../play.js`) is the one consumer so far; a physics ragdoll tracking these
as motor targets is the intended next one.

```js
import { buildLibrary, buildGraph, sequence, sample, toPositions, CYCLES } from "./pose/index.mjs";
const library = buildLibrary(posesJson);            // 118 entries: "16", "16m", "15s"...
const graph = buildGraph(library);                  // 104 nodes, ~540 moves
const seq = sequence(library, CYCLES.gs.steps, { loop: true });
const pose = sample(seq, t);                        // { local, root, stance, air, ... }
const joints = toPositions(pose);                   // {joint: [x, y, z]} for rig.mjs
```

## Files

| File | What |
|---|---|
| `skeleton.mjs` | The body tree, rest pose, positions <-> rotations, forward kinematics, mirroring |
| `frame.mjs` | The stance frame, the boot's hold on the feet, the solved root, pose features |
| `tags.mjs` | Phase, side and trust for each pose, by eye from the frames |
| `library.mjs` | `buildLibrary`, mirror and symmetrised variants, `distance` |
| `graph.mjs` | `flows` (which phase leads to which), timings, `buildGraph`, the named `CYCLES` |
| `motion.mjs` | `sequence` and `sample`: interpolation through keys |
| `index.mjs` | Everything, re-exported |

## The skeleton

15 rigid bodies, 14 local rotations and a root. Lengths are the canonical
1.8 m skeleton of poses.json (which is exact to 0.11 mm).

```
pelvis (root; carries both hip joints, 0.1 m either side)
├─ spine (pelvis -> neck)
│  ├─ head
│  ├─ lclavicle ─ lupperarm ─ lforearm
│  └─ rclavicle ─ rupperarm ─ rforearm
├─ lthigh ─ lshin ─ lfoot (ankle -> toe: the ski)
└─ rthigh ─ rshin ─ rfoot
```

Every body's rest frame has the same axes: **+x the skier's left, +y up, +z
forward**. The rest pose is standing to attention: legs straight down, arms
hanging, skis pointing ahead and flat. A local rotation is the body's frame
in its parent's frame, so identity everywhere is the rest pose. The clavicles
are two bodies because the shoulders are not always in line through the neck
(poses 20 and 25).

## Twist

A bone's direction fixes two of a rotation's three degrees; the third, twist
about the bone, comes from a neighbour. The rule for each body:

| Body | y (long axis) | Twist from |
|---|---|---|
| pelvis | the spine, squared to the hip line | x is the hip line. So the pelvis never pitches by itself: waist flexion shows up at the hips and in the spine's rotation |
| spine | pelvis -> neck | the shoulder line, squared to the spine |
| head | neck -> head | none: the shortest swing from the spine's frame |
| clavicle | x along the bone | y from the spine |
| upper arm | shoulder -> elbow | the bent elbow's plane (an elbow folds the forearm toward +z). Fades to a plain swing from the chest as the arm straightens (sine of the bend 0.12 to 0.4) |
| forearm | a hinge about the upper arm's x | none left to choose |
| thigh | hip -> knee | the knee's fold plane (a knee folds the shin toward -z). A straight leg takes it from its ski instead, held within about 40° of the pelvis' own front |
| shin | a hinge about the thigh's x | none left to choose |
| foot | z is ankle -> toe | y lies in the plane of the shin and the ski: a boot can't roll on the leg |

Two details keep the legs honest. A knee lifted as bending backward would
flip the thigh's twist by 180°; a vote on where the body's front is (both
knee folds, plus half the hip line crossed with the shins) catches it and the
hinge angle goes negative instead. The same vote says which end of a ski is
the tip when the toe reading is ambiguous.

`fromPositions(J)` then `forward(pose)` gives back the positions: 0.164 mm at
worst on the data as shipped (pose 31, from its own bone-length error) and
1e-15 m on exact bone lengths.

## The stance frame

Each pose arrives in its own camera's frame. Gravity, slope and heading are
unknown, so nothing in that frame is comparable. What is comparable is what
the skier does relative to their skis:

- **+z**: the mean direction of the two skis
- **+y**: the snow's normal
- **+x**: the skier's left
- **origin**: midway between the ankles

The skis rather than the pelvis because the pelvis is what a turn moves:
anchored on the pelvis, an angulated racer and a straight runner would
differ in their legs, and the lean, the most telling number in skiing, would
vanish. Anchored on the skis, lean and edge angle are the root rotation.

The snow's normal is the hard part, and there are two readings (`up`):

- `"flat"`: the skis lie flat, so up is the mean shin squared to the skis.
  Smooth in the pose with no thresholds. Cannot see edge angle.
- `"feet"`: both ankles are on the snow, so up is square to the skis and to
  the line between the ankles. Sees lean and edge, but only a wide stance can
  say: it fades to `"flat"` as the feet close (0.22 to 0.10 m across the
  skis) or when it disagrees with the shins by 90°.

Which one a pose uses comes from its tag: `"feet"` for an edged turn or a
skating push, `"flat"` for everything else, airborne poses included. In the
air the "snow" is just the plane of the skis, which is all that can be said
without physics.

**The root is never stored or blended as a free value.** A blended root
drifts from the blended legs and the skis leave the snow. Instead each
library pose stores `stance`, the small rotation from its flat frame to its
tagged frame (identity for flat poses), which blends like any joint, and

```
root = (flatFrame(FK(local)) × stance)⁻¹
```

is solved from the local rotations every time. So the skis are on the plane
by construction, at keys and between them.

### The feet

The toe is the least certain joint in the lift: a 14 cm stub, foreshortened
in most views, and a twin tip hides which end is the front. So the library
does not keep the feet as read:

1. `settleFeet`: a ski pointing behind its knee is turned round; its yaw off
   the knee's fold is squashed into ±30° (tanh).
2. `plantSkis`: each ski is dropped into the pose's own snow plane, with the
   ankle held between 45° and 100° (70° is a boot's stock angle; the range is
   wider than a real boot because the lifted shins are not that good).

Everything above the ankle is as lifted. Only poses 11, 21 and 29 have shins
too far apart for both skis to reach the plane (2°, 12°, 13° off).

## Mirroring

Across the sagittal plane (x = 0 in any body's frame). Since every frame
shares axes, a rotation `(x, y, z, w)` becomes `(x, -y, -z, w)` and takes the
other side's name. Positions negate x and swap names. Twice is the identity,
exactly. Library keys: `"16"` as shot, `"16m"` mirrored.

Eight poses that should be symmetric but were lifted slightly lopsided also
get a symmetrised copy, the pose slerped halfway to its own mirror: `03s 07s
15s 31s 40s 41s 45s 49s`. These are the neutral stances turns pass through,
so that a left turn and a right turn leave from exactly the same place.

## Tags

`tags.mjs`, by eye from `static/tools/ski/poses/frames/` and checked against
`features()`:

- `phase`: `neutral`, `init` (edge set), `apex`, `release`, `skate`,
  `takeoff`, `air`, `landing`
- `side`: `L` or `R`, the way the turn goes (L: left edges, left leg inside);
  for skate, the leg the weight is on
- `out`: a reason the pose is kept out of the graph
- `doubts` (on the library entry, automatic): what looks wrong with the lift,
  from the numbers. A doubted pose costs 1.25× to move into.

`features(J)` gives the velocity-free numbers in the stance frame: knee and
hip flexion per side, edge angle per side, lean, pelvis height, fore-aft
balance, stance width, lead, lift of one foot over the other, torso pitch and
roll, counter-rotation, spine twist, ski splay, hand height, and `inside`
and `angulation`.

## Distance

`distance(a, b)`, in radians:

```
sqrt( (Σ w_i · angle_i² + (Δ edge angle)² + (Δ pelvis height / 0.44 m)²) / (Σ w_i + 2) )
```

over the root and the 14 local rotations, with weights root 2; spine, thighs,
shins 1.5; upper arms 0.5; head, forearms, feet 0.25; clavicles 0.1. The
root is the lean, the legs and spine are the turn, the arms follow. Edge
angle and height are in twice on purpose: they are what a skier would call
the difference between two stances. Zero for the same pose, symmetric, and
unchanged when both are mirrored. `reach(a, b)` is the largest single
rotation between two poses, which is what limits how fast one can become
the other.

## The graph

`buildGraph(library, { k = 4, into = 2 })` returns `{ nodes, edges, from,
path, timed }`.

- **Nodes**: every library key not tagged `out` (104).
- **Which moves exist**: `flows(tagA, tagB)` is a directed rule on phases,
  returning a cost multiplier or 0. A turn runs init -> apex -> release on
  one side; the side changes only through release -> init or through a
  neutral stance; the snow is left by a takeoff and met by a landing; skate
  goes to skate or neutral. Skipping a phase costs 1.5×.
- **Cost**: `distance × flows × 1.25 if the target has doubts`.
- **Edges**: each node keeps its 4 cheapest allowed moves out and its 2
  cheapest in (ties kept, so a pose and its mirror are always treated alike),
  plus every step of a named cycle and that step's mirror.
- **Seconds**: `transitionTime` takes the tempo of the phase change (a
  fraction of that style's turn: racing 1.4 s, groomer 1.3, turns 1.2,
  powder and tricks 1.1, trees 0.95; fixed times for air and skating),
  floored by `reach / 7 rad/s`.
- `path(a, b, { hop = 0.3 })`: Dijkstra, with a charge per move so it would
  sooner make one long move than shuffle through near-identical poses.
- `layout(library, nodes)`: 2D positions for drawing. Across is how far into
  a turn (left turns on the left), down is how low the pelvis sits, airborne
  poses in a band on top.

### Named cycles (`CYCLES`)

| Key | Steps | Timing |
|---|---|---|
| `gs` | 15s -> 18m -> 16 -> 20 -> 15s -> 18 -> 16m -> 20m | 0.3 / 0.4 / 0.4 / 0.3: 1.4 s edge to edge |
| `powder` | 07s -> 05 -> 02 -> 06 -> 07s -> 05m -> 02m -> 06m | 1.1 s a turn |
| `freeride` | 09m -> 43 -> 37 -> 09 -> 43m -> 37m | 1.1 s a turn |
| `skate` | 24 -> 41s -> 24m -> 41s | 0.4 s a push |
| `start` (once) | 49 -> 23 -> 24 -> 41s -> 24m -> 41s -> 24 -> 40s | 3.65 s |
| `air` (once) | 31s -> 26 -> 33 (held) -> 27 -> 41s | 2.5 s |

The GS turn is all Ligety: flat-ski transition (15), turn entry (18), full
angulation (16), clearing the gate (20). Only some of these steps are among
a pose's nearest neighbours by distance (gs 6 of 8, powder 2 of 8, the rest
fewer): the cycles are authored, and the graph carries them as forced edges.

## Motion

`sequence(library, steps, { loop, speed })` takes `[key, seconds]` steps
(seconds to reach the next key) or bare keys (timed by `transitionTime`).
`between(library, a, b, seconds)` is the two-key case.

`sample(seq, t, { flow = 1, ease })` returns

- `local`: `{body: Quaternion}`, each body's rotation in its parent. These
  are the PD targets.
- `root`: the pelvis in the stance frame, solved as above
- `stance`: the blended correction
- `air`: 0 to 1, how far off the snow
- `index, u, from, to, time`: where in the sequence

Each channel is interpolated in the tangent space of its rotation: with
`flow = 0` that is slerp with an ease, stopping at each key; with `flow = 1`
it is a Hermite curve whose velocity at a key is the Catmull-Rom tangent of
its neighbours (zero at a hold or an end), so a turn runs through its apex
instead of stopping there. Rotations rather than positions because a rigid
bone turned by any rotation keeps its length: nothing shrinks. Per joint in
the parent's frame because that is what a motor at the joint does, and a
hinge blended with a hinge stays a hinge. The short way round is always
taken, per channel.

`toPositions(pose, { anchor: "feet" | "pelvis" })` gives joint positions in
the stance frame for `rig.mjs`. Pass `{ settled: true }` to the rig's
`pose()` so it draws the skis where these say and does not re-derive them.

Measured over the cycles (see the test's diagnostics): bone length drift
7e-16 m; skis within 24° of each other in the GS turn, 13° in powder, 37°
when skating (which is a V on purpose); fastest joint 3 to 5.5 m/s on snow
and 13.4 m/s in the air cycle.

## Authored poses

Poses 52 to 55 have no frame behind them. `scripts/author-gate-poses.mjs`
builds them from a description (feet, pelvis, the lines of the spine, hips
and shoulders, each arm) on exact bone lengths and writes them into
poses.json marked `authored` and rig `"hand"`. They are the gate-clearing
moves the game plays (`GATE` in `../ride/animate.mjs`): 52 and 53 after
Mikaela Shiffrin's slalom cross-block, 54 and 55 after Ted Ligety's line
through a giant slalom panel. Edit the script and re-run it to change them.

## Weaknesses

- **The data is one camera's guess at depth.** Lean and edge angle in
  particular are only as good as the lift. Poses with a number that looks
  wrong carry `doubts`: 03, 13, 19, 21, 22, 29, 32, 33, 35, 36, 38, 42, 46,
  47. The hand rigs (33 to 35) are approximate.
- **Seven poses are out of the graph** because no stance frame makes sense
  of them: 08 and 17 (pelvis lifted to snow level, the body lying in the
  snow plane), 25 (torso lifted backwards through the legs), 30 (shot from
  above, lifted as a flat heap), 34 (hand rig of a flat spin), 39 (feet
  1.45 m apart), 44 (torso folded through the thighs). They are still in
  the library and selectable in the playground's A ⇄ B.
- **The feet are regularised, not measured**: yaw squashed, pitch planted.
  Real ankle flex and ski splay are mostly gone. A pose's `quality` and the
  `feet` report keep what was changed.
- **`"feet"` versus `"flat"` is chosen by tag**, a judgement per pose. A
  mis-tagged pose stands at the wrong lean.
- **The pelvis has no pitch of its own** (its y is the spine squared to the
  hip line), and the hip line is noisy in profile views, so thigh twist and
  counter-rotation are the least trustworthy channels.
- **Airborne poses have no world orientation.** A spin or a flip is not in
  here: the body's shape in the air is, relative to its skis. Physics has to
  supply the rest. Pose 33 in the air cycle is a grab held in place.
- **Nothing checks for the body passing through itself.** Rotations keep
  lengths, and every blend used by a cycle has been looked at, but an
  arbitrary A -> B (a tuck to a laid-over turn, say) can pass an arm through
  a thigh. There are no joint limits beyond the knee and elbow being hinges.
- **Timing is authored**, from what a turn takes, not from the footage: the
  poses are stills with no velocities.
- **Most cycle steps are not nearest neighbours.** With 51 poses from two
  skiers the graph is sparse: the only pose near a Ligety apex is another
  Ligety apex. The named cycles are the reliable motion; a graph walk
  between styles is plausible, not right.
