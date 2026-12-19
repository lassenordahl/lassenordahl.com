# Skier physics: research and design

Design document for turning the box skier (`../rig.mjs`, `static/tools/ski/poses/poses.json`) into a physically
simulated character. No simulation code lives here; this is what to build from.

**How to read the numbers.** Every value carries a tag saying how far to trust it:

| Tag | Meaning |
|---|---|
| **[P]** | Peer-reviewed or standards source, value read in the source text during this research |
| **[P2]** | Peer-reviewed value, read second-hand in another paper that quotes it |
| **[S]** | Seen only in an abstract or search excerpt; the full text was not opened |
| **[R]** | Recalled from general knowledge of the literature, not verified online. Treat as a placeholder |
| **[W]** | Weak: retailer, marketing, coaching book or forum |
| **[D]** | Derived here (arithmetic or modelling choice built on tagged inputs) |
| **[T]** | Tested here, by running the npm package in Node on this machine |

Several sources named in the brief could not be opened (paywalled or blocked): Federolf's ETH thesis, Lind &
Sanders, Howe's book, Colbeck's CRREL monograph 92-2, Lieu & Mote's full text, Hirano & Tada, Brown &
Outwater, Kaps et al. 1996, Meyer et al. 2012, Reid's thesis, the ISO 11088 release-torque table itself.
Where the design leans on one of them, the tag says so. Section 10 lists what is still open.

Conventions: SI units; `y` up as in `poses.json`; snow hardness is quoted in the papers' own unit, N/mm^3
(1 N/mm^3 = 1 GPa/m). Skier: 80 kg, 1.80 m, plus about 12 kg of gear (section 4.3), so 92 kg on snow.
BW = body weight.

---

## 1. Summary

**What is simulated**

- **Body**: 13 rigid bodies (pelvis, torso, head, 2 upper arms, 2 forearm+hands, 2 thighs, 2 shanks, 2
  boot+feet) with de Leva (1996) masses and inertias, joined by swing/twist joints with limits and
  torque-limited position motors (an "active ragdoll"). The pose data's single pelvis-to-neck bone is split
  at the lumbar spine, because angulation and counter-rotation need that joint.
- **Skis**: one rigid body each. The ski's bending is not a physics-engine degree of freedom. It is a
  per-station cantilever spring inside the snow module (section 2.3), which is enough to get the sidecut
  geometry, reverse camber and pressure distribution.
- **Boot and binding**: the boot is a stiff sagittal hinge at the ankle with a measured forward-flex
  spring (about 10-15 N m/deg). The binding is a fixed joint with a small elastic travel that breaks at the
  ISO release torques (twist about 58-67 N m, forward lean about 229-271 N m for this skier). It does not
  release in backward lean, roll or compression, exactly like a real binding.
- **Ski on snow**: each ski is cut into 11-15 stations. Each station computes (a) a normal force from
  penetration, using the measured piste law F = H * (displaced volume) on firm snow and a pressure-sinkage
  law on soft snow, (b) a lateral force that acts as a rigid no-side-slip constraint (carving) up to a
  limit, then as a plastic cutting force (skidding), (c) gliding friction along the ski, (d) compaction
  drag and velocity-squared lift in soft snow.
- **Air**: one drag force at the body's centre, with drag area interpolated from posture (0.24 m^2 tuck to
  0.65 m^2 upright).

**What is approximated**

- Snow is a heightfield with a small set of per-type constants. No snow grid, no particles, no persistent
  ruts (a short per-ski groove memory stands in for them).
