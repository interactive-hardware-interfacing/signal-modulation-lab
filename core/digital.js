// Digital modulation on the I/Q plane: Gray-coded constellations, text ↔ bits ↔ symbols,
// an AWGN channel with phase and frequency offset, nearest-point decisions, BER theory and
// simulation, and raised-cosine baseband waveforms for the I/Q and eye plots.

import { qfunc } from './special.js';
import { mulberry32, gaussian } from './rng.js';

export const SCHEMES = ['BPSK', 'QPSK', '8-PSK', '16-QAM'];

const gray = (n) => n ^ (n >> 1);
const bin = (n, k) => n.toString(2).padStart(k, '0');

/**
 * Constellation with unit average symbol energy.
 * Returns { scheme, k (bits/symbol), points: [[I, Q]], labels: ['00', ...] } where labels are
 * Gray coded: neighbouring points differ in one bit.
 */
export function constellation(scheme) {
  const points = [], labels = [];
  if (scheme === 'BPSK') {
    points.push([-1, 0], [1, 0]); labels.push('0', '1');
  } else if (scheme === 'QPSK' || scheme === '8-PSK') {
    const M = scheme === 'QPSK' ? 4 : 8, k = Math.log2(M), off = M === 4 ? Math.PI / 4 : 0;
    for (let i = 0; i < M; i++) {
      const a = 2 * Math.PI * i / M + off;
      points.push([Math.cos(a), Math.sin(a)]);
      labels.push(bin(gray(i), k));
    }
  } else if (scheme === '16-QAM') {
    const lv = [-3, -1, 1, 3], s = Math.sqrt(10);
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      points.push([lv[a] / s, lv[b] / s]);
      labels.push(bin(gray(a), 2) + bin(gray(b), 2));
    }
  } else throw new Error(`unknown scheme ${scheme}`);
  return { scheme, k: Math.log2(points.length), points, labels };
}

/** Printable ASCII only: anything else becomes '?'. Max length `max`. */
export function sanitizeText(str, max = 12) {
  return Array.from(str ?? '').slice(0, max).map((c) => {
    const code = c.charCodeAt(0);
    return code >= 32 && code <= 126 ? c : '?';
  }).join('');
}

export function textToBits(str) {
  return Array.from(str).map((c) => bin(c.charCodeAt(0) & 255, 8)).join('');
}

/** Bits back to characters, 8 at a time; non-printable bytes come back as their code. */
export function bitsToBytes(bits) {
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return out;
}

/** Group bits into symbols, padding the last group with zeros. Returns symbol indices. */
export function bitsToSymbols(bits, cons) {
  const { k, labels } = cons;
  let b = bits;
  while (b.length % k) b += '0';
  const idx = [];
  for (let i = 0; i < b.length; i += k) idx.push(labels.indexOf(b.slice(i, i + k)));
  return idx;
}

export function symbolsToBits(idx, cons) {
  return idx.map((i) => cons.labels[i]).join('');
}

/** Noise standard deviation per dimension for Es = 1: N₀ = 1 / (k · Eb/N₀). */
export function noiseSigma(cons, ebN0Db) {
  const N0 = 1 / (cons.k * Math.pow(10, ebN0Db / 10));
  return Math.sqrt(N0 / 2);
}

/**
 * Send symbol indices through the channel. Symbol n is rotated by phase + 2π·fo·n
 * (fo = carrier frequency offset in cycles per symbol), then complex Gaussian noise is added.
 */
export function channel(idx, cons, { ebN0Db, phaseDeg = 0, freqOffset = 0, gauss }) {
  const sig = noiseSigma(cons, ebN0Db);
  return idx.map((s, n) => {
    const [i, q] = cons.points[s];
    const a = phaseDeg * Math.PI / 180 + 2 * Math.PI * freqOffset * n;
    const c = Math.cos(a), sn = Math.sin(a);
    return [i * c - q * sn + sig * gauss(), i * sn + q * c + sig * gauss()];
  });
}

/** Nearest constellation point (minimum Euclidean distance). */
export function decide(rx, cons) {
  return rx.map(([x, y]) => {
    let best = 0, bd = Infinity;
    cons.points.forEach(([px, py], j) => {
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bd) { bd = d; best = j; }
    });
    return best;
  });
}

