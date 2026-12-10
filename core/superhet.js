// Superheterodyne AM receiver, single conversion, at real broadcast-band frequencies.
//
//   antenna ─► RF preselector ─► mixer ─► IF filter ─► envelope detector ─► audio
//              (tracks the dial)   ▲ LO      (fixed, f_IF)                    (AGC)
//
// Units: Hz inside this file; the tab shows kHz.
//
// The simulation window is N = 2¹⁷ samples at f_s = 16.384 MHz (8 ms, 125 Hz bins). Every carrier,
// every audio tone, the LO and the IF are whole multiples of 125 Hz, so every signal is exactly
// periodic in the window and every filter acts exactly, bin by bin. The highest frequency that
// can appear (LO + image ≤ 2.7 + 3.7 MHz) stays below f_s/2 = 8.192 MHz: nothing aliases.
//
// The antenna spectrum is built bin by bin (all content is on bins). The mixer multiplies by
// cos(2π f_LO t); in the frequency domain that is an exact shift by ±f_LO, so its sum and
// difference products appear as they would on a spectrum analyser (the bench checks the shift
// against an actual time-domain multiplication).
//
// Listening needs seconds, not milliseconds, of audio. The IF signal is narrowband, so it is
// represented by its complex envelope z(t) around f_IF, built from the same filter gains, and the
// envelope detector takes |z|. The chain's detector is the same ideal envelope (the magnitude of
// the analytic IF signal), so the two agree for any number of stations: the bench checks them
// against each other on the 8 ms window.

import { fft } from './special.js';
import { mulberry32, gaussian } from './rng.js';

export const GRID = { fs: 16_384_000, N: 1 << 17 };
export const DF = GRID.fs / GRID.N; // 125 Hz
export const BAND = { lo: 530e3, hi: 1700e3 }; // AM broadcast band (Region 2)
/**
 * Highest frequency anything can usefully occupy: the plots stop at 4.2 MHz and nothing above
 * f_LO + f_IF ≤ 3.7 MHz can reach the IF. Noise and spectrum magnitudes are computed up to here.
 */
export const F_TOP = 4.4e6;
export const MU = 0.8; // modulation index of every station
/** Frequency of each positive bin (shared by every result; do not modify). */
export const FREQS = new Float64Array(GRID.N / 2).map((_, k) => k * GRID.fs / GRID.N);

const snap = (f) => Math.round(f / DF) * DF;

// ---- what the stations transmit --------------------------------------------------------------
// Each content is a list of audio tones { f, a, gate(t) }. The 8 ms snapshot shows every tone
// with gate = 1 ("key down"); listening applies the slow gates (a few hertz, so the filters treat
// them like their tones). Every f is a multiple of 125 Hz.
const keyed = (pattern, unit) => (t) => { const n = pattern.length, i = Math.floor(t / unit) % n; return pattern[i] === '1' ? 1 : 0; };

function wideband() {
  // a buzzy, music-like note: 250 Hz and its harmonics up to 5 kHz, falling as 1/k
  const tones = [];
  for (let k = 1; k <= 20; k++) tones.push({ f: 250 * k, a: 1 / k });
  return tones;
}

export const CONTENT = {
  tone: { label: 'single tone, 1 kHz', tones: [{ f: 1000, a: 1 }] },
  wide: { label: 'wideband program, 250 Hz – 5 kHz', tones: wideband() },
  keyed: { label: 'keyed 750 Hz (Morse-like rhythm)', tones: [{ f: 750, a: 1, gate: keyed('11101110100000', 0.06) }] },
  warble: { label: 'warble, 1.25 / 1.5 kHz', tones: [{ f: 1250, a: 0.5, gate: (t) => (Math.floor(t * 8) % 2 ? 0 : 1) }, { f: 1500, a: 0.5, gate: (t) => (Math.floor(t * 8) % 2 ? 1 : 0) }] },
  steady: { label: 'steady 2 kHz', tones: [{ f: 2000, a: 1 }] },
  beeps: { label: 'beeps, 1.75 kHz', tones: [{ f: 1750, a: 1, gate: (t) => ((t * 3) % 1 < 0.25 ? 1 : 0) }] },
};