- The lateral limit combines two published ideas: the ski can only push roughly perpendicular to its base
  (the "platform" limit, ratio tan(edge angle)), and the snow ledge it stands on shears at
  S * depth * length (Mössner et al. 2013). The carve/skid switch is where the second drops below the
  first (Komissarov's criterion, depth < 2S/H).
- Ski flex is quasi-static: no ski vibration, no torsional twist (a single torsion factor softens the
  tip and tail edge angle).
- Muscles are PD motors with torque caps. No muscle dynamics or reflex delays.
- Powder is a pressure-sinkage law plus a momentum-jump term. The constants for powder and crud are
  estimates; nothing measured for a ski was found.

**What is ignored**

Ski vibration and chatter, wax and base structure, snow temperature evolution, snow spray, wind, clothing
flutter, ski-ski and pole-snow detail beyond a simple contact, injuries, and thermodynamics of the melt
film (folded into one friction coefficient per snow type).

**Why this shape**

- The measured mechanics say a carving ski needs very little force to bend into its arc (about 80-130 N
  for a 60 degree carve [D]) against 1,000-3,000 N of load, so the ski's shape is set by geometry and the
  snow, not by a beam solve. A rigid ski with station springs captures that for a fraction of the cost.
- Firm snow is far too stiff to integrate explicitly at interactive rates (sub-millimetre penetration
  under body weight), so the physical penetration depth is computed analytically from the load and the
  numerical contact stiffness is capped (section 2.2).
- Splitting at the ski gives a clean seam: the snow module needs only each ski's pose and velocity, and
  returns forces at stations. Each half can be tested alone (sections 7 and 8).

**Engine**: Jolt Physics (`jolt-physics` 1.1.2) for the bodies, joints and terrain collision, with the
snow model as custom forces applied every substep at 480 Hz (section 6).

---

## 2. Ski-snow contact model

### 2.1 Ski geometry and discretisation

Reference ski for the 1.75 m rig ski (an all-mountain shape; section 2.9 has the alternatives):

| Parameter | Value | Source |
|---|---|---|
| Length L | 1.75 m | rig |
| Contact (running) length C | 1.55 m (about 0.88 L) | [R] |
| Sidecut radius R_sc | 15 m | carving skis about 16 m at 170 cm; slalom 12.7-14.5 m; off-piste 19.5-25 m [P] Jentschura & Fahrbach 2004. Modern skis generally 10-20 m [P] (1,016-ski dataset) |
| Waist width | 85 mm (rig draws 90 mm) | waists 60-140 mm [P] same dataset |
| Tip / tail width | 125 / 112 mm | [D] from R_sc; consistent with typical shapes [R] |
| Camber height | 5 mm (3-8 mm) | [R] |
| Mass | 1.8 kg ski + 1.0 kg binding, each | pairs with bindings 4-7 kg [W] |
| Mean bending stiffness EI | 200 N m^2 (113-369 across 179 skis) | [P] Truong & Lussier Desbiens 2018 |
| Mean torsional stiffness GJ | 150 N m^2 (48-350) | [P] same |
| EI profile | peak under the binding (roughly 300-600 N m^2), falling to roughly 20-60 near the contact points | [R]: no numeric profile was found in open text |
| First bending mode | about 20.8 Hz measured on one ski, free | [S] Rajek et al. 2014 |

Edge half-width along the ski (x from the waist, positive forward), for a circular sidecut:

```
y_edge(x) = w_waist/2 + x^2 / (2 R_sc)          R_sc ~= C^2 / (8 d)   (d = sidecut depth)
```

For R_sc = 15 m and C = 1.5 m the sidecut depth d is 18.8 mm [D].

**Stations.** Place N = 13 stations along the contact length (11 minimum, 15 if cheap). Each station i has:
position x_i, width w_i = 2 y_edge(x_i), length ds = C/N, camber offset c_i (a parabola: 0 at the contact
ends, the camber height at the waist, so the unloaded waist sits above the snow), and a flex spring
k_i (section 2.3). Mount point (boot centre) about 0.05-0.10 m behind the ski's midpoint [R].

Each substep a station is given, in world space: its contact point p_i, the ski frame (t forward, b
lateral toward the skier's right, n base normal), and its velocity v_i (from the ski's linear and angular
velocity). From the heightfield it reads the snow height and surface normal s under p_i. Then:

```
edge angle       theta = signed angle between n and s, measured about t
penetration      d_i   = how far the station's lower edge point is below the snow surface, along s
                         (lower edge point = p_i -/+ (w_i/2) b, whichever is lower)
velocity split   v_t = v_i . t      (along the ski)
                 v_l = v_i . l      (lateral, in the snow plane: l = normalize(s x t))
                 v_n = v_i . s      (into the snow)
attack angle     gamma = atan2(|v_l|, |v_t|)
```

### 2.2 Normal force on firm snow (ice to soft groomer)

**The measured law.** Mössner et al. (2013) pressed ski-like tools into piste snow 236 times at edge
angles 0-60 degrees and loads 12-492 N, and found the normal force proportional to the displaced snow
volume [P]:

```
F_n = H_V * V                                    (refined: F_n = (1 + 0.14 theta) H_V V, theta in rad; only ~4% better)
```

For an edged ski the displaced wedge per unit length has cross-section e^2 / (2 tan theta), with e the
penetration depth normal to the slope [P2] (Komissarov 2019). Per station:

```
A_x = e^2 / (2 tan theta)                        if e <= w sin theta      (edge wedge only)
A_x = w cos theta * (e - (w sin theta)/2)        otherwise                (whole base engaged; this is the flat-ski limit)
f_n = H_V * A_x        [N per metre of ski: with H in N/mm^3 and A_x in mm^2 this is N/mm]
```

Federolf's earlier form is equivalent in spirit: mean contact pressure p = A d + B on loading, with a very
steep unloading branch p = C (d - d_max) + p_max, C = 15 MPa/mm, so the groove is permanent (elastic
recovery about 0.01 mm) [P] (Federolf et al. 2004). His coefficients for three snows, as converted by
Mössner [P2]:

| | Snow 1 (race piste) | Snow 2 (compact piste) | Snow 3 (spring snow) |
|---|---|---|---|
| A (MPa/mm) | 0.034 | 0.026 | 0.0036 |
| B (MPa) | 0.35 | 0.058 | 0.063 |
| Equivalent H_V (N/mm^3) | 0.21 | 0.16 | 0.022 |
| Equivalent S_f (N/mm^2) | 0.52 | 0.086 | 0.094 |

The snow-type labels come from how Komissarov and a second reading describe the same triplet; the Mössner
table itself was only seen without labels, so treat the labels as [P2].

Two awkward facts, both [P] from Mössner 2013:

- H_V ranges from 0.04 N/mm^3 (fresh snow on a piste) to 90 N/mm^3 (late-summer glacier): more than three
  orders of magnitude.
- H_V did not correlate with density (p = 0.99) or penetrometer hardness (p = 0.83). **Do not derive
  hardness from density.** Each snow type needs its own H as a free parameter.

**What that implies for penetration** [D], one ski, 1.5 m contact:

| Snow | Load, edge angle | Penetration e |
|---|---|---|
| Race piste (H 0.21) | 450 N, 30 deg | 1.3 mm |
| Race piste | 1,800 N, 60 deg | 4.5 mm |
| Spring snow (H 0.022) | 900 N, 45 deg | 7.4 mm |
| Any firm snow, flat ski | 450 N | about 0.03 mm |

A flat ski on firm snow has a contact stiffness around 10^7 N/m per metre of ski. That cannot be integrated
explicitly at 480 Hz. So:

**Numerical recipe** [D].

1. Compute the station's *numerical* normal force from geometric interference with a capped stiffness:
   `F_i = k_num * d_i + c_num * max(v_n, 0)`, clamped at 0 (no adhesion), where the snow acts in series
   with the station's flex spring (section 2.3). Cap the summed stiffness per ski at about 3 x 10^5 N/m
   for a 1/480 s step (omega * dt of about 0.5 with 5 kg of ski and boot). Static sink is then about
   1.5 mm, which nobody will see. Add damping near critical; this stands in for the snow's plasticity
   (the real groove does not spring back).
2. Compute the *physical* penetration analytically from that force, by inverting the Mössner law:
   `e_i = sqrt(2 tan(theta) F_i / (H ds))` for the wedge case. Use e_i for the shear capacity (section 2.4),
   the turn-radius correction (2.5) and plowing (2.7).

On soft snow (section 2.8) the stiffness is low enough that geometric and physical penetration are the
same thing and the cap never binds.

**Groove memory** (hypoplastic behaviour). The rear of the ski rides in the groove the front cut. With the
plastic law, "the afterbody keeps the penetration depth of the most-loaded section", which raises shear
resistance; in a sledge simulation the plastic law tracked a 42 m turn to 0.14 m where an elastic law
missed by 7.5 m [S] (Mössner et al. 2014). Cheap version: for the shear capacity at station i use
`e_shear,i = max(e_i, e_j for stations j ahead of i)` while the station is carving (attack angle under
about 5 degrees). Reset it when the ski skids or leaves the snow.

### 2.3 Ski deflection: station springs, not a beam

Force needed to bend a uniform ski (EI = 250 N m^2, span 1.5 m) into its carving arc, as a three-point
bend, F = 48 EI delta / L^3 with delta = L^2 / (8 R) [D]:

| Edge angle | Carve radius (R_sc 15 m) | Mid deflection | Force | Bending moment EI/R |
|---|---|---|---|---|
| 30 deg | 13.0 m | 22 mm | 77 N | 19 N m |
| 45 deg | 10.6 m | 27 mm | 94 N | 24 N m |
| 60 deg | 7.5 m | 38 mm | 133 N | 33 N m |

Loads in a turn are 1,000-3,000 N per ski (section 3.4). The ski is fully pressed into the snow at a
small fraction of the load, so its shape is the snow's shape, and stiffness only decides how the *rest*
of the load is shared along the length. A dynamic beam buys little. Options:

| Approach | Cost | Gets | Misses |
|---|---|---|---|
| **A. Rigid ski, per-station cantilever springs (recommended)** | N scalar solves | Sidecut conforming, carve radius, reverse camber in powder, tip/tail vs underfoot pressure | Coupling between stations, vibration |
| B. Quasi-static Euler-Bernoulli beam, N nodes, solved each substep against the snow law | Banded solve with a few contact iterations | Correct pressure distribution for a real EI(x) profile (what Heinrich et al. 2010 do) | Vibration; needs an EI(x) profile that was not found in open literature |
| C. Ski as 3-5 rigid bodies with hinge springs in the engine | Engine joints | Visible flex, some vibration | Stiff joints fight the solver; crude shape |
| D. Dynamic FE beam (Federolf) | Too slow; Federolf reports numerical instability from the groove | Everything | Interactive rates |

**Option A in detail.** The boot and binding clamp the middle of the ski (rigid over about +/-0.16 m).
Each station outside the clamp is a cantilever of length a_i from the clamp end:

```
k_i = 3 EI_eff / a_i^3          capped at k_num for stations at or under the boot
```

With EI_eff = 200 N m^2: a = 0.6 m (tip station) gives 2.8 kN/m; a = 0.3 m gives 22 kN/m [D]. The
station's unloaded height above the ski's reference plane is its camber offset c_i; its deflection is
delta_i = F_i / k_i. The station's lower edge point, including the sidecut offset, is what is tested
against the snow. When the ski is rolled to theta on firm snow, the waist edge sits y_sidecut * sin(theta)
further from the snow than the tip and tail edges, so the tip and tail stations touch first and deflect
until the waist touches: reverse camber appears by itself.

**Torsion.** A ski twists under edge load, so the tip and tail hold a smaller edge angle than the boot
commands. Not modelled as a degree of freedom. Use `theta_i = theta * (1 - tau * (a_i / a_max))` with
tau = 0.1-0.2 [D]: an estimate, since GJ is known (48-350 N m^2 [P]) but edge-load torques are not.

**Damping.** Free skis are lightly damped (ratio 1-3% [R]); on snow much more. Use a station damper with
ratio 0.3-0.7 of critical for the ski mass. This is a numerical choice, not a measurement.

### 2.4 Lateral force: carving, the limit, and skidding

Three pieces from the literature:

1. **Cutting strength.** Force parallel to the snow needed to shear the ledge under an edged ski
   (108 tests) [P] Mössner 2013:
   `F_t,max = S_f * e * L`. S_f is 0.04 N/mm^2 on fresh snow, 0.30 on glacier snow, up to 0.40 on World Cup
   slopes; a density regression gives 0.11 N/mm^2 at 500 kg/m^3 with large scatter. Piste snow is about 70
   times stronger in shear than natural snow of the same density. S_f does not correlate with H_V
   (p = 0.52). Metal-cutting theory predicts an edge-angle dependence that the measurements did not
   confirm on hard snow.
2. **Platform limit.** Pressure on the base acts along the base normal, so a ski tilted theta to the snow
   can return lateral force up to about N tan(theta), plus base friction. Komissarov (2021, 2022) derives
   the braking of a side-slipping or wedging ski from exactly this [P]:
   `mu_eff = sum over skis of A_k |sin gamma_k| tan(Psi_k)` (A = load share, gamma = attack angle,
   Psi = edge angle). It explains the "abnormally high" friction others measured in traverses and wedge
   turns (0.05-0.2 through a wedge turn, Sahashi & Ichino 1998 [P2]) as cutting, not sliding friction.
   The same idea is LeMaster's coaching rule that a ski holds while the force on it is within 90 degrees
   of the base [W].
3. **Carve/skid criterion.** Setting the lateral demand N tan(theta) against S e L with N from the
   Mössner law gives: carving holds while `e < 2 S / H`, i.e. `tan(theta) < 2 S^2 L / (N H)` [P]
   (Komissarov 2019). On a race piste that is e < 5 mm.

**Station law** [D], combining them. Let beta = atan(mu_t) with transverse base friction mu_t = 0.2
(Mössner's example value [P]; 0.1-0.2 is a defensible range). Per station:

```
ratio_max   = tan(|theta_i| + beta)                         platform limit
strength    = min(1, 2 S / (H e_shear,i))                   ledge strength, from the criterion above
F_l,max     = F_n,i * ratio_max * strength
```

- **Carving (stick)**: the station is constrained to have no lateral velocity *relative to its local edge
  tangent* (section 2.5). Compute the lateral force that cancels v_l this substep,
  `F_l = -k_stick * v_l` with k_stick as large as the step allows (or a bristle/anchor model: a lateral
  anchor point that the station is sprung to, dragged along when the spring force exceeds F_l,max).
- **Skidding (slip)**: if |F_l| would exceed F_l,max, clamp it: `F_l = -F_l,max * sign(v_l)`. The ski is
  now cutting a ledge away. No extra friction term is needed: the braking comes from this force's
  component along the velocity, which reproduces Komissarov's mu_eff = sin(gamma) tan(theta).
- Only the edge on the downhill side of the motion can push. A ski that is pushed toward its *unweighted*
  edge (lateral velocity toward the side the base faces away from) has theta effectively 0, so only
  mu_t acts. This is what makes a caught outside edge trip the skier: the lateral force jumps from
  mu_t N to the full platform value when the edge bites.

**Sanity checks on the limit** [D], one ski, L = 1.5 m:

| Snow (H, S) | Carve holds while N < 2 S^2 L / (H tan theta) | At 45 deg | At 60 deg |
|---|---|---|---|
| Race piste (0.21, 0.52) | 3,860 / tan theta N | 3,860 N | 2,230 N |
| Suggested hardpack (0.15, 0.25) | 1,250 / tan theta N | 1,250 N | 720 N |
| Federolf "compact piste" (0.16, 0.086) | 139 / tan theta N | 139 N | 80 N |
| Spring snow (0.022, 0.094) | 1,200 / tan theta N | 1,200 N | 690 N |

The Federolf "compact piste" pair says a recreational piste cannot hold a carve at all, which is wrong in
experience. Either the pair is mismatched (H and S are uncorrelated and were converted from a different
test) or the criterion is conservative because it ignores the compressive support of the ledge. The
suggested hardpack default takes S from the upper half of Mössner's measured range so that an
intermediate carve (45 degrees, about 1.4 BW on the outside ski) sits at the limit. **This is the most
consequential uncertain parameter in the model.** Expose S and H per snow type and tune them against
validation tests 7.4-7.6.

**Attack-angle evidence to validate against** [P] (Reid et al. 2020, citing Lieu & Mote 1985): above
about 11 degrees of attack the whole ski skids; below about 9 degrees carving starts at the tail; in
slalom data skidding dominates above about 15 degrees, the tail carves below about 8, and clean carving
sits near 3 degrees. Elite GS skid angles are 2-3.7 degrees [P] (Spörri et al. 2016).

**Simpler fallback.** Gao et al. (2024) ran a full musculoskeletal skier on anisotropic Coulomb friction
alone: 0.06-0.19 along the ski, 0.55 (skidding) to 0.9 (carving) across it, with 200 edge contact points
[P]. If the station law above proves hard to tune, `F_l,max = mu_across * F_n` with those values is a
published, working baseline.

### 2.5 Carved turn radius

For a ski rolled to theta and pressed onto a rigid plane, the edge's footprint is an arc of radius [P]
(Howe; Jentschura & Fahrbach 2004, who derive it as d' = d / cos, R = R_sc cos):

```
R_T = R_sc * cos(theta)
```

| theta | R_sc 13 m | R_sc 15 m | R_sc 18 m |
|---|---|---|---|
| 15 deg | 12.6 | 14.5 | 17.4 |
| 30 deg | 11.3 | 13.0 | 15.6 |
| 45 deg | 9.2 | 10.6 | 12.7 |
| 60 deg | 6.5 | 7.5 | 9.0 |
| 70 deg | 4.4 | 5.1 | 6.2 |

Howe's second form adds snow penetration D_p, which tightens the arc further. As printed in Reid et al.
2020: `R_T = C^2 / (8 [ SC / cos(theta) + D_p sin(theta) ])` with C contact length and SC side camber.
The bracket grouping was ambiguous in the extracted text; check Howe (2001) before relying on it [P2].

**Balance sets the angle.** On a slope of angle alpha, heading at angle beta_p from the horizontal, the
lean that balances gravity and centripetal force is `tan(Phi) = v^2 / (g R cos alpha) - tan(alpha) cos(beta_p)`.
Combining with the radius gives the ideal-carving equation [P] (Jentschura & Fahrbach 2004):

```
sqrt(R_sc^2 / R^2 - 1) = v^2 / (g R cos alpha) - tan(alpha) cos(beta_p)
```

On flat ground with no angulation this reduces to sin(Phi) = v^2 / (g R_sc) [D]. A pure carve therefore
has a top speed: v_limit = sqrt(g R_sc cos alpha) (11.7 m/s for R_sc = 14 m on the flat, 10.9 m/s on a
30 degree slope [P]). Above it the skier must angulate (hold an edge angle different from the
balance lean), skid, or run a larger arc. Komissarov adds that pure carving through a whole turn
is only possible below a critical slope of 8-20 degrees [P], and that sustainable load (about 3 g, lean
about 70 degrees) caps it in practice.

**Limits seen in measurement** [P] (Reid et al. 2020, six national-team slalom skiers, hard snow, 14 m
skis):

- Max edge angle 65.7 +/- 1.7 degrees (10 m gates) and about 70-71 degrees (13 m gates); minimum turn
  radius 3.96 and 4.94 m.
- The formula is good at high edge angles (RMSE 2.5-6.4 m above 45 degrees) and useless near transitions
  (RMSE 42-72 m below 45 degrees): the real ski runs nearly straight through the edge change while the
  formula caps the radius at R_sc.
- Earlier work quoted there [P2]: Federolf's FE model agrees with Howe below 40 degrees and departs
  above; Wimmer found correlations of only 0.39-0.57; Kagawa and Yoneyama measured radii about twice the
  deformed-edge radius.

**How the model produces it** [D]. Nothing computes R_T directly. Each carving station's no-slip
direction is perpendicular to its *local* edge tangent in the snow plane. The edge footprint is

```
y_snow(x) = y_edge(x) cos(theta) + delta(x) sin(theta)
local yaw of the edge tangent at station i:   psi_i = d y_snow / dx  at x_i
```

where delta(x) is the station deflection from 2.3. When the ski is fully pressed onto firm snow,
delta = y_sidecut tan(theta), so y_snow = y_sidecut / cos(theta) and the stations' tangents lie on a circle
of radius R_sc cos(theta). When the ski is lightly loaded, or flat, the deflection is smaller, the arc
opens up, and the ski runs straight: the transition behaviour Reid measured. Penetration deepens the
waist and tightens the arc, which is Howe's correction.

### 2.6 Gliding friction along the ski

`F_t = -mu(v, snow) * F_n * sign(v_t)` per station, regularised near zero speed (below).

Measured values:

| Condition | mu | Source |
|---|---|---|
| Freestyle skis, field, 5-15 m/s, all snows (n = 114) | 0.054 +/- 0.018; single runs 0.023-0.139 | [P] Wolfsperger et al. 2021 |
| Dry hard spring snow | 0.026-0.037 | [P] same |
| Warm winter snow | 0.048-0.059 | [P] same |
| Dry new snow | 0.060 | [P] same |
| Very wet spring snow | 0.082 | [P] same |
| Very wet new snow | 0.138 | [P] same |
| Straight running, racer | 0.0085 | [S] Kaps et al. 1996 (full text not opened; low outlier) |
| Earlier field studies | 0.009-0.1 | [P2] via Wolfsperger |
| Lab tribometer, alpine ski, -11 C | about 0.06, flat with speed | [P2] Nachbauer et al. 2016 |
| Lab tribometer, -3 C | 0.03 rising to 0.055 with speed | [P2] same |
| Pulled skis at 0.1 m/s | 0.04-0.08 | [P2] Bowden & Hughes 1939 |
| World Cup, whole-run snow friction force | 0.20 / 0.15 / 0.10 BW in GS / SG / DH (includes skidding and cutting) | [P] Gilgien et al. 2018 |
| Common modelling value | 0.04 (tests 0.04-0.10) | [P] Komissarov, after Lind & Sanders |

Dependencies:

- **Temperature**: minimum near -3 C, rising below about -5 C and toward 0 C [S] (Buhl et al. 2001).
  Colbeck's picture is three mechanisms (dry rubbing, melt-film lubrication, capillary drag from excess
  water) with a minimum at an intermediate film thickness [P] (Colbeck 1992, ISSW paper).
- **Speed**: drops sharply as sliding starts, minimum around 3-8 m/s, then rises on wet and new snow [P]
  (Wolfsperger 2021); "usually increases above 5-10 m/s" [P] (Colbeck 1992).
- **Liquid water**: very wet snow roughly doubles to triples mu, most on fine new snow [P].
- **Load**: no measurable effect above -6 C [S] (Buhl 2001).
- **Static friction**: no measured number was found. Colbeck says only that mu falls quickly from its
  static value once motion starts.

Model [D]:

```
mu(v) = mu_0(snow) + mu_v(snow) * max(0, v - 5) / 15        v in m/s
below 0.3 m/s: blend toward a breakaway value mu_s = 0.10-0.20 (estimate), and use the same stick/anchor
regularisation as the lateral force so a skier standing across a gentle slope does not creep
```

with mu_0 and mu_v from the table in 2.9.

### 2.7 Plowing and compaction drag

Two contributions, both small on firm snow and dominant in soft snow.

**Compaction.** Pressing a track of depth z into snow costs work per metre of travel equal to the
pressure-sinkage integral. With Bekker's law p = k z^n (k = k_c / b + k_phi for a track of width b) [P]
(form, via Shenvi et al. 2022):

```
R_c = b * integral_0^z p dz = b k z^(n+1) / (n + 1)          per ski      [R] (standard Bekker result)
```

Apply it at the foremost loaded station, along -t. On firm snow the same integral over the edge wedge is
R_c = H e^3 / (6 tan theta): about 0.5 N for a race piste at 45 degrees and 900 N [D]. Drop it for ice,
hardpack and soft groomers.

**Displaced-snow momentum.** Snow hit by the base at normal speed v_n = v sin(a) (a = the base's angle of
attack to the track) is compacted from rho_0 to rho_f and thrown down. The jump condition gives an extra
pressure [D]:

```
dp = rho_0 v_n^2 / (1 - rho_0 / rho_f)
```

It acts along the base normal, so it adds lift dp cos(a) and drag dp sin(a) per unit base area.
rho_f is "essentially a constant (critical density) at 500 kg/m^3" [P] (Yong & Fukue via Shapiro et al.
1997); Richmond et al. use 500-650.

For a body or leg ploughing through snow (the ragdoll in powder), use the avalanche-obstacle form
p = C_D rho_0 v^2 / 2 on the frontal area, with C_D = 1-10 in field data, rising at low speed [P]
(Kyburz et al. 2021). Start with C_D = 2.

### 2.8 Soft snow: sinkage and flotation

**What is known.** Very little that is specific to skis:

- Natural snow under 400 kg/m^3 has very low bearing capacity and deforms almost entirely by compaction
  with vertical side walls [P] (CRREL shallow-snow model, via Shapiro 1997). That supports a
  column-compaction picture: the snow under the ski compacts, the snow beside it does not care.
- Sinkage of a vehicle in shallow snow: z = h (1 - rho_0 / rho_f), h = snow depth [P] (same).
- Compressive stress to reach a given density spans about 0.1 kPa below 100 kg/m^3 to about 1 MPa toward
  900 kg/m^3 [P] (Mellor's plot, described in Shapiro 1997; the curve itself was not readable). No
  strain-rate effect from 0.027 to 27 cm/s, so slow-compression curves apply at skiing rates [P]
  (Abele & Gow, same source).
- Wu et al. (2006) model ski and snowboard lift from trapped pore air plus compressed ice crystals: at
  20 m/s on wind-packed snow air supplies about 40% of a ski's lift, but under 20% in permeable fresh
  powder [S]. A 2024 two-phase simulation of a snowboard landing agrees that compaction dominates [P]
  (Vicari et al.).
- Lind & Sanders have a chapter on ski flexure and a plowing force in uncompacted snow [S]; the equations
  were not accessible.
- **Not found**: any measured ski sink depth against speed, or a "planing speed".

**Model** [D]. Per station, with z_i the base's depth below the undisturbed surface:

```
p_i   = k z_i^n  +  rho_0 (v sin a_i)^2 / (1 - rho_0/rho_f)      (static compaction + momentum)
z_i  <= h_snow (1 - rho_0/rho_f)                                  (snow cannot compact past rho_f: a firm base below)
F_i   = p_i w_i ds  along the base normal n                       (so it has a drag component when the tip is up)
```

Constants. Wong's tabulated snows (Theory of Ground Vehicles, Table 2.3) are n = 1.6, k_c = 4.37,
k_phi = 196.7 (US) and n = 1.44, k_c = 10.55, k_phi = 66.1 (Sweden), in kN/m^(n+1) and kN/m^(n+2) [R] (the
table could not be checked online). For a 0.1 m wide ski those give k of about 240 and 172 kN/m^(n+2), a
static sink of 5-6 cm under a skier and 18 cm under a boot [D], which reads as settled snow. For light
powder, an estimate that matches experience (skis sink a hand's length, a boot goes in to the knee):
**k = 30 kN/m^3.6, n = 1.6** [D, estimate].

What that predicts for the 92 kg skier on two 1.75 x 0.105 m skis (static pressure 2.46 kPa), base pitched
8 degrees, rho_0 = 100, rho_f = 500 [D]:

| Speed | Momentum pressure | Sink depth | Compaction drag per ski |
|---|---|---|---|
| 0 m/s | 0 Pa | 0.21 m | 21 N |
| 5 | 61 | 0.21 m | 20 N |
| 10 | 242 | 0.20 m | 18 N |
| 15 | 545 | 0.18 m | 14 N |
| 20 | 968 | 0.15 m | 9 N |
| 25 | 1,513 | 0.12 m | 4 N |
| 30 | 2,179 | 0.05 m | 1 N |

The finding: with real powder densities, velocity-squared lift is small until about 15-20 m/s. A skier
at ordinary powder speeds floats on the snow's compaction strength acting on a tilted base, not by
planing. This agrees with Wu's result that the solid phase carries the load in powder. Speed matters
mostly because it lets the skier hold the tips up and bank the bases against the snow.

The whole ski and the boots and shins are in the snow at these depths. Give the boot and lower shank the
plough drag from 2.7. In powder both skis act as one platform; lateral resistance is base pressure on the
banked base (the platform term with strength = 1), and there is no edge ledge to shear.

### 2.9 Parameter table by snow type

Columns H and S feed 2.2-2.4; k, n feed 2.8; mu_0, mu_v feed 2.6. "Sim default" values are choices made
here inside the sourced ranges. Rows for crud and powder are estimates throughout.

| Snow | Density (kg/m^3) | H (N/mm^3) | S (N/mm^2) | Carve depth limit 2S/H | k, n (soft model) | mu_0 | mu_v | Basis |
|---|---|---|---|---|---|---|---|---|
| Ice (injected race piste) | 550-650+ | 0.21 (measured range reaches 90 on glacier ice) | 0.52 (0.40 measured max on WC slopes) | 5 mm | n/a | 0.03 | 0 | H, S: Federolf snow 1 [P2]; S max [P]; density [R]; mu: dry hard snow 0.026-0.037 [P] |
| Hardpack groomer | 480-600 | 0.15 | 0.25 | 3.3 mm | n/a | 0.04 | 0.01 | H: Federolf snow 2 [P2]; S: chosen in Mössner's 0.04-0.30 range, see 2.4 [D]; density 420-620, mean 556 [P]; mu 0.04 [P] |
| Soft groomer | 400-500 | 0.04 | 0.08 | 4 mm | n/a | 0.05 | 0.01 | H: fresh snow on piste 0.04 [P]; S: 0.04-0.11 [P]; mu: warm winter snow 0.048-0.059 [P] |
| Spring slush | 450-600, liquid water 8-15% | 0.022 | 0.094 (less when soaked) | 8.5 mm | k 400, n 1.2 for the top 5-10 cm [D] | 0.09 | 0.03 | H, S: Federolf snow 3 [P2]; mu: very wet spring snow 0.082, very wet new 0.138 [P]; water classes [P] Fierz 2009 |
| Crud (chopped powder) | 150-350, patchy | n/a | n/a | n/a | k 30-300 varying over 0.5-2 m patches, n 1.6 | 0.06 | 0.01 | [D] estimate; Wong snows as the firm end [R] |
| Powder | 50-120 | n/a | n/a | n/a | k 30, n 1.6, rho_f 500 | 0.06 | 0.02 | k [D] estimate; rho_f [P]; new snow 60-150 [P]; mu: dry new snow 0.060 [P] |

Hand hardness to ram resistance, for mapping field descriptions onto these rows [P] (Fierz et al. 2009):
fist 0-50 N, four fingers 50-175, one finger 175-390, pencil 390-715, knife 715-1,200, ice above 1,200.
Remember that Mössner found ram hardness does not predict H.

Race-piste density targets (downhill 300-500, super-G about 550, slalom about 600 kg/m^3) are [S] from the
SLF handbook, not opened.

### 2.10 Load distribution: fore/aft and between skis

The model needs no special handling: station forces follow from where the boot presses. What it should
reproduce:

- **Fore/aft.** A boot moment M_y shifts the centre of pressure by M_y / F_n. GS racers' centre of mass
  moves about 20 cm fore-aft over a turn (+0.08 to +0.12 m average, -0.08 to -0.11 m minimum) [P]
  (Spörri et al. 2012). On the outside ski the split is about 65/35 forward at 2.4 BW total [P] (Spörri
  2016). Recreational insole data: forefoot share 48-65% at initiation falling to 31-43% late in the
  turn, heel rising to 43-54% [P] (Falda-Buscaiot et al. 2017). So: forward at initiation (engages the
  shovel, tightens the arc), moving back through the turn.
- **Forward pressure** loads the tip stations, deepens their groove, and with the sidecut makes the front
  of the ski pull into the turn. **Backseat** unloads the tips: the shovel stops steering, the edge
  footprint shortens, the arc opens and the tails carry the skier along a straighter line.
- **Along the ski in a carve**, pressure peaks near the boot and the afterbody rides nearly unloaded in
  the forebody's groove [P] (Reid 2020); at higher edge angles it moves from the middle toward shovel and
  tail [S] (Heinrich et al.).
- **Between skis.** Outside leg mean 1.01-1.27 BW (peak 1.59-2.05), inside leg mean 0.45-0.62, on force
  plates [P] (Nakazato et al. 2011): about 70/30 through the steering phase, 50/50 at turn start [P]
  (Falda-Buscaiot). Loading both skis raises total shear resistance [S] (Heinrich 2010), because capacity
  grows with the square root of load per ski. In powder a near 50/50 split is needed or one ski dives.

---

## 3. Body-ski coupling

### 3.1 The chain

Snow forces enter at the ski stations, sum to a force and moment on the ski body, pass through the
binding (rigid until release) into the boot shell, through the ankle hinge and its flex spring into the
shank, and on through knee and hip motors to the pelvis and trunk.

| Link | Joint in the engine | Free axes | Notes |
|---|---|---|---|
| Ski to boot (binding) | Fixed joint with breakable angular springs | none until release | 3.3 |
| Boot to shank (boot cuff) | Hinge about the mediolateral axis, spring-loaded | dorsi/plantar flexion only | The boot locks inversion/eversion and tibial rotation. Gao et al. limit the ankle to this one axis for the same reason [P] |
| Shank to thigh (knee) | Hinge, plus a few degrees of passive axial rotation if the engine allows | flexion | Edging by "knee angulation" is really hip rotation with a flexed knee |
| Thigh to pelvis (hip) | Swing/twist (ball) | all three | Where edging and steering are made |
| Pelvis to torso (lumbar) | Swing/twist | all three | Angulation, counter-rotation, fore-aft |

### 3.2 Boot

| Parameter | Value | Source |
|---|---|---|
| Forward flex stiffness, at 5 deg | 10.2 / 11.3 / 14.7 N m/deg for nominal flex 70 / 100 / 150 | [P] Petrone et al. 2013 |
| Moment at +10 deg forward, 5 C | 121 / 128 / 175 N m | [P] same |
| Moment at -10 deg (rearward), 20 C | -153 / -129 / -167 N m, so about 13-17 N m/deg secant | [P] same; [D] for the secant |
| Other measurements | about 7.7 N m/deg; 7.1-8.8 across four grades | [S] |
| Temperature | +17% from 20 C to 5 C | [P] Petrone |
| Rate dependence (4.6 vs 16.6 deg/s) | negligible | [P] same |
| Shin range used in slalom | about 22-35 deg total; only 25-33% of it is the shell hinge, the rest liner and leg | [P] same |
| Voluntary static range | 49 deg (stiff) to 64 deg (soft) | [P] same |
| Flexion rates in skiing | up to +160 deg/s forward, -180 deg/s rearward | [P] same |
| Neutral forward lean of the cuff | 13-17 deg | [R]; Petrone's test machine reads 24-30 deg by its own convention and says 15-30 is usual |
| Mass, each | 2.0-2.75 kg (EU 42); retailer average 1.7 kg | [P] Petrone; [W] |
| Sole length | about 315 mm for this skier | [R] |
| Stack: ski sole to foot sole | up to 100 mm under 2006 FIS rules; 40-60 mm recreational | [P2] Reid 2020; [R] |
| Rear spoiler hard stop | no measurement found; the commonly assumed "much stiffer rearward" is not supported by Petrone's +/-10 deg data | - |
| Lateral cuff stiffness | not found | - |

**Joint model** [D]. Ankle hinge with rest angle 15 deg forward of vertical; torque
`T = -k (phi - phi_0) - c phi_dot` with k = 12 N m/deg (690 N m/rad) forward and 15 N m/deg rearward;
progressive hard stops at +20 deg and -10 deg from rest (multiply k by 5 beyond them); c = 1-2 N m s/deg.
Because the liner adds compliance in series, the shank can be allowed to move about 3 times the shell
angle for the same moment if a softer feel is wanted (two springs in series, effective about 4 N m/deg).
The body's own ankle motor can be left off: inside a boot the ankle muscles do little against 100+ N m.

A forward-flexed boot gives the skier a moment lever: 128 N m at 10 deg against a 900 N load moves the
centre of pressure 0.14 m toward the tip [D].

### 3.3 Binding and release

**Setting.** ISO 11088 selects by mass, height, sole length, age and skier type; type 2 moves down one
table line, type 3 two [P] (ISO 11088:1998 preview). The skier (80 kg, 1.80 m, 315 mm sole, age 20-49) is
code L on both mass (79-94 kg) and height (179-194 cm).

| Skier type | Code | Indicator Z ("DIN") at 311-330 mm sole | Twist release M_z | Forward release M_y |
|---|---|---|---|---|
| I (cautious) | L | 6.0 | 50 N m | 194 N m |
| II (intermediate) | M | 7.0 | 58 N m | 229 N m |
| III (expert) | N | 8.5 | 67 N m | 271 N m |

- The Z column is [P2] (a published copy of the chart). The torque columns are [R]: the ISO table rows
  could not be opened. Two independent checks support them. ISO 8061's formula
  `M_y = M_z (3.6 + 0.0065 M_z)` [P] gives 196, 231 and 270 N m for M_z = 50, 58, 67 [D]. And ISO 8061's
  mass-based range for 80 kg is M_z = 56-70 N m [P, D].
- So M_y is about 4 M_z, and M_z is about 8 Z at this sole length (not 10 Z: the indicator is a toe force
  setting and the lever is the sole).
- Inspection tolerance is +/-15% [P]; real bindings scatter at least that much.

**What releases and what does not.**

- Toe: releases in twist (M_z about the leg axis). Heel: releases upward in forward lean (M_y).
- No release in backward lean, in roll about the ski's long axis, in lateral load at the heel, or in pure
  compression [R] (the standard two-mode design; Ettlinger et al. was not opened).
- This matches injury data: bindings did not release in 78% of recreational ACL injuries [P2] (Ruedl et
  al. 2016) and 73% among racers [P] (Tarka et al. 2019). World Cup ACL mechanisms are slip-catch (10 of
  20), landing back-weighted (4) and dynamic snowplow (3), all with the knee forced into internal
  rotation and valgus, usually before any fall [P2] (Bere et al. 2011).
- Bone for comparison: tibia quasi-static strength about 75 N m torsion, 225 N m bending [P2] (Hull &
  Allen 1981). The release settings sit just under it.

**Elastic travel.** A binding lets the boot move and re-centres it; it only releases when the travel is
used up, so short spikes do not release. Travel values are manufacturer figures [W]/[R]: toe lateral
20-30 mm (to about 45 mm on race toes), heel vertical 10-16 mm (to about 25 mm). No quantified
time-dependence was found.

**Joint model** [D]. Keep the ski-boot joint fixed in translation. About two axes replace the lock with a
spring and a breaking angle:

| Axis | Spring | Breaks at |
|---|---|---|
| Twist (about the shank axis through the heel) | k = M_z,rel / phi_el, with phi_el = 25 mm / 0.315 m = 4.5 deg, so about 13-15 N m/deg | phi > 4.5 deg, i.e. M_z > 58-67 N m sustained through the travel |
| Forward pitch (heel lifting, about the toe) | k = M_y,rel / phi_el, with phi_el = 13 mm / 0.315 m = 2.4 deg, so about 95-115 N m/deg | forward only: phi > 2.4 deg, i.e. M_y > 229-271 N m |
| Backward pitch, roll, all translations | rigid | never |

Add damping of about 10% of critical so the boot does not ring in the binding. On release: delete the
joint, enable boot-ski collision, and give the ski a brake (sliding friction 0.3-0.5 once free [D]; no
data on ski brakes was found). Useful derived thresholds [D]: a sideways force of only 58 N m / 0.85 m =
68 N at the ski tip twists the toe out; a forward fall releases both heels when the body (80 kg, centre
of mass about 1.0 m above the bindings) is decelerated at more than 2 x 229 / (80 x 1.0) = 5.7 m/s^2
through the travel.

### 3.4 Loads the body must carry

| Quantity | Value | Source |
|---|---|---|
| Total ski force, World Cup, median | 1.46 / 1.42 / 1.21 BW in GS / SG / DH | [P] Gilgien et al. 2018 |
| Peak per turn, World Cup | 3.16 +/- 0.72 BW (GS), 2.79 +/- 0.57 (SG) | [P] same |
| GS, steering phase | 1.9-2.05 BW, peak to 2.3-2.4; outside ski 1.41-1.61 BW | [P] Spörri et al. 2016 |
| Recreational, outside leg | mean 1.0-1.3 BW, peak 1.6-2.05 | [P] Nakazato et al. 2011 |
| Edge change (unweighted) | total 0.5-0.8 BW mean; single-leg minima 0.1-0.4 BW | [P] same |
| Carved slalom, one ski | 2,500-3,000 N peaks; normal force about 90% of the total | [P] Federolf et al. 2004 |
| Outside knee, carved turn | resultant force to 3.5 BW; flexion-extension moment peak 4.6 N m/kg (about 370 N m at 80 kg), resultant moment peak about 8 N m/kg | [P] Klous et al. 2007 (2 skiers) |
| Knee extension moment, skidded vs carved | up to 8.35 vs 4.07 N m/kg | [P2] Klous et al. 2012 |
| Knee flexion in slalom | 5-25 deg minimum to 64-88 deg maximum; up to 170 deg/s flexing, 294 deg/s extending | [P] Petrone 2013 |
| Hip flexion, outside leg | max 55-65 deg | [P] Gao et al. 2024 |
| Insoles under-read force plates | by 21-54% | [P] Nakazato; Falda-Buscaiot |

In-skiing knee moments exceed the isokinetic strength of even elite skiers (section 4.5). The load is
eccentric and partly carried by the boot. Motor torque caps must be set from skiing loads, not from
strength tests.

### 3.5 How technique maps to mechanics

- **Inclination.** Leaning the whole body into the turn balances centripetal force:
  tan(phi) = v^2 / (R g) on the flat; the ski load is m sqrt(g^2 + (v^2/R)^2). GS racers average 42.5-43.4
  degrees of lean and peak at 58.6-58.9 degrees, with centripetal force peaking at 2.2 BW [P] (Spörri et
  al. 2012).
- **Angulation.** Bending at hip and knee so the edge angle exceeds the lean angle. GS edge angles are
  67-69 degrees against a 58-59 degree lean, so about 8-10 degrees of angulation [P, D]. It keeps the
  resultant force inside the platform limit (2.4) and lets the edge angle, and so the radius, be chosen
  apart from the balance lean. Recreational edge angles: about 27 degrees outside ski in short turns, 52
  in long turns [P] (Nimmervoll et al. 2021).
- **Fore-aft pressure.** Hips forward and shin into the boot tongue at initiation, moving back through
  the turn (2.10).
- **Weighting and unweighting.** Extending or retracting the legs changes ski load for a fraction of a
  second: total force falls to 0.5-0.8 BW at edge change, single legs to 0.1-0.4 BW [P]. With little load
  the ski has little shear capacity and little pressure to hold its arc, so it can be pivoted.
- **Steering (rotary).** Turning the femur in the hip socket yaws the ski. Available range is about 35-40
  degrees each way (section 4.4). Skidded turns run the outside ski at an attack angle: beginners mean 25
  degrees (peak 51), intermediates mean 6 (peak 17) [P] (Gao 2024); slalom racers peak at 12-15 degrees
  early in the turn and fall under 4 degrees at the gate [P] (Reid 2020).
- **Counter-rotation / separation.** The torso turns less than the skis (faces down the hill), so leg
  rotation is reacted by trunk inertia and the hip is free to angulate. No measured separation angles
  were found; the poses in `poses.json` are the best available data for it.
- **Pole plant.** A light, brief contact that times the turn and gives a little support and a rotary
  reaction. No measured forces were found. Placeholder: 50-200 N for 0.1-0.2 s [R]. Model the pole as a
  light rigid body on the wrist with a point contact; do not rely on it for balance.

### 3.6 Minimum controlled degrees of freedom

Published skier models and ski robots control a small common set:

- Filippi Oberegger et al. (2010): 7 segments; inputs are one ski's path plus driving constraints on one
  ankle, one knee and both hips; a balance condition sets the lean and hence the edge angle [S].
- Lahajnar, Kos & Nemec (2009), ski robot: 3 DOF. Leg-length difference tilts the robot and edges both
  skis, mean leg length sets stance height, one lateral torso joint keeps the zero-moment point between
  the skis [P].
- Kanazawa ski robot (Yoneyama): 6 DOF per leg, joint sequences played open loop [P2].
- Iverach-Brereton et al. (2017), humanoid: turns by inclining both skis; two PID loops on frontal and
  sagittal inclination [S].
- Gao et al. (2024): 31 DOF driven by measured joint angles with a free pelvis [P].

**Recommended task-space controls** [D]: seven numbers, mapped to joint targets by inverse kinematics
on top of the pose being tracked.

| # | Control | Realised by | Effect |
|---|---|---|---|
| 1 | Lateral lean of the centre of mass (inclination) | leg-length difference: outside leg long, inside leg short | Balance against centripetal force; most of the edge angle |
| 2 | Angulation | hip ab/adduction plus lumbar side-bend | Edge angle beyond the lean; keeps force inside the platform limit |
| 3 | Fore-aft position | ankle flex against the boot, hip flexion | Centre of pressure along the ski |
| 4 | Stance height | mean leg length (hip, knee, ankle together) | Weighting, unweighting, absorption |
| 5 | Leg rotation | hip internal/external rotation, both legs | Ski attack angle: skid vs carve, pivoting |
| 6 | Outside/inside load share | differential leg extension, lateral pelvis shift | Which ski carries the turn |
| 7 | Upper-body yaw relative to the skis | lumbar twist | Counter-rotation; reacts leg steering |

Arms and poles follow the tracked pose. Stance width and ski lead (inside ski ahead) can come from the
pose data. A first controller can run on 1, 3, 4 and 5 alone, as the 3-DOF robot shows.

### 3.7 Falls

- **Trigger**: the controller gives up (centre of mass outside the support it can recover, or joint
  errors above a threshold) or a binding releases.
- **Motor drop**: section 4.6.
- **Skis after release**: free rigid bodies with their station model still running (a loose ski carves
  and slides). Enable ski-body collision. Ski edges are sharp and the ski is a 2.8 kg, 1.75 m lever: use
  box colliders and a restitution near 0.1-0.2.
- **Skis that do not release** keep acting on the legs through the boot. This is the realistic and
  dangerous case (windmilling skis); it needs the joint limits of section 4.4 to hold under large
  torques.
- **Body sliding on snow**: clothing friction 0.19-0.48 depending on fabric, pressure and speed [P]
  (Nachbauer et al. 2016): ski overall 0.41 / 0.31 / 0.28 at 4.9 / 9.7 / 14.6 m/s and low pressure,
  0.25-0.28 at higher pressure. An 80 kg sliding skier measured 0.40 [P2]. Use
  mu = 0.40 - 0.01 (v - 5) clamped to 0.25-0.45. A body slows only where mu > tan(slope): on slopes
  under about 14-22 degrees; on steeper ones it keeps accelerating.
- **Restitution of a body on snow**: no measurement found. Use 0-0.1 on soft snow, 0.1-0.3 on hardpack
  and ice [D], and in powder let the sinkage law of 2.8 absorb the energy.
- **Reference fall kinematics**: multibody crash simulations (1,149 runs) give normal-to-slope head
  impact speeds of roughly 6-22 km/h for forward and sideways skiing falls [S] (Bailly et al. 2018).

---

## 4. Body model

### 4.1 Rigid bodies and the skeleton

The pose skeleton has 17 joints and 16 bones. The simulation uses 13 body segments. The pelvis-to-neck
bone is one bone in the pose data and two bodies here, with a lumbar joint 27% of the way up (de Leva's
lower trunk is 145.7 of 531.9 mm). The joint's rotation is recovered from the pose as the difference
between the pelvis orientation (from the hip line) and the thorax orientation (from the shoulder line).

de Leva (1996) male values, read from the paper's Table 4 [P] (100 males, 73.0 kg, 1.741 m). Mass is
scaled to 80 kg. Lengths are the skeleton's own (`lengths` in poses.json), not de Leva's, so inertias
are I = m (r L)^2 with the skeleton length L [P] (formula).

| Sim body | de Leva segment(s) | Skeleton bone(s) | Length (m) | Mass % | Mass (kg) | Centre of mass | I_sagittal / I_transverse / I_longitudinal about the centre (kg m^2) |
|---|---|---|---|---|---|---|---|
| Pelvis | Lower trunk (LPT) | lower 27% of pelvis-neck, plus pelvis-lhip, pelvis-rhip | 0.142 | 11.17 | 8.94 | 0.055 m above the pelvis joint | 0.069 / 0.055 / 0.063 |
| Torso | Upper trunk + middle trunk (UPT + MPT) | upper 73% of pelvis-neck, plus neck-lshoulder, neck-rshoulder | 0.378 | 32.29 | 25.83 | 0.157 m below the neck joint | 0.606 / 0.448 / 0.281 |
| Head | Head + neck (vertex to C7 variant) | neck-head | 0.251 (de Leva, scaled; the bone is 0.22) | 6.94 | 5.55 | 0.126 m above the neck joint | 0.032 / 0.035 / 0.024 |
| Upper arm x2 | Upper arm | shoulder-elbow | 0.29 | 2.71 | 2.17 | 57.72% from the shoulder (0.167 m) | 0.0148 / 0.0132 / 0.0046 |
| Forearm + hand x2 | Forearm + hand | elbow-wrist (hand extends 0.089 m past the wrist) | 0.26 | 1.62 + 0.61 | 1.78 | 0.177 m from the elbow | 0.0241 / 0.0230 / 0.0019 |
| Thigh x2 | Thigh | hip-knee | 0.44 | 14.16 | 11.33 | 40.95% from the hip (0.180 m) | 0.237 / 0.237 / 0.049 |
| Shank x2 | Shank (knee to ankle joint centre variant) | knee-ankle | 0.43 | 4.33 | 3.46 | 43.95% from the knee (0.189 m) | 0.040 / 0.039 / 0.0067 |
| Foot x2 | Foot | ankle-toe gives direction only; use the rig's boot box, 0.30 m long | 0.267 (de Leva, scaled) | 1.37 | 1.10 | 44.15% from the heel | 0.0052 / 0.0047 / 0.0012 |

Body masses sum to 80.0 kg. The combined rows (torso, forearm+hand) were composed with the parallel-axis
theorem [D]. de Leva names each radius by the *axis* it is taken about: sagittal axis (front-back, so it
resists side-bending), transverse axis (left-right, resists flexion-extension), longitudinal axis (along
the segment, resists twist).

Notes:

- de Leva's limb segments run between joint centres, which is what the skeleton's joints are. The trunk
  and head use surface landmarks (suprasternale, xiphion, omphalion, mid-hip, vertex), so the mapping to
  the neck and pelvis joints is approximate by a centimetre or two.
- The trunk parts have large radii of gyration because they are short and wide; de Leva warns their
  "joints" are hard to locate [P].
- A straight leg with boot, about the hip, is about 4.5 kg m^2 [D]. That number sizes the hip gains.

### 4.2 Collision shapes

Use capsules or rounded boxes matched to the rig's drawn boxes (`rig.mjs` LIMBS widths: upper arm 0.10,
forearm 0.085, thigh 0.15, shank 0.12 m). Disable collision between jointed neighbours. Feet: the rig's
boot box, 0.30 x 0.11 x 0.10 m. Skis: 1.75 x 0.09 x 0.025 m box, collision with terrain **off** while
attached (the station model owns that contact) and **on** against the body after release.

### 4.3 Gear

| Item | Mass | Attach to | Source |
|---|---|---|---|
| Boot | 2.0 kg each (measured 2.0-2.75; retailer average 1.7) | foot body | [P] Petrone; [W] |
| Ski + binding | 2.8 kg each (pairs 4-7 kg) | ski body | [W] |
| Helmet + goggles | 0.5 kg | head | [R] |
| Clothing, gloves | 2.5 kg | spread by segment mass share | [R] |
| Poles | 0.25 kg each | forearm+hand (or own body) | [R] |
| **Total** | about 12.5 kg | | Models in the literature use about 90 kg for skier plus gear [P2] |

Ski inertia as a uniform box: about 0.71 kg m^2 in pitch and yaw, 0.002 in roll [D]. The tiny roll
inertia against large edge torques is a known stiffness problem; fold the boot's inertia into the ski
while attached or clamp the ski's roll inertia to at least 0.01 kg m^2.

### 4.4 Joint limits

Sources, all [P] unless marked: Roaas & Andersson 1982 (passive, men 30-40); AAOS 1965 and Boone & Azen
1979 as quoted by Roaas [P2]; Soucie et al. 2011 / CDC (men 20-44); NASA-STD-3000 via FAA HFDS (5th-95th
percentile men). "Use" is the recommended limit.

| Joint (sim) | Type | Motion | Sources' range (deg) | Use (deg) |
|---|---|---|---|---|
| Hip | swing/twist, twist axis along the femur | flexion | 113-130 (to 148 at the 95th percentile) | 120 |
| | | extension | 9.5-28 | 15 |
| | | abduction | 38.5-48 | 40 |
| | | adduction | 25.6-31 | 30 |
| | | twist: internal / external rotation | 32.5-44 / 33.6-48 | 35 / 40 |
| Knee | hinge | flexion | 134-144 | 140 |
| | | hyperextension | 1-10 | 0 |
| | | axial rotation (flexed) | about 30 / 40 [R] (Kapandji) | 0 as a hinge; 10 / 10 with a soft spring if the engine supports it |
| Ankle (in the boot) | hinge, spring-loaded (3.2) | dorsi / plantar | bare ankle 12-18 / 40-55 | +20 / -10 from the boot's rest lean |
| | | inversion / eversion | bare 28-36 / 18-28 | locked |
| Lumbar (pelvis-torso) | swing/twist, twist axis along the spine | flexion / extension | 80 / 25 [R] (AAOS thoracolumbar) | 60 / 25 |
| | | lateral bend | 25-35 [S]/[R] | 30 |
| | | twist each way | 45 [R] | 40 |
| Neck (torso-head) | swing/twist | flexion / extension | 34.5-71 / 65-103 | 50 / 60 |
| | | lateral bend / twist | 35-63.5 / 73-99.6 | 40 / 75 |
| Shoulder | swing/twist, twist axis along the humerus | flexion / extension | 164-211 / 40-83 | 170 / 60 |
| | | abduction | 180 [R] | 170 |
| | | twist: medial / lateral | 90-127 / 46-97 | 70 / 90 |
| Elbow | hinge | flexion | 140.5-159 | 145 |
| Wrist | none (hand fused to forearm) | | | |

A swing cone cannot express hip or shoulder limits exactly (flexion 120 but extension 15). Aim the cone
axis at the middle of the range: for the hip, a cone axis 52 degrees forward of the anatomical line with
half-angles 68 (sagittal) and 35 (frontal), twist -35 to +40 [D]. Shoulder: cone axis 55 degrees forward
and 30 degrees out, half-angles about 115 and 85. The spine limits here are the weakest-sourced rows.

### 4.5 Strength: motor torque caps

| Action | Measured | Source | Use as cap (N m) |
|---|---|---|---|
| Knee extension, Austrian World Cup men | 334 +/- 43 N m | [S] Neumayr et al. 2003 | 450 (see below) |
| Knee extension, elite male skiers, 60 deg/s | 3.35 +/- 0.50 N m/kg (about 280 at 83 kg) | [S] thesis | |
| Knee extension / flexion, young men | about 204 / 109 | low confidence (derived from normalised model parameters) | flexion 150 |
| Hip extension / flexion, young men | about 201 / 141 | low confidence | 350 / 200 |
| Ankle plantar / dorsiflexion | about 119 / 41 | low confidence | not used (boot spring) |
| Hip abduction/adduction, hip rotation | not found; about 120-150 and 60-90 [R] | | 200 / 100 |
| Trunk extension / flexion / side | not found; about 250-350 / 150-200 [R] | | 350 / 250 / 250, twist 150 |
| Shoulder, elbow | not found; about 80-110 / 70-80 [R] | | 100 / 70 |
| Neck | - | DeepMimic uses 50 | 50 |

The knee cap is set above isokinetic strength because measured in-skiing knee moments are 4.1-4.6 N m/kg
carved and up to 8.35 skidded (about 330-670 N m at 80 kg) [P]/[P2]. Eccentric capacity exceeds
concentric, and the two-skier sample is small. Range to try: 350-600.

### 4.6 PD gains for the active ragdoll

Published tracking controllers [P] (read from the DeepMimic character and controller files and the
SIMBICON paper):

| Joint | DeepMimic kp (N m/rad) | kd (N m s/rad) | Torque limit (N m) |
|---|---|---|---|
| Chest / spine | 1000 | 100 | 200 |
| Neck | 100 | 10 | 50 |
| Hip | 500 | 50 | 200 |
| Knee | 500 | 50 | 150 |
| Ankle | 400 | 40 | 90 |
| Shoulder | 400 | 40 | 100 |
| Elbow | 300 | 30 | 60 |

- DeepMimic's humanoid weighs 45 kg (sum of its body masses [D]). SIMBICON uses kp = 300, kd = 30 on
  most joints of a 70 kg character (1000 at the waist in 3D), kd = 0.1 kp, and notes walking fails below
  a 90 N m torque limit [P].
- Rule for choosing gains: kp = I omega^2, kd = 2 zeta sqrt(kp I), with I the inertia the joint moves.
  For the leg about the hip (I about 4.5 kg m^2), kp = 500 gives 1.7 Hz, and kd = 50 is a damping ratio of
  about 0.5 [D].
- Skiing adds a load DeepMimic never sees: 1.5 BW on a flexed outside leg is about 270 N m at the knee
  (1,350 N x 0.2 m) [D]. With kp = 1000 that is 15 degrees of sag. Either raise leg gains or, better, add
  a feed-forward torque (gravity plus centripetal load through the leg's Jacobian) and let the PD term
  handle the error.

**Suggested ranges for the 92 kg skier** [D]:

| Joint | kp tracking (N m/rad) | Equivalent spring frequency | kd | Torque cap | Ragdoll: kp / kd |
|---|---|---|---|---|---|
| Hip | 1,000-2,500 | 2.5-4 Hz | 0.7-1.0 critical (100-200) | 350 | 0-30 / 3-5 |
| Knee | 1,000-2,500 | 3-5 Hz | 80-150 | 450 | 0-20 / 1-3 |
| Lumbar | 1,500-3,000 | 2-3 Hz | 150-300 | 350 | 20-60 / 5-10 |
| Neck | 100-300 | 3-5 Hz | 10-30 | 50 | 10-30 / 1-2 |
| Shoulder | 300-600 | 4-6 Hz | 30-60 | 100 | 0-10 / 1-2 |
| Elbow | 200-400 | 5-8 Hz | 20-40 | 70 | 0-5 / 0.5-1 |
| Ankle | boot spring only: 690-860 N m/rad | | 60-115 | passive | unchanged (it is the boot) |

Prefer the engine's implicit spring motors (Jolt takes frequency and damping ratio directly and stays
stable at stiffness that an explicit PD torque would not). If PD torques are applied by hand, use the
stable-PD formulation of Tan, Liu & Turk (2011), which evaluates the error at the next step [R].

**Dropping to a ragdoll.**

1. Over 0.1-0.2 s, ramp kp to the ragdoll column and torque caps to 20-50 N m. An instant drop looks
   like a cut string; real muscle tone decays over about 100-200 ms (postural response latency 100-150
   ms, voluntary about 200 ms [R]).
2. Keep a little damping: relaxed human joints have passive damping of roughly 0.5-3 N m s/rad at the
   knee and 1-5 at the hip [R]. Zero damping makes limbs flail unrealistically.
3. Keep neck and lumbar slightly stiff (people brace), and optionally set a "protective" target pose
   (arms forward, chin tucked) at low gain.
4. Joint limits stay on. Make them soft (limit spring about 2,000-5,000 N m/rad) so a ski levering a leg
   does not blow up the solver.
5. To recover, ramp gains back over 0.3-0.5 s once the body's speed and angular rate are low.

---

## 5. Aerodynamics

`F_drag = 0.5 * rho * CdA * |v_rel|^2`, opposite the air-relative velocity, applied at the trunk's centre.

### 5.1 Drag area by posture

| Posture | CdA (m^2) | Source |
|---|---|---|
| Upright / "high" stance, elite men | 0.63-0.66 +/- 0.09 (Cd 1.09-1.17) | [P] Majerič et al. 2022 (wind tunnel, 10 skiers, 40-80 km/h) |
| "Middle" GS stance | 0.51-0.55 +/- 0.08 | [P] same |
| Tuck in a GS suit | 0.23-0.24 +/- 0.03 | [P] same |
| Knee 150 deg, hip 160 deg, arms out | 0.412 | [P] Elfmark & Bardal 2018 |
| Speed disciplines, range | 0.15-0.40 | [P2] Barelle; Elfmark, via Majerič |
| Freestyle in-run, assumed | 0.529 (and lift area 0.224) | [P] Wolfsperger et al. 2021 |
| Low tuck vs high tuck | 60% of the drag area | [P] slipstream model, 2018 |
| Arms: closed vs open in a tuck | 17-21% change | [P] Giljarhus et al. 2022 |
| Straight run, back-computed from 180 N at 22 m/s | about 0.6 | [D] from Supej et al. 2013 [P] |
| Body flat to the flow (skydiver belly-down, with gear) | 0.8-0.9 (area 0.80 m^2, Cd 1.0-1.1) | [P] Physics Today quick study |
| Body end-on to the flow (head-first) | about 0.1-0.25 (area 0.25 m^2) | [P] area; [R] Cd |
| Hoerner: standing 0.84, sitting 0.56, tucked 0.11-0.2 | | [R], not checked |

Posture regressions [P] (Majerič 2022), h_n = shoulder height / stature:
high and middle stances `CdA = 1.795 h_n - 0.760`; tuck `CdA = 0.584 h_n - 0.045`. Supej et al. (2013)
also found drag area linear in shoulder height (r = 0.94-0.99) [P]. Barelle's segment-angle model was
only readable in garbled form; verify before use.

**Model** [D]. Compute h_n from the pose each frame (shoulder height above the feet, along the body's
up axis, over 1.8 m), and use Majerič's high/middle line clamped to 0.22-0.70, plus 0.04 m^2 per arm held
out to the side. This needs no posture labels and follows the pose continuously. For a ragdoll, switch
to per-body drag: each segment gets 0.5 rho C_d A_proj v^2 with C_d = 1.0 and A_proj its box's area
projected on the flow, which gives about 0.8 m^2 broadside and 0.15 m^2 end-on without special cases.

### 5.2 How much it matters

- GS: air drag is 20-60 N at 15-21 m/s and about 15% (5-28%) of the energy lost per turn; ski-snow
  friction is the rest [P] (Supej et al. 2013).
- World Cup averages: air drag 0.07 / 0.09 / 0.13 BW against snow friction 0.20 / 0.15 / 0.10 BW in
  GS / SG / DH [P] (Gilgien et al. 2018).
- So drag sets terminal speed in a straight run, and snow sets speed in turns.

### 5.3 Lift

Small. Wolfsperger assumes a lift area of 0.224 m^2 for an upright freestyle skier; Watanabe & Ohtsuki
measured lift of 4.9-114 N against drag of 11.8-256 N at 10-30 m/s [S]. At 20 m/s a lift area of 0.2 m^2
gives about 42 N, under 5% of weight [D]. Ignore lift on snow. Include it only for long jumps.

### 5.4 Air density

`p = 101325 (1 - 2.25577e-5 h)^5.25588 Pa`, `rho = p / (287.05 T)` [R] (standard atmosphere), giving [D]:

| Altitude | Temperature | rho (kg/m^3) |
|---|---|---|
| 0 m | 15 C | 1.225 |
| 1,500 m | -5 C | 1.10 |
| 2,000 m | -5 C | 1.03 |
| 2,700 m | -5 C | 0.95 |
| 3,000 m | -10 C | 0.93 |

Default: 1.05.

### 5.5 Speed sanity checks

- Recreational skiers average 44.5 km/h (12.4 m/s) [P2] (Shealy et al. 2005); self-recorded maxima on red
  runs average 54 km/h [P].
- World Cup downhill record 161.9 km/h (Clarey, Wengen, 2013) [S]. Speed skiing record 255.5 km/h (Simon
  Billy, Vars, 2023) [P], on a track with a maximum gradient of 98% [S].
- Model check [D]: 92 kg, rho 1.05, mu 0.05 gives terminal speeds of 24 m/s upright on 15 degrees and 52
  m/s (187 km/h) in a tuck on 25 degrees. Consistent with the above.

---

## 6. Engine recommendation

### 6.1 What the job needs

1. An articulated body of about 15 bodies with per-joint swing/twist limits and torque-limited position
   motors whose stiffness can be changed at run time.
2. A fixed timestep with substeps, and custom forces applied to chosen bodies on every substep.
3. Run-to-run determinism (same inputs, same binary, same result) so headless tests can assert numbers.
4. Heightfield terrain.
5. The same code in the browser and in Node, without a build step that fights Webpack 5.

### 6.2 What was checked

Package versions from `npm view` on 2026-12-18, and a headless probe in Node 25 on this machine [T]:
a 16-body chain with motorised joints dropped on a 64 x 64 heightfield, custom force on every body every
step, 4,800 steps at 1/480 s, run twice in one process and again in a second process.

| | Jolt (`jolt-physics`) | Rapier (`@dimforge/rapier3d-compat`) | cannon-es | Custom solver |
|---|---|---|---|---|
| Version, last publish | 1.1.2, 2026-11-21 | 0.21.0, 2026-09-25 | 0.20.0, 2022-08-12 (unmaintained) | - |
| Licence | MIT | Apache-2.0 | MIT | - |
| Size | wasm 1.9 MB + 0.95 MB JS; single-file `wasm-compat` 3.1 MB | `-compat` embeds the wasm in JS (package 15 MB unpacked, several builds) | 0.77 MB, pure JS | small |
| Loads headless in Node | yes [T] (`jolt-physics/wasm-compat`) | yes [T] | yes (pure JS) | yes |
| Ball joint with cone + twist limits | **yes**: `SwingTwistConstraint` (elliptical cone half-angles, twist min/max) [T] | **no**: limits exist only on single-axis joints (`setLimits` on revolute/prismatic) [T] | `ConeTwistConstraint` (one cone angle, one twist angle; weak) | to write |
| Position motors on a ball joint | **yes**: swing and twist motors, target orientation, spring by frequency + damping or stiffness + damping, min/max torque [T] | **broken in the JS package as shipped**: `JointData.spherical` comes back from `createImpulseJoint` typed as a generic joint with no motor methods (the `SphericalImpulseJoint` class has them but is never returned) [T]. Revolute motors work | velocity motor on hinge only | to write |
| Ragdoll helper | **yes**: `Ragdoll`, `DriveToPoseUsingMotors`, `DriveToPoseUsingKinematics` [T] | no | no | to write |
| Reduced-coordinate articulation | no (maximal coordinates) | yes (`createMultibodyJoint`), but the JS multibody joint exposes almost nothing (no motors or limits) [T] | no | choice |
| Custom force per body per substep | `BodyInterface.AddForce/AddTorque/AddImpulse`; `PhysicsStepListener` runs on every collision step; or call `Step(dt, 1)` in a loop [T] | `addForce`, `addTorque`, `addForceAtPoint` (persist until `resetForces`) [T] | `applyForce` | native |
| Heightfield | `HeightFieldShape` [T] | `ColliderDesc.heightfield` [T] | `Heightfield` (slow, known tunnelling) | not needed (snow module samples heights itself) |
| Same result twice, same process and across processes | **yes** [T] | **yes** [T] (both `-compat` and `-deterministic-compat`) | expected (pure JS), not tested | by construction |
| Cross-machine determinism | Same wasm binary should give the same results; guaranteed parity with native builds needs a custom build with `CROSS_PLATFORM_DETERMINISTIC` (docs: about 8% slower). Not tested across machines | `-deterministic` build guarantees it (slower); the normal build is only locally deterministic (its README) | - | - |
| Speed in the probe | 0.14 ms per step [T] | 0.08-0.10 ms per step [T] (revolute chain; not the same scene) | not tested | - |
| State save/restore | `SaveState`/`RestoreState` on constraints and system | `takeSnapshot`/`restoreSnapshot` [T] | manual | native |

The two timings are not a fair race (the Jolt chain used swing/twist joints and slid off the terrain; the
Rapier chain had to use hinges), but both say the same thing: at 480 Hz, eight substeps per frame cost
about 1 ms. Engine speed is not the constraint.

### 6.3 Recommendation: Jolt

**Use `jolt-physics` for bodies, joints, limits, motors and body-terrain collision. Write the ski-snow
model as plain JavaScript that applies forces to the ski bodies every substep.**

Why:

- It is the only one of the three whose shipped JS API has everything the body needs: cone+twist limits
  and torque-limited position motors on ball joints, with implicit springs specified by frequency and
  damping. That is the active ragdoll, built in, including a helper that drives a ragdoll to a pose.
- Run-to-run determinism was confirmed here, and it runs headless in Node from the same package.
- Its motor springs are solved implicitly, so the high leg gains skiing needs (4.6) do not force a tiny
  step.

What Jolt cannot do, and what to do about it:

- **No reduced-coordinate articulation.** Joints are constraints and stretch slightly under 2-3 BW leg
  loads. Use `mNumVelocitySteps` 10-15 and `mNumPositionSteps` 2-4, substep at 480 Hz, and keep mass
  ratios across joints under about 10:1 (the 1.1 kg foot is fused with the 2 kg boot; the forearm with
  the hand).
- **Verbose, manual-memory API** (Emscripten bindings: `new` and `destroy`, `castObject`). Wrap it in one
  small module so the rest of the code never sees Jolt types.
- **No snow.** Its contact model is rigid with Coulomb friction. The skis must not collide with the
  terrain while attached; everything in section 2 is custom forces. Body parts do use Jolt contacts with
  the heightfield (friction from 3.7), which is wrong for powder: add the sinkage force from 2.8 to body
  parts in powder and lower the collision surface to the firm base.
- **Cross-machine bit-exactness is not guaranteed** by the stock npm build. For tests, assert with
  tolerances, not hashes, and keep one hash test that is allowed to differ per platform.
- **Forces from `AddForce` are held for the whole `Step` call**, including all its collision steps. Call
  `Step(1/480, 1)` eight times per frame with the snow model in between, or use a step listener.
- **Bundle size**: 1.9-3.1 MB of wasm for a blog tool page. Load it lazily.

**Rapier** would be the pick for a simpler robot (hinges only): smaller, fast, a clean API, snapshots, and
a build with guaranteed cross-platform determinism. For a human it fails on shoulders, hips and spine: no
cone limits, and ball-joint motors unreachable in 0.21.0. Workaround if it must be used: build each ball
joint from three hinges with two tiny intermediate bodies, which hurts stability (mass ratios) and
doubles the body count.

**cannon-es** is unmaintained since 2022, has a weak iterative solver, no position motors, and a slow
heightfield. Not suitable.

**Custom solver.** Worth it for exactly one part: the ski-snow model, which no engine has. A full custom
articulated-body solver (Featherstone, or XPBD with joint limits) would give reduced coordinates and
perfect control over determinism, but it is weeks of work to match what Jolt ships, and joint limits and
stable motors are where home-made solvers go wrong. Revisit only if constraint stretch under load proves
unfixable.

**Not evaluated, worth knowing**: the official MuJoCo WebAssembly package (`@mujoco/mujoco` 4.2.0,
published 2026-12-16). MuJoCo has reduced coordinates, implicit position actuators, heightfields and soft
contacts, which suits this problem well; its API (an XML model compiled up front, custom forces through
`xfrc_applied`) is a different way of working. It is the fallback if Jolt's maximal-coordinate joints
are the bottleneck.

### 6.4 Time stepping

- Fixed step 1/60 s, 8 substeps (1/480 s). Each substep: read ski states, run the snow module, add
  forces, add aero, step the engine once.
- At 1/480 s the explicit snow forces are stable for a summed contact stiffness up to about 3 x 10^5 N/m
  per ski (2.2). If 4 substeps are wanted for performance, quarter that cap.
- Order stations and bodies in fixed arrays; never iterate a Map or Set whose order depends on
  insertion history; no `Math.random` (seed a PRNG); no wall-clock time. That is all determinism needs on
  the JS side.

---

## 7. Validation tests

All run headless in Node on small terrain patches: **flat** (20 x 20 m), **slab** (30 x 15 m plane at
10, 15 or 25 degrees), **powder pit** (10 x 5 m of 1 m deep powder), **bump** (a 0.5 m high, 4 m long
cosine bump on the 15 degree slab). Skier mass 92 kg with gear unless stated; rho_air 1.05; ski R_sc 15 m,
contact length 1.5 m; snow "hardpack" from 2.9 unless stated. Tests marked **(snow)** need only the
ski-snow module with a prescribed ski (section 8); **(body)** need only the body on a stub; **(full)**
need both.

### 7.1 Standing still

| # | Scenario | Expected | Tolerance | Basis |
|---|---|---|---|---|
| 1a | (full) Stand on flat hardpack, neutral pose, 10 s | Sum of station normal forces = 902 N; each ski 451 N; centre of pressure under the boot | Force +/-2% after 1 s; drift of the pelvis under 1 cm; no visible jitter (station force RMS ripple under 5%) | statics |
| 1b | (snow) Same, penetration | Numerical sink 1-2 mm (stiffness cap); reported physical penetration under 0.1 mm | order of magnitude | 2.2 [D] |
| 1c | (full) Stand across a 15 degree slope, skis edged 15 degrees to the snow (bases horizontal), 10 s | Holds. Slope-parallel force 233 N total = 902 sin 15; normal 871 N | Creep under 2 cm in 10 s | statics; platform limit tan(15+11) = 0.49 > tan 15 = 0.27 |
| 1d | (snow) Same slope, skis flat to the snow (edge angle 0) | Slides sideways: tan 15 = 0.27 exceeds mu_t = 0.2. Acceleration g (sin 15 - 0.2 cos 15) = 0.64 m/s^2 | +/-20% | 2.4; Komissarov side-slip [P] |
| 1e | (snow) Flat skis across a 10 degree slope | Holds (tan 10 = 0.18 < 0.2) | no motion | same; tests the stick regularisation |

### 7.2 Straight gliding

Analytic: a = g (sin alpha - mu cos alpha) - rho CdA v^2 / (2 m); v_terminal = sqrt(2 m g (sin alpha - mu cos alpha) / (rho CdA)).

| # | Scenario | Expected | Tolerance |
|---|---|---|---|
| 2a | (snow) Rigid sled on skis, 15 degrees, mu 0.05, no air: initial acceleration | 2.07 m/s^2 | +/-3% |
| 2b | (full) Middle stance (CdA 0.50), 15 degrees, mu 0.05: speed after 30 m from rest | 10.7 m/s at 5.5 s (11.1 without air) | +/-5% |
| 2c | Same at 10 and 25 degrees | 8.2 m/s at 7.1 s; 14.3 m/s at 4.1 s | +/-5% |
| 2d | (snow+aero) Terminal speed on an endless 15 degree plane, mu 0.05 | tuck (0.24) 38.8 m/s; middle (0.50) 26.9; upright (0.65) 23.6 | +/-5% |
| 2e | Terminal speed, 10 and 25 degrees, middle stance | 20.7 and 36.0 m/s | +/-5% |
| 2f | Sensitivity: mu 0.03 vs 0.08 at 15 degrees, middle stance | 28.1 vs 25.0 m/s | ordering and +/-5% |
| 2g | (snow) Glide out on flat from 10 m/s, no air, mu 0.05 | Stops in 102 m, 20.4 s | +/-5% |

For 2d-2f use a periodic or very long plane rather than the 30 m slab.

### 7.3 Sideslip and traverse

| # | Scenario | Expected | Tolerance | Basis |
|---|---|---|---|---|
| 3a | (snow) Sideslip straight down a 25 degree slope, skis across the fall line, edge angle 10 degrees to the snow | Accelerates: braking ratio tan(10 + 11) = 0.38 < tan 25 = 0.47. a = g (sin 25 - 0.38 cos 25) = 0.73 m/s^2 | +/-25% | Komissarov: mu_eff = tan(edge angle) [P], plus base friction |
| 3b | Same with edge angle 20 degrees | Holds or stops: tan 31 = 0.60 > 0.47 | stops within 1 m from 1 m/s | same |
| 3c | (snow) Traverse at 5 m/s across a 15 degree slope, edge angle 20 degrees, 30 m | Height lost to side-slip under 0.2 m; track is the ski's carve arc (R = 15 cos 20 = 14.1 m curving uphill) unless steered | lateral slip speed under 0.05 m/s | 2.4, 2.5 |
| 3d | Same traverse, flat skis (0 degrees to the snow) | Slides down while travelling across: lateral acceleration about 0.64 m/s^2, 1.3 m of drop after 2 s | +/-25% | as 1d |

### 7.4 Carved turn radius against edge angle

**(snow)** Ski pair held at a fixed edge angle by a prescribed roll, loaded with 900 N per ski, 12 m/s, flat
hardpack, attack angle free. Measure the radius of the track over a quarter turn.

| Edge angle | Expected R = 15 cos(theta) | Tolerance |
|---|---|---|
| 15 deg | 14.5 m | +/-10% |
| 30 deg | 13.0 m | +/-10% |
| 45 deg | 10.6 m | +/-10% |
| 60 deg | 7.5 m | +/-15% (may fall short: penetration tightens it) |

Also:

- **4e** At 5 degrees edge angle with only 100 N load the radius must be much larger than R_sc (over 30 m):
  the ski is not pressed into its arc. Checks the transition behaviour Reid measured.
- **4f** Repeat 4c on ice and on soft groomer. Radius within 10% of each other while carving holds; on
  soft groomer at 60 degrees and 1,800 N the ski must break into a skid (its limit 2 S^2 L / (H tan theta)
  is about 280 N with the table's values, against 2,230 N on ice). Recompute the limits if the parameters
  are retuned; the test is that soft snow skids long before ice does.
- **4g** Measured attack angle while carving under 5 degrees; over the rear half of the ski under 3
  degrees [P] (Reid 2020).

### 7.5 Force in a turn against lean and speed

**(full)** or **(snow)** with a point mass on a rigid strut. Steady carved circle on the flat.

Analytic: tan(phi) = v^2 / (g R); total ski load = m g sqrt(1 + (v^2 / (g R))^2).

| v, R | Lean phi | Load | Tolerance |
|---|---|---|---|
| 10 m/s, 13 m | 38.1 deg | 1.27 BW (1,146 N) | +/-5% on load, +/-2 deg |
| 15 m/s, 13 m | 60.5 deg | 2.03 BW | same |
| 18 m/s, 18 m | 61.4 deg | 2.09 BW | same |
| 15 m/s, 7.5 m | 71.9 deg | 3.22 BW | expect the carve to fail on hardpack; passes only on ice |

Self-consistency (ideal carving on the flat, no angulation): sin(phi) = v^2 / (g R_sc). For R_sc = 15 m:
8 m/s gives phi 25.8 degrees and R 13.5 m; 10 m/s gives 42.8 degrees and 11.0 m; 11.5 m/s gives 64.0
degrees and 6.6 m; above 12.1 m/s no un-angulated carve exists [P] (Jentschura & Fahrbach) [D]. A skier
model released into a turn without angulation should find these pairs to +/-10%.

Sanity ranges from measurement: outside ski 60-75% of the load in the steering phase; total 1.0-1.3 BW
recreational mean, 1.9-2.4 BW in GS [P].

### 7.6 Skidded turn deceleration

**(snow)** Skis held at attack angle gamma and edge angle theta on flat hardpack, 900 N per ski, initial
10 m/s, direction of travel held straight (a "brushed" straight run). Expected deceleration
a = g (sin(gamma) tan(theta + beta) x strength + mu cos(gamma)); the simpler published form is
g sin(gamma) tan(theta) [P] (Komissarov).

| gamma, theta | mu_eff (published form + 0.05 glide) | Deceleration | Tolerance |
|---|---|---|---|
| 10 deg, 30 deg | 0.15 | 1.5 m/s^2 | +/-30% |
| 15 deg, 30 deg | 0.20 | 1.9 m/s^2 | +/-30% |
| 30 deg, 45 deg | 0.54 | 5.3 m/s^2 | +/-30%, and capped lower if the ledge shears (strength < 1) |
| 90 deg, 30 deg (hockey stop) | 0.58 | 5.7 m/s^2 | +/-30% |

Cross-checks: measured effective friction in wedge turns is 0.05-0.2 [P2] (Sahashi & Ichino); whole-run
snow friction in World Cup GS is 0.20 BW [P]. A skidded recreational turn should land in 0.1-0.3. The wide
tolerance reflects that the base-friction angle and strength factor are the model's least certain parts.

### 7.7 Powder

**(snow)** Powder pit, k = 30 kN/m^3.6, n = 1.6, rho_0 100, rho_f 500, skis 1.75 x 0.105 m.

| # | Scenario | Expected | Tolerance |
|---|---|---|---|
| 7a | 92 kg standing on both skis, level | Sink 0.21 m | +/-10% (it is the model's own law; the test checks the implementation) |
| 7b | Same on one ski | (2 x 2,456 / 30,000)^(1/1.6) = 0.32 m | +/-10% |
| 7c | Standing in boots only (contact 2 x 0.03 m^2) | 0.65 m; capped at 0.80 m by h (1 - rho_0/rho_f) | +/-15% |
| 7d | Gliding with the bases pitched 8 degrees: sink against speed | 0.21 / 0.20 / 0.18 / 0.15 / 0.12 m at 0 / 10 / 15 / 20 / 25 m/s | +/-15%, and monotonic |
| 7e | Load: 60 kg vs 120 kg total, standing | 0.16 m vs 0.25 m (depth scales as load^0.625) | +/-10% |
| 7f | Compaction drag at 10 m/s | About 18 N per ski, plus glide friction 0.06 x load | +/-25% |
| 7g | Ski entering the pit from hardpack at 10 m/s with the weight forward | Tips dive: pitch-forward moment on the skier, strong deceleration. Qualitative: tip station depth exceeds tail depth and the skier's centre of mass pitches forward | sign only |

Honest status: 7a-7f verify the code against the model, not the model against nature. No measured ski
sink depths were found. The only outside anchors are everyday ones (skis sink a hand's length to shin
depth in light powder; walking in boots goes to the knee or thigh).

### 7.8 Backseat and forward

**(full)** on flat hardpack, standing and then gliding at 10 m/s.

| # | Scenario | Expected | Tolerance |
|---|---|---|---|
| 8a | Neutral stance | Centre of pressure within 2 cm of the centre of mass's projection on the ski; front/rear station load split 45-55% | as stated |
| 8b | Centre of mass moved 10 cm back (hips back, shins off the tongue) | Centre of pressure moves 10 cm back; rear half carries about 65-75%; the two foremost stations unload to under 5% of the total; boot moment about 45 N m rearward per boot, cuff about 3 degrees back | +/-2 cm; +/-10 points |
| 8c | Centre of mass 10 cm forward | Mirror image; boot forward moment 45 N m per boot, about 4 degrees of forward flex at 12 N m/deg | same |
| 8d | Carve at 30 degrees, 12 m/s, neutral vs 10 cm back | Backseat turn radius at least 15% larger and effective edge footprint shorter (front stations out of the snow) | direction and at least 15% |
| 8e | Carve with 10 cm forward | Radius equal or tighter; front stations' penetration deeper than rear | direction |

Reference: racers' fore-aft travel is about 20 cm per turn, with a 65/35 fore/aft split on the outside
ski [P].

### 7.9 Forward fall and binding release

**(full)** unless noted. Type II setting: M_z 58 N m, M_y 229 N m per binding.

| # | Scenario | Expected | Tolerance |
|---|---|---|---|
| 9a | (body) Static bench test: pure twist torque on a clamped ski, ramped slowly | Releases at 58 N m, after 4.5 degrees of travel | +/-5% |
| 9b | (body) Forward-lean bench test | Releases at 229 N m; a backward-lean torque of 400 N m does not release | +/-5% |
| 9c | (body) 100 N m twist applied for 20 ms then removed | No release (travel not used up) | pass/fail |
| 9d | Sideways force at the ski tip (0.85 m ahead of the leg axis), ramped | Toe releases at about 68 N | +/-15% |
| 9e | Gliding at 8 m/s, both skis stopped by a constant 0.3 g deceleration at the skis, legs stiff | No release (needs 458 N m total, gets about 80 x 2.9 x 1.0 = 235 N m) | pass/fail |
| 9f | Same with 1.0 g at the skis (tips buried) | Both heels release within about 0.15 s; body pitches forward and lands chest-first 1-3 m downhill | release yes; landing distance loose |
| 9g | One ski tip caught and yawed outward at 8 m/s | That toe releases in twist; the other ski stays on | pass/fail |
| 9h | Backward fall (sit back until the tails wash out) | No release | pass/fail; matches the injury literature [P] |

### 7.10 Ragdoll tumble

**(body)** on the slab with Jolt contacts, motors dropped per 4.6. Clothing friction 0.40 unless stated.

| # | Scenario | Expected | Tolerance |
|---|---|---|---|
| 10a | Lying body released at 5 m/s sliding down 15 degrees, mu 0.40 | Decelerates at g (0.40 cos 15 - sin 15) = 1.25 m/s^2; stops in 10 m, 4 s | +/-30% (limbs dig and tumble) |
| 10b | Same on 25 degrees, mu 0.40 | Does not stop: accelerates at about 0.6 m/s^2 | sign; +/-50% |
| 10c | Same on 25 degrees, mu 0.25 | Accelerates at 1.9 m/s^2 | +/-30% |
| 10d | Forward fall at 12 m/s on 25 degrees, skis released | Tumbles; over 30 m: no joint exceeds its limit by more than 5 degrees; no body penetrates the terrain by more than 5 cm; no NaN; peak body-part speed under 25 m/s | pass/fail |
| 10e | Energy audit of 10d | Total mechanical energy (kinetic + potential) never increases between substeps by more than 0.5% | pass/fail |
| 10f | Determinism | Two runs of 10d give identical positions for every body at every step | exact, same machine |
| 10g | Skis not released (bindings locked) in 10d | Still stable, limits hold, torque at the knee stays finite (reports peak) | pass/fail |
| 10h | Head impact speed normal to the slope in forward and sideways falls from 10-15 m/s | Roughly 2-6 m/s (6-22 km/h) | within the band [S] (Bailly et al. 2018) |
| 10i | Body dropped 1 m flat onto the powder pit | Sinks 0.3-0.6 m, no bounce (rebound speed under 5% of impact) | band |

### 7.11 Bump

**(full)** 15 degree slab with the cosine bump, crossed at 10 m/s.

- **11a** Stiff legs: normal force peaks on the up-face, goes to zero past the crest, the skier leaves the
  snow if v^2 / R_crest exceeds g cos(alpha). The bump profile 0.25 (1 - cos(2 pi x / 4)) has crest
  curvature 0.25 (2 pi / 4)^2 = 0.617 per metre, so R_crest = 1.62 m [D] and the skier is airborne above
  sqrt(1.62 x 9.48) = 3.9 m/s. Expect a flight of about 0.3-0.5
  s at 10 m/s. Tolerance: airborne yes; flight time +/-30% of a point-mass ballistic estimate computed
  in the test.
- **11b** Absorbing legs (stance-height control flexes on the up-face): peak normal force at least 30%
  lower than 11a and flight time shorter. Direction only.

---

## 8. Interface between the two components

The seam is the ski. The snow module knows nothing about bodies, joints or the engine; the body side
knows nothing about snow types.

### 8.1 Snow module: set-up

```
createSnow({ terrain, snowTypeAt, skis })

terrain.heightAt(x, z) -> y                       firm base surface
terrain.normalAt(x, z) -> [nx, ny, nz]
snowTypeAt(x, z) -> { H, S, mu0, muV, muT, k, n, rho0, rhoF, depth, temperature }
                                                  section 2.9 constants; depth = soft snow above the base (0 on piste)
skis[i] = { length, contactLength, sidecutRadius, waistWidth, camber, EI, torsionFactor,
            mountOffset, stations }               section 2.1
```

### 8.2 Per substep: in

One record per ski, in world coordinates:

| Field | Meaning |
|---|---|
| `position` | Ski reference point (boot centre on the base) |
| `orientation` | Quaternion; gives t (forward), b (right), n (base normal) |
| `linearVelocity`, `angularVelocity` | Of the ski body |
| `attached` | Whether a boot is on it (changes nothing in the snow maths; kept for logging) |
| `dt` | Substep length |

Optional, for a better normal-load estimate on the first substep after contact: `bootForce`,
`bootMoment` (what the binding transmitted last substep). The model works without them.

Deliberately *not* inputs: edge angle, attack angle, local load. The module derives all three from the
pose, the velocity and the terrain. That keeps the body side from having to know what an edge angle is.

For non-ski bodies in soft snow (ragdoll in powder, boots, shins), a second, simpler call:
`bodyInSnow({ position, velocity, frontalArea, footprintArea })` returning one force.

### 8.3 Per substep: out

| Field | Meaning |
|---|---|
| `force`, `torque` | Net wrench on the ski body about `position`. This is all the engine needs |
| `stations[i].point` | World contact point |
| `stations[i].force` | World force at that point (sum of normal, lateral, longitudinal, drag) |
| `stations[i].normalForce`, `.lateralForce`, `.longitudinalForce` | Components, for tests and drawing |
| `stations[i].penetration` | Physical depth e or z (m) |
| `stations[i].deflection` | Ski flex at the station (m), for drawing the bent ski |
| `stations[i].state` | `air`, `carve` or `skid` |
| `edgeAngle`, `attackAngle` | Per ski, radians |
| `centreOfPressure` | Along the ski, metres from the boot centre |
| `sinkDepth` | Mean base depth below the snow surface |
| `turnRadius` | Instantaneous radius of the edge footprint (Infinity when flat) |

Internal state the module keeps per ski: groove memory (2.2), lateral anchors for stick/slip (2.4),
station deflections. It must expose `saveState()` / `restoreState()` so tests and rewinds stay
deterministic.

### 8.4 Body side: what it owns

- The engine world, the 13 bodies and 2 skis, joints, limits, motors, bindings and their release logic.
- Aerodynamics (it knows the pose).
- The loop: for each substep, collect ski records, call the snow module, apply `force` and `torque` to
  each ski body, apply aero, step the engine.
- The controller: reads `edgeAngle`, `attackAngle`, `centreOfPressure`, `stations[].state` as its
  "feel" of the snow, and sets joint targets (3.6).

### 8.5 Testing each half alone

- **Snow module alone**: drive it with a *prescribed ski* (pose and velocity as functions of time) or
  with a *sled*: one rigid body, mass 46 kg per ski, integrated by a ten-line symplectic Euler in the
  test, no engine. Tests 1b, 1d, 1e, 2a, 2g, 3a-3d, 4, 6 and 7 run this way.
- **Body alone**: replace the snow module with a stub that returns either a rigid plane contact
  (spring-damper normal force and isotropic friction 0.05) or scripted forces. Tests 9a-9c and 10 run
  this way, as do pose-tracking tests (hold each of the 52 poses for 2 s with the pelvis pinned;
  joint error under 3 degrees).
- **Together**: 1a, 1c, 2b, 5, 8, 9d-9h, 11.

---

## 9. References

Tags after each entry say how it was used: (read) = text read, (abstract) = abstract or excerpt only,
(not opened) = cited from memory or second-hand.

**Ski-snow contact, turn mechanics**

1. Mössner M, et al. (2013). Measurement of mechanical properties of snow for simulation of skiing. *J Glaciol* 59(218). https://www.cambridge.org/core/journals/journal-of-glaciology/article/measurement-of-mechanical-properties-of-snow-for-simulation-of-skiing/00DD7880EF30BFB651D61146B3EFC3FA (read)
2. Federolf P, Lüthi A, Fauve M, Rhyner H, Ammann W, Dual J (2004). Determination of turning parameters in carved skiing and application to a numerical ski-binding model. *ISBS 2004*, Ottawa, 301-304. https://ojs.ub.uni-konstanz.de/cpa/article/view/1305/1226 (read)
3. Federolf P, et al. (2006). Deformation of snow during a carved ski turn. *Cold Reg Sci Technol* 46:69-77. (abstract; coefficients via ref 1)
4. Federolf P, Roos M, Lüthi A, Dual J (2010). Finite element simulation of the ski-snow interaction of an alpine ski in a carved turn. *Sports Eng* 12(3):123-133. https://doi.org/10.1007/s12283-010-0038-z (abstract)
5. Federolf P (2005). Finite element simulation of a carving snow ski. ETH Zurich, Diss. ETH No. 16065. (not opened)
6. Mössner M, Heinrich D, Schindelwig K, Kaps P, Schretter H, Nachbauer W (2014). Modeling the ski-snow contact in skiing turns using a hypoplastic vs an elastic force-penetration relation. *Scand J Med Sci Sports* 24(3):577-585. https://doi.org/10.1111/sms.12035 (abstract)
7. Heinrich D, Mössner M, Kaps P, Nachbauer W (2010). Calculation of the contact pressure between ski and snow during a carved turn in alpine skiing. *Scand J Med Sci Sports* 20(3):485-492. https://doi.org/10.1111/j.1600-0838.2009.00956.x (abstract)
8. Komissarov SS (2019). Modelling of carving turns in alpine skiing. arXiv:1812.02539; later in *Sports Biomech*. https://arxiv.org/abs/1812.02539 (read)
9. Komissarov SS (2021). Dynamics of side-slipping, hockey stops and traversing (theory of skiing). *Sports Eng*. https://link.springer.com/doi/10.1007/s12283-021-00357-y (read)
10. Komissarov SS (2022). Mechanics of wedge turns in alpine skiing. *Sports Eng* 25:4. https://eprints.whiterose.ac.uk/188480/ (read)
11. Jentschura UD, Fahrbach F (2004). Physics of skiing: the ideal-carving equation and its applications. *Can J Phys* 82:249-261. https://arxiv.org/abs/physics/0310086 (read)
12. Reid RC, Haugen P, Gilgien M, et al. (2020). Alpine ski motion characteristics in slalom. *Front Sports Act Living* 2:25. https://www.frontiersin.org/articles/10.3389/fspor.2020.00025/full (read)
13. Lieu DK, Mote CD (1984). Experiments in the machining of ice at negative rake angles. *J Glaciol* 30(104):77-81. https://doi.org/10.1017/S0022143000008510 (abstract). Lieu & Mote (1985), Mechanics of the turning snow ski, ASTM STP 860 (via ref 12)
14. Sahashi T, Ichino S (1998). Coefficient of kinetic friction of snow skis during turning descents. *Jpn J Appl Phys* 37:720. (via ref 10)
15. Howe J (2001). *The New Skiing Mechanics*. McIntire. (not opened; equations via ref 12)
16. Lind D, Sanders SP (2004). *The Physics of Skiing: Skiing at the Triple Point*, 2nd ed. Springer. https://link.springer.com/book/10.1007/978-1-4757-4345-6 (not opened)
17. Truong J, Lussier Desbiens A (2018). A method for measuring the bending and torsional stiffness distributions of alpine skis; stiffness of 179 skis. *Proceedings* 2(6):315. https://www.mdpi.com/2504-3900/2/6/315 (read). Truong J, Brousseau C, Lussier Desbiens A (2016). *Procedia Eng* 147:394-400. https://doi.org/10.1016/j.proeng.2016.06.326 (abstract)
18. Historical ski geometry dataset (1,016 skis). *Proceedings* 49(1):135. https://www.mdpi.com/2504-3900/49/1/135 (read)
19. Gao et al. (2024). Musculoskeletal skier simulation with a beam ski and anisotropic ski-snow friction. arXiv:2411.08056. https://arxiv.org/abs/2411.08056 (read)
20. LeMaster R (2010). *Ultimate Skiing*. Human Kinetics. (coaching literature; weak; via ref 8)
21. Hirano Y, Tada N (1996). Numerical simulation of a turning alpine ski during recreational skiing. *Med Sci Sports Exerc* 28(9):1209-1213. (not opened)
22. Brown CA, Outwater JO (1989). On the skiability of snow. ASTM STP 1022. (not opened)

**Snow friction, snow mechanics, powder**

23. Wolfsperger F, Meyer F, Gilgien M (2021). The snow-friction of freestyle skis and snowboards predicted from snow physical quantities. *Front Mech Eng* 7:728722. https://www.frontiersin.org/journals/mechanical-engineering/articles/10.3389/fmech.2021.728722/full (read)
24. Colbeck SC (1992). The friction of snow skis. *ISSW 1992 Proceedings*, 18-27. https://arc.lib.montana.edu/snow-science/objects/issw-1992-018-027.pdf (read). Colbeck SC (1992). A review of the processes that control snow friction. CRREL Monograph 92-2. https://apps.dtic.mil/sti/pdfs/ADA252362.pdf (not opened)
25. Buhl D, Fauve M, Rhyner H (2001). The kinetic friction of polyethylen on snow: the influence of the snow temperature and the load. *Cold Reg Sci Technol* 33:133-140. https://doi.org/10.1016/S0165-232X(01)00034-9 (abstract)
26. Kaps P, Nachbauer W, Mössner M (1996). Determination of kinetic friction and drag area in alpine skiing. *Skiing Trauma and Safety: 10th Vol.*, ASTM STP 1266, 165-177. (excerpt only)
27. Nachbauer W, Kaps P, Hasler M, Mössner M (2016). Friction between ski and snow. In Braghin et al. (eds), *The Engineering Approach to Winter Sports*, Springer. (via ref 23)
28. Nachbauer W, et al. (2016). Kinetic friction of sport fabrics on snow. *Lubricants* 4(1):7. https://www.mdpi.com/2075-4442/4/1/7 (read)
29. Shapiro LH, Johnson JB, Sturm M, Blaisdell GL (1997). Snow mechanics: review of the state of knowledge and applications. CRREL Report 97-3. https://www.inscc.utah.edu/~campbell/snowdynamics/reading/Shapiro.pdf (read)
30. Mellor M (1975). A review of basic snow mechanics. *IAHS Publ* 114:251-291. https://iahs.info/uploads/dms/iahs_114_0251.pdf (not opened)
31. Shenvi MN, Sandu C, Untaroiu C (2022). Review of compressed snow mechanics: testing methods. *J Terramechanics* 100:25-37. https://vtechworks.lib.vt.edu/bitstream/10919/113811/1/Manuscript_Review%20of%20Compressed%20Snow%20Mechanics_final-1.pdf (read)
32. Wong JY. *Theory of Ground Vehicles*, Wiley. Table 2.3. (not opened; values recalled)
33. Fierz C et al. (2009). The International Classification for Seasonal Snow on the Ground. UNESCO-IHP. https://cryosphericsciences.org/wp-content/uploads/2019/02/snowclass_2009-11-23-tagged-highres.pdf (read)
34. Wu Q, Igci Y, Andreopoulos Y, Weinbaum S (2006). Lift mechanics of downhill skiing and snowboarding. *Med Sci Sports Exerc* 38(6):1132-1146. (abstract)
35. Vicari H et al. (2024). Two-phase simulation of a snowboard impacting snow. *ISSW 2024*. https://arc.lib.montana.edu/snow-science/objects/ISSW2024_P2.2.pdf (read)
36. Kyburz ML, Sovilla B, Gaume J, Ancey C (2021). Avalanche pressure on obstacles. https://lhe.epfl.ch/articles/2021SE.pdf (read)
37. Wolfsperger F, Rhyner H, Schneebeli M (2019). *Slope Preparation and Grooming*. WSL/SLF. https://www.slf.ch/en/publications/slope-preparation-and-grooming/ (index only)

**Boots, bindings, loads, technique, falls**

38. ISO 11088:1998 (current edition 2018). Assembly, adjustment and inspection of an alpine ski/binding/boot system. Preview: https://cdn.standards.iteh.ai/samples/24479/c549e4b1bad04e9f947ce3c664514b0e/ISO-11088-1998.pdf (preview read; release table not opened)
39. ISO 8061:1984 (current 2015). Alpine ski-bindings: selection of release torque values. https://cdn.standards.iteh.ai/samples/15080/1b26e93fa9844aa2b7d67bc4098aa94f/ISO-8061-1984.pdf (read). ISO 9462, Alpine ski-bindings: requirements and test methods (not opened)
40. DIN setting chart (secondary copy of the ISO 11088 table). https://dinchart.com/din-chart/ (weak)
41. Petrone N, Marcolin G, Panizzolo FA (2013). The effect of boot stiffness on field and laboratory flexural behavior of alpine ski boots. *Sports Eng* 16:265-280. https://doi.org/10.1007/s12283-013-0133-z (read)
42. Natri A, Beynnon BD, Ettlinger CF, Johnson RJ, Shealy JE (1999). Alpine ski bindings and injuries. *Sports Med* 28:35-48. (abstract)
43. Tarka MC et al. (2019). Review of alpine ski racing injuries. *Sports Health* 11:265. https://pmc.ncbi.nlm.nih.gov/articles/PMC6537318 (read). Bere T et al. (2011). Mechanisms of anterior cruciate ligament injury in World Cup alpine skiing. *Am J Sports Med* 39:1421. https://pubmed.ncbi.nlm.nih.gov/21515807/ (via Tarka)
44. Ski bindings and lower limb fractures (review page quoting Hull & Allen 1981, Ruedl et al. 2016). https://wiki.ubc.ca/Documentation:FIB_book/Lower_Extremity/Ski_Bindings_and_Lower_Limb_Fractures (secondary)
45. Nakazato K, Scheiber P, Müller E (2011). A comparison of ground reaction forces determined by portable force-plate and pressure-insole systems in alpine skiing. *J Sports Sci Med* 10:754-762. https://pmc.ncbi.nlm.nih.gov/articles/PMC3761512 (read)
46. Spörri J, et al. (2012). Giant slalom turn mechanics from video-based 3D kinematics (lean angle, centripetal force, fore-aft position). https://pmc.ncbi.nlm.nih.gov/articles/PMC3505866 (read)
47. Spörri J, Kröll J, Gilgien M, Müller E (2016). Two companion papers on giant slalom ski geometry (sidecut radius, length, width) and turn mechanics. *Br J Sports Med* 50. https://pmc.ncbi.nlm.nih.gov/articles/PMC4717421/ and https://pmc.ncbi.nlm.nih.gov/articles/PMC4717411 (read)
48. Gilgien M, Kröll J, Spörri J, Crivelli P, Müller E (2018). Application of dGNSS in alpine ski racing: basis for evaluating physical demands and safety. *Front Physiol* 9:145. https://www.frontiersin.org/articles/10.3389/fphys.2018.00145/full (read)
49. Klous M, Müller E, Schwameder H (2007). Knee joint loading in alpine skiing: a comparison between carved and skidded turns. *ISBS 2007*. https://ojs.ub.uni-konstanz.de/cpa/article/view/404/344 (read). Klous et al. (2012). *J Appl Biomech* 28:655 (via ref 19)
50. Falda-Buscaiot T, Hintzy F, Rougier P, Lacouture P, Coulmy N (2017). Influence of slope steepness, foot position and turn phase on plantar pressure distribution during giant slalom alpine ski racing. *PLoS ONE* 12(5):e0176975. https://pmc.ncbi.nlm.nih.gov/articles/PMC5417654 (read)
51. Nimmervoll F et al. (2021). Edge angles in recreational skiing. https://pmc.ncbi.nlm.nih.gov/articles/PMC8077231 (read)
52. Bailly N et al. (2018). Numerical reconstruction of skier and snowboarder falls. *Med Sci Sports Exerc* 50:2322. https://pubmed.ncbi.nlm.nih.gov/30048412/ (abstract)
53. Filippi Oberegger U, Kaps P, Mössner M, Heinrich D, Nachbauer W (2010). Simulation of turns with a 3D skier model. *Procedia Eng* 2:3171-3177. https://doi.org/10.1016/j.proeng.2010.04.128 (abstract)
54. Lahajnar L, Kos A, Nemec B (2009). Skiing robot: design, control, and navigation in unstructured environment. *Robotica* 27:567-577. https://hcr.ijs.si/resources/papers/rob09.pdf (read)
55. Iverach-Brereton C et al. (2017). Humanoid alpine skiing robot. *Knowl Eng Rev*. https://doi.org/10.1017/S0269888916000163 (abstract)

**Body model, control**

56. de Leva P (1996). Adjustments to Zatsiorsky-Seluyanov's segment inertia parameters. *J Biomech* 29(9):1223-1230. https://ebm.ufabc.edu.br/wp-content/uploads/2013/12/Leva-1996.pdf (read)
57. Roaas A, Andersson GBJ (1982). Normal range of motion of the hip, knee and ankle joints in male subjects, 30-40 years of age. *Acta Orthop Scand* 53:205-208. https://actaorthop.org/actao/article/download/28654/33535/82106 (read; quotes AAOS 1965 and Boone & Azen 1979)
58. Soucie JM et al. (2011). Range of motion measurements: reference values. *Haemophilia* 17:500. CDC table: https://archive.cdc.gov/www_cdc_gov/ncbddd/jointrom/index.html (read)
59. FAA Human Factors Design Standard, ch. 14, exhibit 14.3.3.2.1 (from NASA-STD-3000). https://hf.tc.faa.gov/hfds/download-hfds/hfds_pdfs/Ch14_Anthropometry_and_biomechanics_Oct2009.pdf (read)
60. Neumayr G et al. (2003). Physical and physiological factors associated with success in professional alpine skiing. *Int J Sports Med* 24:571-575. (abstract)
61. Anderson DE, Madigan ML, Nussbaum MA (2007). Maximum voluntary joint torque as a function of joint angle and angular velocity. *J Biomech* 40:3105. Parameters as reused in https://pmc.ncbi.nlm.nih.gov/articles/PMC6820133 (derived, low confidence)
62. Peng XB, Abbeel P, Levine S, van de Panne M (2018). DeepMimic. *ACM TOG* 37(4). Character and controller files: https://github.com/xbpeng/DeepMimic/tree/master/data (read)
63. Yin K, Loken K, van de Panne M (2007). SIMBICON: simple biped locomotion control. *ACM TOG* 26(3). https://www.cs.ubc.ca/~van/papers/2007-siggraph-simbicon.pdf (read)
64. Tan J, Liu K, Turk G (2011). Stable proportional-derivative controllers. *IEEE CG&A* 31(4):34-44. (not opened)

**Aerodynamics, speeds**

65. Majerič M, et al. (2022). Application of experimental measurements in a wind tunnel to the development of a model for aerodynamic drag on elite slalom and giant slalom alpine skiers. *Appl Sci* 12(2):902. https://www.mdpi.com/2076-3417/12/2/902 (read)
66. Elfmark O, Bardal LM (2018). An empirical model of aerodynamic drag in alpine skiing. *Proceedings* 2(6):310. https://www.mdpi.com/2504-3900/2/6/310 (read)
67. Supej M, Sætran L, Oggiano L, Ettema G, Šarabon N, Nemec B, Holmberg H-C (2013). Aerodynamic drag is not the major determinant of performance during giant slalom skiing at the elite level. *Scand J Med Sci Sports* 23:e38-e47. https://doi.org/10.1111/sms.12007 (read)
68. Barelle C, Ruby A, Tavernier M (2004). Experimental model of the aerodynamic drag coefficient in alpine skiing. *J Appl Biomech* 20:167-176. (via ref 65 and a garbled book chapter: https://www.intechopen.com/chapters/16679)
69. Meyer F, Le Pelley D, Borrani F (2012). Aerodynamic drag modeling of alpine skiers performing giant slalom turns. *Med Sci Sports Exerc* 44(6):1109-1115. https://doi.org/10.1249/MSS.0b013e3182443315 (abstract)
70. Giljarhus KET et al. (2022). Arm position and drag in alpine skiing. *Sports Eng* 25:20. https://d-nb.info/1275243355/34 (read)
71. Watanabe K, Ohtsuki T (1977). Postural changes and aerodynamic forces in alpine skiing. *Ergonomics* 20:121-131. (abstract)
72. Skier slipstream drag model (2018). *Front Physiol* 9:1032. https://www.frontiersin.org/articles/10.3389/fphys.2018.01032 (read)
73. Dynamics of a skydiver's epic free fall. *Physics Today* quick study. https://physicstoday.aip.org/quick-study/dynamics-of-a-skydivers-epic-free-fall (read)
74. Shealy JE, Ettlinger CF, Johnson RJ (2005). How fast do winter sports participants travel on alpine slopes? *J ASTM Int* 2(7). (via https://pmc.ncbi.nlm.nih.gov/articles/PMC8375985)
75. Speed skiing records. https://en.wikipedia.org/wiki/Speed_skiing ; https://www.guinnessworldrecords.com/world-records/63523-fastest-skiing-speed-male (read)

**Engines**

76. Jolt Physics JS: https://github.com/jrouwe/JoltPhysics.js ; npm `jolt-physics` 1.1.2. Determinism notes: https://jrouwe.github.io/JoltPhysics/#deterministic-simulation (tested here; docs via search)
77. Rapier: https://rapier.rs ; npm `@dimforge/rapier3d-compat` and `-deterministic-compat` 0.21.0 (tested here)
78. cannon-es: https://github.com/pmndrs/cannon-es ; npm 0.20.0 (API inspected, not run)
79. MuJoCo WebAssembly: npm `@mujoco/mujoco` 4.2.0 (version checked only)

---

## 10. Open questions and weakest numbers

Ranked by how much they can change the simulation's behaviour.

1. **Shear strength S and hardness H per snow type** (2.4, 2.9). Measured ranges span 10x and 1000x and
   the two do not correlate. The carve/skid boundary depends on S^2 / H. Tune against tests 7.4-7.6.
2. **Transverse base friction mu_t** (0.1-0.2) and the exact form of the platform limit. Test 7.3 pins it.
3. **Powder constants** k, n. Estimates. No ski sink data were found.
4. **ISO 11088 release torques** per Z: recalled, cross-checked by the ISO 8061 formula. Read the
   standard's table before anyone treats these as safety numbers (they are not: this is a toy).
5. **Binding elastic travel** and its time dependence: manufacturer figures only.
6. **EI(x) and GJ(x) profiles**: only per-ski means are published openly. The cantilever model uses one
   EI_eff.
7. **Rear-spoiler stiffness and lateral cuff stiffness**: not found.
8. **Joint strength** outside the knee, and spine range of motion: recalled or low-confidence.
9. **Static friction of a ski on snow**: no measurement found.
10. **Restitution of a body on snow, ski-brake drag, pole-plant forces**: no measurements found.
11. Books not opened: Lind & Sanders and Howe. Anything attributed to them here came through papers that
    quote them. Worth a library visit, mainly for Lind & Sanders' powder chapter and Howe's penetration
    correction.