/**
 * Theoretical bit error rate with Gray coding.
 * BPSK, QPSK exact; 8-PSK and 16-QAM the standard nearest-neighbour approximations.
 */
export function berTheory(scheme, ebN0Db) {
  const x = Math.pow(10, ebN0Db / 10);
  if (scheme === 'BPSK' || scheme === 'QPSK') return qfunc(Math.sqrt(2 * x));
  if (scheme === '8-PSK') return (2 / 3) * qfunc(Math.sqrt(6 * x) * Math.sin(Math.PI / 8));
  if (scheme === '16-QAM') return 0.75 * qfunc(Math.sqrt(0.8 * x));
  throw new Error(`unknown scheme ${scheme}`);
}

/** Monte Carlo BER over random bits. Returns { nBits, bitErrors, ber, nSym, symErrors }. */
export function simulateBer(scheme, ebN0Db, { nBits = 24000, phaseDeg = 0, freqOffset = 0, seed = 7 } = {}) {
  const cons = constellation(scheme);
  const rnd = mulberry32(seed), gauss = gaussian(rnd);
  const nSym = Math.ceil(nBits / cons.k);
  const idx = Array.from({ length: nSym }, () => Math.floor(rnd() * cons.points.length));
  const dec = decide(channel(idx, cons, { ebN0Db, phaseDeg, freqOffset, gauss }), cons);
  let bitErrors = 0, symErrors = 0;
  for (let n = 0; n < nSym; n++) {
    if (dec[n] === idx[n]) continue;
    symErrors++;
    const a = cons.labels[idx[n]], b = cons.labels[dec[n]];
    for (let j = 0; j < cons.k; j++) if (a[j] !== b[j]) bitErrors++;
  }
  const total = nSym * cons.k;
  return { nBits: total, bitErrors, ber: bitErrors / total, nSym, symErrors };
}

/** Raised-cosine pulse, t in symbol periods, roll-off alpha. */
export function raisedCosine(t, alpha = 0.5) {
  if (Math.abs(t) < 1e-9) return 1;
  const sinc = Math.sin(Math.PI * t) / (Math.PI * t);
  const d = 1 - (2 * alpha * t) ** 2;
  if (Math.abs(d) < 1e-9) return (Math.PI / 4) * sinc; // limit at t = ±1/(2α)
  return sinc * Math.cos(Math.PI * alpha * t) / d;
}

/**
 * Pulse-shaped baseband for one component (0 = I, 1 = Q) of a symbol stream, `sps` samples per
 * symbol, raised-cosine pulses truncated at ±span symbols. Optional per-sample noise sigma.
 */
export function shapedBaseband(idx, cons, comp, { sps = 16, alpha = 0.5, span = 4, sigma = 0, gauss } = {}) {
  const n = idx.length * sps, out = new Float64Array(n);
  for (let s = 0; s < idx.length; s++) {
    const a = cons.points[idx[s]][comp];
    if (a === 0) continue;
    const c = s * sps;
    for (let j = Math.max(0, c - span * sps); j < Math.min(n, c + span * sps); j++) out[j] += a * raisedCosine((j - c) / sps, alpha);
  }
  if (sigma > 0) for (let j = 0; j < n; j++) out[j] += sigma * gauss();
  return out;
}

/** Slices of a shaped waveform two symbols long, centred on each sampling instant. */
export function eyeTraces(wave, sps, { skip = 4, count = 60 } = {}) {
  const out = [];
  for (let s = skip; out.length < count && (s + 1) * sps < wave.length; s++) {
    out.push(wave.slice(s * sps - sps, s * sps + sps + 1));
  }
  return out;
}

/**
 * Root-raised-cosine pulse, t in symbol periods, roll-off alpha. Two of them in cascade (the
 * transmit pulse and the receiver's matched filter) make a raised cosine: no ISI at the
 * sampling instants, and the receive filter passes only the signal's own bandwidth of noise.
 */
