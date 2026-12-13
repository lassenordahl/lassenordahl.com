// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// One drone shot, with the page as the ground and the hero picture as the land:
//   - it comes down and in from the left
//   - tracks low across the whole picture, left to right, slowest here; it looks up the page and a little
//     towards the picture's middle, so the picture fills the frame up to a horizon near the top
//   - at the right it swings out: up and back, turning to keep the picture in view, a wide shot from above
//   - and carries on round to the left, to come in again
//
// There are no keys and no joins: every part of the move is a sine of the lap, so the motion has no corners
// anywhere and a lap ends exactly as it began. "Ahead" is up the page, so the words stay the right way up.
//
// World metres; the page faces -x, `centre` is the middle of the picture (0.37 m wide, 0.28 m tall).
// armfilm.js prints how far the head strays from this path: more than a millimetre or two means the arm cannot
// reach or keep up (low and far to the side is where its reach runs out).
module.exports = {
  seconds: 12,
  path(t, T, centre) {
    const u = t / T - 0.12; // the film starts up on the left, on the way in
    // The lap is not flown at an even pace: it lingers on the low pass (a = quarter turn) and is quicker over the top.
    const a = 2 * Math.PI * u + 0.45 * Math.cos(2 * Math.PI * u);
    const s = Math.sin(a), c = Math.cos(a);
    const flat = (s * (3 - s * s)) / 2; // like s, but staying longer at its two ends

    const across = -0.26 * c; // left of the picture's middle to right of it on the low pass, back over the top
    const height = 0.31 - 0.14 * flat; // above the page: 0.17 on the low pass, 0.45 at the top
    const along = -0.175 - 0.075 * s; // up the page from the picture's middle: below the picture when low
    const aimAlong = 0.005 + 0.025 * s; // what it looks at: just past the middle when low (the horizon stays in frame)
    const bank = 0.05 * s; // leaning into the way it is going

    return {
      eye: [centre[0] - height, centre[1] + along, centre[2] + across],
      target: [centre[0], centre[1] + aimAlong, centre[2] + across * 0.5],
      roll: bank,
    };
  },
};
