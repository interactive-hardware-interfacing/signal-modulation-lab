// Digital modulation on the I/Q plane: Gray-coded constellations, text ↔ bits ↔ symbols,
// an AWGN channel with phase and frequency offset, nearest-point decisions, BER theory and
// simulation, and raised-cosine baseband waveforms for the I/Q and eye plots.

import { qfunc, erfc } from './special.js';
import { mulberry32, gaussian } from './rng.js';

export const SCHEMES = ['BPSK', 'QPSK', '8-PSK', '16-QAM', '64-QAM', '256-QAM', 'OOK', '4-ASK', 'DBPSK', 'π/4-DQPSK', 'O-QPSK'];

/** How the Digital tab groups them, and what each family needs from the receiver. */
export const FAMILIES = [
  ['Phase (PSK)', ['BPSK', 'QPSK', '8-PSK']],
  ['Amplitude and phase (QAM)', ['16-QAM', '64-QAM', '256-QAM']],
  ['Amplitude only (ASK)', ['OOK', '4-ASK']],
  ['Differential (no carrier phase needed)', ['DBPSK', 'π/4-DQPSK']],
  ['Offset (envelope never through zero)', ['O-QPSK']],
];

const gray = (n) => n ^ (n >> 1);
const bin = (n, k) => n.toString(2).padStart(k, '0');

/**
 * Constellation with unit average symbol energy.
 * Returns { scheme, k (bits/symbol), points: [[I, Q]], labels: ['00', ...], differential, qOffset }
 * where labels are Gray coded: neighbouring points differ in one bit.
 *   differential  bits ride on the phase change between symbols, not on the point itself
 *                 (DBPSK: 0 or 180°; π/4-DQPSK: ±45° or ±135°); points are where the symbols land
 *   qOffset       O-QPSK: the Q branch is sent half a symbol after the I branch
 */