export function rootRaisedCosine(t, alpha = 0.35) {
  const a = alpha, pi = Math.PI;
  if (Math.abs(t) < 1e-9) return 1 - a + 4 * a / pi;
  if (a > 0 && Math.abs(Math.abs(t) - 1 / (4 * a)) < 1e-9) {
    return (a / Math.SQRT2) * ((1 + 2 / pi) * Math.sin(pi / (4 * a)) + (1 - 2 / pi) * Math.cos(pi / (4 * a)));
  }
  return (Math.sin(pi * t * (1 - a)) + 4 * a * t * Math.cos(pi * t * (1 + a))) / (pi * t * (1 - (4 * a * t) ** 2));
}

/** RRC filter taps over ±span symbols at sps samples per symbol, scaled to unit energy (Σh² = 1). */
export function rrcTaps(sps, alpha = 0.35, span = 8) {
  const n = 2 * span * sps + 1, h = new Float64Array(n);
  let e = 0;
  for (let i = 0; i < n; i++) { h[i] = rootRaisedCosine((i - span * sps) / sps, alpha); e += h[i] * h[i]; }
  const g = 1 / Math.sqrt(e);
  for (let i = 0; i < n; i++) h[i] *= g;
  return h;
}

/** Convolution of x with an odd-length, centred filter h, same length as x (no delay). */
export function convolveCentred(x, h) {
  const n = x.length, m = h.length, c = (m - 1) / 2, y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const j0 = Math.max(0, i - c), j1 = Math.min(n - 1, i + c);
    for (let j = j0; j <= j1; j++) s += x[j] * h[i - j + c];
    y[i] = s;
  }
  return y;
}

/**
 * A pulse-shaped link at baseband: symbols → RRC transmit pulses → phase/frequency offset →
 * white noise on every sample → (optionally) the RRC matched filter.
 * The taps have unit energy, so after the matched filter each symbol is back at its constellation
 * level at its sampling instant and the noise there has exactly the σ the constellation uses.
 * Returns { rawI, rawQ, mfI, mfQ, h0 }:
 *   raw*  what arrives, before any receive filter, divided by the pulse peak h0 so the symbol
 *         levels line up with the filtered trace (the noise is scaled by the same factor)
 *   mf*   after the matched filter
 */
export function rrcLink(idx, cons, { sps = 16, alpha = 0.35, span = 8, ebN0Db, phaseDeg = 0, freqOffset = 0, gauss }) {
  const h = rrcTaps(sps, alpha, span), c = span * sps, n = idx.length * sps;
  const txI = new Float64Array(n), txQ = new Float64Array(n);
  for (let s = 0; s < idx.length; s++) {
    const [a, b] = cons.points[idx[s]], k = s * sps;
    for (let j = Math.max(0, k - c); j <= Math.min(n - 1, k + c); j++) { const g = h[j - k + c]; txI[j] += a * g; txQ[j] += b * g; }
  }
  const sigma = noiseSigma(cons, ebN0Db);
  const rI = new Float64Array(n), rQ = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const ang = phaseDeg * Math.PI / 180 + 2 * Math.PI * freqOffset * (j / sps);
    const co = Math.cos(ang), si = Math.sin(ang);
    rI[j] = txI[j] * co - txQ[j] * si + sigma * gauss();
    rQ[j] = txI[j] * si + txQ[j] * co + sigma * gauss();
  }
  const h0 = h[c];
  return {
    rawI: rI.map((v) => v / h0), rawQ: rQ.map((v) => v / h0),
    mfI: convolveCentred(rI, h), mfQ: convolveCentred(rQ, h), h0,
  };
}

/**
 * The waveform receiver, sampled: symbols → RRC pulses → phase/frequency offset → white noise →
 * matched filter, evaluated only at the sampling instants k·sps + round(timing·sps).
 * timing is the sampling offset in symbols (0 = the ideal instant, ±0.5 = halfway to the next).
 * Returns the received points [[I, Q], ...], one per symbol, ready for decide().
 * At timing 0 this is statistically the same as channel(); away from 0, the neighbouring
 * symbols leak in (inter-symbol interference) and the cloud spreads.
 */
