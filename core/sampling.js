// Sampling and aliasing: where a tone lands after sampling, band-limited reconstruction from
// the samples, windowed spectra and a spectrogram.

import { fft } from './special.js';

/** Apparent frequency of a tone f0 sampled at fs: the fold into [0, fs/2]. */
export function aliasFrequency(f0, fs) {
  return Math.abs(f0 - fs * Math.round(f0 / fs));
}

/** Nyquist zone: 1 for [0, fs/2), 2 for [fs/2, fs), ... */
export function nyquistZone(f0, fs) {
  return Math.floor(f0 / (fs / 2)) + 1;
}

/**
 * Whittaker–Shannon reconstruction at times t from samples x[n] taken at n / fs.
 * `n0` is the index of the first sample (samples may start before t = 0).
 */
export function sincInterpolate(samples, fs, n0, t) {
  const out = new Float64Array(t.length);
  for (let i = 0; i < t.length; i++) {
    let s = 0;
    for (let n = 0; n < samples.length; n++) {
      const u = t[i] * fs - (n + n0);
      s += samples[n] * (Math.abs(u) < 1e-12 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u));
    }
    out[i] = s;
  }
  return out;
}

export const WINDOWS = [['rect', 'Rectangular'], ['hann', 'Hann'], ['blackman', 'Blackman']];

/**
 * Window of length n in the periodic (DFT-even) form used for spectral analysis: one period of
 * the window's cosine series over n samples (scipy's get_window default, MATLAB's
 * hann(n, 'periodic')). A tone exactly on a bin then lands in exactly three bins (½, 1, ½ for
 * Hann) instead of leaking a little into all of them as the symmetric (n − 1) form does.
 */
export function windowFn(kind, n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = 2 * Math.PI * i / n;
    w[i] = kind === 'hann' ? 0.5 - 0.5 * Math.cos(x)
      : kind === 'blackman' ? 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x)
      : 1;
  }
  return w;
}

/**
 * One-sided amplitude spectrum in dB (0 dB = a full-scale sine), of n samples (power of two),
 * corrected for the window's coherent gain. Returns { f: Float64Array, db: Float64Array }.
 */
export function spectrumDb(x, fs, kind = 'hann') {
  const n = x.length, w = windowFn(kind, n);
  let g = 0; for (let i = 0; i < n; i++) g += w[i];
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = x[i] * w[i];
  fft(re, im);
  const m = n / 2 + 1, f = new Float64Array(m), db = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const a = (k === 0 || k === n / 2 ? 1 : 2) * Math.hypot(re[k], im[k]) / g;
    f[k] = k * fs / n;
    db[k] = 20 * Math.log10(Math.max(a, 1e-8));
  }
  return { f, db };
}

/** Linear chirp from f1 to f2 over `duration`, sampled at fs. */
export function chirp(f1, f2, duration, fs) {
  const n = Math.floor(duration * fs), x = new Float64Array(n), k = (f2 - f1) / duration;
  for (let i = 0; i < n; i++) { const t = i / fs; x[i] = Math.cos(2 * Math.PI * (f1 * t + 0.5 * k * t * t)); }
  return x;
}

/** Short-time spectra. Returns { frames: [Float64Array(nfft/2+1) of dB], freqs, times }. */
export function spectrogram(x, fs, { nfft = 128, hop = 32, window = 'hann' } = {}) {
  const frames = [], times = [];
  for (let s = 0; s + nfft <= x.length; s += hop) {
    frames.push(spectrumDb(x.subarray ? x.subarray(s, s + nfft) : x.slice(s, s + nfft), fs, window).db);
    times.push((s + nfft / 2) / fs);
  }
  const freqs = Array.from({ length: nfft / 2 + 1 }, (_, k) => k * fs / nfft);
  return { frames, freqs, times };
}
