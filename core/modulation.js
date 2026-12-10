// Analog modulation through the complex envelope.
//
// Every scheme is written as a baseband complex envelope g(t) = gᵣ + j gᵢ, and the transmitted
// signal is s(t) = Re{ g(t) e^{j2π f_c t} } = gᵣ cos(2π f_c t) − gᵢ sin(2π f_c t).
// The envelope is |g|, the instantaneous frequency is f_c + (1/2π) d∠g/dt, and the spectrum of
// s around f_c is the spectrum of g. One description, four views.

import { tones, evalMessage, evalIntegral, bandwidthW, power } from './signals.js';
import { fft } from './special.js';

export const SCHEMES = ['AM', 'DSB-SC', 'SSB', 'FM', 'PM'];

/** Which schemes use the index slider, and what it means. */
export const INDEX = {
  AM: { label: 'Modulation index μ', min: 0, max: 1.5, step: 0.05, def: 0.6 },
  FM: { label: 'Modulation index β = Δf / f_m', min: 0, max: 10, step: 0.1, def: 2 },
  PM: { label: 'Phase deviation k_p (rad)', min: 0, max: 6, step: 0.1, def: 1.5 },
};

/**
 * Complex envelope at time t.
 * p = { scheme, k, tn (message tones), fm }
 *   AM     g = 1 + μ m(t)
 *   DSB-SC g = m(t)
 *   SSB    g = Σ aᵢ e^{j2π fᵢ t}          (upper sideband: m + j·Hilbert{m})
 *   FM     g = e^{jθ}, θ = 2π Δf ∫m dt, Δf = β f_m
 *   PM     g = e^{jθ}, θ = k_p m(t)
 */
export function envelopeAt(p, t) {
  const { scheme, k, tn, fm } = p;
  switch (scheme) {
    case 'AM': return [1 + k * evalMessage(tn, t), 0];
    case 'DSB-SC': return [evalMessage(tn, t), 0];
    case 'SSB': {
      let r = 0, i = 0;
      for (const [f, a] of tn) { r += a * Math.cos(2 * Math.PI * f * t); i += a * Math.sin(2 * Math.PI * f * t); }
      return [r, i];
    }
    case 'FM': { const th = 2 * Math.PI * k * fm * evalIntegral(tn, t); return [Math.cos(th), Math.sin(th)]; }
    case 'PM': { const th = k * evalMessage(tn, t); return [Math.cos(th), Math.sin(th)]; }
    default: throw new Error(`unknown scheme ${scheme}`);
  }
}

export function params(scheme, k, kind, fm) {
  return { scheme, k: INDEX[scheme] ? k : 1, tn: tones(kind, fm), fm, kind };
}

/** s(t) */
export function modulatedAt(p, fc, t) {
  const [gr, gi] = envelopeAt(p, t);
  const w = 2 * Math.PI * fc * t;
  return gr * Math.cos(w) - gi * Math.sin(w);
}

/**
 * Sample everything the Analog tab plots over [0, T].
 * Returns Float64Arrays t, m, s, env (|g|) and fi (instantaneous frequency).
 * DSB-SC has a 180° phase jump where m crosses zero; fi is left NaN at those samples.
 */
export function traces(p, fc, T, n) {
  const t = new Float64Array(n), m = new Float64Array(n), s = new Float64Array(n);
  const env = new Float64Array(n), fi = new Float64Array(n);
  const dt = T / (n - 1), h = Math.min(dt, 1 / (50 * Math.max(fc, p.fm))) / 4;
  for (let i = 0; i < n; i++) {
    const ti = i * dt;
    t[i] = ti;
    m[i] = evalMessage(p.tn, ti);
    const [gr, gi] = envelopeAt(p, ti);
    const w = 2 * Math.PI * fc * ti;
    s[i] = gr * Math.cos(w) - gi * Math.sin(w);
    env[i] = Math.hypot(gr, gi);
    // d∠g/dt from a centred difference of the phase of g, done as ∠(g(t+h) conj g(t−h))
    const [ar, ai] = envelopeAt(p, ti + h), [br, bi] = envelopeAt(p, ti - h);
    const re = ar * br + ai * bi, im = ai * br - ar * bi;
    const dphi = Math.atan2(im, re);
    fi[i] = Math.abs(dphi) > 2.5 ? NaN : fc + dphi / (2 * h) / (2 * Math.PI);
  }
  return { t, m, s, env, fi };
}

