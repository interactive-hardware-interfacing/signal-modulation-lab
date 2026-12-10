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

/** What the transmitter sends. AM keeps its carrier; DSB-SC and SSB do not. */
export const TX_SCHEMES = ['AM', 'DSB-SC', 'SSB'];

/** Transmitted power for a unit carrier: AM (1 + μ²P_m)/2, DSB-SC P_m/2, SSB (upper sideband) P_m. */
export function txPower(scheme, kind, fm, mu) {
  const pm = power(kind, fm);
  return scheme === 'DSB-SC' ? pm / 2 : scheme === 'SSB' ? pm : 0.5 * (1 + mu * mu * pm);
}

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
 * opts = { scheme, kind, fm, fc, mu, snrDb, receiver, phiDeg, fs, N, seed, B, snrRef }
 *   scheme  'AM' (default): [1 + μ m(t)] cos;  'DSB-SC': m(t) cos;  'SSB': upper sideband,
 *           Σ aᵢ cos(2π(f_c + fᵢ)t), with a one-sided front end [f_c, f_c + B]
 *   B       receiver bandwidth (front-end f_c ± B, low-pass B); defaults to 8 f_m
 *   snrRef  'B' (default): snrDb is measured in 2B;  'W': in 2W, W the message bandwidth
 * Returns { t, m, s, r, rf, detected, filtered, mhat, sigma, cutoff, outSnrDb, gain }:
 *   s         the clean transmitted signal
 *   r         what the antenna delivers: signal plus white noise over the whole simulated band
 *   rf        after the receiver's front-end band-pass, f_c ± B (as in any real receiver)
 *   detected  detector output before the low-pass (|rf|·π/2, or 2 rf cos(2π f_c t + φ))
 *   filtered  after the low-pass
 *   mhat      the recovered message: DC removed (and divided by μ for AM)
 *   gain      least-squares gain of m̂ against m (≈ cos φ for the product detector)
 *   outSnrDb  output SNR after that gain is taken out: what is left is noise and distortion
 */
export function simulateLink(opts) {
  const { scheme = 'AM', kind = 'sine', fm, fc, snrDb, receiver = 'envelope', phiDeg = 0, fs, N, seed = 1 } = opts;
  const mu = scheme === 'AM' ? opts.mu : 1;
  const tn = tones(kind, fm);
  const cutoff = opts.B ?? receiverBandwidth(fm, fc);
  const refBw = opts.snrRef === 'W' ? bandwidthW(kind, fm) : cutoff;
  const Ps = txPower(scheme, kind, fm, mu);
  const sigma = Math.sqrt(Ps * fs / (4 * refBw * Math.pow(10, snrDb / 10)));
  const gauss = gaussian(mulberry32(seed));
  const phi = phiDeg * Math.PI / 180;
  const t = new Float64Array(N), m = new Float64Array(N), s = new Float64Array(N), r = new Float64Array(N), detected = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const ti = i / fs, mi = evalMessage(tn, ti), w = 2 * Math.PI * fc * ti;
    t[i] = ti; m[i] = mi;
    if (scheme === 'SSB') { let v = 0; for (const [f, a] of tn) v += a * Math.cos(w + 2 * Math.PI * f * ti); s[i] = v; }
    else s[i] = scheme === 'DSB-SC' ? mi * Math.cos(w) : (1 + mu * mi) * Math.cos(w);
    r[i] = s[i] + sigma * gauss();
  }
  // front end: both sidebands for AM and DSB-SC, the upper one only for SSB
  const rf = scheme === 'SSB' ? fftBandpass(r, fs, fc, fc + cutoff) : fftBandpass(r, fs, Math.max(0, fc - cutoff), fc + cutoff);
  for (let i = 0; i < N; i++) {
    detected[i] = receiver === 'coherent' ? 2 * rf[i] * Math.cos(2 * Math.PI * fc * t[i] + phi) : Math.abs(rf[i]) * Math.PI / 2;
  }
  const filtered = fftLowpass(detected, fs, cutoff);
  // DC removal: the carrier term for AM (1 for the envelope detector, cos φ for the product
  // detector); for DSB-SC through an envelope detector, the average of |m|.
  let mean = 0; for (let i = 0; i < N; i++) mean += filtered[i]; mean /= N;
  const mhat = new Float64Array(N);
  for (let i = 0; i < N; i++) mhat[i] = mu > 1e-9 ? (filtered[i] - mean) / mu : 0;
  let mm = 0, hm = 0;
  for (let i = 0; i < N; i++) { mm += m[i] * m[i]; hm += mhat[i] * m[i]; }
  const g = mm > 0 ? hm / mm : 0;
  let err = 0;
  for (let i = 0; i < N; i++) err += (mhat[i] - g * m[i]) ** 2;
  const outSnrDb = 10 * Math.log10((g * g * mm) / Math.max(err, 1e-30) + 1e-30);
  return { t, m, s, r, rf, detected, filtered, mhat, sigma, cutoff, outSnrDb, gain: g };
}

/** Audio bandwidth of the receiver: 8 f_m, kept below the carrier. */
export function receiverBandwidth(fm, fc) {
  return Math.min(8 * fm, 0.8 * fc);
}

/**
 * Textbook output SNR of a coherent receiver, measured in the receiver's band B. With
 * γ = P_s / (N₀ B) = 2·SNR·(ref / B) (SNR quoted in 2·ref, ref = B by default, or W):
 *   AM      SNR_out = γ · μ²P_m / (1 + μ²P_m)     (the carrier wastes power)
 *   DSB-SC  SNR_out = γ
 *   SSB     SNR_out = γ                          (half the bandwidth, half the noise)
 * For AM with ref = B this is the familiar 2μ²P_m/(1+μ²P_m)·SNR.
 */
export function coherentOutputSnrDb(kind, fm, mu, snrDb, { B = 1, ref = 1, scheme = 'AM' } = {}) {
  const a = mu * mu * power(kind, fm);
  const eff = scheme === 'AM' ? a / (1 + a) : 1;
  return snrDb + 10 * Math.log10(2 * eff) + 10 * Math.log10(ref / B);
}

/** Convert an SNR quoted in 2·from to the same noise level quoted in 2·to. */
export function convertSnrDb(snrDb, from, to) {
  return snrDb + 10 * Math.log10(from / to);
}