export function rrcReceive(idx, cons, { sps = 16, alpha = 0.35, span = 8, ebN0Db, phaseDeg = 0, freqOffset = 0, gauss, timing = 0 }) {
  const h = rrcTaps(sps, alpha, span), c = span * sps, n = idx.length * sps;
  const rI = new Float64Array(n), rQ = new Float64Array(n);
  for (let s = 0; s < idx.length; s++) {
    const [a, b] = cons.points[idx[s]], k = s * sps;
    for (let j = Math.max(0, k - c); j <= Math.min(n - 1, k + c); j++) { const g = h[j - k + c]; rI[j] += a * g; rQ[j] += b * g; }
  }
  const sigma = noiseSigma(cons, ebN0Db);
  for (let j = 0; j < n; j++) {
    const ang = phaseDeg * Math.PI / 180 + 2 * Math.PI * freqOffset * (j / sps);
    const co = Math.cos(ang), si = Math.sin(ang), i0 = rI[j], q0 = rQ[j];
    rI[j] = i0 * co - q0 * si + sigma * gauss();
    rQ[j] = i0 * si + q0 * co + sigma * gauss();
  }
  const off = Math.round(timing * sps), out = [];
  for (let s = 0; s < idx.length; s++) {
    const i = Math.min(n - 1, Math.max(0, s * sps + off));
    let yi = 0, yq = 0;
    for (let j = Math.max(0, i - c); j <= Math.min(n - 1, i + c); j++) { const g = h[i - j + c]; yi += rI[j] * g; yq += rQ[j] * g; }
    out.push([yi, yq]);
  }
  return out;
}

/** Monte Carlo BER through the waveform receiver (see rrcReceive), with a sampling offset. */
export function simulateBerWaveform(scheme, ebN0Db, { nBits = 24000, timing = 0, phaseDeg = 0, freqOffset = 0, seed = 7, sps = 16 } = {}) {
  const cons = constellation(scheme);
  const rnd = mulberry32(seed), gauss = gaussian(rnd);
  const nSym = Math.ceil(nBits / cons.k);
  const idx = Array.from({ length: nSym }, () => Math.floor(rnd() * cons.points.length));
  const dec = decide(rrcReceive(idx, cons, { sps, ebN0Db, phaseDeg, freqOffset, gauss, timing }), cons);
  let bitErrors = 0, symErrors = 0;
  // the first and last few symbols see a truncated filter: leave them out of the count
  const skip = 8, counted = nSym - 2 * skip;
  for (let n = skip; n < nSym - skip; n++) {
    if (dec[n] === idx[n]) continue;
    symErrors++;
    const a = cons.labels[idx[n]], b = cons.labels[dec[n]];
    for (let j = 0; j < cons.k; j++) if (a[j] !== b[j]) bitErrors++;
  }
  const total = counted * cons.k;
  return { nBits: total, bitErrors, ber: bitErrors / total, nSym: counted, symErrors };
}

/**
 * Passband signal s(t) = I(t) cos(2π f_c t) − Q(t) sin(2π f_c t) for a symbol stream, with
 * `cycles` carrier cycles per symbol. shape 'rect' holds each symbol for a whole period (as in
 * the EGRE 201 PSK demo); 'rc' uses raised-cosine pulses. Returns { t (symbols), I, Q, s }.
 */
export function passband(idx, cons, { sps = 32, cycles = 3, shape = 'rect', alpha = 0.35 } = {}) {
  const n = idx.length * sps;
  let I, Q;
  if (shape === 'rect') {
    I = new Float64Array(n); Q = new Float64Array(n);
    idx.forEach((s, k) => { I.fill(cons.points[s][0], k * sps, (k + 1) * sps); Q.fill(cons.points[s][1], k * sps, (k + 1) * sps); });
  } else {
    // centre the raised-cosine pulses mid-symbol so both shapes line up symbol for symbol
    const pad = [...idx];
    I = new Float64Array(n); Q = new Float64Array(n);
    for (let s = 0; s < pad.length; s++) {
      const [a, b] = cons.points[pad[s]], centre = s * sps + sps / 2;
      for (let j = Math.max(0, Math.floor(centre - 4 * sps)); j < Math.min(n, Math.ceil(centre + 4 * sps)); j++) {
        const g = raisedCosine((j - centre) / sps, alpha); I[j] += a * g; Q[j] += b * g;
      }
    }
  }
  const t = new Float64Array(n), s = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    t[j] = j / sps;
    const w = 2 * Math.PI * cycles * t[j];
    s[j] = I[j] * Math.cos(w) - Q[j] * Math.sin(w);
  }
  return { t, I, Q, s };
}
