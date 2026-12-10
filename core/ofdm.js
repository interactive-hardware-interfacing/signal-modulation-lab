// OFDM, the modulation of Wi-Fi, LTE and the ESP32's own radio, at complex baseband:
//
//   bits → QAM/PSK points on N − 2 subcarriers (DC and N/2 left empty)
//        → inverse FFT (one OFDM symbol) → cyclic prefix: copy the last L samples to the front
//        → two-path channel h = δ[n] + g·δ[n − d] (an echo) → white noise
//        → drop the prefix → FFT → one-tap equalizer per subcarrier → decisions → bits
//
// The first OFDM symbol is a known preamble; the receiver estimates the channel on every
// subcarrier from it (Ĥ[k] = Y[k] / X[k]), as a Wi-Fi receiver does from its training fields.
// While the echo is no longer than the prefix, the channel acts as a multiplication by H[k] on
// each subcarrier; longer echoes leak one symbol into the next (ISI) and no one-tap equalizer
// can undo that.

import { fft } from './special.js';
import { constellation, encode, detect, noiseSigma } from './digital.js';
import { mulberry32, gaussian } from './rng.js';

export const SCHEMES = ['BPSK', 'QPSK', '16-QAM', '64-QAM'];

/** Data subcarriers for an N-point FFT: every bin except DC (0) and N/2. */
export function dataBins(N) {
  const out = [];
  for (let k = 1; k < N; k++) if (k !== N / 2) out.push(k);
  return out;
}

/** Inverse FFT scaled by √N, so the time samples have the same average power as the points. */
export function ifftUnitary(re, im) {
  const N = re.length, r = Float64Array.from(re), i = Float64Array.from(im, (v) => -v);
  fft(r, i);
  const s = 1 / Math.sqrt(N);
  return { re: r.map((v) => v * s), im: i.map((v) => -v * s) };
}

/** FFT scaled by 1/√N (the inverse of ifftUnitary). */
export function fftUnitary(re, im) {
  const N = re.length, r = Float64Array.from(re), i = Float64Array.from(im);
  fft(r, i);
  const s = 1 / Math.sqrt(N);
  return { re: r.map((v) => v * s), im: i.map((v) => v * s) };
}

/** Channel frequency response of h = δ[n] + g·δ[n − d] at the N bins. */
export function channelResponse(N, g, d) {
  return Array.from({ length: N }, (_, k) => { const a = -2 * Math.PI * k * d / N; return [1 + g * Math.cos(a), g * Math.sin(a)]; });
}

const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const m = b[0] * b[0] + b[1] * b[1] || 1e-30; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };

/**
 * Run the link. opts = { N, L, scheme, bits, minSymbols, gain, delay, ebN0Db, eq, seed }
 *   eq  'estimated' (from the preamble, as a real receiver must), 'ideal' (the true H[k]: what
 *       perfect channel knowledge would give), or 'none'
 * Returns everything the tab draws: per-symbol transmitted points X, received Y, equalized Z,
 * the true and estimated channel, the time-domain signals, received bits and errors.
 */
export function link({ N = 32, L = 8, scheme = 'QPSK', bits = '', minSymbols = 4, gain = 0, delay = 0, ebN0Db = 20, eq = 'estimated', seed = 1 }) {
  const cons = constellation(scheme), bins = dataBins(N), D = bins.length, perSym = D * cons.k;
  const rnd = mulberry32(seed * 977 + 3), gauss = gaussian(mulberry32(seed));
  const nSym = Math.max(minSymbols, Math.ceil(bits.length / perSym));
  // payload: the message, then seeded filler so every subcarrier of every symbol carries data
  let payload = bits;
  while (payload.length < nSym * perSym) payload += rnd() < 0.5 ? '1' : '0';
  // preamble: known QPSK points on every data subcarrier
  const q = constellation('QPSK'), pr = mulberry32(12345);
  const pre = bins.map(() => q.points[Math.floor(pr() * 4)]);
  const frames = [pre];
  for (let s = 0; s < nSym; s++) frames.push(encode(payload.slice(s * perSym, (s + 1) * perSym), cons).points);
  // transmitter: each frame → N bins → IFFT → cyclic prefix
  const symLen = N + L, tx = { re: new Float64Array(frames.length * symLen), im: new Float64Array(frames.length * symLen) };
  const X = frames.map((pts, f) => {
    const re = new Float64Array(N), im = new Float64Array(N);
    bins.forEach((k, j) => { re[k] = pts[j][0]; im[k] = pts[j][1]; });
    const t = ifftUnitary(re, im), o = f * symLen;
    for (let n = 0; n < L; n++) { tx.re[o + n] = t.re[N - L + n]; tx.im[o + n] = t.im[N - L + n]; }
    for (let n = 0; n < N; n++) { tx.re[o + L + n] = t.re[n]; tx.im[o + L + n] = t.im[n]; }
    return pts;
  });
  // channel: direct path plus an echo, then noise
  const sigma = noiseSigma(cons, ebN0Db), n = tx.re.length;
  const rx = { re: new Float64Array(n), im: new Float64Array(n) };
  for (let i = 0; i < n; i++) {
    rx.re[i] = tx.re[i] + (i >= delay ? gain * tx.re[i - delay] : 0) + sigma * gauss();
    rx.im[i] = tx.im[i] + (i >= delay ? gain * tx.im[i - delay] : 0) + sigma * gauss();
  }
  // receiver: drop the prefix, FFT, read the data bins
  const Y = frames.map((_, f) => {
    const o = f * symLen + L, re = rx.re.slice(o, o + N), im = rx.im.slice(o, o + N);
    const F = fftUnitary(re, im);
    return bins.map((k) => [F.re[k], F.im[k]]);
  });
  const H = channelResponse(N, gain, delay), Htrue = bins.map((k) => H[k]);
  const Hest = Y[0].map((y, j) => cdiv(y, pre[j]));
  const Huse = eq === 'ideal' ? Htrue : Hest;
  const Z = Y.slice(1).map((sym) => sym.map((y, j) => (eq === 'none' ? y : cdiv(y, Huse[j]))));
  const rxBits = Z.map((sym) => detect(sym, cons)).join('');
  const errPerSub = new Array(D).fill(0);
  let errors = 0;
  for (let s = 0; s < nSym; s++) for (let j = 0; j < D; j++) {
    const a = s * perSym + j * cons.k;
    for (let b = 0; b < cons.k; b++) if (payload[a + b] !== rxBits[a + b]) { errors++; errPerSub[j]++; }
  }
  return {
    cons, bins, X: X.slice(1), pre, Y: Y.slice(1), Z, Htrue, Hest, tx, rx, symLen, nSym, payload, rxBits,
    errors, nBits: nSym * perSym, errPerSub, sigma, isi: delay > L,
    msgErrors: [...bits].filter((b, i) => b !== rxBits[i]).length,
  };
}

/**
 * Dirichlet kernel: the spectrum of one subcarrier (a rectangular burst of N samples at bin k),
 * evaluated at continuous frequency f in bins. It is 1 at f = k and 0 at every other bin.
 */
export function subcarrierShape(f, k, N) {
  const x = f - k;
  if (Math.abs(x) < 1e-12) return 1;
  return Math.abs(Math.sin(Math.PI * x) / (N * Math.sin(Math.PI * x / N)));
}
