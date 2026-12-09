// Messages and analog modulation: spectra against closed forms, envelopes, instantaneous
// frequency, bandwidth rules and power bookkeeping.
import { besselJ } from '../../core/special.js';
import { tones, evalMessage, evalIntegral, evalDerivative, bandwidthW, power, MESSAGES } from '../../core/signals.js';
import * as M from '../../core/modulation.js';

const fc = 10000, fm = 1000;
const lineAt = (L, f) => (L.find((l) => Math.abs(l.f - f) < 1e-6) ?? { amp: 0 }).amp;
const linePower = (L) => L.reduce((s, l) => s + l.amp * l.amp / 2, 0);

export function modulationChecks(check, mark) {
  mark('messages');
  {
    let peak = 0;
    const tn = tones('square', 1);
    for (let i = 0; i < 4000; i++) peak = Math.max(peak, Math.abs(evalMessage(tn, i / 4000)));
    check('square message peaks near 1', peak, 1, 0.03);
    check('two-tone W = 2.5 fm', bandwidthW('two-tone', 1000), 2500, 1e-12);
    check('square W = 7 fm', bandwidthW('square', 1000), 7000, 1e-12);
    check('sine power 1/2', power('sine', 1000), 0.5, 1e-12);
    for (const [kind] of MESSAGES) {
      const tn2 = tones(kind, fm), T = 2 / fm, n = 4000;
      let p = 0, err = 0, derr = 0;
      for (let i = 0; i < n; i++) {
        const t = i * T / n, h = 1e-7;
        p += evalMessage(tn2, t) ** 2 / n;
        err = Math.max(err, Math.abs((evalIntegral(tn2, t + h) - evalIntegral(tn2, t - h)) / (2 * h) - evalMessage(tn2, t)));
        derr = Math.max(derr, Math.abs((evalMessage(tn2, t + h) - evalMessage(tn2, t - h)) / (2 * h) - evalDerivative(tn2, t)) / (2 * Math.PI * 7 * fm));
      }
      check(`${kind}: power() matches the time average`, power(kind, fm), p, 1e-9);
      check(`${kind}: d/dt of the integral is the message`, err, 0, 1e-5);
      check(`${kind}: derivative matches a finite difference`, derr, 0, 1e-5);
      check(`${kind}: periodic in 2/f_m`, Math.abs(evalMessage(tn2, 0.3e-3) - evalMessage(tn2, 0.3e-3 + 2 / fm)), 0, 1e-9);
    }
  }

  mark('AM');
  {
    const am = M.params('AM', 0.6, 'sine', fm), L = M.spectrumLines(am, fc);
    check('carrier amplitude 1', lineAt(L, fc), 1, 1e-9);
    check('sideband amplitude μ/2', lineAt(L, fc + fm), 0.3, 1e-9);
    check('lower sideband equals upper', lineAt(L, fc - fm), lineAt(L, fc + fm), 1e-12);
    check('exactly 3 lines', L.length, 3, 0);
    check('98% bandwidth = 2W', M.occupiedBandwidth(L, fc), 2 * fm, 1e-9);
    check('sideband power fraction μ²/(2+μ²)', M.sidebandFraction('AM', 0.6, 'sine', fm), 0.36 / 2.36, 1e-12);
    check('μ = 1 efficiency 1/3', M.sidebandFraction('AM', 1, 'sine', fm), 1 / 3, 1e-12);
    check('total power (1 + μ²/2)/2 from the lines', linePower(L), (1 + 0.36 / 2) / 2, 1e-9);
    check('μ = 0.9 not overmodulated', M.overmodulated(M.params('AM', 0.9, 'sine', fm)), false);
    check('μ = 1.0 not overmodulated (touches zero)', M.overmodulated(M.params('AM', 1.0, 'sine', fm)), false);
    check('μ = 1.2 overmodulated', M.overmodulated(M.params('AM', 1.2, 'sine', fm)), true);
    {
      let mmin = Infinity; const tn = tones('square', fm);
      for (let i = 0; i < 20000; i++) mmin = Math.min(mmin, evalMessage(tn, i * 2 / fm / 20000));
      for (const mu of [0.9, 0.97, 1.05]) check(`square, μ = ${mu}: overmodulated exactly when 1 + μ·min m < 0`, M.overmodulated(M.params('AM', mu, 'square', fm)), 1 + mu * mmin < 0);
    }
    const tr = M.traces(am, fc, 2 / fm, 2001);
    let envErr = 0, fiErr = 0;
    for (let i = 0; i < tr.t.length; i++) { envErr = Math.max(envErr, Math.abs(tr.env[i] - (1 + 0.6 * tr.m[i]))); fiErr = Math.max(fiErr, Math.abs(tr.fi[i] - fc)); }
    check('envelope = 1 + μ m(t)', envErr, 0, 1e-12);
    check('instantaneous frequency = f_c', fiErr, 0, 1e-6);
    let sErr = 0;
    for (let i = 0; i < tr.t.length; i++) sErr = Math.max(sErr, Math.abs(tr.s[i] - M.modulatedAt(am, fc, tr.t[i])));
    check('traces() s(t) agrees with modulatedAt()', sErr, 0, 1e-12);
  }

  mark('DSB-SC and SSB');
  {
    const dsb = M.spectrumLines(M.params('DSB-SC', 1, 'sine', fm), fc);
    check('DSB-SC: no carrier line', dsb.some((l) => Math.abs(l.f - fc) < 1e-6), false);
    check('DSB-SC: sidebands of 1/2', lineAt(dsb, fc + fm), 0.5, 1e-9);
    check('DSB-SC: all power in the sidebands', M.sidebandFraction('DSB-SC', 1, 'sine', fm), 1, 0);
    const trD = M.traces(M.params('DSB-SC', 1, 'sine', fm), fc, 2 / fm, 2001);
    let e = 0; for (let i = 0; i < trD.t.length; i++) e = Math.max(e, Math.abs(trD.env[i] - Math.abs(trD.m[i])));
    check('DSB-SC: envelope = |m(t)|', e, 0, 1e-12);
    check('DSB-SC: phase jumps leave gaps in f_i', Array.from(trD.fi).some((v) => Number.isNaN(v)), true);
    const ssb = M.spectrumLines(M.params('SSB', 1, 'two-tone', fm), fc);
    check('SSB two-tone: two lines', ssb.length, 2, 0);
    check('SSB: lines above the carrier only', ssb.every((l) => l.f > fc), true);
    check('SSB: bandwidth = W', M.occupiedBandwidth(ssb, fc), 2.5 * fm, 1e-9);
    check('SSB: rule bandwidth W', M.ruleBandwidth('SSB', 1, 'two-tone', fm).value, 2.5 * fm, 1e-12);
    const trS = M.traces(M.params('SSB', 1, 'sine', fm), fc, 2 / fm, 2001);
    let env = 0, fi = 0; for (let i = 0; i < trS.t.length; i++) { env = Math.max(env, Math.abs(trS.env[i] - 1)); fi = Math.max(fi, Math.abs(trS.fi[i] - (fc + fm))); }
    check('SSB, single tone: constant envelope', env, 0, 1e-12);
    check('SSB, single tone: a pure tone at f_c + f_m', fi, 0, 1e-3);
  }

  mark('FM and PM');
  {
    for (const beta of [0.5, 2, 2.405, 5]) {
      // carrier at 50 kHz so no sideband reaches 0 Hz and folds over
      const lines = M.spectrumLines(M.params('FM', beta, 'sine', fm), 50000, { threshold: 1e-12 });
      let worst = 0;
      for (let n = -8; n <= 8; n++) worst = Math.max(worst, Math.abs(lineAt(lines, 50000 + n * fm) - Math.abs(besselJ(n, beta))));
      check(`FM β=${beta}: line n is |Jₙ(β)|`, worst, 0, 1e-9);
      check(`FM β=${beta}: total power 1/2 for any β`, linePower(lines), 0.5, 1e-9);
    }
    const c = lineAt(M.spectrumLines(M.params('FM', 2.405, 'sine', fm), fc, { threshold: 0 }), fc);
    check('FM β = 2.405: carrier nearly vanishes', c, 0, 1e-4);
    const fm5 = M.params('FM', 5, 'sine', fm);
    check('FM β = 5: 98% bandwidth near Carson 2(β+1)f_m', M.occupiedBandwidth(M.spectrumLines(fm5, fc), fc), M.ruleBandwidth('FM', 5, 'sine', fm).value, 0.2);
    let last = 0, mono = true;
    for (const b of [0.5, 1, 2, 4, 8]) { const bw = M.occupiedBandwidth(M.spectrumLines(M.params('FM', b, 'sine', fm), fc), fc); if (bw < last) mono = false; last = bw; }
    check('FM: 98% bandwidth grows with β', mono, true);
    const trF = M.traces(fm5, fc, 2 / fm, 4001);
    let fmax = -Infinity, envF = 0;
    for (let i = 0; i < trF.t.length; i++) { if (Number.isFinite(trF.fi[i])) fmax = Math.max(fmax, trF.fi[i]); envF = Math.max(envF, Math.abs(trF.env[i] - 1)); }
    check('FM peak instantaneous frequency f_c + β f_m', fmax, fc + 5 * fm, 1e-3);
    check('FM: constant envelope', envF, 0, 1e-12);
    const pm = M.spectrumLines(M.params('PM', 2, 'sine', fm), fc, { threshold: 1e-9 });
    check('PM sine, k_p = 2: carrier line |J0(2)|', lineAt(pm, fc), Math.abs(besselJ(0, 2)), 1e-9);
    check('PM sine, k_p = 2: first sideband |J1(2)|', lineAt(pm, fc + fm), Math.abs(besselJ(1, 2)), 1e-9);
    const trP = M.traces(M.params('PM', 2, 'sine', fm), fc, 2 / fm, 4001);
    let pmax = -Infinity; for (const v of trP.fi) if (Number.isFinite(v)) pmax = Math.max(pmax, v);
    check('PM peak f_i = f_c + k_p f_m (sine)', pmax, fc + 2 * fm, 1e-3);
    check('FM, PM: sideband fraction not defined', M.sidebandFraction('FM', 2, 'sine', fm) === null && M.sidebandFraction('PM', 2, 'sine', fm) === null, true);
    check('Carson for FM β = 2: 2(Δf + W) = 6 kHz', M.ruleBandwidth('FM', 2, 'sine', fm).value, 6000, 1e-12);
  }

  mark('every scheme × message');
  for (const s of M.SCHEMES) for (const [kind] of MESSAGES) {
    const p = M.params(s, (M.INDEX[s] ?? { def: 1 }).def, kind, fm);
    const tr = M.traces(p, fc, 2 / fm, 1500);
    const L = M.spectrumLines(p, fc);
    const finite = [tr.s, tr.env, tr.m].every((a) => Array.from(a).every(Number.isFinite));
    check(`${s} / ${kind}: finite traces, at least one line`, finite && L.length > 0, true);
  }
}
