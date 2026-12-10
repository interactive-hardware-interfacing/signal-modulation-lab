// Spread spectrum, two ways.
//
// DSSS (direct sequence: 802.11b, GPS, Zigbee). Every bit is multiplied by a fast pseudo-noise
// (PN) code of N_c chips, which spreads it over N_c times the bandwidth. The receiver multiplies
// by the same code and adds up over the bit (despreading): the wanted signal collapses back into
// its narrow band, while a narrowband jammer gets spread out instead, so only about 1/N_c of
// it lands on the bit decision. That factor is the processing gain, 10 log₁₀ N_c dB. Against
// white noise, spreading gains nothing: the same energy per bit meets the same noise density.
//
// LoRa (chirp spread spectrum). Each symbol of SF bits is a chirp sweeping the whole band,
// started at one of 2^SF frequencies and wrapping round. The receiver multiplies by a
// down-chirp ("dechirping"), which turns the symbol into a single tone, and takes an FFT: the
// strongest bin is the symbol. Because the FFT gathers all 2^SF samples into one bin, it works
// with the signal well below the noise.

import { fft } from './special.js';
import { mulberry32, gaussian } from './rng.js';
import { qfunc } from './special.js';

// ---- PN codes --------------------------------------------------------------------------------

export const CODES = [
  ['barker11', 'Barker 11 (802.11b)'],
  ['m7', 'm-sequence, 7 chips'],
  ['m15', 'm-sequence, 15 chips'],
  ['m31', 'm-sequence, 31 chips'],
  ['m63', 'm-sequence, 63 chips'],
];

/** Maximal-length sequence from a Fibonacci LFSR; taps are the feedback positions (1-based). */
export function mSequence(nBits, taps) {
  let state = (1 << nBits) - 1;
  const out = [];
  for (let i = 0; i < (1 << nBits) - 1; i++) {
    out.push(state & 1 ? 1 : -1);
    let fb = 0; for (const t of taps) fb ^= (state >> (nBits - t)) & 1;
    state = (state >> 1) | (fb << (nBits - 1));
  }
  return out;
}

/** The chips of a code, as ±1. */
export function code(name) {
  switch (name) {
    case 'barker11': return [1, -1, 1, 1, -1, 1, 1, 1, -1, -1, -1];
    case 'm7': return mSequence(3, [3, 2]);
    case 'm15': return mSequence(4, [4, 3]);
    case 'm31': return mSequence(5, [5, 3]);
    case 'm63': return mSequence(6, [6, 5]);
    default: throw new Error(`unknown code ${name}`);
  }
}

/** Periodic autocorrelation R[τ] = Σ c[n] c[n+τ mod N], τ = 0..N−1. */
export function autocorrelation(c) {
  const N = c.length;
  return Array.from({ length: N }, (_, t) => c.reduce((s, v, n) => s + v * c[(n + t) % N], 0));
}

// ---- DSSS link -------------------------------------------------------------------------------

/**
 * Send bits (string) with or without spreading, over AWGN plus a narrowband jammer.
 * opts = { chips: ±1 array (or null for no spreading), spc, ebN0Db, jsDb, jamFreq, seed }
 *   spc      samples per chip (with spreading) — without spreading the bit has the same duration
 *   jsDb     jammer-to-signal power ratio; jamFreq in cycles per bit, offset from the carrier
 * Returns { tx, rx, jam, corr (per-bit correlator outputs), rxBits, errors, spb }.
 */
export function dsssLink(bits, { chips, Nc, spc = 4, ebN0Db, jsDb = -100, jamFreq = 0.3, seed = 1 }) {
  const n = Nc ?? chips.length, spb = n * spc, N = bits.length * spb;
  const g = gaussian(mulberry32(seed)), rp = mulberry32(seed + 99);
  const sigma = Math.sqrt(spb / (2 * Math.pow(10, ebN0Db / 10)));      // E_b = spb (unit amplitude)
  const aj = Math.sqrt(2 * Math.pow(10, jsDb / 10)), ph = 2 * Math.PI * rp(); // tone power J = aj²/2
  const tx = new Float64Array(N), jam = new Float64Array(N), rx = new Float64Array(N);
  for (let b = 0; b < bits.length; b++) {
    const d = bits[b] === '1' ? 1 : -1;
    for (let j = 0; j < spb; j++) {
      const i = b * spb + j, chip = chips ? chips[Math.floor(j / spc)] : 1;
      tx[i] = d * chip;
      jam[i] = aj * Math.cos(2 * Math.PI * jamFreq * i / spb + ph);
      rx[i] = tx[i] + jam[i] + sigma * g();
    }
  }
  const corr = [];
  let out = '', errors = 0;
  for (let b = 0; b < bits.length; b++) {
    let s = 0;
    for (let j = 0; j < spb; j++) s += rx[b * spb + j] * (chips ? chips[Math.floor(j / spc)] : 1);
    corr.push(s / spb);
    const bit = s > 0 ? '1' : '0';
    out += bit; if (bit !== bits[b]) errors++;
  }
  return { tx, rx, jam, corr, rxBits: out, errors, spb };
}

/**
 * BER with the jammer treated as extra Gaussian noise after the correlator:
 *   P_b = Q( √( 2 / (N₀/E_b + (J/S) · G) ) ),  G = how much of the jammer power survives,
 * G = 1/N_c with spreading (the processing gain) and about 1 without it, for a jammer inside the
 * narrowband signal's band. The simulated points in the tab show where this approximation holds.
 */
export function dsssBerApprox(ebN0Db, jsDb, Nc) {
  const ebn0 = Math.pow(10, ebN0Db / 10), js = Math.pow(10, jsDb / 10);
  return qfunc(Math.sqrt(2 / (1 / ebn0 + js / Nc)));
}

