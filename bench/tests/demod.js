// The AM link: filters, noise level, receiver gains, output SNR against theory, threshold,
// overmodulation and determinism.
import { simulateLink, coherentOutputSnrDb, convertSnrDb, fftLowpass, fftBandpass, receiverBandwidth, txPower } from '../../core/demod.js';
import { fft } from '../../core/special.js';
import { MESSAGES } from '../../core/signals.js';

const base = { kind: 'sine', fm: 1000, fc: 10000, fs: 4096000, N: 8192, seed: 4 };
const long = { ...base, N: 65536, fs: 409600 }; // 160 message periods: steady SNR estimates

export function demodChecks(check, mark) {
  mark('demod: filters');
  {
    const n = 1024, fs = 1024, x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Math.cos(2 * Math.PI * 10 * i / fs) + Math.cos(2 * Math.PI * 200 * i / fs);
    const y = fftLowpass(x, fs, 50);
    let e = 0; for (let i = 0; i < n; i++) e = Math.max(e, Math.abs(y[i] - Math.cos(2 * Math.PI * 10 * i / fs)));
    check('low-pass keeps 10 Hz and removes 200 Hz exactly', e, 0, 1e-12);
    const z = fftBandpass(x, fs, 150, 250);
    let e2 = 0; for (let i = 0; i < n; i++) e2 = Math.max(e2, Math.abs(z[i] - Math.cos(2 * Math.PI * 200 * i / fs)));
    check('band-pass keeps 200 Hz and removes 10 Hz exactly', e2, 0, 1e-12);
    check('receiver bandwidth B = 8 f_m', receiverBandwidth(1000, 10000), 8000, 0);
    check('receiver bandwidth stays below the carrier', receiverBandwidth(1000, 5000), 4000, 0);
  }

  mark('demod: noiseless receivers');
  {
    const clean = simulateLink({ ...base, mu: 0.5, snrDb: 200, receiver: 'envelope' });
    check('envelope detector: output SNR > 30 dB', clean.outSnrDb > 30, true);
    check('envelope detector: gain ≈ 1', clean.gain, 1, 0.01);
    const coh0 = simulateLink({ ...base, mu: 0.5, snrDb: 200, receiver: 'coherent', phiDeg: 0 });
    check('coherent, φ = 0: output SNR > 30 dB', coh0.outSnrDb > 30, true);
    for (const phi of [30, 60, 120, 180]) {
      const L = simulateLink({ ...base, mu: 0.5, snrDb: 200, receiver: 'coherent', phiDeg: phi });
      check(`coherent, φ = ${phi}°: gain = cos φ`, L.gain, Math.cos(phi * Math.PI / 180), 0.01);
    }
    const coh90 = simulateLink({ ...base, mu: 0.5, snrDb: 200, receiver: 'coherent', phiDeg: 90 });
    let pk = 0; for (const v of coh90.mhat) pk = Math.max(pk, Math.abs(v));
    check('coherent, φ = 90°: output vanishes', pk, 0, 0.02);
    const zero = simulateLink({ ...base, mu: 0, snrDb: 30, receiver: 'envelope' });
    check('μ = 0: recovered message is zero', zero.mhat.every((v) => v === 0), true);
    for (const [kind] of MESSAGES) {
      const L = simulateLink({ ...base, kind, mu: 0.5, snrDb: 200, receiver: 'coherent' });
      check(`${kind}: coherent receiver recovers it (SNR > 30 dB)`, L.outSnrDb > 30, true);
    }
  }

  mark('demod: overmodulation');
  {
    const over = simulateLink({ ...base, mu: 1.4, snrDb: 200, receiver: 'envelope' });
    const overC = simulateLink({ ...base, mu: 1.4, snrDb: 200, receiver: 'coherent' });
    check('μ = 1.4: envelope detector distorts (SNR < 20 dB)', over.outSnrDb < 20, true);
    check('μ = 1.4: coherent detector does not (SNR > 30 dB)', overC.outSnrDb > 30, true);
    const at1 = simulateLink({ ...base, mu: 1.0, snrDb: 200, receiver: 'envelope' });
    check('μ = 1.0: envelope detector still clean (SNR > 30 dB)', at1.outSnrDb > 30, true);
  }

  mark('demod: noise and SNR');
  {
    const noisy = simulateLink({ ...base, mu: 0, snrDb: 10, receiver: 'envelope', N: 65536, fs: 409600 });
    let v = 0; for (const r of noisy.r) v += r * r; v = v / noisy.r.length - 0.5;
    check('channel noise variance σ² = P_s f_s / (4 B SNR)', v, noisy.sigma ** 2, 0.05);
    // measure the noise itself (rf minus the clean carrier): subtracting powers would add a
    // carrier × noise cross term as large as the effect being checked
    let vb = 0;
    for (let i = 0; i < noisy.rf.length; i++) vb += (noisy.rf[i] - Math.cos(2 * Math.PI * 10000 * noisy.t[i])) ** 2;
    vb /= noisy.rf.length;
    check('after the front-end band-pass only 2B of noise is left', vb, noisy.sigma ** 2 * (2 * 2 * 8000) / 409600, 0.04);
    for (const mu of [0.5, 1]) {
      const L = simulateLink({ ...long, mu, snrDb: 20, receiver: 'coherent', seed: 9 });
      check(`coherent output SNR = 2μ²P_m/(1+μ²P_m)·SNR, μ = ${mu}`, L.outSnrDb, coherentOutputSnrDb('sine', 1000, mu, 20), 0.04);
    }
    const p60 = simulateLink({ ...long, mu: 1, snrDb: 20, receiver: 'coherent', phiDeg: 60, seed: 9 });
    check('coherent with φ = 60°: SNR drops by cos²φ (6 dB)', p60.outSnrDb, coherentOutputSnrDb('sine', 1000, 1, 20) + 20 * Math.log10(0.5), 0.06);
    let prev = -Infinity, mono = true;
    for (const snr of [0, 10, 20, 30]) { const L = simulateLink({ ...long, mu: 0.7, snrDb: snr, receiver: 'coherent', seed: 9 }); if (L.outSnrDb <= prev) mono = false; prev = L.outSnrDb; }
    check('output SNR rises with channel SNR', mono, true);
    const hi = simulateLink({ ...long, mu: 0.5, snrDb: 25, receiver: 'envelope', seed: 9 });
    check('envelope detector above threshold ≈ coherent theory', hi.outSnrDb, coherentOutputSnrDb('sine', 1000, 0.5, 25), 0.06);
    const lo = simulateLink({ ...long, mu: 0.5, snrDb: -8, receiver: 'envelope', seed: 9 });
    check('envelope detector below threshold falls > 3 dB short', lo.outSnrDb < coherentOutputSnrDb('sine', 1000, 0.5, -8) - 3, true);
  }

  mark('demod: receiver bandwidth B and the SNR reference band');
  {
    check('convertSnrDb: 2B → 2W adds 10 log(B/W)', convertSnrDb(10, 8000, 1000), 10 + 10 * Math.log10(8), 1e-12);
    check('convertSnrDb round trip', convertSnrDb(convertSnrDb(7, 8000, 2500), 2500, 8000), 7, 1e-12);
    const refB = simulateLink({ ...long, mu: 0.8, snrDb: 20, receiver: 'coherent', seed: 9, B: 8000, snrRef: 'B' });
    const refW = simulateLink({ ...long, mu: 0.8, snrDb: 20, receiver: 'coherent', seed: 9, B: 8000, snrRef: 'W' });
    // the same number of dB quoted in the narrower 2W band means a higher noise density
    check('the same SNR quoted in 2W instead of 2B means B/W times the noise power', (refW.sigma / refB.sigma) ** 2, 8000 / 1000, 1e-12);
    check('…so the output SNR falls by 10 log(B/W) = 9 dB', refB.outSnrDb - refW.outSnrDb, 10 * Math.log10(8), 0.02);
    check('theory with ref = W matches the simulation', refW.outSnrDb, coherentOutputSnrDb('sine', 1000, 0.8, 20, { B: 8000, ref: 1000 }), 0.04);
    for (const B of [2000, 4000]) {
      const L = simulateLink({ ...long, mu: 0.8, snrDb: 20, receiver: 'coherent', seed: 9, B, snrRef: 'W' });
      check(`B = ${B / 1000} kHz, SNR fixed in 2W: narrower filter, better output (theory)`, L.outSnrDb, coherentOutputSnrDb('sine', 1000, 0.8, 20, { B, ref: 1000 }), 0.04);
    }
    const fixedNoise = [8000, 2000].map((B) => simulateLink({ ...base, mu: 0.8, snrDb: 20, receiver: 'coherent', B, snrRef: 'W' }).sigma);
    check('with SNR in 2W, changing B does not change the channel noise', fixedNoise[0], fixedNoise[1], 1e-12);
    const narrow = simulateLink({ ...base, kind: 'square', mu: 0.6, snrDb: 200, receiver: 'coherent', B: 3000 });
    check('B narrower than the message (square, W = 7 kHz) cuts it: distortion', narrow.outSnrDb < 15, true);
    check('default B is still 8 f_m (golden numbers unchanged)', simulateLink({ ...base, mu: 0.5, snrDb: 20 }).sigma, simulateLink({ ...base, mu: 0.5, snrDb: 20, B: 8000 }).sigma, 0);
  }

  mark('demod: DSB-SC and SSB');
  {
    for (const scheme of ['AM', 'DSB-SC', 'SSB']) {
      const L = simulateLink({ ...long, scheme, mu: 0.8, snrDb: 10, receiver: 'coherent', seed: 9 });
      check(`${scheme}, coherent: output SNR matches theory`, L.outSnrDb, coherentOutputSnrDb('sine', 1000, 0.8, 10, { B: 8000, ref: 8000, scheme }), 0.04);
      let p = 0; for (const v of L.s) p += v * v; p /= L.s.length;
      check(`${scheme}: transmitted power as txPower() says`, p, txPower(scheme, 'sine', 1000, 0.8), 1e-6);
    }
    const am = coherentOutputSnrDb('sine', 1000, 1, 10, { B: 8000, ref: 8000, scheme: 'AM' }), dsb = coherentOutputSnrDb('sine', 1000, 1, 10, { B: 8000, ref: 8000, scheme: 'DSB-SC' });
    check('at the same SNR, DSB-SC beats AM at μ = 1 by 10 log 3 = 4.8 dB (the carrier carries no message)', dsb - am, 10 * Math.log10(3), 1e-9);
    check('SSB and DSB-SC give the same output SNR (half the bandwidth, half the noise)', coherentOutputSnrDb('sine', 1000, 1, 10, { B: 8000, ref: 8000, scheme: 'SSB' }), dsb, 1e-12);
    const spec = (x) => { const re = Float64Array.from(x), im = new Float64Array(x.length); fft(re, im); return (f) => 2 * Math.hypot(re[Math.round(f * x.length / long.fs)], im[Math.round(f * x.length / long.fs)]) / x.length; };
    const sD = spec(simulateLink({ ...long, scheme: 'DSB-SC', mu: 1, snrDb: 300, receiver: 'coherent' }).s);
    check('DSB-SC spectrum: no carrier, sidebands of 1/2', sD(10000) + Math.abs(sD(9000) - 0.5) + Math.abs(sD(11000) - 0.5), 0, 1e-9);
    const sS = spec(simulateLink({ ...long, scheme: 'SSB', mu: 1, snrDb: 300, receiver: 'coherent' }).s);
    check('SSB spectrum: upper sideband only', sS(9000) + sS(10000) + Math.abs(sS(11000) - 1), 0, 1e-9);
    const envD = simulateLink({ ...long, scheme: 'DSB-SC', snrDb: 300, receiver: 'envelope' });
    check('DSB-SC into an envelope detector: the message does not come out (gain ≈ 0)', Math.abs(envD.gain), 0, 0.02);
    const envS = simulateLink({ ...long, scheme: 'SSB', snrDb: 300, receiver: 'envelope' });
    check('single-tone SSB into an envelope detector: constant envelope, nothing out', Math.abs(envS.gain), 0, 0.02);
    const ssbPhi = simulateLink({ ...long, scheme: 'SSB', snrDb: 300, receiver: 'coherent', phiDeg: 90 });
    let pm = 0, ph = 0; for (let i = 0; i < ssbPhi.m.length; i++) { pm += ssbPhi.m[i] ** 2; ph += ssbPhi.mhat[i] ** 2; }
    check('SSB with φ = 90°: same power out (phase-shifted message, not a weaker one)', ph / pm, 1, 0.03);
    check('AM is the default: golden demod numbers unchanged', simulateLink({ ...base, mu: 0.7, snrDb: 20, seed: 5 }).outSnrDb, simulateLink({ ...base, scheme: 'AM', mu: 0.7, snrDb: 20, seed: 5 }).outSnrDb, 0);
  }

  mark('demod: determinism (share links reproduce the noise)');
  {
    const a = simulateLink({ ...base, mu: 0.7, snrDb: 10, receiver: 'envelope', seed: 77 });
    const b = simulateLink({ ...base, mu: 0.7, snrDb: 10, receiver: 'envelope', seed: 77 });
    const c = simulateLink({ ...base, mu: 0.7, snrDb: 10, receiver: 'envelope', seed: 78 });
    check('same seed, identical received trace', a.r.every((v, i) => v === b.r[i]), true);
    check('same seed, identical output SNR', a.outSnrDb, b.outSnrDb, 0);
    check('new seed, different noise', a.r.some((v, i) => v !== c.r[i]), true);
  }
}