/** Peak of Σ a cos(2π f t) for a content (gates on): the modulation is scaled so μ means μ. */
const PEAK = {};
for (const [id, c] of Object.entries(CONTENT)) {
  let m = 0;
  for (let i = 0; i < 8000; i++) { const t = i / 8000 / 125; let s = 0; for (const { f, a } of c.tones) s += a * Math.cos(2 * Math.PI * f * t); m = Math.max(m, Math.abs(s)); }
  PEAK[id] = m;
}

/**
 * Station layouts. level is in dB relative to the main station's carrier. The main station
 * carries the "program" (tone or wideband, chosen on the page); the others carry fixed patterns
 * so a student can tell by ear which one leaked through.
 */
export const PRESETS = {
  image: {
    label: 'Image problem', dial: 600e3,
    note: 'A strong station at 1510 kHz sits exactly at the image of 600 kHz (455 kHz IF, LO above).',
    stations: [
      { f: 600e3, level: 0, content: 'program', main: true },
      { f: 1510e3, level: 10, content: 'keyed' },
      { f: 880e3, level: -3, content: 'warble' },
      { f: 1200e3, level: -6, content: 'steady' },
    ],
  },
  crowded: {
    label: 'Crowded band', dial: 1000e3,
    note: 'Neighbours 10 and 20 kHz either side of 1000 kHz: the IF filter has to do the work.',
    stations: [
      { f: 980e3, level: -3, content: 'steady' },
      { f: 990e3, level: 3, content: 'warble' },
      { f: 1000e3, level: 0, content: 'program', main: true },
      { f: 1010e3, level: 6, content: 'keyed' },
      { f: 1020e3, level: 0, content: 'beeps' },
    ],
  },
  quiet: {
    label: 'Quiet band', dial: 1000e3,
    note: 'Three stations far apart, none at the image: a clean reference.',
    stations: [
      { f: 700e3, level: -6, content: 'steady' },
      { f: 1000e3, level: 0, content: 'program', main: true },
      { f: 1400e3, level: -6, content: 'warble' },
    ],
  },
};

/** The stations of a preset with the page's choices applied: program content, level offset. */
export function stations(preset, { program = 'tone', others = 0 } = {}) {
  return PRESETS[preset].stations.map((s) => {
    const content = s.content === 'program' ? program : s.content;
    const level = s.main ? s.level : s.level + others;
    return { f: s.f, level, A: Math.pow(10, level / 20), content, main: !!s.main };
  });
}

// ---- the receiver's parts ------------------------------------------------------------------

/** LO frequency: above the dial (high-side) or below (low-side; may come out negative). */
export function loFrequency(dial, fIF, side = 'high') { return side === 'high' ? dial + fIF : dial - fIF; }

/**
 * The frequencies that land on the IF: every f > 0 with |f − f_LO| = f_IF or f + f_LO = f_IF.
 * One is the dial (the wanted signal); the other is the image, |2 f_LO − f_dial|.
 */
export function imageFrequency(dial, fLO) { return Math.abs(2 * fLO - dial); }

/** Tracking preselector: a second-order resonator at the dial, H(f) = 1 / (1 + jQ(f/f₀ − f₀/f)). */
export function preselector(f, f0, Q) {
  if (f <= 0) return [0, 0];
  const x = Q * (f / f0 - f0 / f), d = 1 + x * x;
  return [1 / d, -x / d];
}
export const preselectorMag = (f, f0, Q) => { const [r, i] = preselector(f, f0, Q); return Math.hypot(r, i); };

/**
 * IF filter magnitude at f (> 0): 'ideal' passes f_IF ± B/2 and nothing else; 'ceramic' is a
 * fourth-order Butterworth-like skirt, 1/√(1 + ((f − f_IF)/(B/2))⁸), −3 dB at f_IF ± B/2 (real
 * ceramic filters also delay; the lab treats the filter as zero-phase).
 */