export function constellation(scheme) {
  const points = [], labels = [];
  const extra = { differential: false, qOffset: 0 };
  if (scheme === 'BPSK' || scheme === 'DBPSK') {
    points.push([-1, 0], [1, 0]); labels.push('0', '1');
    if (scheme === 'DBPSK') extra.differential = true;
  } else if (scheme === 'π/4-DQPSK') {
    for (let i = 0; i < 8; i++) { const a = 2 * Math.PI * i / 8; points.push([Math.cos(a), Math.sin(a)]); }
    labels.push('00', '01', '11', '10'); // the four phase changes +45°, +135°, −135°, −45° (Gray)
    extra.differential = true;
    return { scheme, k: 2, points, labels, ...extra };
  } else if (scheme === 'OOK') {
    points.push([0, 0], [Math.SQRT2, 0]); labels.push('0', '1'); // average energy 1
  } else if (scheme === '4-ASK') {
    const a = 1 / Math.sqrt(3.5); // levels 0, a, 2a, 3a: average energy (0+1+4+9)/4 · a² = 1
    for (let i = 0; i < 4; i++) { points.push([i * a, 0]); labels.push(bin(gray(i), 2)); }
  } else if (scheme === '64-QAM' || scheme === '256-QAM') {
    const M = scheme === '64-QAM' ? 64 : 256, L = Math.sqrt(M), h = Math.log2(L), s = Math.sqrt(2 * (M - 1) / 3);
    for (let a = 0; a < L; a++) for (let b = 0; b < L; b++) {
      points.push([(2 * a - L + 1) / s, (2 * b - L + 1) / s]);
      labels.push(bin(gray(a), h) + bin(gray(b), h));
    }
  } else if (scheme === 'QPSK' || scheme === '8-PSK' || scheme === 'O-QPSK') {
    if (scheme === 'O-QPSK') extra.qOffset = 0.5;
    const M = scheme === '8-PSK' ? 8 : 4, k = Math.log2(M), off = M === 4 ? Math.PI / 4 : 0;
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
  return { scheme, k: Math.log2(points.length), points, labels, ...extra };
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
/**
 * Exact bit error rate of Gray-coded L-level PAM with levels `lev` (ascending) carrying the
 * integer labels `lab`, midpoint thresholds, and Gaussian noise of standard deviation sigma.
 * Sums P(decide j | sent i) · (bits that differ) over every pair: no approximation.
 */
export function pamBerExact(lev, lab, sigma, bitsPerLevel) {
  const L = lev.length, th = [-Infinity];
  for (let i = 0; i < L - 1; i++) th.push((lev[i] + lev[i + 1]) / 2);
  th.push(Infinity);
  const tail = (v) => (v === Infinity ? 0 : v === -Infinity ? 1 : qfunc(v)); // P(noise > v·σ)
  let errs = 0;
  for (let i = 0; i < L; i++) {
    for (let j = 0; j < L; j++) {
      if (i === j) continue;
      const pij = tail((th[j] - lev[i]) / sigma) - tail((th[j + 1] - lev[i]) / sigma);
      let d = lab[i] ^ lab[j], h = 0;
      while (d) { h += d & 1; d >>= 1; }
      errs += pij * h;
    }
  }
  return errs / (L * bitsPerLevel);
}

const grayInt = (n) => n ^ (n >> 1);

/**
 * Exact symbol-to-sector probabilities for M-PSK: the received phase about the sent point has
 * density p(θ) = e^{−γ}/2π + (√γ cos θ / 2√π) e^{−γ sin²θ} erfc(−√γ cos θ), γ = E_s/N₀;
 * integrated (Simpson) over each decision sector.
 */
export function pskSectorProbs(M, esN0) {
  const g = esN0, sg = Math.sqrt(g);
  const pdf = (th) => { const c = Math.cos(th), sn = Math.sin(th); return Math.exp(-g) / (2 * Math.PI) + (sg * c / (2 * Math.sqrt(Math.PI))) * Math.exp(-g * sn * sn) * erfc(-sg * c); };
  const out = new Float64Array(M), w = 2 * Math.PI / M, n = 400;
  for (let j = 0; j < M; j++) {
    const a = j * w - w / 2, h = w / n;
    let s = pdf(a) + pdf(a + w);
    for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * pdf(a + i * h);
    out[j] = s * h / 3;
  }
  return out;
}

/**
 * Theoretical bit error rate against E_b/N₀ (dB) on an AWGN channel, Gray coded, for the
 * constellations this file builds. Every scheme is exact (no nearest-neighbour approximation):
 *   BPSK, QPSK, O-QPSK   Q(√(2E_b/N₀))                    (the offset does not change the BER)
 *   8-PSK                sector probabilities from the phase density, weighted by bit distance
 *   square M-QAM, 4-ASK  exact Gray-PAM sums of Q functions, one axis at a time
 *   OOK                  Q(√(E_b/N₀)), threshold half way, E_b the average energy per bit
 *   DBPSK                ½ e^{−E_b/N₀}
 *   π/4-DQPSK            Q₁(a, b) − ½ I₀(ab) e^{−(a²+b²)/2}
 */
export function berTheory(scheme, ebN0Db) {
  const x = Math.pow(10, ebN0Db / 10);
  if (scheme === 'BPSK' || scheme === 'QPSK' || scheme === 'O-QPSK') return qfunc(Math.sqrt(2 * x));
  if (scheme === '8-PSK') {
    const p = pskSectorProbs(8, 3 * x);
    let s = 0;
    for (let j = 1; j < 8; j++) { let d = grayInt(0) ^ grayInt(j), h = 0; while (d) { h += d & 1; d >>= 1; } s += p[j] * h; }
    return s / 3;
  }
  if (scheme === '16-QAM' || scheme === '64-QAM' || scheme === '256-QAM') {
    const M = +scheme.split('-')[0], L = Math.round(Math.sqrt(M)), k = Math.log2(M);
    const lev = Array.from({ length: L }, (_, i) => 2 * i - L + 1), lab = lev.map((_, i) => grayInt(i));
    const es = 2 * (L * L - 1) / 3, eb = es / k, sigma = Math.sqrt(eb / (2 * x));
    return pamBerExact(lev, lab, sigma, k / 2);
  }
  if (scheme === 'OOK') return qfunc(Math.sqrt(x));
  if (scheme === '4-ASK') {
    const lev = [0, 1, 2, 3], lab = lev.map(grayInt), eb = 3.5 / 2, sigma = Math.sqrt(eb / (2 * x));
    return pamBerExact(lev, lab, sigma, 2);
  }
  if (scheme === 'DBPSK') return 0.5 * Math.exp(-x);
  if (scheme === 'π/4-DQPSK') {
    const a = Math.sqrt(2 * x * (1 - Math.SQRT1_2)), b = Math.sqrt(2 * x * (1 + Math.SQRT1_2));
    return Math.max(0, marcumQ1(a, b) - 0.5 * besselI0e(a * b) * Math.exp(-((b - a) ** 2) / 2));
  }
  throw new Error(`unknown scheme ${scheme}`);
}

/**
 * The familiar nearest-neighbour approximations, kept for comparison (the About page and the
 * bench show how far they drift at low E_b/N₀): 8-PSK (2/3)Q(√(6x) sin π/8); square M-QAM
 * (4/k)(1 − 1/√M) Q(√(3k x/(M−1))); 4-ASK ¾ Q(√(x/3.5)). Other schemes: the exact value.
 */
export function berNearestNeighbour(scheme, ebN0Db) {
  const x = Math.pow(10, ebN0Db / 10);
  if (scheme === '8-PSK') return (2 / 3) * qfunc(Math.sqrt(6 * x) * Math.sin(Math.PI / 8));
  if (scheme === '16-QAM' || scheme === '64-QAM' || scheme === '256-QAM') {
    const M = +scheme.split('-')[0], k = Math.log2(M);
    return (4 / k) * (1 - 1 / Math.sqrt(M)) * qfunc(Math.sqrt(3 * k / (M - 1) * x));
  }
  if (scheme === '4-ASK') return 0.75 * qfunc(Math.sqrt(x / 3.5));
  return berTheory(scheme, ebN0Db);
}

/** Exponentially scaled modified Bessel function I₀(z)·e^{−z}, z ≥ 0. */
export function besselI0e(z) {
  if (z < 15) {
    let term = 1, sum = 1;
    for (let j = 1; j < 200; j++) { term *= (z / 2) ** 2 / (j * j); sum += term; if (term < 1e-17 * sum) break; }
    return sum * Math.exp(-z);
  }
  // asymptotic series
  let s = 1, t = 1;
  for (let j = 1; j < 8; j++) { t *= ((2 * j - 1) ** 2) / (8 * z * j); s += t; }
  return s / Math.sqrt(2 * Math.PI * z);
}

/**
 * Marcum Q-function Q₁(a, b) = ∫_b^∞ x e^{−(x² + a²)/2} I₀(ax) dx, by Simpson's rule on the tail
 * (written with the scaled Bessel function, so nothing overflows), for b ≥ 0.
 */
export function marcumQ1(a, b) {
  const f = (x) => x * Math.exp(-((x - a) ** 2) / 2) * besselI0e(a * x);
  const lo = b, hi = Math.max(b, a) + 40, n = 4000, h = (hi - lo) / n;
  let s = f(lo) + f(hi);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(lo + i * h);
  return Math.min(1, s * h / 3);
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

// ---- modems: bits in, transmitted points out; received samples in, bits out ----------------
// Coherent schemes map each group of k bits to a constellation point. Differential schemes put
// the bits in the phase change from one symbol to the next, after a reference symbol, so the
// receiver never needs to know the carrier's absolute phase.

const DQPSK_STEP = { '00': Math.PI / 4, '01': 3 * Math.PI / 4, '11': -3 * Math.PI / 4, '10': -Math.PI / 4 };

/**
 * Bits → transmitted points [[I, Q]]. Returns { points, bitsPerSymbol: [[start, end]] } where
 * bitsPerSymbol[n] is the range of bits carried by symbol n (empty for a differential reference).
 */
export function encode(bits, cons) {
  const k = cons.k;
  let b = bits; while (b.length % k) b += '0';
  const points = [], spans = [];
  if (!cons.differential) {
    for (let i = 0; i < b.length; i += k) { points.push(cons.points[cons.labels.indexOf(b.slice(i, i + k))]); spans.push([i, i + k]); }
    return { points, spans, nBits: b.length };
  }
  let ph = 0;
  points.push([1, 0]); spans.push([0, 0]); // reference symbol
  for (let i = 0; i < b.length; i += k) {
    ph += cons.scheme === 'DBPSK' ? (b[i] === '1' ? Math.PI : 0) : DQPSK_STEP[b.slice(i, i + 2)];
    points.push([Math.cos(ph), Math.sin(ph)]); spans.push([i, i + k]);
  }
  return { points, spans, nBits: b.length };
}

/** Received samples → bits (nearest point, or the nearest allowed phase change). */
export function detect(rx, cons) {
  if (!cons.differential) return symbolsToBits(decide(rx, cons), cons);
  let out = '';
  for (let n = 1; n < rx.length; n++) {
    const [a, b] = rx[n], [c, d] = rx[n - 1];
    const dphi = Math.atan2(b * c - a * d, a * c + b * d); // angle of r[n]·conj(r[n−1])
    if (cons.scheme === 'DBPSK') out += Math.abs(dphi) > Math.PI / 2 ? '1' : '0';
    else {
      let best = '00', bd = Infinity;
      for (const [lab, st] of Object.entries(DQPSK_STEP)) { const e = Math.abs(Math.atan2(Math.sin(dphi - st), Math.cos(dphi - st))); if (e < bd) { bd = e; best = lab; } }
      out += best;
    }
  }
  return out;
}

/**
 * The waveform receiver for any list of points: RRC pulses (Q branch delayed by qOffset symbols
 * for O-QPSK) → phase/frequency offset → white noise → matched filter, sampled at
 * n·sps + timing·sps (I) and n·sps + (qOffset + timing)·sps (Q). sigma is the noise per dimension.
 */
export function receivePoints(points, { sps = 16, alpha = 0.35, span = 8, sigma, phaseDeg = 0, freqOffset = 0, gauss, timing = 0, qOffset = 0 }) {
  const h = rrcTaps(sps, alpha, span), c = span * sps, qo = Math.round(qOffset * sps);
  const n = points.length * sps + qo, rI = new Float64Array(n), rQ = new Float64Array(n);
  points.forEach(([a, b], s) => {
    const k = s * sps;
    for (let j = Math.max(0, k - c); j <= Math.min(n - 1, k + c); j++) rI[j] += a * h[j - k + c];
    const kq = k + qo;
    for (let j = Math.max(0, kq - c); j <= Math.min(n - 1, kq + c); j++) rQ[j] += b * h[j - kq + c];
  });
  for (let j = 0; j < n; j++) {
    const ang = phaseDeg * Math.PI / 180 + 2 * Math.PI * freqOffset * (j / sps);
    const co = Math.cos(ang), si = Math.sin(ang), i0 = rI[j], q0 = rQ[j];
    rI[j] = i0 * co - q0 * si + sigma * gauss();
    rQ[j] = i0 * si + q0 * co + sigma * gauss();
  }
  const mf = (x, i) => { i = Math.min(n - 1, Math.max(0, i)); let y = 0; for (let j = Math.max(0, i - c); j <= Math.min(n - 1, i + c); j++) y += x[j] * h[i - j + c]; return y; };
  const off = Math.round(timing * sps);
  return points.map((_, s) => [mf(rI, s * sps + off), mf(rQ, s * sps + qo + off)]);
}

/** Monte Carlo BER for any scheme through the waveform receiver. */
export function simulateBerModem(scheme, ebN0Db, { nBits = 24000, timing = 0, phaseDeg = 0, freqOffset = 0, seed = 7, sps = 16 } = {}) {
  const cons = constellation(scheme), rnd = mulberry32(seed), gauss = gaussian(rnd);
  let bits = ''; for (let i = 0; i < nBits; i++) bits += rnd() < 0.5 ? '1' : '0';
  const tx = encode(bits, cons);
  const rx = receivePoints(tx.points, { sps, sigma: noiseSigma(cons, ebN0Db), phaseDeg, freqOffset, gauss, timing, qOffset: cons.qOffset });
  const got = detect(rx, cons);
  // leave out the first and last 8 symbols, where the filter is truncated
  const skip = 8 * cons.k, from = skip + (cons.differential ? cons.k : 0), to = tx.nBits - skip;
  let e = 0; for (let i = from; i < to; i++) if (got[i] !== bits[i]) e++;
  return { nBits: to - from, bitErrors: e, ber: e / (to - from) };
}

/** RRC-shaped transmitted baseband for a list of points (for the I/Q trajectory). */
export function shapedPoints(points, { sps = 16, alpha = 0.35, span = 8, qOffset = 0 } = {}) {
  const h = rrcTaps(sps, alpha, span), c = span * sps, qo = Math.round(qOffset * sps), h0 = h[c];
  const n = points.length * sps + qo, I = new Float64Array(n), Q = new Float64Array(n);
  points.forEach(([a, b], s) => {
    const k = s * sps;
    for (let j = Math.max(0, k - c); j <= Math.min(n - 1, k + c); j++) I[j] += a * h[j - k + c] / h0;
    const kq = k + qo;
    for (let j = Math.max(0, kq - c); j <= Math.min(n - 1, kq + c); j++) Q[j] += b * h[j - kq + c] / h0;
  });
  return { I, Q };
}

/**
 * The received I branch as a waveform, before and after the matched filter (for the eye
 * diagram), for any list of points. Same link as receivePoints. raw is divided by the pulse
 * peak so symbol levels line up with the filtered trace.
 */
export function linkWaveform(points, { sps = 16, alpha = 0.35, span = 8, sigma, phaseDeg = 0, freqOffset = 0, gauss, qOffset = 0 }) {
  const h = rrcTaps(sps, alpha, span), c = span * sps, qo = Math.round(qOffset * sps);
  const n = points.length * sps + qo, rI = new Float64Array(n), rQ = new Float64Array(n);
  points.forEach(([a, b], s) => {
    const k = s * sps, kq = k + qo;
    for (let j = Math.max(0, k - c); j <= Math.min(n - 1, k + c); j++) rI[j] += a * h[j - k + c];
    for (let j = Math.max(0, kq - c); j <= Math.min(n - 1, kq + c); j++) rQ[j] += b * h[j - kq + c];
  });
  const I = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const ang = phaseDeg * Math.PI / 180 + 2 * Math.PI * freqOffset * (j / sps);
    I[j] = rI[j] * Math.cos(ang) - rQ[j] * Math.sin(ang) + sigma * gauss();
    gauss(); // keep the noise stream aligned with receivePoints (one draw for Q)
  }
  return { rawI: I.map((v) => v / h[c]), mfI: convolveCentred(I, h) };
}

/**
 * Passband s(t) = I cos(2π f_c t) − Q sin(2π f_c t) for a list of points, `cycles` carrier
 * cycles per symbol; shape 'rect' (as in the EGRE 201 PSK demo) or 'rc' (raised cosine, centred
 * mid-symbol). O-QPSK's Q branch is delayed by qOffset symbols.
 */
export function passbandPoints(points, { sps = 32, cycles = 3, shape = 'rect', alpha = 0.35, qOffset = 0 } = {}) {
  const n = points.length * sps, I = new Float64Array(n), Q = new Float64Array(n), qo = Math.round(qOffset * sps);
  points.forEach(([a, b], s) => {
    if (shape === 'rect') {
      for (let j = s * sps; j < (s + 1) * sps; j++) I[j] = a;
      for (let j = s * sps + qo; j < Math.min(n, (s + 1) * sps + qo); j++) Q[j] = b;
    } else {
      const ci = s * sps + sps / 2, cq = ci + qo;
      for (let j = Math.max(0, Math.floor(ci - 4 * sps)); j < Math.min(n, Math.ceil(ci + 4 * sps)); j++) I[j] += a * raisedCosine((j - ci) / sps, alpha);
      for (let j = Math.max(0, Math.floor(cq - 4 * sps)); j < Math.min(n, Math.ceil(cq + 4 * sps)); j++) Q[j] += b * raisedCosine((j - cq) / sps, alpha);
    }
  });
  const t = new Float64Array(n), s = new Float64Array(n);
  for (let j = 0; j < n; j++) { t[j] = j / sps; const w = 2 * Math.PI * cycles * t[j]; s[j] = I[j] * Math.cos(w) - Q[j] * Math.sin(w); }
  return { t, I, Q, s };
}