/** Power spectrum (dB, peak of the strongest of the given signals = 0) by averaged periodograms. */
export function psdDb(signals, { seg = 512 } = {}) {
  const w = Float64Array.from({ length: seg }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (seg - 1)));
  const out = signals.map((x) => {
    const P = new Float64Array(seg);
    let count = 0;
    for (let s = 0; s + seg <= x.length; s += seg / 2) {
      const re = new Float64Array(seg), im = new Float64Array(seg);
      for (let i = 0; i < seg; i++) re[i] = x[s + i] * w[i];
      fft(re, im);
      for (let k = 0; k < seg; k++) P[k] += re[k] ** 2 + im[k] ** 2;
      count++;
    }
    return P.map((v) => v / Math.max(count, 1));
  });
  const peak = Math.max(...out.map((P) => Math.max(...P)), 1e-30);
  // two-sided, centred: bins −seg/2 .. seg/2−1 in cycles per sample
  return out.map((P) => {
    const f = [], db = [];
    for (let k = -seg / 2; k < seg / 2; k++) { f.push(k / seg); db.push(10 * Math.log10(Math.max(P[(k + seg) % seg] / peak, 1e-12))); }
    return { f, db };
  });
}

// ---- LoRa chirps -------------------------------------------------------------------------------

/** One LoRa symbol s (0 ≤ s < 2^SF) as complex baseband, 2^SF samples (one per chip). */
export function chirpSymbol(s, SF) {
  const M = 1 << SF, re = new Float64Array(M), im = new Float64Array(M);
  for (let n = 0; n < M; n++) {
    const ph = 2 * Math.PI * (n * n / (2 * M) + (s / M - 0.5) * n);
    re[n] = Math.cos(ph); im[n] = Math.sin(ph);
  }
  return { re, im };
}

/** Dechirp (multiply by the conjugate base up-chirp) and FFT. Returns |X[k]|² and the best bin. */
export function dechirp(re, im, SF) {
  const M = 1 << SF, base = chirpSymbol(0, SF), r = new Float64Array(M), i = new Float64Array(M);
  for (let n = 0; n < M; n++) { r[n] = re[n] * base.re[n] + im[n] * base.im[n]; i[n] = im[n] * base.re[n] - re[n] * base.im[n]; }
  fft(r, i);
  const p = new Float64Array(M);
  let best = 0;
  for (let k = 0; k < M; k++) { p[k] = r[k] ** 2 + i[k] ** 2; if (p[k] > p[best]) best = k; }
  return { power: p, symbol: best };
}

/** Bits → LoRa symbols, SF bits each (plain binary; real LoRa adds Gray coding, interleaving and FEC). */
export function bitsToChirps(bits, SF) {
  let b = bits; while (b.length % SF) b += '0';
  const out = [];
  for (let i = 0; i < b.length; i += SF) out.push(parseInt(b.slice(i, i + SF), 2));
  return out;
}

export function chirpsToBits(syms, SF) {
  return syms.map((s) => s.toString(2).padStart(SF, '0')).join('');
}

/**
 * Send symbols at a given SNR (signal power over noise power in the whole band, per sample:
 * the way LoRa data sheets quote it). Returns { rx: [{re, im}], dec: [symbols], spectra }.
 */
export function loraLink(symbols, { SF, snrDb, seed = 1 }) {
  const g = gaussian(mulberry32(seed)), sigma = Math.sqrt(1 / (2 * Math.pow(10, snrDb / 10)));
  const rx = [], dec = [], spectra = [];
  for (const s of symbols) {
    const c = chirpSymbol(s, SF);
    const re = c.re.map((v) => v + sigma * g()), im = c.im.map((v) => v + sigma * g());
    const d = dechirp(re, im, SF);
    rx.push({ re, im }); dec.push(d.symbol); spectra.push(d.power);
  }
  return { rx, dec, spectra, sigma };
}

/** Monte Carlo symbol error rate for one SF and SNR. */
export function loraSer(SF, snrDb, { n = 200, seed = 1 } = {}) {
  const r = mulberry32(seed * 31 + SF), M = 1 << SF;
  const syms = Array.from({ length: n }, () => Math.floor(r() * M));
  const L = loraLink(syms, { SF, snrDb, seed });
  return L.dec.filter((d, i) => d !== syms[i]).length / n;
}

/**
 * Symbol error rate against SNR for SF 7–10, precomputed with loraSer(sf, snr, { n: SF ≥ 10 ? 80 : 120, seed: 3 })
 * so the tab opens instantly; bench/tests/spread.js recomputes entries and checks they still match.
 */
export const LORA_SER_TABLE = {
  7: [[-26, 0.98333], [-24, 0.95833], [-22, 0.93333], [-20, 0.91667], [-18, 0.85], [-16, 0.70833], [-14, 0.44167], [-12, 0.24167], [-10, 0.05833], [-8, 0], [-6, 0], [-4, 0], [-2, 0]],
  8: [[-26, 1], [-24, 1], [-22, 0.94167], [-20, 0.88333], [-18, 0.65], [-16, 0.33333], [-14, 0.10833], [-12, 0], [-10, 0], [-8, 0], [-6, 0], [-4, 0], [-2, 0]],
  9: [[-26, 0.95833], [-24, 0.9], [-22, 0.8], [-20, 0.64167], [-18, 0.33333], [-16, 0.08333], [-14, 0.00833], [-12, 0], [-10, 0], [-8, 0], [-6, 0], [-4, 0], [-2, 0]],
  10: [[-26, 0.9375], [-24, 0.7875], [-22, 0.5], [-20, 0.1875], [-18, 0.025], [-16, 0.0125], [-14, 0], [-12, 0], [-10, 0], [-8, 0], [-6, 0], [-4, 0], [-2, 0]],
};