export function ifFilter(f, fIF, B, shape = 'ideal') {
  const u = (Math.abs(f) - fIF) / (B / 2);
  if (shape === 'ideal') return Math.abs(u) <= 1 + 1e-9 ? 1 : 0;
  return 1 / Math.sqrt(1 + u ** 8);
}

/** The RF frequencies that a mixer with this LO maps onto IF frequency g: f_LO + g, |f_LO − g|, g − f_LO. */
function sources(g, fLO) {
  const L = Math.abs(fLO), out = [L + g];
  if (L - g > 0) out.push(L - g);
  if (g - L > 0) out.push(g - L);
  return out;
}

// ---- the whole chain on the 8 ms window ------------------------------------------------------

/**
 * Run the receiver. opts = { preset, dial, fIF, side, Q, ifShape, ifBw, program, others,
 * noiseDb, seed }. noiseDb is the antenna noise in 10 kHz relative to the main carrier's power
 * (−Infinity: none). Returns the spectra (amplitude per 125 Hz bin, positive frequencies),
 * the recovered audio over the window, and the analytic per-station accounting:
 *   { fLO, fImage, f, ant, mix, ifo, audio, tAudio, sta, noiseIF, wantedIF, interfIF,
 *     agcRef, tuned, ifAudioCut }
 */
