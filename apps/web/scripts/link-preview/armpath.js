// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// One drone shot, with the page as the ground and the hero picture as the land. A lap is two loops:
//   1. the low one: it comes down and in from the left and tracks low and close across the picture, left to
//      right, looking up the page and a little towards the picture's middle, so the picture fills the frame up
//      to a horizon near the top
//   2. the top one: at the right it climbs, and comes back round from above, looking down on the page (the
//      picture and the words under it) the whole way, on an arc over the far side of the picture to the left,
//      where it comes down again
//
// Seen from above the two make one circle round the picture: along its near edge low, back round its far edge
// high. There are no keys and no joins: every part of the move is a sine of the lap, so the motion has no
// corners anywhere and a lap ends exactly as it began. "Ahead" is up the page, so the words stay the right way up.
//
// World metres; the page faces -x, `centre` is the middle of the picture (0.37 m wide, 0.28 m tall).
// armfilm.js prints how far the head strays from this path: more than a millimetre or two means the arm cannot
// reach or keep up (low and far to the side is where its reach runs out).
module.exports = {
  seconds: 12,
  path(t, T, centre) {
    const u = t / T - 0.04; // the film starts on the left, on the way down and in
    // Not flown at an even pace: it lingers in the middle of each loop and is quicker changing between them.
    const a = 2 * Math.PI * u + 0.2 * Math.sin(4 * Math.PI * u);
    const s = Math.sin(a), c = Math.cos(a); // s: 1 in the middle of the low loop, -1 in the middle of the top one
    const flat = (s * (3 - s * s)) / 2; // like s, but staying longer at its two ends
    const low = (1 + s) / 2; // 1 on the low loop, 0 on the top one

    const across = -c * (0.215 + 0.055 * s); // left to right when low (wide), right to left on top (a tighter arc)
    const height = 0.3025 - 0.1675 * flat; // above the page: 0.135 low, 0.47 on top
    const along = -0.12 - 0.1 * s; // up the page from the picture's middle: its near edge low, about its middle on top
    const aimAlong = -0.02 + 0.05 * s; // looks at: just past the middle low; the picture and the words under it on top
    const aimAcross = across * (0.325 + 0.175 * s); // towards the middle, more so from above
    const bank = 0.05 * s * low; // leaning into the low pass

    return {
      eye: [centre[0] - height, centre[1] + along, centre[2] + across],
      target: [centre[0], centre[1] + aimAlong, centre[2] + aimAcross],
      roll: bank,
    };
  },
};
