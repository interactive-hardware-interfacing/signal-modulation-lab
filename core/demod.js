// An AM link: modulator, additive white Gaussian noise, and two receivers.
//
// The simulation window holds a whole number of message periods and carrier cycles, so every
// signal in it is periodic. That lets the receiver's low-pass filter be exact: an FFT brick wall
// at the receiver's audio bandwidth B, with zero phase, no delay and no edge effects.
// B defaults to 8 f_m: wide enough for every message the page offers (the square wave goes to
// its 7th harmonic) and for the harmonics an over-modulated envelope detector produces.
//
// SNR convention: by default the channel SNR is the pre-detection SNR, measured in the 2B band
// the receiver passes,
//   SNR = P_s / (N₀ · 2B),
// so the per-sample noise variance at sample rate f_s is σ² = (N₀/2)·f_s = P_s f_s / (4 B SNR).
// With snrRef = 'W' it is quoted in the message's own 2W band instead (the usual textbook
// baseband convention): SNR = P_s / (N₀ · 2W). The two differ by 10 log(B / W) dB.
// The raw received trace therefore carries noise from the whole simulated band and looks worse
// than what the receiver hears. That is the point of filtering.

import { tones, evalMessage, power, bandwidthW } from './signals.js';
import { mulberry32, gaussian } from './rng.js';
import { fft } from './special.js';

export const RECEIVERS = [
  ['envelope', 'Envelope detector'],
  ['coherent', 'Coherent (product) detector'],
];

/** Zero-phase brick-wall filter of a periodic signal keeping lo ≤ |f| ≤ hi; length a power of two. */
export function fftBandpass(x, fs, lo, hi) {
  const n = x.length, re = Float64Array.from(x), im = new Float64Array(n);
  fft(re, im);
  for (let k = 0; k < n; k++) {
    const f = (k <= n / 2 ? k : n - k) * fs / n;
    if (f > hi + 1e-9 || f < lo - 1e-9) { re[k] = 0; im[k] = 0; }
  }
  // inverse FFT via conjugation
  for (let k = 0; k < n; k++) im[k] = -im[k];
  fft(re, im);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = re[i] / n;
  return out;
}

/** Zero-phase brick-wall low-pass of a periodic signal; x.length must be a power of two. */
export function fftLowpass(x, fs, cutoff) {
  return fftBandpass(x, fs, 0, cutoff);
}

/**
 * Simulate the link over N samples at fs (N a power of two). For an exact periodic window,
 * fm·N/fs must be a whole number (an even one for the two-tone message) and fc·N/fs too.
 * opts = { kind, fm, fc, mu, snrDb, receiver, phiDeg, fs, N, seed, B, snrRef }
 *   B       receiver bandwidth (front-end f_c ± B, low-pass B); defaults to 8 f_m
 *   snrRef  'B' (default): snrDb is measured in 2B;  'W': in 2W, W the message bandwidth
 * Returns { t, m, r, rf, detected, filtered, mhat, sigma, cutoff, outSnrDb, gain }:
 *   r         what the antenna delivers: signal plus white noise over the whole simulated band
 *   rf        after the receiver's front-end band-pass, f_c ± B (as in any real receiver)
 *   detected  detector output before the low-pass (|rf|·π/2, or 2 rf cos(2π f_c t + φ))
 *   filtered  after the low-pass
 *   mhat      the recovered message: DC removed, divided by μ
 *   gain      least-squares gain of m̂ against m (≈ cos φ for the product detector)
 *   outSnrDb  output SNR after that gain is taken out: what is left is noise and distortion
 */
export function simulateLink(opts) {
  const { kind = 'sine', fm, fc, mu, snrDb, receiver = 'envelope', phiDeg = 0, fs, N, seed = 1 } = opts;
  const tn = tones(kind, fm);
  const cutoff = opts.B ?? receiverBandwidth(fm, fc);
  const refBw = opts.snrRef === 'W' ? bandwidthW(kind, fm) : cutoff;
  const Ps = 0.5 * (1 + mu * mu * power(kind, fm));
  const sigma = Math.sqrt(Ps * fs / (4 * refBw * Math.pow(10, snrDb / 10)));
  const gauss = gaussian(mulberry32(seed));
  const phi = phiDeg * Math.PI / 180;
  const t = new Float64Array(N), m = new Float64Array(N), r = new Float64Array(N), detected = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const ti = i / fs, mi = evalMessage(tn, ti);
    t[i] = ti; m[i] = mi;
    r[i] = (1 + mu * mi) * Math.cos(2 * Math.PI * fc * ti) + sigma * gauss();
  }
  const rf = fftBandpass(r, fs, Math.max(0, fc - cutoff), fc + cutoff);
  for (let i = 0; i < N; i++) {
    detected[i] = receiver === 'coherent' ? 2 * rf[i] * Math.cos(2 * Math.PI * fc * t[i] + phi) : Math.abs(rf[i]) * Math.PI / 2;
  }
  const filtered = fftLowpass(detected, fs, cutoff);
  // DC removal: the carrier term (1 for the envelope detector, cos φ for the product detector).
  let mean = 0; for (let i = 0; i < N; i++) mean += filtered[i]; mean /= N;
  const mhat = new Float64Array(N);
  for (let i = 0; i < N; i++) mhat[i] = mu > 1e-9 ? (filtered[i] - mean) / mu : 0;
  let mm = 0, hm = 0;
  for (let i = 0; i < N; i++) { mm += m[i] * m[i]; hm += mhat[i] * m[i]; }
  const g = mm > 0 ? hm / mm : 0;
  let err = 0;
  for (let i = 0; i < N; i++) err += (mhat[i] - g * m[i]) ** 2;
  const outSnrDb = 10 * Math.log10((g * g * mm) / Math.max(err, 1e-30) + 1e-30);
  return { t, m, r, rf, detected, filtered, mhat, sigma, cutoff, outSnrDb, gain: g };
}

/** Audio bandwidth of the receiver: 8 f_m, kept below the carrier. */
export function receiverBandwidth(fm, fc) {
  return Math.min(8 * fm, 0.8 * fc);
}

/**
 * Textbook output SNR of the coherent AM receiver, measured in the receiver's band B:
 *   SNR_out = 2 μ²P_m / (1 + μ²P_m) · SNR · (ref / B)
 * where SNR is quoted in 2·ref (ref = B by default, or W). With ref = B this is the familiar
 * 2μ²P_m/(1+μ²P_m)·SNR.
 */
export function coherentOutputSnrDb(kind, fm, mu, snrDb, { B = 1, ref = 1 } = {}) {
  const a = mu * mu * power(kind, fm);
  return snrDb + 10 * Math.log10(2 * a / (1 + a)) + 10 * Math.log10(ref / B);
}

/** Convert an SNR quoted in 2·from to the same noise level quoted in 2·to. */
export function convertSnrDb(snrDb, from, to) {
  return snrDb + 10 * Math.log10(from / to);
}