export function simulate(opts) {
  const { preset = 'image', fIF = 455e3, side = 'high', Q = 5, ifShape = 'ideal', ifBw = 10e3, program = 'tone', others = 0, noiseDb = -60, seed = 1 } = opts;
  const dial = opts.dial ?? PRESETS[preset].dial;
  const { fs, N } = GRID, half = N / 2;
  const fLO = loFrequency(snap(dial), snap(fIF), side), fImage = imageFrequency(snap(dial), fLO);
  const st = stations(preset, { program, others });

  // antenna spectrum, bin by bin: each tone of each station is a carrier and two sidebands
  const re = new Float64Array(N), im = new Float64Array(N);
  const put = (f, amp) => { const k = Math.round(f / DF); if (k <= 0 || k >= half) return; re[k] += amp * N / 2; re[N - k] += amp * N / 2; };
  for (const s of st) {
    put(s.f, s.A);
    const c = CONTENT[s.content], scale = MU / PEAK[s.content];
    for (const { f, a } of c.tones) { put(s.f - f, s.A * scale * a / 2); put(s.f + f, s.A * scale * a / 2); }
  }
  // white noise: N₀ from noiseDb (the main carrier has amplitude 1, power ½)
  const N0 = Number.isFinite(noiseDb) ? 0.5 * Math.pow(10, noiseDb / 10) / 10e3 : 0;
  if (N0 > 0) {
    // a real white noise of two-sided PSD N₀/2 has variance N₀/2 · f_s per sample, which is
    // N · that over the FFT bins; put it in the bins directly (Hermitian, so the signal is real)
    const g = gaussian(mulberry32(seed)), sbin = Math.sqrt((N0 / 2) * fs * N / 2), kTop = Math.min(half, Math.ceil(F_TOP / DF));
    for (let k = 1; k < kTop; k++) {
      const a = g() * sbin, b = g() * sbin;
      re[k] += a; im[k] += b; re[N - k] += a; im[N - k] -= b;
    }
  }
  const kTop = Math.min(half, Math.ceil(F_TOP / DF));
  const ant = magnitudes(re, im, 0, kTop);

  // RF preselector (complex response), then back to the time domain
  for (let k = 1; k < half; k++) {
    const [hr, hi] = preselector(k * DF, snap(dial), Q);
    const r = re[k], i = im[k];
    re[k] = r * hr - i * hi; im[k] = r * hi + i * hr;
    re[N - k] = re[k]; im[N - k] = -im[k];
  }
  re[0] = 0; im[0] = 0; re[half] = 0; im[half] = 0;
  if (opts._returnPre) return { re, im, fLO };

  // mixer: multiplying by cos(2π f_LO t) shifts the spectrum by ±f_LO at half amplitude
  // (convolution theorem). Done bin by bin it is the same as the time-domain product (the bench
  // checks this with mixTimeDomain below), costs no FFT, and a product above f_s/2 falls off the
  // end instead of folding back.
  const { mre, mim } = mixShift(re, im, fLO);
  const mix = magnitudes(mre, mim, 0, kTop);

  // IF filter (zero-phase), then back to time; bins more than 12 B/2 away are below 10⁻⁸ for either shape
  {
    const span = ifShape === 'ideal' ? ifBw / 2 : 12 * ifBw / 2, k0 = Math.max(1, Math.floor((snap(fIF) - span) / DF)), k1 = Math.min(half - 1, Math.ceil((snap(fIF) + span) / DF));
    const keepR = new Float64Array(k1 - k0 + 1), keepI = new Float64Array(k1 - k0 + 1);
    for (let k = k0; k <= k1; k++) { const g = ifFilter(k * DF, snap(fIF), ifBw, ifShape); keepR[k - k0] = mre[k] * g; keepI[k - k0] = mim[k] * g; }
    mre.fill(0); mim.fill(0);
    for (let k = k0; k <= k1; k++) { mre[k] = keepR[k - k0]; mim[k] = keepI[k - k0]; mre[N - k] = keepR[k - k0]; mim[N - k] = -keepI[k - k0]; }
    // envelope detector: the magnitude of the analytic IF signal (positive bins only, doubled).
    // This is the ideal envelope; a rectifier would make harmonics of f_IF, and at this sample
    // rate the 36th harmonic of 455 kHz folds back to 4 kHz (16 380 kHz vs f_s = 16 384 kHz).
    var zr = new Float64Array(N), zi = new Float64Array(N);
    for (let k = k0; k <= k1; k++) { zr[k] = 2 * keepR[k - k0]; zi[k] = -2 * keepI[k - k0]; }
  }
  const ifo = magnitudes(mre, mim, Math.max(0, Math.floor((snap(fIF) - 40e3 - 2.5 * ifBw) / DF)), Math.min(half, Math.ceil((snap(fIF) + 40e3 + 2.5 * ifBw) / DF)));
  fft(zr, zi); // inverse by conjugation: z[n] = (zr[n] − j zi[n]) / N
  const cut = ifBw / 2;
  const are = new Float64Array(N), aim = new Float64Array(N);
  for (let n = 0; n < N; n++) are[n] = Math.hypot(zr[n], zi[n]) / N;
  fft(are, aim);
  const dc = are[0] / N;

  const acct = accounting({ st, dial: snap(dial), fIF: snap(fIF), fLO, Q, ifShape, ifBw, N0 });
  // AGC: scale so a clean, fully tuned station's message comes out at its own amplitude
  const ref = acct.agcRef;
  // the low-passed envelope (DC removed) needs only the bins up to B/2: evaluate it directly at
  // the plotted rate, 256 kHz (2048 points), instead of a full inverse FFT
  const dec = 64, nA = N / dec, audio = new Float64Array(nA), tAudio = new Float64Array(nA);
  const kc = Math.floor((cut + 1e-9) / DF);
  for (let i = 0; i < nA; i++) {
    let v = 0;
    const ph = 2 * Math.PI * i * dec / N;
    for (let k = 1; k <= kc; k++) v += are[k] * Math.cos(ph * k) - aim[k] * Math.sin(ph * k);
    audio[i] = ref > 0 ? (2 * v / N) / (ref * MU) : 0;
    tAudio[i] = i * dec / fs;
  }
  return { fLO, fImage, f: FREQS, ant, mix, ifo, audio, tAudio, dcIF: dc, ...acct };
}

