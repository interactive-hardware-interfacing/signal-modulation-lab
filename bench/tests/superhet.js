// Superheterodyne receiver: the grid, the mixer's products, the image, the preselector and IF
// filter responses, the per-station accounting against the simulated spectra, the recovered
// audio, and the listening path against the full chain.
import * as H from '../../core/superhet.js';

const kHz = 1e3;
const bin = (f) => Math.round(f / H.DF);
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

export function superhetChecks(check, mark) {
  mark('superhet: grid and frequency plan');
  check('bins are 125 Hz', H.DF, 125, 0);
  {
    // the worst case the controls allow: dial 1700 kHz, IF 1000 kHz, LO above → LO 2.7 MHz, image 3.7 MHz
    const fLO = H.loFrequency(1700 * kHz, 1000 * kHz, 'high'), img = H.imageFrequency(1700 * kHz, fLO);
    check('highest product (LO + image, plus 5 kHz of audio) stays below f_s/2: nothing aliases', fLO + img + 5 * kHz < H.GRID.fs / 2, true);
  }
  check('600 kHz, 455 kHz IF, LO above: LO at 1055 kHz', H.loFrequency(600 * kHz, 455 * kHz, 'high'), 1055 * kHz, 0);
  check('…and the image at 1510 kHz (f_RF + 2 f_IF)', H.imageFrequency(600 * kHz, 1055 * kHz), 1510 * kHz, 0);
  check('LO below: 1000 kHz → LO 545 kHz, image 90 kHz (f_RF − 2 f_IF)', H.imageFrequency(1000 * kHz, H.loFrequency(1000 * kHz, 455 * kHz, 'low')), 90 * kHz, 0);
  check('LO below at 540 kHz (LO 85 kHz): the image is 370 kHz, which reaches the IF through the sum product', H.imageFrequency(540 * kHz, H.loFrequency(540 * kHz, 455 * kHz, 'low')), 370 * kHz, 0);
  {
    const hi = H.loRange(455 * kHz, 'high'), lo = H.loRange(455 * kHz, 'low');
    check('LO above: tuning range 985–2155 kHz, ratio 2.19', hi.ratio, 2155 / 985, 1e-9);
    check('LO below: 75–1245 kHz, ratio 16.6 (why AM radios put the LO above)', lo.ratio, 1245 / 75, 1e-9);
    check('LO below with a 1000 kHz IF: the LO would pass through zero (infinite ratio)', H.loRange(1000 * kHz, 'low').ratio === Infinity, true);
  }

  mark('superhet: preselector and IF filter');
  {
    check('preselector: 0 dB at its centre', H.preselectorMag(800 * kHz, 800 * kHz, 10), 1, 1e-12);
    // −3 dB points of a second-order resonator: bandwidth f₀/Q
    const f0 = 800 * kHz, Q = 10, lo = f0 * (Math.sqrt(1 + 1 / (4 * Q * Q)) - 1 / (2 * Q)), hi = lo + f0 / Q;
    check('preselector: −3 dB at both edges of a band f₀/Q wide', Math.hypot(H.preselectorMag(lo, f0, Q) - Math.SQRT1_2, H.preselectorMag(hi, f0, Q) - Math.SQRT1_2), 0, 1e-12);
    check('preselector: 20.5 dB of image rejection at Q = 5 (600 → 1510 kHz)', H.imageRejectionDb(600 * kHz, 1510 * kHz, 5), 20.51, 0.01);
    check('…and 40 dB more for 100× the Q (well above resonance, |H| ∝ 1/Q)', H.imageRejectionDb(600 * kHz, 1510 * kHz, 500) - H.imageRejectionDb(600 * kHz, 1510 * kHz, 5), 40, 0.01);
    check('ideal IF filter: passes f_IF ± B/2, nothing beyond', H.ifFilter(460 * kHz, 455 * kHz, 10 * kHz) === 1 && H.ifFilter(460.125 * kHz, 455 * kHz, 10 * kHz) === 0, true);
    check('ceramic IF filter: −3 dB at f_IF ± B/2', 20 * Math.log10(H.ifFilter(460 * kHz, 455 * kHz, 10 * kHz, 'ceramic')), -3.01, 0.01);
    check('ceramic IF filter: −24 dB one channel (10 kHz) away', 20 * Math.log10(H.ifFilter(465 * kHz, 455 * kHz, 10 * kHz, 'ceramic')), -24.1, 0.05);
    check('adjacent-channel rejection: ideal 10 kHz filter, infinite', H.adjacentRejectionDb(1000 * kHz, 1455 * kHz, 455 * kHz, 5, 10 * kHz, 'ideal') === Infinity, true);
    check('…ceramic: 24 dB plus the preselector’s small share', H.adjacentRejectionDb(1000 * kHz, 1455 * kHz, 455 * kHz, 5, 10 * kHz, 'ceramic'), 24.1 + -20 * Math.log10(H.preselectorMag(1010 * kHz, 1000 * kHz, 5)), 0.01);
  }

  mark('superhet: the mixer and the image');
  {
    const r = H.simulate({ preset: 'image', noiseDb: -Infinity });
    const hp = (f) => H.preselectorMag(f, 600 * kHz, 5);
    check('mixer: the 600 kHz carrier appears at the difference, 455 kHz…', r.mix[bin(455 * kHz)] > 0.1, true);
    check('…and the sum, 1655 kHz, with half its (preselected) amplitude', r.mix[bin(1655 * kHz)], hp(600 * kHz) / 2, 1e-9);
    check('the 1510 kHz station’s sum product is at 2565 kHz', r.mix[bin(2565 * kHz)], Math.pow(10, 10 / 20) * hp(1510 * kHz) / 2, 1e-9);
    // both carriers land on 455 kHz: the bin holds their (in-phase) sum
    // wanted: 600 − 1055 < 0, so it arrives conjugated (H is real at the centre anyway); image:
    // 1510 − 1055 > 0 keeps the preselector's phase. Their complex amplitudes add on one bin.
    const [ir, ii] = H.preselector(1510 * kHz, 600 * kHz, 5), Ai = Math.pow(10, 10 / 20);
    const sum = Math.hypot(0.5 + Ai * ir / 2, Ai * ii / 2);
    check('wanted station and image land on the same IF bin: the 455 kHz line holds both', r.ifo[bin(455 * kHz)], sum, 1e-9);
    check('…and the image adds −10.5 dB to it (+10 dB station, 20.5 dB rejection)', 10 * Math.log10(r.sta.find((s) => s.role === 'image').powerIF / r.wantedIF), 10 - 20.51, 0.05);
    check('stations at 880 and 1200 kHz never reach the IF output', r.sta.filter((s) => s.role === 'other').every((s) => s.powerIF === 0), true);
    check('LO above inverts the spectrum: the upper sideband (601 kHz) comes out below the IF, at 454 kHz', r.ifo[bin(454 * kHz)] > 0.05 && r.mix[bin(456 * kHz)] > 0.05, true);
  }

  {
    // the mixer: the frequency-domain shift equals an actual multiplication by cos(2π f_LO t)
    for (const o of [{ preset: 'image', noiseDb: -30 }, { preset: 'crowded', side: 'low', noiseDb: -Infinity }, { preset: 'quiet', fIF: 300 * kHz, noiseDb: -20 }]) {
      const P = H.preselectedSpectrum(o), a = H.mixShift(P.re, P.im, P.fLO), b = H.mixTimeDomain(P.re, P.im, P.fLO);
      // the time-domain product folds sum products above f_s/2 back down (noise reaches f_s/2); the
      // shift drops them. Compare every bin those folded products cannot reach (all of them when
      // there is no noise).
      const kL = Math.round(Math.abs(P.fLO) / H.DF), lim = Number.isFinite(o.noiseDb) ? H.GRID.N / 2 - kL : H.GRID.N / 2;
      let e = 0, m = 0;
      for (let k = 0; k < lim; k++) { e = Math.max(e, Math.hypot(a.mre[k] - b.mre[k], a.mim[k] - b.mim[k])); m = Math.max(m, Math.hypot(b.mre[k], b.mim[k])); }
      check(`mixer: spectral shift = time-domain multiplication by the LO (${o.preset}${o.side ? ', LO below' : ''}${Number.isFinite(o.noiseDb) ? ', with noise' : ''})`, e / m, 0, 1e-9);
    }
  }

  mark('superhet: accounting against the simulated spectra');
  // (cases where no two stations' lines land on the same IF bin: lines that do, like a station and
  // its exact image, add as amplitudes, which the 455 kHz check in the image section verifies)
  for (const [preset, dial, ifShape, side] of [['image', 880 * kHz, 'ideal', 'high'], ['crowded', 1000 * kHz, 'ceramic', 'high'], ['crowded', 1000 * kHz, 'ideal', 'low'], ['quiet', 1000 * kHz, 'ceramic', 'high'], ['image', 600 * kHz, 'ceramic', 'low']]) {
    const r = H.simulate({ preset, dial, ifShape, side, ifBw: 12 * kHz, noiseDb: -Infinity });
    let sim = 0;
    for (let k = 1; k < r.ifo.length; k++) sim += r.ifo[k] ** 2 / 2;
    const acc = r.sta.reduce((a, s) => a + s.powerIF, 0);
    check(`${preset} at ${dial / kHz} kHz, ${ifShape}, LO ${side}: IF output power from the spectrum = the analytic sum over stations`, sim / acc, 1, 1e-9);
  }
  {
    // noise: away from every station's lines, the IF bins carry exactly the analytic noise density
    const r = H.simulate({ preset: 'quiet', noiseDb: -30, ifShape: 'ideal', ifBw: 20 * kHz, seed: 4 });
    const occupied = new Set();
    for (const s of r.sta) for (const off of [0, ...H.CONTENT[s.content === 'program' ? 'tone' : s.content].tones.flatMap((t) => [t.f, -t.f])]) occupied.add(bin(Math.abs(s.f + off - r.fLO)));
    let p = 0, n = 0;
    for (let k = bin(445.5 * kHz); k <= bin(464.5 * kHz); k++) if (!occupied.has(k)) { p += r.ifo[k] ** 2 / 2; n++; }
    const perBin = r.noiseIF / (20 * kHz / H.DF + 1);
    check('IF noise from the simulation matches the expected noise power (per bin, ±5%)', p / n / perBin, 1, 0.05);
  }

  mark('superhet: recovered audio');
  {
    const r = H.simulate({ preset: 'quiet', noiseDb: -Infinity });
    // least-squares fit a·cos + b·sin at 1 kHz (the preselector's phase delays the audio a little)
    const fit = (audio, t) => { let cc = 0, cs = 0, ss = 0, yc = 0, ys = 0; for (let i = 0; i < t.length; i++) { const c = Math.cos(2 * Math.PI * 1000 * t[i]), s = Math.sin(2 * Math.PI * 1000 * t[i]); cc += c * c; cs += c * s; ss += s * s; yc += audio[i] * c; ys += audio[i] * s; } const d = cc * ss - cs * cs, a = (yc * ss - ys * cs) / d, b = (ys * cc - yc * cs) / d; let e = 0; for (let i = 0; i < t.length; i++) e = Math.max(e, Math.abs(audio[i] - a * Math.cos(2 * Math.PI * 1000 * t[i]) - b * Math.sin(2 * Math.PI * 1000 * t[i]))); return { amp: Math.hypot(a, b), ph: Math.atan2(b, a), resid: e }; };
    const q = fit(r.audio, r.tAudio);
    check('quiet band, tone program: the recovered audio is a 1 kHz tone of amplitude 1 (AGC)', q.amp, 1, 1e-3);
    check('…with nothing else in it', q.resid, 0, 1e-6);
    // the preselector's phase at ±1 kHz delays the tone: the sidebands turn by ∓atan(Q·x)
    // AM's envelope turns by half the difference of the sideband phases: (θ(999 kHz) − θ(1001 kHz)) / 2
    const th = (f) => { const [r, i] = H.preselector(f, 1000 * kHz, 5); return Math.atan2(i, r); };
    check('…delayed by exactly the preselector’s phase: half the sidebands’ phase difference', q.ph, (th(999 * kHz) - th(1001 * kHz)) / 2, 1e-6);
    const sharp = H.simulate({ preset: 'quiet', noiseDb: -Infinity, Q: 200 });
    check('a very sharp preselector (Q 200) trims the sidebands: the 1 kHz tone loses 1.6 dB', 20 * Math.log10(rms(Array.from(sharp.audio)) / rms(Array.from(r.audio))), 20 * Math.log10(H.preselectorMag(1001 * kHz, 1000 * kHz, 200)), 0.02);
    const wide = H.simulate({ preset: 'quiet', noiseDb: -Infinity, program: 'wide', ifBw: 4 * kHz });
    // nothing above B/2 = 2 kHz survives: compare against the program's harmonics ≤ 2 kHz only
    const low = H.CONTENT.wide.tones.filter((t) => t.f <= 2000);
    const pk = (() => { let m = 0; for (let i = 0; i < 8000; i++) { const t = i / 8000 / 125; let s = 0; for (const { f, a } of H.CONTENT.wide.tones) s += a * Math.cos(2 * Math.PI * f * t); m = Math.max(m, Math.abs(s)); } return m; })();
    let e2 = 0;
    for (let i = 0; i < wide.audio.length; i++) { const t = wide.tAudio[i]; let s = 0; for (const { f, a } of low) s += a * Math.cos(2 * Math.PI * f * t); e2 = Math.max(e2, Math.abs(wide.audio[i] - s / pk)); }
    check('wideband program through a 4 kHz IF: only the harmonics up to 2 kHz come out (the treble is gone)', e2, 0, 5e-3);
    const a = H.simulate({ noiseDb: -40, seed: 9 }), b = H.simulate({ noiseDb: -40, seed: 9 });
    check('same seed, same audio', a.audio.every((v, i) => v === b.audio[i]), true);
  }

  mark('superhet: listening path against the full chain');
  {
    // listen() at 256 kHz over 2048 samples covers exactly the chain's 8 ms window at its plotted rate
    for (const opts of [{ preset: 'image' }, { preset: 'image', Q: 1.5, ifShape: 'ceramic' }, { preset: 'crowded', ifBw: 10 * kHz }, { preset: 'quiet', program: 'wide', ifBw: 9 * kHz }, { preset: 'crowded', side: 'low', ifBw: 10 * kHz }]) {
      const r = H.simulate({ ...opts, noiseDb: -Infinity }), z = H.listen({ ...opts, noiseDb: -Infinity }, 256000, 2048);
      let e = 0; for (let i = 0; i < z.length; i++) e = Math.max(e, Math.abs(z[i] - r.audio[i]));
      check(`listening = the chain: ${JSON.stringify(opts).replace(/"/g, '')}`, e, 0, 5e-3);
    }
    const alone = H.listen({ preset: 'image' }, 256000, 2048, { only: 'tuned' });
    let pk = 0, sum = 0; for (const v of alone) { pk = Math.max(pk, Math.abs(v)); sum += v; }
    check('“tuned station alone”: the clean 1 kHz message, amplitude 1', pk, 1, 2e-3);
    check('…with no DC (the detector removes it)', sum / alone.length, 0, 1e-6);
    // noise: the audio noise (residual against the noiseless output) has the same power both ways
    const o = { preset: 'quiet', noiseDb: -20 };
    const clean = H.simulate({ ...o, noiseDb: -Infinity }).audio;
    let ps = 0, n = 0;
    for (let s = 1; s <= 6; s++) { const a = H.simulate({ ...o, seed: s }).audio; for (let i = 0; i < a.length; i++) { ps += (a[i] - clean[i]) ** 2; n++; } }
    const zc = H.listen({ ...o, noiseDb: -Infinity }, 256000, 2048);
    let pl = 0, m = 0;
    for (let s = 1; s <= 6; s++) { const a = H.listen({ ...o, seed: s }, 256000, 2048); for (let i = 0; i < a.length; i++) { pl += (a[i] - zc[i]) ** 2; m++; } }
    check('audio noise power: listening = the chain (±15%)', (pl / m) / (ps / n), 1, 0.15);
  }
}
