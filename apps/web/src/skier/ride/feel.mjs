// Every number that decides how the skier feels, in one table.
//
// The rider (rider.mjs) is an authored model, not a physics simulation: speed,
// turning, air and landings come from these numbers, so each one can be moved
// on its own. Units are the character's metres and seconds (a 1.8 m skier);
// the mountain draws a metre as METRE of its own units (see mountain/skier.mjs).
//
// `v` is the default. min/max/step and `group` drive the feel panel in the
// game page; `about` is the panel's tooltip and the only documentation.

export const FEEL = {
  // --- speed ---------------------------------------------------------------
  gravity: { v: 13, min: 2, max: 25, step: 0.1, group: "Speed", about: "Pull down the slope while on snow (m/s²). Lower builds speed more slowly." },
  glideMu: { v: 0.035, min: 0, max: 0.15, step: 0.005, group: "Speed", about: "Sliding friction of a flat ski on groomed snow." },
  dragUpright: { v: 0.0128, min: 0.002, max: 0.05, step: 0.0005, group: "Speed", about: "Air drag standing tall. Sets the top speed without a tuck." },
  dragTuck: { v: 0.0067, min: 0.002, max: 0.05, step: 0.0005, group: "Speed", about: "Air drag in a tuck. Sets the top speed in a tuck." },
  powderDrag: { v: 0.55, min: 0, max: 2, step: 0.05, group: "Speed", about: "Drag per metre the skis sit under the snow, per m/s." },
  hudScale: { v: 1.0, min: 1, max: 4, step: 0.1, group: "Speed", about: "The speed readout is the model speed times this." },

  // --- low speed -----------------------------------------------------------
  skateSpeed: { v: 8, min: 0, max: 8, step: 0.1, group: "Flats", about: "Below this speed on flat or uphill ground the skier skates." },
  skatePush: { v: 6, min: 0, max: 8, step: 0.1, group: "Flats", about: "Strength of the skate push (m/s²). Above gravity × slope it climbs." },
  fallLineSeek: { v: 1.6, min: 0, max: 6, step: 0.1, group: "Flats", about: "How fast idle skis swing downhill when nearly stopped." },
  climbEase: { v: 0.55, min: 0.2, max: 1, step: 0.05, group: "Flats", about: "Share of gravity felt while travelling uphill. Lower carries more speed over rollers; 1 is honest." },
  hikeSpeed: { v: 2.6, min: 0.5, max: 6, step: 0.1, group: "Flats", about: "Walking pace of a held hike up the hill (m/s). Deep snow is slower." },
  polePush: { v: 2.6, min: 0, max: 6, step: 0.1, group: "Flats", about: "Speed one double-pole push adds from a standstill (m/s)." },
  poleSpeed: { v: 10, min: 2, max: 20, step: 0.5, group: "Flats", about: "Speed at which poling stops helping (m/s)." },
  momentumKeep: { v: 1.0, min: 0, max: 1, step: 0.05, group: "Flats", about: "Speed kept through a dip or up a roller. 1 loses only what gravity takes." },

  // --- turning -------------------------------------------------------------
  radiusScale: { v: 1.0, min: 0.3, max: 3, step: 0.05, group: "Turn", about: "Multiplies every ski's sidecut radius." },
  edgeMaxDeg: { v: 50, min: 20, max: 80, step: 1, group: "Turn", about: "Edge angle of a fully held carve. The arc tightens with its cosine." },
  skimSpeed: { v: 9, min: 3, max: 25, step: 0.5, group: "Snow", about: "Speed (m/s) needed to plane across open water on flat skis. Slower, or on an edge, and the skier goes in." },
  tumble: { v: 1, min: 0, max: 2, step: 0.05, group: "Crash", about: "How readily a fast fall goes end over end down the hill. 0 is a plain slide." },
  edgeCross: { v: 0.1, min: 0.03, max: 0.6, step: 0.01, group: "Turn", about: "Seconds to throw the skis from one edge to the other on packed snow. Lower links turns faster." },
  rails: { v: 1, min: 0, max: 1, step: 0.05, group: "Turn", about: "How locked onto its arc a carving ski is on groomed snow. 0 is the looser old feel." },
  powderBounce: { v: 0.8, min: 0, max: 1, step: 0.05, group: "Snow", about: "How springy deep snow is: the skis sink in a turn and rebound to the surface between turns." },
  edgeIn: { v: 0.22, min: 0.05, max: 1.5, step: 0.01, group: "Turn", about: "Seconds for a held turn to roll onto full edge." },
  edgeOut: { v: 0.16, min: 0.03, max: 1, step: 0.01, group: "Turn", about: "Seconds to come off the edge when released." },
  pivotRate: { v: 2.2, min: 0, max: 8, step: 0.1, group: "Turn", about: "Foot steering at a standstill (rad/s). Fades with speed." },
  pivotFade: { v: 5, min: 1, max: 20, step: 0.5, group: "Turn", about: "Speed at which foot steering has dropped to half." },
  swing: { v: 0.13, min: 0.02, max: 0.6, step: 0.01, group: "Turn", about: "Seconds the skis take to pick up a new rate of turn. Higher is swingier." },
  ridgeEase: { v: 0.09, min: 0, max: 0.4, step: 0.01, group: "Turn", about: "Seconds the skis take to roll onto a new pitch when the slope changes under them, as over a ridge. 0 follows every crease at once." },
  alignRate: { v: 3.2, min: 0, max: 12, step: 0.1, group: "Turn", about: "How fast idle skis line up with the direction of travel." },
  gripCarve: { v: 34, min: 3, max: 60, step: 0.5, group: "Turn", about: "Sideways hold of an edged ski (m/s²). Ask for more and it drifts." },
  gripFlat: { v: 8, min: 0.5, max: 20, step: 0.1, group: "Turn", about: "Sideways hold of a flat ski (m/s²)." },
  gripTau: { v: 0.07, min: 0.02, max: 0.4, step: 0.01, group: "Turn", about: "Seconds for a gripping ski to pull travel back in line." },

  // --- slide (speed check) -------------------------------------------------
  slideAngleDeg: { v: 72, min: 30, max: 90, step: 1, group: "Slide", about: "How far across the direction of travel a full slide throws the skis." },
  slideRate: { v: 9, min: 2, max: 20, step: 0.5, group: "Slide", about: "How hard the skis are thrown sideways." },
  slideBrake: { v: 12, min: 1, max: 25, step: 0.25, group: "Slide", about: "Braking of sideways skis on groomed snow (m/s²)." },

  // --- stability -----------------------------------------------------------
  carveDrive: { v: 1.2, min: 0, max: 5, step: 0.1, group: "Turn", about: "Push forward from a clean, loaded carve (m/s² at full edge). 0 is no pump." },
  stableSpeed: { v: 30, min: 6, max: 45, step: 0.5, group: "Control", about: "Speed above which the skis start to chatter (all-mountain ski)." },
  wobbleGain: { v: 0.55, min: 0, max: 3, step: 0.05, group: "Control", about: "How fast chatter builds per unit of overspeed. At full chatter you fall." },
  wobbleRecover: { v: 0.9, min: 0.1, max: 4, step: 0.05, group: "Control", about: "How fast chatter settles below the stable speed." },
  spinOutDeg: { v: 105, min: 60, max: 170, step: 5, group: "Control", about: "Skis this far off the direction of travel at speed throw you." },

  // --- air -----------------------------------------------------------------
  absorb: { v: 0.6, min: 0, max: 1.2, step: 0.02, group: "Air", about: "How far the ground may fall away (m) before the skis leave it. Higher stays glued over rolls; lips and drops still launch." },
  airGravity: { v: 8.4, min: 2, max: 9.81, step: 0.1, group: "Air", about: "Gravity while airborne. Lower floats longer." },
  dropGravity: { v: 24, min: 4, max: 40, step: 0.5, group: "Air", about: "Gravity when you roll off a drop without popping (m/s²). Higher gets back on the snow sooner." },
  airDrag: { v: 0.1, min: 0, max: 1, step: 0.01, group: "Air", about: "Share of forward speed shed per second in the air." },
  oneLegPop: { v: 0.8, min: 0.3, max: 1, step: 0.05, group: "Air", about: "Height of a one-legged flick jump, as a share of a two-legged one." },
  flickSpin: { v: 4.2, min: 0, max: 12, step: 0.1, group: "Air", about: "Spin a one-sided flick starts (rad/s). It keeps turning until the skis come round." },
  popSpeed: { v: 4.3, min: 0, max: 8, step: 0.1, group: "Air", about: "Lift-off speed of a fully charged pop (m/s)." },
  popCharge: { v: 0.32, min: 0.05, max: 1, step: 0.01, group: "Air", about: "Seconds of crouch for a full pop." },
  stick: { v: 3, min: 1, max: 6, step: 0.05, group: "Air", about: "How strongly legs hold the snow over a crest. 1 leaves the ground at every roll." },
  spinRate: { v: 6.0, min: 1, max: 14, step: 0.1, group: "Air", about: "Held spin (rad/s). 6.3 is one turn a second." },
  flipRate: { v: 5.2, min: 1, max: 12, step: 0.1, group: "Air", about: "Held flip (rad/s)." },
  spinCarry: { v: 0.3, min: 0, max: 1.5, step: 0.05, group: "Air", about: "Share of a carve's rotation carried off the lip." },
  spinStop: { v: 0.3, min: 0.05, max: 3, step: 0.05, group: "Air", about: "Seconds a spin or flip coasts on after you let go." },
  spinTau: { v: 0.22, min: 0.03, max: 1, step: 0.01, group: "Air", about: "Seconds to wind a spin or flip up and down." },

  // --- landing -------------------------------------------------------------
  assistDeg: { v: 28, min: 0, max: 60, step: 1, group: "Landing", about: "Within this of a straight landing the skier is pulled into line." },
  assistRate: { v: 7, min: 0, max: 20, step: 0.5, group: "Landing", about: "Strength of that pull." },
  sketchyYawDeg: { v: 26, min: 5, max: 80, step: 1, group: "Landing", about: "Skis further than this off the direction of travel land sketchy." },
  crashYawDeg: { v: 52, min: 10, max: 90, step: 1, group: "Landing", about: "Skis further than this off the direction of travel crash." },
  sketchyPitchDeg: { v: 38, min: 5, max: 90, step: 1, group: "Landing", about: "Back seat or over the tips by more than this lands sketchy." },
  crashPitchDeg: { v: 68, min: 20, max: 120, step: 1, group: "Landing", about: "Back seat or over the tips by more than this crashes." },
  crashImpact: { v: 13, min: 3, max: 25, step: 0.5, group: "Landing", about: "Speed straight into the snow that crashes (m/s). Flat landings from big air." },
  landKeep: { v: 0.5, min: 0, max: 1, step: 0.05, group: "Landing", about: "Share of the speed a landing would cost that is given back." },
  landSave: { v: 0.4, min: 0, max: 1, step: 0.05, group: "Landing", about: "How far past the crash limits a landing is still saved: thrown into the back seat, slowed, no steering for a moment. 0.4 saves up to 40% past (60% in deep snow). 0 crashes at the limits." },
  backseatTime: { v: 0.55, min: 0, max: 1.5, step: 0.05, group: "Landing", about: "Seconds with no steering at all after a landing saved from the back seat." },
  stumbleTime: { v: 0.75, min: 0.1, max: 2, step: 0.05, group: "Landing", about: "Seconds of reduced control after a sketchy landing." },

  // --- crashing ------------------------------------------------------------
  rockCrash: { v: 5, min: 0.5, max: 15, step: 0.5, group: "Crash", about: "Speed over bare rock that throws you (m/s). Always a yardsale." },
  treeCrash: { v: 6, min: 0.5, max: 10, step: 0.1, group: "Crash", about: "Speed into something solid that crashes (m/s)." },
  ragdollGravity: { v: 7, min: 3, max: 9.81, step: 0.1, group: "Crash", about: "Gravity on the tumbling body. Takes effect on the next stretch of slope." },
  yardsale: { v: 19, min: 2, max: 25, step: 0.5, group: "Crash", about: "Crash speed above which skis, poles and hat all come off." },

  // --- snow ----------------------------------------------------------------
  floatMax: { v: 0.78, min: 0.3, max: 0.95, step: 0.01, group: "Snow", about: "Share of the snow depth the best-floating ski rides above at planing speed. Lower sinks everything deeper." },
  planeSpeed: { v: 18, min: 3, max: 30, step: 0.5, group: "Snow", about: "Speed at which a full-float ski rides on top of deep snow." },
  rutPull: { v: 0.5, min: 0, max: 3, step: 0.05, group: "Snow", about: "How much an old track steers and jolts skis that cross it." },
};

export const feelDefaults = () => Object.fromEntries(Object.entries(FEEL).map(([k, d]) => [k, d.v]));
export const FEEL_GROUPS = [...new Set(Object.values(FEEL).map((d) => d.group))];