/** The mixer in the frequency domain: Y(f) = ½ X(f − f_LO) + ½ X(f + f_LO), for 0 ≤ f < f_s/2. */
export function mixShift(re, im, fLO) {
  const { N } = GRID, half = N / 2, kL = Math.round(Math.abs(fLO) / DF);
  const mre = new Float64Array(N), mim = new Float64Array(N);
  // X at any signed bin m: X[−m] = conj X[m]; nothing at or beyond f_s/2
  const at = (m, out) => { if (m >= half || m <= -half) { out[0] = 0; out[1] = 0; return; } if (m >= 0) { out[0] = re[m]; out[1] = im[m]; } else { out[0] = re[-m]; out[1] = -im[-m]; } };
  const a = [0, 0], b = [0, 0];
  for (let k = 0; k < half; k++) {
    at(k - kL, a); at(k + kL, b);
    mre[k] = (a[0] + b[0]) / 2; mim[k] = (a[1] + b[1]) / 2;
    if (k > 0) { mre[N - k] = mre[k]; mim[N - k] = -mim[k]; }
  }
  mim[0] = 0;
  return { mre, mim };
}

/** The mixer as written on the block diagram: back to time, multiply by cos(2π f_LO t), FFT. For the bench. */
export function mixTimeDomain(re, im, fLO) {
  const { fs, N } = GRID, x = inverse(re, im), w = 2 * Math.PI * fLO / fs;
  for (let n = 0; n < N; n++) x[n] *= Math.cos(w * n);
  const mre = x, mim = new Float64Array(N);
  fft(mre, mim);
  return { mre, mim };
}

/** The preselected antenna spectrum (full Hermitian bins) for given options: for the bench. */
export function preselectedSpectrum(opts) { return simulate({ ...opts, _returnPre: true }); }

/** Cosine amplitude per positive bin, for bins k0 ≤ k < k1 (zero elsewhere: never plotted). */
function magnitudes(re, im, k0 = 0, k1 = GRID.N / 2) {
  const { N } = GRID, out = new Float64Array(N / 2);
  for (let k = k0; k < k1; k++) { const r = re[k], i = im[k]; out[k] = (k === 0 ? 1 : 2) * Math.sqrt(r * r + i * i) / N; }
  return out;
}

/** Inverse FFT of a Hermitian spectrum (a real signal), leaving re/im untouched. Plain loops: no per-element callbacks. */
function inverse(re, im) {
  const N = re.length, r = new Float64Array(N), i = new Float64Array(N);
  for (let k = 0; k < N; k++) { r[k] = re[k]; i[k] = -im[k]; }
  fft(r, i);
  for (let n = 0; n < N; n++) r[n] /= N;
  return r;
}

/**
 * Where every station's power goes, from the filter responses alone (no simulation, no noise
 * realisation): the power each station delivers at the IF output, the expected noise power
 * there, and the carrier that the AGC follows.
 */
export function accounting({ st, dial, fIF, fLO, Q, ifShape, ifBw, N0 = 0 }) {
  const fImage = imageFrequency(dial, fLO);
  const atIF = (f) => {
    // a component at RF frequency f appears at |f − f_LO| and f + f_LO, each with half its amplitude
    let g2 = 0;
    const L = Math.abs(fLO);
    for (const g of [Math.abs(f - L), f + L]) g2 += ifFilter(g, fIF, ifBw, ifShape) ** 2;
    return preselectorMag(f, dial, Q) * Math.sqrt(g2) / 2;
  };
  const sta = st.map((s) => {
    const c = CONTENT[s.content], scale = MU / PEAK[s.content];
    const carrier = s.A * atIF(s.f);
    let p = carrier ** 2 / 2;
    for (const { f, a } of c.tones) {
      const sb = s.A * scale * a / 2;
      p += ((sb * atIF(s.f - f)) ** 2 + (sb * atIF(s.f + f)) ** 2) / 2;
    }
    const role = Math.abs(s.f - dial) <= 2.5e3 ? 'tuned' : Math.abs(s.f - fImage) <= ifBw / 2 + 5e3 ? 'image' : Math.abs(s.f - dial) <= 25e3 ? 'adjacent' : 'other';
    return { f: s.f, level: s.level, content: s.content, main: s.main, role, carrierIF: carrier, powerIF: p };
  });
  // expected noise power at the IF output: every IF bin collects the RF bins that map onto it
  let noiseIF = 0;
  if (N0 > 0) {
    const lo = Math.max(DF, fIF - 4 * ifBw), hi = fIF + 4 * ifBw;
    for (let g = Math.ceil(lo / DF) * DF; g <= hi; g += DF) {
      const h = ifFilter(g, fIF, ifBw, ifShape);
      if (!h) continue;
      let s = 0;
      for (const f of sources(g, fLO)) s += preselectorMag(f, dial, Q) ** 2;
      noiseIF += (h * h) * s * N0 * DF / 4; // N₀·Δf per RF bin, ¼ from the mixer's halving
    }
  }
  const tuned = sta.find((s) => s.role === 'tuned') ?? null;
  const wantedIF = tuned ? tuned.powerIF : 0;
  const interfIF = sta.filter((s) => s !== tuned).reduce((a, s) => a + s.powerIF, 0);
  // the AGC follows the tuned carrier, or with nothing tuned the strongest carrier in the IF
  const agcRef = tuned && tuned.carrierIF > 1e-9 ? tuned.carrierIF : Math.max(0, ...sta.map((s) => s.carrierIF));
  return { sta, tuned, wantedIF, interfIF, noiseIF, agcRef, fImage };
}

