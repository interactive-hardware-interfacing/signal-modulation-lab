// Time and frequency: the numerical transform against the closed-form pairs, Parseval, and the
// stretch, delay and carrier theorems; Fourier-series lines against known coefficients.
import * as TF from '../../core/timefreq.js';

const maxErr = (id, o, F = 20) => {
  const S = TF.pulseSpectrum(id, o); let e = 0, pk = 0;
  for (let j = 0; j < S.f.length; j++) {
    if (Math.abs(S.f[j]) > F) continue;
    const [r, i] = TF.pulseTransform(id, S.f[j], o);
    pk = Math.max(pk, Math.hypot(r, i)); e = Math.max(e, Math.hypot(S.re[j] - r, S.im[j] - i));
  }
  return e / pk;
};

export function timefreqChecks(check, mark) {
  mark('time and frequency: pulses');
  const tolFor = { rect: 1e-3, tri: 1e-4, gauss: 1e-9, exp: 1e-2 };
  for (const [id] of TF.PULSES) {
    if (id === 'sinc') continue;
    check(`${id}: FFT of y(t) matches the closed-form X(f)`, maxErr(id, { width: 1 }), 0, tolFor[id]);
    check(`${id}: …after stretch, delay and a carrier too`, maxErr(id, { width: 1, a: 2, t0: 0.7, fc: 5 }), 0, tolFor[id] * 2);
  }
  check('sinc pulse: matches inside the band (Gibbs ripple only near the edge)', (() => {
    const o = { width: 1 }, S = TF.pulseSpectrum('sinc', o); let e = 0;
    for (let j = 0; j < S.f.length; j++) if (Math.abs(S.f[j]) < 0.4) e = Math.max(e, Math.abs(S.re[j] - TF.pulseTransform('sinc', S.f[j], o)[0]));
    return e;
  })(), 0, 0.02);
  for (const [id] of TF.PULSES) {
    const S = TF.pulseSpectrum(id, { width: 0.8, a: 1.5, t0: -0.4, fc: 3 });
    check(`${id}: Parseval, energy in time = energy in frequency`, TF.energyFreq(S.re, S.im, S.df), TF.energyTime(S.y, S.dt), 1e-9);
  }
  {
    const S = TF.pulseSpectrum('rect', { width: 2 });
    check('rect: Y(0) = area = τ', S.re[S.f.length / 2], 2, 1e-3);
    check('rect, τ = 1: energy exactly 1 (midpoint grid: the jumps fall between samples)', TF.energyTime(TF.pulseSpectrum('rect', { width: 1 }).y, S.dt), 1, 1e-12);
    check('rect, τ = 1: area exactly 1', TF.pulseSpectrum('rect', { width: 1 }).y.reduce((a, b) => a + b, 0) * S.dt, 1, 1e-12);
    const g = TF.pulseTransform('gauss', 0, { width: 1, a: 2 });
    check('stretch a = 2: the spectrum is half as tall at f = 0', g[0], 0.5, 1e-12);
    check('stretch a = 2: …and twice as wide (value at 2f equals the original at f)', TF.pulseTransform('gauss', 0.6, { width: 1, a: 2 })[0] * 2, TF.pulseTransform('gauss', 0.3, { width: 1 })[0], 1e-12);
    const d = TF.pulseSpectrum('tri', { width: 1, t0: 1.25 }), u = TF.pulseSpectrum('tri', { width: 1 });
    let me = 0; for (let j = 0; j < d.f.length; j++) me = Math.max(me, Math.abs(Math.hypot(d.re[j], d.im[j]) - Math.hypot(u.re[j], u.im[j])));
    check('delay: |Y(f)| unchanged', me, 0, 1e-9);
    const j = d.f.findIndex((f) => Math.abs(f - 0.25) < 1e-9);
    check('delay 1.25 ms: phase at 0.25 kHz is −360°·0.25·1.25 = −112.5°', Math.atan2(d.im[j], d.re[j]) * 180 / Math.PI, -112.5, 1e-6);
    const m = TF.pulseSpectrum('gauss', { width: 1, fc: 6 });
    const at = (f) => { const k = m.f.findIndex((x) => Math.abs(x - f) < 1e-9); return m.re[k]; };
    check('carrier 6 kHz: copy at +6 kHz is half the original peak', at(6), 0.5, 1e-6);
    check('carrier 6 kHz: …and at −6 kHz', at(-6), 0.5, 1e-6);
    check('carrier: half the energy (cos² averages to ½)', TF.energyTime(m.y, m.dt) / TF.energyTime(TF.pulseSpectrum('gauss', { width: 1 }).y, m.dt), 0.5, 1e-6);
    const w1 = TF.pulseSpectrum('gauss', { width: 1 }), w2 = TF.pulseSpectrum('gauss', { width: 1, a: 2 });
    const tb = (S) => TF.durationHolding(S.t, S.y, 0.99) * TF.spanHolding(S.f, Array.from(S.re, (r, i) => r * r + S.im[i] ** 2), 0.99);
    check('duration × bandwidth is unchanged by stretching', tb(w2), tb(w1), 0.02);
  }

  mark('time and frequency: periodic lines');
  {
    const sq = TF.periodicLines('square', { f0: 1 }), at = (L, f) => L.find((l) => Math.abs(l.f - f) < 1e-9)?.mag ?? 0;
    for (const n of [1, 3, 5, 7]) check(`square: |c_${n}| = 2/(πn)`, at(sq, n), 2 / (Math.PI * n), 2e-3);
    check('square, 50%: no even harmonics', Math.max(at(sq, 2), at(sq, 4), at(sq, 0)), 0, 1e-9);
    const pt = TF.periodicLines('pulses', { f0: 1, duty: 0.25 });
    check('pulse train, d = 25%: c₀ = d', at(pt, 0), 0.25, 1e-9);
    check('pulse train, d = 25%: |c₁| = d·sinc(d)', at(pt, 1), 0.25 * Math.sin(Math.PI * 0.25) / (Math.PI * 0.25), 1e-3);
    check('pulse train, d = 25%: the 4th harmonic vanishes (sinc null)', at(pt, 4), 0, 1e-9);
    const tr = TF.periodicLines('tri', { f0: 1 });
    check('triangle: |c₁| = 4/π²', at(tr, 1), 4 / Math.PI ** 2, 1e-4);
    check('triangle: |c₃| = 4/(9π²)', at(tr, 3), 4 / (9 * Math.PI ** 2), 1e-4);
    const fm = TF.periodicLines('fm', { f0: 1 });
    for (const n of [0, 1, 2, 3]) check(`FM β = 2.5: line at 8 + ${n} kHz is ½|J_${n}(2.5)|`, at(fm, 8 + n), 0.5 * Math.abs(TF.besselJ(n, 2.5)), 1e-6);
    const am = TF.periodicLines('am', { f0: 1 });
    check('AM μ = 0.8: sideband μ/4, carrier ½', at(am, 9) / at(am, 8), 0.4, 1e-9);
    const st = TF.periodicLines('sine', { f0: 1, a: 2 });
    check('stretch a = 2: the sine’s lines move to ±2 kHz, same height', at(st, 2), 0.5, 1e-9);
    const dl = TF.periodicLines('sine', { f0: 1, t0: 0.25 }).find((l) => Math.abs(l.f - 1) < 1e-9);
    check('delay a quarter period: the +f₀ line turns by −90°', dl.ph * 180 / Math.PI, -90, 1e-6);
    const md = TF.periodicLines('sine', { f0: 1, fc: 10 });
    check('carrier 10 kHz: four lines at ±9 and ±11 kHz, ¼ each', md.length === 4 && md.every((l) => Math.abs(l.mag - 0.25) < 1e-9) && at(md, 11) > 0 && at(md, -9) > 0, true);
    // Parseval and synthesis: rebuild y(t) from the lines
    for (const id of ['sine', 'two', 'tri', 'am', 'fm']) {
      const o = { f0: 1.5, a: 1.2, t0: 0.3, fc: 4 }, L = TF.periodicLines(id, o);
      let e = 0;
      for (let i = 0; i < 200; i++) {
        const t = -2 + i * 0.0173;
        const y = L.reduce((s, l) => s + l.re * Math.cos(2 * Math.PI * l.f * t) - l.im * Math.sin(2 * Math.PI * l.f * t), 0);
        e = Math.max(e, Math.abs(y - TF.periodicAt(id, t, o)));
      }
      check(`${id}: the lines rebuild y(t) after all three operations`, e, 0, id === 'tri' ? 5e-3 : 1e-6);
    }
    const p = TF.periodicLines('two', { f0: 1 }).reduce((s, l) => s + l.mag ** 2, 0);
    check('two tones: Σ|c_n|² = ½ + ⅛ (power of each cosine A²/2)', p, 0.625, 1e-9);
  }
}
