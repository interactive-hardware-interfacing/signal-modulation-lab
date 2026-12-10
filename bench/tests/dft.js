// The FFT tab's slow DFT: agreement with the FFT, the bin-as-correlation picture, amplitudes,
// leakage and windows, and synthesis back to the samples.
import * as F from '../../core/dft.js';
import { fft } from '../../core/special.js';

export function dftChecks(check, mark) {
  mark('FFT tab: the DFT written out');
  {
    const x = F.samples('harm', { N: 32, f: 3 });
    const X = F.dft(x), re = Float64Array.from(x), im = new Float64Array(32);
    fft(re, im);
    let e = 0; for (let k = 0; k < 32; k++) e = Math.max(e, Math.abs(X.re[k] - re[k]), Math.abs(X.im[k] - im[k]));
    check('slow DFT equals the FFT', e, 0, 1e-10);
    const T = F.terms(x, 3);
    check('the N terms of bin k add up to X[k]', Math.hypot(T.reduce((s, t) => s + t[0], 0) - X.re[3], T.reduce((s, t) => s + t[1], 0) - X.im[3]), 0, 1e-12);
    let sym = 0; for (let k = 1; k < 32; k++) sym = Math.max(sym, Math.abs(X.re[k] - X.re[32 - k]), Math.abs(X.im[k] + X.im[32 - k]));
    check('real signal: X[N−k] is the conjugate of X[k]', sym, 0, 1e-10);
    let pt = 0, pf = 0; x.forEach((v) => { pt += v * v; }); for (let k = 0; k < 32; k++) pf += X.re[k] ** 2 + X.im[k] ** 2;
    check('Parseval', pf / 32, pt, 1e-12);
  }
  {
    const A = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 3 })));
    check('a unit tone on bin 3 reads amplitude 1 at k = 3', A[3], 1, 1e-12);
    check('…and nothing at k = 4 (the chain curls back to zero)', A[4], 0, 1e-12);
    const h = F.amplitudes(F.dft(F.samples('harm', { N: 64, f: 2 })));
    check('tone + 3rd harmonic: amplitudes 1 and 0.5 at bins 2 and 6', Math.abs(h[2] - 1) + Math.abs(h[6] - 0.5), 0, 1e-12);
    const sq = F.amplitudes(F.dft(F.samples('square', { N: 256, f: 2 })));
    check('square wave: 3rd harmonic ≈ 4/(3π)', sq[6], 4 / (3 * Math.PI), 0.02);
    check('square wave: even harmonics are zero', sq[4] + sq[8], 0, 1e-9);
    for (const w of ['hann', 'blackman']) {
      const wn = F.windowFn(w, 32), Aw = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 5 }), wn), wn);
      check(`${w} window keeps an on-bin tone at amplitude 1 (symmetric window: within 0.1%)`, Aw[5], 1, 1e-3);
    }
    const off = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 3.5 })));
    check('a tone between bins leaks: energy at bins 3 and 4, and well beyond', off[3] > 0.5 && off[4] > 0.5 && off[10] > 0.02, true);
    const wh = F.windowFn('hann', 32), offH = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 3.5 }), wh), wh);
    check('Hann keeps the leakage close (bin 10 at least 10× smaller)', offH[10] < off[10] / 10, true);
    const al = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 29 })));
    check('a tone at 29 bins (above N/2) shows up at N − 29 = 3', al[3], 1, 1e-9);
  }
  {
    const x = F.samples('noisy', { N: 32, f: 4, seed: 3 }), X = F.dft(x);
    const all = Array.from({ length: 17 }, (_, k) => k);
    let e = 0; for (let n = 0; n < 32; n++) e = Math.max(e, Math.abs(F.synthesize(X, all, n) - x[n]));
    check('rebuild from every bin passes exactly through the samples', e, 0, 1e-10);
    check('strongest bin of a noisy tone is the tone', F.strongest(X, 1)[0], 4, 0);
    const s1 = F.synthesize(F.dft(F.samples('tone', { N: 32, f: 4 })), [4], 1.5);
    check('a single kept bin rebuilds that cosine between the samples too', s1, Math.cos(2 * Math.PI * 4 * 1.5 / 32), 1e-12);
    const a = F.samples('noisy', { N: 16, f: 2, seed: 9 }), b = F.samples('noisy', { N: 16, f: 2, seed: 9 });
    check('noise is seeded (share links reproduce it)', a.every((v, i) => v === b[i]), true);
  }
}
