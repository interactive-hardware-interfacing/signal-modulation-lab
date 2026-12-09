// GFSK (Gaussian frequency-shift keying), the modulation of the nRF24L01 and Bluetooth, ported
// from the EGRE 201 MATLAB demos (gfsk_example.m, gfsk_fm_example.m, demodulation_example.m):
//
//   text → 8-bit ASCII (MSB first) → NRZ ±1 → Gaussian low-pass (BT) → f_i = f_c + Δf·shaped
//        → phase-continuous carrier → + white noise → quadrature discriminator → low-pass
//        → slice each bit at an adjustable point → bits → text
//
// One difference from the MATLAB: the Gaussian filter uses the standard width
//   σ = √(ln 2) / (2π BT) · T_b,
// which puts its −3 dB point exactly at B = BT / T_b. The MATLAB used √(ln 2 / 2), a √2 narrower
// filter, so its "BT = 0.5" behaved like BT ≈ 0.71. bench/tests/gfsk.js checks the −3 dB point.
//
// Plain FSK is the limit of no smoothing (BT → ∞); pass BT = Infinity.

import { textToBits, bitsToBytes } from './digital.js';
import { fft } from './special.js';

/** Gaussian pulse-shaping taps for `spb` samples per bit, unit DC gain (Σ = 1). */
export function gaussianTaps(spb, BT) {
  const sigma = Math.sqrt(Math.log(2)) / (2 * Math.PI * BT) * spb; // in samples
  const half = Math.ceil(Math.max(spb, 4 * sigma));
  const h = new Float64Array(2 * half + 1);
  let s = 0;
  for (let i = 0; i < h.length; i++) { const n = i - half; h[i] = Math.exp(-0.5 * (n / sigma) ** 2); s += h[i]; }
  for (let i = 0; i < h.length; i++) h[i] /= s;
  return h;
}

/** Centred FIR filtering, same length as x, edges held at the end values (no start-up dip). */
export function filterHold(x, h) {
  const n = x.length, c = (h.length - 1) / 2, y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < h.length; k++) { const j = Math.min(n - 1, Math.max(0, i - c + k)); s += x[j] * h[h.length - 1 - k]; }
    y[i] = s;
  }
  return y;
}

/** Windowed-sinc (Blackman) low-pass taps, cutoff in Hz, odd length, unit DC gain. */
export function lowpassTaps(cutoff, fs, len) {
  const L = len | 1, c = (L - 1) / 2, h = new Float64Array(L), fcN = cutoff / fs;
  let s = 0;
  for (let i = 0; i < L; i++) {
    const n = i - c;
    const sinc = n === 0 ? 2 * fcN : Math.sin(2 * Math.PI * fcN * n) / (Math.PI * n);
    const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (L - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (L - 1));
    h[i] = sinc * w; s += h[i];
  }
  for (let i = 0; i < L; i++) h[i] /= s;
  return h;
}

/** NRZ: bit 1 → +1, bit 0 → −1, `spb` samples each. bits is a '0'/'1' string or array. */
export function nrz(bits, spb) {
  const b = typeof bits === 'string' ? Array.from(bits, Number) : bits;
  const x = new Float64Array(b.length * spb);
  b.forEach((v, k) => x.fill(v ? 1 : -1, k * spb, (k + 1) * spb));
  return x;
}

/**
 * Modulate. opts = { spb, Rb, fc, df, BT }; fs = spb·Rb.
 * Returns { fs, t, raw, shaped, fi, s }: the NRZ stream, the Gaussian-shaped stream, the
 * instantaneous frequency f_c + Δf·shaped, and the phase-continuous passband signal.
 */
export function modulate(bits, { spb, Rb, fc, df, BT }) {
  const fs = spb * Rb, raw = nrz(bits, spb);
  const shaped = Number.isFinite(BT) ? filterHold(raw, gaussianTaps(spb, BT)) : Float64Array.from(raw);
  const n = raw.length, t = new Float64Array(n), fi = new Float64Array(n), s = new Float64Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    t[i] = i / fs;
    fi[i] = fc + df * shaped[i];
    phase += 2 * Math.PI * fi[i] / fs; // cumulative sum, as in the MATLAB: no phase jumps
    s[i] = Math.cos(phase);
  }
  return { fs, t, raw, shaped, fi, s };
}

/** Noise σ per sample for a unit-amplitude carrier: E_b = T_b/2, σ² = (N₀/2)·f_s = spb / (4·E_b/N₀). */
export function noiseSigma(spb, ebN0Db) {
  return Math.sqrt(spb / (4 * Math.pow(10, ebN0Db / 10)));
}

