// The discrete Fourier transform written out the slow way, so every step can be drawn:
//   X[k] = Σₙ x[n] w[n] e^{−j2πkn/N}
// Each bin is a correlation: multiply the (windowed) samples by the bin's cosine and sine and
// add up. Each term is a little phasor; laid tip to tail they wind round and end at X[k].
// Sizes here are small (N ≤ 256), so the O(N²) sum is fine and matches the FFT exactly.

import { windowFn } from './sampling.js';
import { mulberry32, gaussian } from './rng.js';

export const SIGNALS = [
  ['tone', 'One tone'],
  ['harm', 'Tone + 3rd harmonic'],
  ['square', 'Square wave'],
  ['pulse', 'Short pulse'],
  ['am', 'AM: carrier + two sidebands'],
  ['chirp', 'Chirp (frequency rising)'],
  ['noisy', 'Tone in noise'],
];

/**
 * The signal as a function of continuous sample time u (u = n at the samples), with f in
 * cycles per N samples (bins). Continuous so the page can draw the curve under the samples.
 */
export function signalAt(kind, u, { N, f, seed = 1 }) {
  const P = 2 * Math.PI;
  switch (kind) {
    case 'harm': return Math.cos(P * f * u / N) + 0.5 * Math.cos(P * 3 * f * u / N);
    case 'square': { const ph = ((f * u / N) % 1 + 1) % 1; return ph < 0.5 ? 1 : -1; }
    case 'pulse': { const w = Math.max(1, Math.round(N / 8)); return u >= 0 && u < w ? 1 : 0; }
    case 'am': return (1 + 0.6 * Math.cos(P * Math.max(1, Math.round(N / 16)) * u / N)) * Math.cos(P * f * u / N);
    case 'chirp': { const k = (N / 2) / N; return Math.cos(P * (0.5 * k * u * u / N)); }
    default: return Math.cos(P * f * u / N);
  }
}

/** N samples of a signal; 'noisy' adds seeded white noise (σ = 0.5) to a tone. */
export function samples(kind, { N, f, seed = 1 }) {
  const g = kind === 'noisy' ? gaussian(mulberry32(seed)) : null;
  return Float64Array.from({ length: N }, (_, n) => signalAt(kind === 'noisy' ? 'tone' : kind, n, { N, f }) + (g ? 0.5 * g() : 0));
}

/** Full DFT of x with window w (array or null). Returns { re, im } of length N. */
export function dft(x, w = null) {
  const N = x.length, re = new Float64Array(N), im = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    let a = 0, b = 0;
    for (let n = 0; n < N; n++) { const v = x[n] * (w ? w[n] : 1), ph = -2 * Math.PI * k * n / N; a += v * Math.cos(ph); b += v * Math.sin(ph); }
    re[k] = a; im[k] = b;
  }
  return { re, im };
}

/** The N terms of bin k: x[n]w[n]·e^{−j2πkn/N}, as [re, im] pairs. They add up to X[k]. */
export function terms(x, k, w = null) {
  const N = x.length;
  return Array.from({ length: N }, (_, n) => { const v = x[n] * (w ? w[n] : 1), ph = -2 * Math.PI * k * n / N; return [v * Math.cos(ph), v * Math.sin(ph)]; });
}

/**
 * One-sided amplitude for bins 0..N/2: a cosine of amplitude A on a bin reads A, whatever the
 * window (divided by the window's sum; doubled except at DC and N/2).
 */
export function amplitudes(X, w = null) {
  const N = X.re.length, g = w ? w.reduce((a, b) => a + b, 0) : N, out = new Float64Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) out[k] = (k === 0 || k === N / 2 ? 1 : 2) * Math.hypot(X.re[k], X.im[k]) / g;
  return out;
}

/**
 * Inverse DFT at continuous time u, keeping only the listed bins (from 0..N/2; each also brings
 * its mirror N − k). With every bin kept it passes exactly through the samples.
 */
export function synthesize(X, keep, u) {
  const N = X.re.length;
  let s = 0;
  for (const k of keep) {
    const ph = 2 * Math.PI * k * u / N, c = Math.cos(ph), sn = Math.sin(ph);
    const term = X.re[k] * c - X.im[k] * sn;
    s += (k === 0 || k === N / 2 ? 1 : 2) * term;
  }
  return s / N;
}

/** The M bins (from 0..N/2) with the largest amplitude, strongest first. */
export function strongest(X, M) {
  const N = X.re.length;
  return Array.from({ length: N / 2 + 1 }, (_, k) => k)
    .sort((a, b) => Math.hypot(X.re[b], X.im[b]) * (b === 0 || b === N / 2 ? 1 : 2) - Math.hypot(X.re[a], X.im[a]) * (a === 0 || a === N / 2 ? 1 : 2))
    .slice(0, M);
}

export { windowFn };
