// Time and frequency: one signal in both domains, and what three operations do to each view.
//
// Units: time in ms, frequency in kHz (so f·t is plain cycles).
//
// Two kinds of signal:
//   pulse     an energy signal (one rectangle, triangle, Gaussian, exponential or sinc of width τ).
//             Its spectrum X(f) is continuous. It is computed numerically, by an FFT over a long
//             window, and the closed-form pair is available alongside to compare.
//   periodic  a power signal with fundamental f₀ (sine, square, pulse train, triangle, sawtooth,
//             AM, FM). Its spectrum is a set of lines c_n at n·f₀ (the Fourier series), computed
//             by an FFT over exactly one period.
//
// The operations, applied in this order, are
//   y(t) = x( a·(t − t₀) ) · cos(2π f_c t)        (no multiply when f_c = 0)
// and the theorems they illustrate:
//   scale       x(at)          ↔  (1/|a|) X(f/a)
//   delay       x(t − t₀)      ↔  X(f) e^{−j2πf t₀}
//   modulate    x(t)cos 2πf_c t ↔  ½ X(f − f_c) + ½ X(f + f_c)

import { fft, besselJ } from './special.js';

const P2 = 2 * Math.PI;
const sinc = (x) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** The pulses: [id, label, x(t; τ), X(f; τ) as [re, im], note]. */
export const PULSES = [
  ['rect', 'Rectangular pulse', (t, w) => (Math.abs(t) < w / 2 ? 1 : Math.abs(t) === w / 2 ? 0.5 : 0), (f, w) => [w * sinc(f * w), 0], 'rect(t/τ) ↔ τ sinc(fτ)'],
  ['tri', 'Triangular pulse', (t, w) => Math.max(0, 1 - Math.abs(t) / w), (f, w) => [w * sinc(f * w) ** 2, 0], 'Λ(t/τ) ↔ τ sinc²(fτ)'],
  ['gauss', 'Gaussian pulse', (t, w) => Math.exp(-Math.PI * (t / w) ** 2), (f, w) => [w * Math.exp(-Math.PI * (f * w) ** 2), 0], 'e^(−π(t/τ)²) ↔ τ e^(−π(fτ)²)'],
  ['exp', 'Decaying exponential', (t, w) => (t > 0 ? Math.exp(-t / w) : t === 0 ? 0.5 : 0), (f, w) => { const d = 1 + (P2 * f * w) ** 2; return [w / d, -w * P2 * f * w / d]; }, 'e^(−t/τ) u(t) ↔ τ / (1 + j2πfτ)'],
  ['sinc', 'Sinc pulse', (t, w) => sinc(t / w), (f, w) => [Math.abs(f * w) < 0.5 ? w : Math.abs(f * w) === 0.5 ? w / 2 : 0, 0], 'sinc(t/τ) ↔ τ rect(fτ)'],
];

/** The periodic signals: [id, label, x(u) over one period u ∈ [0, 1), note]. d is the duty cycle. */
export const PERIODIC = [
  ['sine', 'Sine (cosine)', (u) => Math.cos(P2 * u), 'two lines at ±f₀, ½ each'],
  ['two', 'Two tones (f₀ and 3f₀)', (u) => Math.cos(P2 * u) + 0.5 * Math.cos(P2 * 3 * u), 'one pair of lines per tone'],
  ['square', 'Square wave (±1)', (u, d) => ((u % 1) < d ? 1 : -1), 'odd harmonics only at 50% duty, falling as 1/n'],
  ['pulses', 'Pulse train (0/1)', (u, d) => ((u % 1) < d ? 1 : 0), 'lines under a d·sinc(nd) envelope'],
  ['tri', 'Triangle wave', (u) => { const v = u % 1; return v < 0.5 ? 4 * v - 1 : 3 - 4 * v; }, 'odd harmonics, falling as 1/n²'],
  ['saw', 'Sawtooth', (u) => 2 * (u % 1) - 1, 'every harmonic, falling as 1/n'],
  ['am', 'AM tone (μ = 0.8, carrier 8f₀)', (u) => (1 + 0.8 * Math.cos(P2 * u)) * Math.cos(P2 * 8 * u), 'carrier at 8f₀ and two sidebands μ/4 high'],
  ['fm', 'FM tone (β = 2.5, carrier 8f₀)', (u) => Math.cos(P2 * 8 * u + 2.5 * Math.sin(P2 * u)), 'lines at 8f₀ ± nf₀, heights ½|J_n(β)|'],
];

