// erfc, Q, Bessel and FFT against reference values and identities.
import { erfc, qfunc, besselJ, fft } from '../../core/special.js';
import * as S from '../../core/special.js';
import { mulberry32, gaussian } from '../../core/rng.js';

export function specialChecks(check, mark) {
  mark('special functions: reference values');
  check('erfc(0) = 1', erfc(0), 1, 1e-7);
  check('erfc(1)', erfc(1), 0.157299207050285, 1e-6);
  check('erfc(-0.5)', erfc(-0.5), 1.520499877813047, 1e-6);
  check('erfc(x) + erfc(-x) = 2', erfc(1.7) + erfc(-1.7), 2, 1e-12);
  check('Q(0) = 1/2', qfunc(0), 0.5, 1e-7);
  check('Q(3)', qfunc(3), 1.349898031630095e-3, 1e-5);
  check('Q(6)', qfunc(6), 9.865876450377e-10, 1e-4);
  check('J0(0) = 1', besselJ(0, 0), 1, 1e-15);
  check('J5(0) = 0', besselJ(5, 0), 0, 1e-15);
  check('J0(1)', besselJ(0, 1), 0.765197686557967, 1e-10);
  check('J1(1)', besselJ(1, 1), 0.440050585744934, 1e-10);
  check('J0 first zero at 2.404826', besselJ(0, 2.404825557695773), 0, 1e-10);
  check('J1 first zero at 3.831706', besselJ(1, 3.831705970207512), 0, 1e-10);
  check('J3(5)', besselJ(3, 5), 0.364831230613667, 1e-9);
  check('J-3(5) = -J3(5)', besselJ(-3, 5), -0.364831230613667, 1e-9);
  check('J-2(5) = J2(5)', besselJ(-2, 5), besselJ(2, 5), 1e-12);
  check('J0(10)', besselJ(0, 10), -0.245935764451348, 1e-8);

  mark('special functions: identities');
  for (const x of [0.5, 2.4, 5, 10]) {
    let s = 0; for (let n = -40; n <= 40; n++) s += besselJ(n, x) ** 2;
    check(`Σ Jₙ(${x})² = 1 (FM power is constant)`, s, 1, 1e-9);
  }
  check('recurrence J0(3) + J2(3) = (2/3) J1(3)', besselJ(0, 3) + besselJ(2, 3), (2 / 3) * besselJ(1, 3), 1e-10);

  mark('FFT');
  {
    const n = 64, re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.cos(2 * Math.PI * 5 * i / n);
    fft(re, im);
    check('cos at bin 5: |X5| = N/2', Math.hypot(re[5], im[5]), n / 2, 1e-12);
    check('no leakage into bin 6', Math.hypot(re[6], im[6]), 0, 1e-9);
  }
  {
    const n = 256, g = gaussian(mulberry32(5));
    const x = Float64Array.from({ length: n }, g), re = Float64Array.from(x), im = new Float64Array(n);
    let et = 0; for (const v of x) et += v * v;
    fft(re, im);
    let ef = 0; for (let k = 0; k < n; k++) ef += re[k] ** 2 + im[k] ** 2;
    check('Parseval: Σ|x|² = Σ|X|²/N', ef / n, et, 1e-12);
    for (let k = 0; k < n; k++) im[k] = -im[k];
    fft(re, im);
    let err = 0; for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(re[i] / n - x[i]));
    check('inverse by conjugation recovers x', err, 0, 1e-12);
  }
  {
    let threw = false; try { fft(new Float64Array(6), new Float64Array(6)); } catch { threw = true; }
    check('non-power-of-two length is refused', threw, true);
  }

  mark('seeded noise');
  {
    const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
    const sa = Array.from({ length: 5 }, a), sb = Array.from({ length: 5 }, b), sc = Array.from({ length: 5 }, c);
    check('same seed, same sequence', sa.every((v, i) => v === sb[i]), true);
    check('different seed, different sequence', sa.some((v, i) => v !== sc[i]), true);
    const g = gaussian(mulberry32(9)), N = 200000;
    let m = 0, v = 0; for (let i = 0; i < N; i++) { const z = g(); m += z; v += z * z; }
    m /= N; v = v / N - m * m;
    check('gaussian mean 0', m, 0, 0.01);
    check('gaussian variance 1', v, 1, 0.01);
  }
  mark('band-limited interpolation');
  {
    const n = 128, f = (t) => Math.cos(2 * Math.PI * 9 * t + 0.4) + 0.5 * Math.sin(2 * Math.PI * 30 * t);
    const x = Float64Array.from({ length: n }, (_, i) => f(i / n)), y = S.interpPeriodic(x, 8);
    let e = 0; for (let j = 0; j < y.length; j++) e = Math.max(e, Math.abs(y[j] - f(j / (8 * n))));
    check('interpPeriodic rebuilds a band-limited periodic signal between its samples', e, 0, 1e-12);
    check('…and passes through the original samples', Math.max(...Array.from(x, (v, i) => Math.abs(y[8 * i] - v))), 0, 1e-12);
  }
}