// ---- readouts ------------------------------------------------------------------------------

/** Image rejection of the preselector: wanted-to-image response ratio, dB. */
export function imageRejectionDb(dial, fImage, Q) { return 20 * Math.log10(preselectorMag(dial, dial, Q) / Math.max(1e-300, preselectorMag(fImage, dial, Q))); }

/** Adjacent-channel rejection at an offset (default 10 kHz): IF filter and preselector together, dB. */
export function adjacentRejectionDb(dial, fLO, fIF, Q, ifBw, ifShape, offset = 10e3) {
  const worst = Math.max(...[-1, 1].map((s) => { const f = dial + s * offset; return preselectorMag(f, dial, Q) * ifFilter(Math.abs(f - fLO), fIF, ifBw, ifShape); }));
  return worst > 0 ? -20 * Math.log10(worst) : Infinity;
}

/** LO tuning range for the whole band, and its ratio (why AM radios put the LO above). */
export function loRange(fIF, side) {
  const a = Math.abs(loFrequency(BAND.lo, fIF, side)), b = Math.abs(loFrequency(BAND.hi, fIF, side));
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const crosses = side === 'low' && BAND.lo - fIF < 0 && BAND.hi - fIF > 0;
  return { lo, hi, ratio: crosses ? Infinity : hi / Math.max(lo, 1) };
}

// ---- listening ------------------------------------------------------------------------------

/**
 * Seconds of the receiver's audio output at sample rate sr: the IF signal's complex envelope
 * z(t) = Σ c e^{j2π δ t} around f_IF, from every station component's gain through the
 * preselector, mixer and IF filter (with the slow gates applied), plus noise shaped the same
 * way; then |z|, the same low-pass at B/2 and the same AGC as simulate(). N should be a power
 * of two. With { only: 'tuned' } it plays the tuned station alone, without noise.
 */
