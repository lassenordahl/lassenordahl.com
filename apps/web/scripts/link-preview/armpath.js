// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// One drone shot, with the page as the ground and the hero picture as the land flown over:
//   - it starts high, looking straight down on the picture (the page square on, as you read it)
//   - sinks back and down until it is skimming low over the page, the picture ahead running to a horizon
//   - flies forward over the picture, slowest here, drifting a little off line and banking with the drift
//   - pulls up and tips its nose down, back to where it began
//
// There are no keys and no joins: height, travel, tilt, drift and bank are each one or two sines of the lap,
// so the motion has no corners anywhere and a lap ends exactly as it began. "Forward" is up the page, so the
// words on it stay the right way up the whole way round.
//
// World metres; the page faces -x, `centre` is the middle of the picture (0.28 m tall). The arm reaches this
// path with room to spare (armfilm.js prints how far the head strays from it: a millimetre or so).
module.exports = {
  seconds: 12,
  path(t, T, centre) {
    const u = t / T + 0.75; // the film starts at the top of the loop, looking down
    // The lap is not flown at an even pace: it lingers on the low pass (a = quarter turn) and is quicker over the top.
    const a = 2 * Math.PI * u + 0.45 * Math.cos(2 * Math.PI * u);
    const s = Math.sin(a), c = Math.cos(a);
    const flat = (s * (3 - s * s)) / 2; // like s, but staying longer at its two ends

    const height = 0.3 - 0.13 * flat; // above the page: 0.17 on the low pass, 0.43 at the top
    const along = -0.22 - 0.11 * c + 0.09 * (1 - s); // up the page from the picture's centre
    const lead = 0.05 + 0.13 * (1 + s); // how far ahead on the page it looks: far when low, under itself when high
    const drift = 0.035 * Math.sin(a + 0.8) + 0.012 * Math.sin(2 * a);
    const bank = 0.07 * Math.cos(a + 0.8) + 0.024 * Math.cos(2 * a); // leaning the way the drift is going

    return {
      eye: [centre[0] - height, centre[1] + along, centre[2] + drift],
      target: [centre[0], centre[1] + along + lead, centre[2] + drift * 0.4],
      roll: -bank,
    };
  },
};