const KINDS = { pulse: PULSES, periodic: PERIODIC };
export const pulse = (id) => PULSES.find((p) => p[0] === id);
export const periodic = (id) => PERIODIC.find((p) => p[0] === id);

/**
 * Numerical-transform grid: a 64 ms window, 16 384 samples (fs = 256 kHz, Δf = 15.6 Hz), sampled
 * at the middle of each interval (t = −T_w/2 + (n + ½)Δt). A jump at a multiple of Δt then falls
 * between samples, so a rectangle’s sampled energy and area are both exact (the midpoint rule).
 */
export const GRID = { Tw: 64, N: 16384 };

/** y(t) for a pulse after the operations. */
export function pulseAt(id, t, { width = 1, a = 1, t0 = 0, fc = 0 } = {}) {
  const x = pulse(id)[2](a * (t - t0), width);
  return fc ? x * Math.cos(P2 * fc * t) : x;
}

/** Closed-form Y(f) for a pulse after the operations, as [re, im]. */
export function pulseTransform(id, f, { width = 1, a = 1, t0 = 0, fc = 0 } = {}) {
  const X = pulse(id)[3];
  const one = (g) => {
    const [r, i] = X(g / a, width), s = 1 / Math.abs(a), ph = -P2 * g * t0;
    const c = Math.cos(ph), sn = Math.sin(ph);
    return [s * (r * c - i * sn), s * (r * sn + i * c)];
  };
  if (!fc) return one(f);
  const [r1, i1] = one(f - fc), [r2, i2] = one(f + fc);
  return [(r1 + r2) / 2, (i1 + i2) / 2];
}

/**
 * Numerical spectrum of a pulse after the operations: sample y(t) on the midpoint grid, FFT,
 * scale by Δt and correct the phase for the first sample’s time.
 * Returns { t, y, f (kHz, ascending, −fs/2 … fs/2 − Δf), re, im, dt, df }.
 */
export function pulseSpectrum(id, opts = {}) {
  const { Tw, N } = GRID, dt = Tw / N, df = 1 / Tw, t0w = -Tw / 2 + dt / 2;
  const t = new Float64Array(N), y = new Float64Array(N), re = new Float64Array(N), im = new Float64Array(N);
  for (let n = 0; n < N; n++) { t[n] = t0w + n * dt; y[n] = pulseAt(id, t[n], opts); re[n] = y[n]; }
  fft(re, im);
  // reorder to ascending frequency and apply Δt · e^{−j2πf t_start}
  const f = new Float64Array(N), R = new Float64Array(N), I = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    const k = (j + N / 2) % N, fk = (j - N / 2) * df, ph = -P2 * fk * t0w;
    const c = Math.cos(ph), s = Math.sin(ph);
    f[j] = fk;
    R[j] = dt * (re[k] * c - im[k] * s);
    I[j] = dt * (re[k] * s + im[k] * c);
  }
  return { t, y, f, re: R, im: I, dt, df };
}

/**
 * Fourier-series coefficients of one period of a periodic signal: c_n for n = −H … H (index n + H),
 * by an M-point FFT over exactly one period.
 */
