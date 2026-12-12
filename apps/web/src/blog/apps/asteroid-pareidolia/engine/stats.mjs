// The certainty score.
//
// Every body gets one number per drawing: the best overlap (IoU) it reaches from any angle. The winner is the
// largest. "Certainty" asks whether that winner really stands out, or is just the luckiest of N similar rocks:
//
//   H0: the winner's score comes from the same distribution as every other body's best score.
//
// Leave the winner out, fit a normal to the others' logit(IoU), and ask how far into the tail the winner is
// (a prediction t statistic, n - 1 degrees of freedom). The winner was picked as the maximum of N, so the
// one-sided p is Sidak corrected: p = 1 - (1 - p1)^N. This is Grubbs' test for one outlier.

const EPS = 1e-4;

export const logit = (x) => {
  const c = Math.min(1 - EPS, Math.max(EPS, x));
  return Math.log(c / (1 - c));
};

function logGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

// Regularised incomplete beta function I_x(a, b), by continued fraction (Numerical Recipes).
function incompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (aa, bb, xx) => {
    const TINY = 1e-300;
    let c = 1;
    let d = 1 - ((aa + bb) * xx) / (aa + 1);
    if (Math.abs(d) < TINY) d = TINY;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let num = (m * (bb - m) * xx) / ((aa + m2 - 1) * (aa + m2));
      d = 1 + num * d;
      if (Math.abs(d) < TINY) d = TINY;
      c = 1 + num / c;
      if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d;
      h *= d * c;
      num = (-(aa + m) * (aa + bb + m) * xx) / ((aa + m2) * (aa + m2 + 1));
      d = 1 + num * d;
      if (Math.abs(d) < TINY) d = TINY;
      c = 1 + num / c;
      if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (front * cf(a, b, x)) / a : 1 - (front * cf(b, a, 1 - x)) / b;
}

// P(T > t) for Student's t with df degrees of freedom.
export function studentSf(t, df) {
  const tail = 0.5 * incompleteBeta(df / 2, 0.5, df / (df + t * t));
  return t >= 0 ? tail : 1 - tail;
}

// Outlier test for the best of N scores.
export function standout(scores) {
  const x = Array.from(scores, logit);
  const total = x.length;
  let winner = 0;
  for (let i = 1; i < total; i++) if (x[i] > x[winner]) winner = i;
  const n = total - 1;
  if (n < 3) return { certainty: null, p: null, z: null, winner, bodies: total };
  let mean = 0;
  for (let i = 0; i < total; i++) if (i !== winner) mean += x[i];
  mean /= n;
  let ss = 0;
  for (let i = 0; i < total; i++) if (i !== winner) ss += (x[i] - mean) ** 2;
  const sd = Math.max(Math.sqrt(ss / (n - 1)), 1e-9);
  const z = (x[winner] - mean) / sd;
  const p1 = studentSf(z / Math.sqrt(1 + 1 / n), n - 1);
  const p = -Math.expm1(total * Math.log1p(-Math.min(p1, 1 - 1e-16)));
  return { certainty: 1 - p, p, z, winner, bodies: total };
}

// Skill above a baseline: 0 is no better than the baseline, 1 is perfect.
export const lift = (iou, baseline) => (iou - baseline) / Math.max(1e-9, 1 - baseline);

// What to say about a result. Thresholds are deliberately plain; the numbers are shown beside the words.
export function verdict({ iou, certainty, ellipseIou }) {
  const gain = lift(iou, ellipseIou);
  if (iou < 0.6) return { level: "none", text: "Nothing out there looks like this." };
  if (gain < 0.1) return { level: "blob", text: "Any rounded rock fits this about as well. It matches the drawing no better than a plain ellipse does." };
  if (certainty >= 0.95) return { level: "strong", text: "This one stands out from every other body." };
  if (certainty >= 0.8) return { level: "likely", text: "A good fit, and a likely stand-out." };
  return { level: "weak", text: "A fair fit, but several bodies fit about as well." };
}