export function listen(opts, sr = 48000, N = 1 << 17, { only = null } = {}) {
  const { preset = 'image', dial: d = PRESETS[opts.preset ?? 'image'].dial, fIF: fi = 455e3, side = 'high', Q = 5, ifShape = 'ideal', ifBw = 10e3, program = 'tone', others = 0, noiseDb = -60, seed = 1 } = opts;
  const dial = snap(d), fIF = snap(fi), fLO = loFrequency(dial, fIF, side);
  const st = stations(preset, { program, others });
  const acct = accounting({ st, dial, fIF, fLO, Q, ifShape, ifBw });
  const zr = new Float64Array(N), zi = new Float64Array(N);
  const t = (n) => n / sr;
  const add = (f, amp, gate) => {
    // one RF cosine component of amplitude amp at f: through the preselector (complex), the mixer
    // (half amplitude at |f − f_LO|, conjugated when f < f_LO, and at f + f_LO) and the IF filter
    const [hr, hi] = preselector(f, dial, Q);
    const L = Math.abs(fLO);
    for (const g0 of [f - L, f + L]) {
      const g = Math.abs(g0), conj = g0 < 0 ? -1 : 1;
      const h = ifFilter(g, fIF, ifBw, ifShape);
      if (h < 1e-7) continue;
      const delta = g - fIF;
      if (Math.abs(delta) >= sr / 2) continue;
      const cr = amp * h * hr / 2, ci = conj * amp * h * hi / 2;
      // c · e^{j2πδt}, advanced one sample at a time by rotation (re-anchored every 4096 samples)
      const dr = Math.cos(2 * Math.PI * delta / sr), di = Math.sin(2 * Math.PI * delta / sr);
      let pr = cr, pi = ci;
      for (let n = 0; n < N; n++) {
        if ((n & 4095) === 0) { const a = 2 * Math.PI * delta * t(n), c = Math.cos(a), s = Math.sin(a); pr = cr * c - ci * s; pi = cr * s + ci * c; }
        const gt = gate ? gate(t(n)) : 1;
        if (gt) { zr[n] += gt * pr; zi[n] += gt * pi; }
        const r = pr * dr - pi * di; pi = pr * di + pi * dr; pr = r;
      }
    }
  };
  for (const s of st) {
    if (only === 'tuned' && !(Math.abs(s.f - dial) <= 2.5e3)) continue;
    add(s.f, s.A, null);
    const c = CONTENT[s.content], scale = MU / PEAK[s.content];
    for (const { f, a, gate } of c.tones) { add(s.f - f, s.A * scale * a / 2, gate); add(s.f + f, s.A * scale * a / 2, gate); }
  }
  // noise: complex white noise at the audio rate, shaped by the same gains as the RF noise
  const N0 = only ? 0 : Number.isFinite(noiseDb) ? 0.5 * Math.pow(10, noiseDb / 10) / 10e3 : 0;
  if (N0 > 0) {
    const g = gaussian(mulberry32(seed + 101)), nr = new Float64Array(N), ni = new Float64Array(N);
    for (let n = 0; n < N; n++) { nr[n] = g(); ni[n] = g(); }
    fft(nr, ni);
    const df = sr / N;
    for (let k = 0; k < N; k++) {
      const delta = (k < N / 2 ? k : k - N) * df, g = fIF + delta, h = ifFilter(g, fIF, ifBw, ifShape);
      let s = 0;
      for (const f of sources(g, fLO)) s += preselectorMag(f, dial, Q) ** 2;
      // the real IF noise has two-sided PSD (N₀/8)·s·h² at ±g; its complex envelope has 4× that,
      // (N₀/2)·s·h², so variance (N₀/2)·s·h²·sr per sample; the complex samples here have variance 2
      const amp = h * Math.sqrt(N0 * s * sr / 4);
      nr[k] *= amp; ni[k] *= amp;
    }
    for (let k = 0; k < N; k++) ni[k] = -ni[k];
    fft(nr, ni);
    for (let n = 0; n < N; n++) { zr[n] += nr[n] / N; zi[n] -= ni[n] / N; }
  }
  // envelope, low-pass at B/2, DC removed, AGC
  const er = new Float64Array(N), ei = new Float64Array(N);
  for (let n = 0; n < N; n++) er[n] = Math.hypot(zr[n], zi[n]);
  fft(er, ei);
  const df = sr / N;
  for (let k = 0; k < N; k++) { const f = (k <= N / 2 ? k : N - k) * df; if (k === 0 || f > ifBw / 2 + 1e-9) { er[k] = 0; ei[k] = 0; } }
  for (let k = 0; k < N; k++) ei[k] = -ei[k];
  fft(er, ei);
  const ref = acct.agcRef, out = new Float32Array(N);
  for (let n = 0; n < N; n++) out[n] = ref > 0 ? er[n] / N / (ref * MU) : 0;
  return out;
}