export function seriesCoefficients(id, { duty = 0.5, H = 200, M = 4096 } = {}) {
  const x = periodic(id)[2], re = new Float64Array(M), im = new Float64Array(M);
  for (let m = 0; m < M; m++) re[m] = x(m / M, duty);
  // a pulse train / square has jumps: put the average on the sample at each jump (as the series converges)
  if (id === 'square' || id === 'pulses') {
    const lo = id === 'square' ? -1 : 0, mid = (1 + lo) / 2;
    re[0] = mid;
    const j = Math.round(duty * M);
    if (Math.abs(j - duty * M) < 1e-9 && j < M) re[j] = mid;
  }
  fft(re, im);
  const cRe = new Float64Array(2 * H + 1), cIm = new Float64Array(2 * H + 1);
  for (let n = -H; n <= H; n++) { const k = (n + M) % M; cRe[n + H] = re[k] / M; cIm[n + H] = im[k] / M; }
  return { H, re: cRe, im: cIm };
}

/** y(t) for a periodic signal after the operations (f₀ in kHz). */
export function periodicAt(id, t, { f0 = 1, duty = 0.5, a = 1, t0 = 0, fc = 0 } = {}) {
  const u = a * (t - t0) * f0, x = periodic(id)[2](((u % 1) + 1) % 1, duty);
  return fc ? x * Math.cos(P2 * fc * t) : x;
}

/**
 * The spectral lines of a periodic signal after the operations: frequency (kHz) and complex
 * amplitude of each line, with lines below `floor` (relative to the largest) dropped and lines
 * that land on the same frequency added together.
 */
export function periodicLines(id, { f0 = 1, duty = 0.5, a = 1, t0 = 0, fc = 0, floor = 1e-6 } = {}) {
  const { H, re, im } = seriesCoefficients(id, { duty });
  let base = [];
  for (let n = -H; n <= H; n++) {
    const r = re[n + H], i = im[n + H], fn = n * a * f0, ph = -P2 * fn * t0;
    const c = Math.cos(ph), s = Math.sin(ph);
    base.push([fn, r * c - i * s, r * s + i * c]);
  }
  if (fc) base = base.flatMap(([fn, r, i]) => [[fn - fc, r / 2, i / 2], [fn + fc, r / 2, i / 2]]);
  const map = new Map();
  for (const [fn, r, i] of base) {
    const key = Math.round(fn * 1e6);
    const o = map.get(key);
    if (o) { o[1] += r; o[2] += i; } else map.set(key, [fn, r, i]);
  }
  const all = [...map.values()].sort((p, q) => p[0] - q[0]);
  const peak = Math.max(...all.map(([, r, i]) => Math.hypot(r, i)));
  return all.filter(([, r, i]) => Math.hypot(r, i) > floor * peak).map(([f, re, im]) => ({ f, re, im, mag: Math.hypot(re, im), ph: Math.atan2(im, re) }));
}

/** Energy of samples (Σ|y|²Δt) and of a spectrum (Σ|Y|²Δf): Parseval says they agree. */
export function energyTime(y, dt) { let s = 0; for (const v of y) s += v * v; return s * dt; }
export function energyFreq(re, im, df) { let s = 0; for (let i = 0; i < re.length; i++) s += re[i] ** 2 + im[i] ** 2; return s * df; }

/**
 * Smallest symmetric span (−B … B in frequency, or a centred interval in time) holding the given
 * fraction of the energy. xs ascending, p = power density at each x.
 */
export function spanHolding(xs, p, frac = 0.99, centre = 0) {
  const tot = p.reduce((a, b) => a + b, 0);
  const idx = [...xs.keys()].sort((i, j) => Math.abs(xs[i] - centre) - Math.abs(xs[j] - centre));
  let s = 0;
  for (const i of idx) { s += p[i]; if (s >= frac * tot) return Math.abs(xs[i] - centre); }
  return Math.abs(xs[idx[idx.length - 1]] - centre);
}

/** Time span holding a fraction of a pulse's energy: the shortest window [t1, t2] (by sliding). */
export function durationHolding(t, y, frac = 0.99) {
  const n = t.length, e = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) e[i + 1] = e[i] + y[i] * y[i];
  const tot = e[n];
  let best = Infinity;
  for (let i = 0, j = 0; i < n; i++) {
    while (j < n && e[j + 1] - e[i] < frac * tot) j++;
    if (j >= n) break;
    best = Math.min(best, t[j] - t[i]);
  }
  return best;
}

export { besselJ, KINDS };
