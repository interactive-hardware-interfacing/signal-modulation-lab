// Message signals. Every message is a short sum of cosines, m(t) = Σ aᵢ cos(2π fᵢ t), so its
// integral (for FM), derivative and spectrum are exact, and its period is always 2 / f_m.

export const MESSAGES = [
  ['sine', 'Sine tone'],
  ['two-tone', 'Two tones (f_m and 2.5 f_m)'],
  ['square', 'Square wave (to the 7th harmonic)'],
];

/** The tones [freq, amp] that make up a message with fundamental fm. Peak |m(t)| is about 1. */
export function tones(kind, fm) {
  if (kind === 'two-tone') return [[fm, 0.5], [2.5 * fm, 0.5]];
  if (kind === 'square') {
    // Fourier series of a ±1 square wave, truncated at the 7th harmonic, scaled so the peak
    // (with its Gibbs overshoot) is 1.
    const out = [];
    for (let h = 1; h <= 7; h += 2) out.push([h * fm, (4 / Math.PI) * (h % 4 === 1 ? 1 : -1) / h / 1.18]);
    return out;
  }
  return [[fm, 1]];
}

/** Highest frequency in the message: the bandwidth W used by the 2W, W and Carson rules. */
export function bandwidthW(kind, fm) {
  return Math.max(...tones(kind, fm).map((t) => t[0]));
}

/** Mean power <m²> of the message. */
export function power(kind, fm) {
  return tones(kind, fm).reduce((s, [, a]) => s + a * a / 2, 0);
}

export function evalMessage(tn, t) {
  let s = 0;
  for (const [f, a] of tn) s += a * Math.cos(2 * Math.PI * f * t);
  return s;
}

/** dm/dt */
export function evalDerivative(tn, t) {
  let s = 0;
  for (const [f, a] of tn) s -= a * 2 * Math.PI * f * Math.sin(2 * Math.PI * f * t);
  return s;
}

/** ∫m dt with zero mean */
export function evalIntegral(tn, t) {
  let s = 0;
  for (const [f, a] of tn) s += a * Math.sin(2 * Math.PI * f * t) / (2 * Math.PI * f);
  return s;
}

export function linspace(a, b, n) {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = a + (b - a) * i / (n - 1);
  return out;
}