/**
 * Quadrature frequency discriminator (the MATLAB used a Hilbert transform; this is the
 * equivalent receiver structure, and it runs in plain JavaScript):
 *   mix down with cos and −sin at f_c → low-pass (keeps f_c ± (Δf + R_b), rejects 2f_c)
 *   → phase step between samples → frequency → post-detection low-pass at R_b.
 * Returns the recovered instantaneous frequency in Hz, same length as r.
 */
export function discriminate(r, { fs, fc, df, Rb, spb }) {
  const n = r.length, I = new Float64Array(n), Q = new Float64Array(n);
  for (let i = 0; i < n; i++) { const w = 2 * Math.PI * fc * i / fs; I[i] = 2 * r[i] * Math.cos(w); Q[i] = -2 * r[i] * Math.sin(w); }
  const pre = lowpassTaps(df + Rb, fs, 2 * spb + 1);
  const If = filterHold(I, pre), Qf = filterHold(Q, pre);
  const f = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const dphi = Math.atan2(Qf[i] * If[i - 1] - If[i] * Qf[i - 1], If[i] * If[i - 1] + Qf[i] * Qf[i - 1]);
    f[i] = fc + dphi * fs / (2 * Math.PI);
  }
  f[0] = f[1];
  return filterHold(f, lowpassTaps(Rb, fs, 2 * spb + 1));
}

/**
 * Bit slicer: sample bit k at k·spb + offset·spb (offset 0 = bit start, 0.5 = centre, as in the
 * MATLAB) and decide 1 when the frequency is above f_c. Returns { bits (string), at (indices) }.
 */
export function slice(fdet, { spb, fc, offset = 0.5, nBits }) {
  const at = [], out = [];
  const off = Math.min(spb - 1, Math.max(0, Math.round(offset * spb)));
  for (let k = 0; k < nBits; k++) { const i = Math.min(fdet.length - 1, k * spb + off); at.push(i); out.push(fdet[i] > fc ? '1' : '0'); }
  return { bits: out.join(''), at };
}

/**
 * The whole link for a text message. opts = { spb, Rb, fc, df, BT, ebN0Db, offset, gauss }.
 * Returns everything the tab plots, plus the received text and bit errors.
 */
export function link(text, opts) {
  const bits = textToBits(text);
  const tx = modulate(bits, opts);
  const sigma = noiseSigma(opts.spb, opts.ebN0Db);
  const r = Float64Array.from(tx.s, (v) => v + sigma * opts.gauss());
  const fdet = discriminate(r, { ...opts, fs: tx.fs });
  const sl = slice(fdet, { ...opts, nBits: bits.length });
  let errors = 0;
  for (let k = 0; k < bits.length; k++) if (bits[k] !== sl.bits[k]) errors++;
  return { bits, tx, r, sigma, fdet, rxBits: sl.bits, at: sl.at, errors, rxBytes: bitsToBytes(sl.bits) };
}

/**
 * Power spectrum of the transmitted signal for a long random bit stream, averaged over segments
 * (Welch, Hann), normalised to a 0 dB peak. Returns { f, db, bw99 } with bw99 the band around
 * f_c holding 99% of the power.
 */
export function spectrum({ spb, Rb, fc, df, BT }, { nBits = 512, seg = 2048, rnd }) {
  const bits = Array.from({ length: nBits }, () => (rnd() < 0.5 ? 1 : 0));
  const { s, fs } = modulate(bits, { spb, Rb, fc, df, BT });
  const w = Float64Array.from({ length: seg }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (seg - 1)));
  const P = new Float64Array(seg / 2 + 1);
  let count = 0;
  for (let start = 0; start + seg <= s.length; start += seg / 2) {
    const re = new Float64Array(seg), im = new Float64Array(seg);
    for (let i = 0; i < seg; i++) re[i] = s[start + i] * w[i];
    fft(re, im);
    for (let k = 0; k < P.length; k++) P[k] += re[k] ** 2 + im[k] ** 2;
    count++;
  }
  const f = Float64Array.from(P, (_, k) => k * fs / seg);
  const peak = Math.max(...P);
  const db = Float64Array.from(P, (p) => 10 * Math.log10(Math.max(p / peak, 1e-12)));
  // 99% band: grow symmetrically around f_c
  const total = P.reduce((a, b) => a + b, 0), k0 = Math.round(fc * seg / fs);
  let acc = P[k0], d = 0;
  while (acc < 0.99 * total && d < P.length) { d++; acc += (P[k0 - d] ?? 0) + (P[k0 + d] ?? 0); }
  return { f, db, bw99: 2 * d * fs / seg, count };
}
