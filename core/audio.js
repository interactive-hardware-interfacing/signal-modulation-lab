// Audio clips, built from the same numerics as the plots. Pure: returns Float32Arrays; the app
// hands them to Web Audio.

import { params, envelopeAt } from './modulation.js';
import { simulateLink } from './demod.js';

/** Short fade in and out so clips start and stop without a click. */
export function fade(x, sr, ms = 30) {
  const n = Math.min(Math.floor(sr * ms / 1000), Math.floor(x.length / 2));
  for (let i = 0; i < n; i++) { const g = i / n; x[i] *= g; x[x.length - 1 - i] *= g; }
  return x;
}

export function normalize(x, peak = 0.3) {
  let m = 1e-12;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}

/**
 * Modulation you can hear. The carrier is moved to 880 Hz and the message slowed to 4 Hz, so
 * AM is heard as tremolo (loudness wobble) and FM / PM as vibrato (pitch wobble).
 * NOT TO SCALE for FM and PM: their deviation is multiplied by `exaggerate` so the vibrato is
 * audible at the slider's β. The page says so next to the button (analog tab `listenWarn`).
 */
export const LISTEN = { fc: 880, fm: 4, exaggerate: 10 };

export function analogClip(scheme, k, kind, sr, seconds = 2.5) {
  const angle = scheme === 'FM' || scheme === 'PM';
  const p = params(scheme, angle ? k * LISTEN.exaggerate : k, kind, LISTEN.fm);
  const n = Math.floor(sr * seconds), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr, [gr, gi] = envelopeAt(p, t), w = 2 * Math.PI * LISTEN.fc * t;
    x[i] = gr * Math.cos(w) - gi * Math.sin(w);
  }
  // AM keeps its loudness relation to μ: scale by the AM peak (1 + μ) rather than the clip peak.
  if (scheme === 'AM') { const s = 0.3 / (1 + k); for (let i = 0; i < n; i++) x[i] *= s; }
  else normalize(x, 0.3);
  return fade(x, sr);
}

/**
 * The AM link of the Demodulation tab, run at an audio rate over N = 2¹⁷ samples (about 2.7 s at
 * 48 kHz). The carrier is sr / 8 (6 kHz at 48 kHz); the message fundamental is moved to about
 * 330 Hz, nudged so a whole (even) number of periods fits the window and the receiver's exact
 * low-pass applies. Returns { received, recovered, fc, fm }.
 */
export function demodClips({ scheme = 'AM', kind, mu, snrDb, receiver, phiDeg, bOverFm = 8, snrRef = 'B' }, sr, N = 1 << 17, seed = 3) {
  const fc = sr / 8;
  const cycles = 2 * Math.round(330 * N / sr / 2);
  const fm = cycles * sr / N;
  // the receiver bandwidth scales with the message, as in the plotted link (B = bOverFm · f_m)
  const B = Math.min(bOverFm * fm, 0.95 * fc);
  const L = simulateLink({ scheme, kind, fm, fc, mu, snrDb, receiver, phiDeg, fs: sr, N, seed, B, snrRef });
  const received = normalize(Float32Array.from(L.rf), 0.25); // after the front-end band-pass
  // Scale the recovered message by the clean message's peak, not its own, so the cos φ fade
  // and the noise level are heard as they are.
  const recovered = Float32Array.from(L.mhat, (v) => Math.max(-0.9, Math.min(0.9, v * 0.3)));
  return { received: fade(received, sr), recovered: fade(recovered, sr), fc, fm };
}
