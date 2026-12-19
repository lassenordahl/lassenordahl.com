// What each pose is, by eye from the frames (static/tools/ski/poses/frames/) and
// checked against the numbers in frame.mjs `features`. Keyed by the number a
// pose id starts with ("16-racing" -> "16").
//
//   phase  neutral   flat skis: straight running, transition, standing
//          init      edge set, the top of a turn
//          apex      most edge and angulation
//          release   coming off the edge, hips rising and crossing
//          skate     pushing off one edged ski
//          takeoff   the pop     air   off the snow     landing   absorbing
//   side   L / R: the way the turn goes (L = left edges, left leg inside), or
//          for skate the leg the weight is on. "-" when there is none.
//   up     how the stance frame finds the snow's normal: "feet" (both ankles
//          on the snow) for edged, wide stances, "flat" (the shins) otherwise.
//          Defaults from the phase; see frame.mjs.
//   out    left out of the graph: the lift is too broken to stand in for the
//          frame it came from. Still in the library, still selectable.
const T = (phase, side = "-", more = {}) => ({ phase, side, ...more });

export const TAGS = {
  "01": T("neutral"), // drop-in, low, hands forward
  "02": T("apex", "L"), // powder turn at its deepest, spray
  "03": T("release"), // tall, unweighted exit, arm out
  "04": T("apex", "R"), // slash: skis thrown sideways
  "05": T("init"), // sinking in, low and forward
  "06": T("release"), // back seat out of a deep turn
  "07": T("release", "R"), // tall and light over a pillow, arms wide
  "08": T("apex", "R", { out: "lies in the snow plane: feet and pelvis lifted into one line" }),
  "09": T("init", "R"),
  "10": T("init", "R"),
  "11": T("apex", "L"),
  "12": T("apex", "L"),
  "13": T("apex", "R"),
  "14": T("apex", "R"),
  "15": T("neutral"), // the one true flat-ski transition
  "16": T("apex", "L"),
  "17": T("release", "L", { out: "pelvis lifted to snow level, body lying flat" }),
  "18": T("init", "R"),
  "19": T("apex", "R"),
  "20": T("release", "L"),
  "21": T("apex", "R"),
  "22": T("apex", "R"),
  "23": T("skate", "L"), // start push: both poles, weight on the left ski
  "24": T("skate", "L"),
  "25": T("air", "-", { out: "torso lifted backwards through the legs" }),
  "26": T("takeoff"),
  "27": T("landing"),
  "28": T("neutral", "-", { up: "feet" }), // sideways on a box, feet wide
  "29": T("air"),
  "30": T("air", "-", { out: "seen from above: lifted as a flat heap" }),
  "31": T("neutral"), // run-in, crouched, hands low
  "32": T("landing"),
  "33": T("air"), // tucked just after the lip (hand rig)
  "34": T("air", "-", { out: "hand rig of a flat spin: no stance to stand it in" }),
  "35": T("air"), // hand rig
  "36": T("init"),
  "37": T("release"),
  "38": T("apex", "L"),
  "39": T("init", "R", { out: "feet lifted 1.45 m apart" }),
  "40": T("neutral"), // tuck
  "41": T("neutral"),
  "42": T("init"),
  "43": T("apex", "L"),
  "44": T("neutral", "-", { out: "torso folded through the thighs" }),
  "45": T("neutral"),
  "46": T("init", "L"),
  "47": T("init", "R"),
  "48": T("neutral"),
  "49": T("neutral"),
  "50": T("neutral"),
  "51": T("skate", "L"),
  // Authored, not lifted (scripts/author-gate-poses.mjs): clearing a gate, pole on the left.
  "52": T("init", "L"), // slalom: reaching for the pole, outside hand rising
  "53": T("apex", "L"), // slalom: the cross-block, shins over the pole's foot
  "54": T("apex", "L"), // giant slalom: inside arm drawn in ahead of the panel
  "55": T("apex", "L"), // giant slalom: through the panel, forearm first
};

// Neutral poses that also get a symmetrised copy ("15s"): the pose slerped
// halfway to its own mirror. A flat-ski stance is symmetric; the lift's
// left/right noise is not worth keeping there, and a cycle that passes through
// one comes out the same on both sides.
export const SYMMETRIC = ["01", "03", "07", "15", "31", "40", "41", "45", "48", "49", "50"];

export const TURN = ["init", "apex", "release"];
export const upFor = (tag) => tag.up ?? ((TURN.includes(tag.phase) && tag.side !== "-") || tag.phase === "skate" ? "feet" : "flat");

// What a mirror does to a tag.
export const mirrorTag = (tag) => ({ ...tag, side: tag.side === "L" ? "R" : tag.side === "R" ? "L" : "-" });