/**
 * Spectrum of s(t) around f_c, from a DFT of g over one full message period (2 / f_m), so
 * every component lands exactly on a bin. Returns the one-sided line spectrum of s:
 * [{ f, amp, offset }] with amp the cosine amplitude of that component.
 * For FM with a sine message the amplitudes are |J_n(β)|.
 *
 * When the signal is wider than 2f_c, components of g land below 0 Hz. A real signal has no
 * separate negative frequencies: Re{G e^{−j2π|f|t}} = Re{G* e^{j2π|f|t}}, so those components
 * fold back onto |f| (conjugated) and add, coherently, to whatever is there. The returned array
 * carries `foldedFraction` (power at or below 0 Hz before folding) and `folded` (above 0.1%).
 */
export function spectrumLines(p, fc, { threshold = 1e-3, n = 4096 } = {}) {
  const T = 2 / p.fm;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) { const [a, b] = envelopeAt(p, i * T / n); re[i] = a; im[i] = b; }
  fft(re, im);
  const df = 1 / T, bins = new Map();
  let foldedPow = 0, totalPow = 0;
  for (let k = 0; k < n; k++) {
    const kk = k < n / 2 ? k : k - n;
    const f = fc + kk * df;
    let cr = re[k] / n, ci = im[k] / n;
    totalPow += cr * cr + ci * ci;
    if (f < 1e-9) foldedPow += cr * cr + ci * ci;
    if (f < -1e-9) ci = -ci;
    const key = Math.round(Math.abs(f) / df);
    const o = bins.get(key) ?? { r: 0, i: 0, offset: kk * df };
    o.r += cr; o.i += ci;
    bins.set(key, o);
  }
  const out = [];
  for (const [key, o] of bins) {
    const f = key * df;
    // at 0 Hz the component is a constant: only its real part survives
    const amp = f === 0 ? Math.abs(o.r) : Math.hypot(o.r, o.i);
    if (amp > threshold && f >= 0) out.push({ f, amp, offset: f - fc });
  }
  out.sort((a, b) => a.f - b.f);
  out.foldedFraction = totalPow > 0 ? foldedPow / totalPow : 0;
  out.folded = out.foldedFraction > 1e-3; // more than 0.1% of the power lands at or below 0 Hz
  return out;
}

/** Bandwidth containing `frac` of the power, measured from the line spectrum (symmetric about f_c). */
export function occupiedBandwidth(lines, fc, frac = 0.98) {
  const total = lines.reduce((s, l) => s + l.amp * l.amp, 0);
  const byOffset = [...lines].sort((a, b) => Math.abs(a.f - fc) - Math.abs(b.f - fc));
  let acc = 0;
  for (const l of byOffset) {
    acc += l.amp * l.amp;
    if (acc >= frac * total - 1e-12) {
      const half = Math.abs(l.f - fc);
      // SSB sits on one side of the carrier only
      const oneSided = lines.every((x) => x.f >= fc - 1e-9) || lines.every((x) => x.f <= fc + 1e-9);
      return oneSided ? half : 2 * half;
    }
  }
  return 0;
}

/** Textbook bandwidth for each scheme: 2W, W or Carson's rule 2(Δf + W). */
export function ruleBandwidth(scheme, k, kind, fm) {
  const W = bandwidthW(kind, fm);
  if (scheme === 'AM' || scheme === 'DSB-SC') return { value: 2 * W, rule: '2W' };
  if (scheme === 'SSB') return { value: W, rule: 'W' };
  if (scheme === 'FM') return { value: 2 * (k * fm + W), rule: 'Carson 2(Δf + W)' };
  // PM: peak frequency deviation is k_p · max|dm/dt| / 2π
  const tn = tones(kind, fm);
  const dev = k * tn.reduce((s, [f, a]) => s + Math.abs(a) * f, 0);
  return { value: 2 * (dev + W), rule: 'Carson 2(Δf + W)' };
}

/** Fraction of transmitted power in the sidebands (AM efficiency). */
export function sidebandFraction(scheme, k, kind, fm) {
  if (scheme === 'AM') { const pm = power(kind, fm); return k * k * pm / (1 + k * k * pm); }
  if (scheme === 'DSB-SC' || scheme === 'SSB') return 1;
  return null; // FM / PM: the carrier line itself is modulated, the split depends on β
}

/** True when an AM envelope 1 + μ m(t) goes negative somewhere. */
export function overmodulated(p) {
  if (p.scheme !== 'AM') return false;
  const T = 2 / p.fm;
  for (let i = 0; i < 2000; i++) if (1 + p.k * evalMessage(p.tn, i * T / 2000) < -1e-9) return true;
  return false;
}
