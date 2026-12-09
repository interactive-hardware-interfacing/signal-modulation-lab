// GFSK, ported from the EGRE 201 MATLAB demos: Gaussian filter width, modulator, discriminator,
// bit slicer and the effect of the sample point, spectrum narrowing, determinism.
import * as G from '../../core/gfsk.js';
import { fft } from '../../core/special.js';
import { textToBits } from '../../core/digital.js';
import { mulberry32, gaussian } from '../../core/rng.js';

const base = { spb: 64, Rb: 1000, fc: 5000, df: 500, BT: 0.5 };
const run = (text, o) => G.link(text, { ...base, ebN0Db: 300, offset: 0.5, gauss: gaussian(mulberry32(1)), ...o });

export function gfskChecks(check, mark) {
  mark('GFSK: Gaussian filter');
  for (const BT of [0.3, 0.5, 1]) {
    const h = G.gaussianTaps(64, BT), N = 1 << 14, re = new Float64Array(N), im = new Float64Array(N);
    h.forEach((v, i) => { re[i] = v; });
    fft(re, im);
    const k = Math.round(BT / 64 * N);
    check(`BT ${BT}: |H(f)| is −3 dB at f = BT/T_b`, Math.hypot(re[k], im[k]), Math.SQRT1_2, 2e-3);
  }
  check('taps sum to 1 (a long run of 1s stays at +1)', G.gaussianTaps(64, 0.5).reduce((a, b) => a + b, 0), 1, 1e-12);
  {
    // the MATLAB width √(ln2/2) would put the −3 dB point at √2·BT/T_b instead
    const BT = 0.5, sigmaMatlab = Math.sqrt(Math.log(2) / 2) / (2 * Math.PI * BT), sigmaStd = Math.sqrt(Math.log(2)) / (2 * Math.PI * BT);
    check('standard σ is √2 times the MATLAB σ (MATLAB BT 0.5 acts like BT ≈ 0.71)', sigmaStd / sigmaMatlab, Math.SQRT2, 1e-12);
  }
  {
    const L = G.modulate('11110000', base);
    check('shaped stream reaches +1 in the middle of a run of 1s', L.shaped[2 * 64], 1, 1e-3);
    check('shaped stream crosses 0 exactly at the 1 → 0 transition (between samples 255 and 256)', (L.shaped[4 * 64 - 1] + L.shaped[4 * 64]) / 2, 0, 1e-9);
    const fsk = G.modulate('10', { ...base, BT: Infinity });
    check('plain FSK (BT = ∞): no smoothing at all', fsk.shaped.every((v, i) => v === fsk.raw[i]), true);
  }

  mark('GFSK: modulator');
  {
    const L = G.modulate(textToBits('Hi!'), base);
    let jump = 0; const maxStep = 2 * Math.PI * (base.fc + base.df) / L.fs;
    for (let i = 1; i < L.s.length; i++) jump = Math.max(jump, Math.abs(L.s[i] - L.s[i - 1]));
    check('phase-continuous: no sample-to-sample step bigger than one phase increment', jump <= maxStep + 1e-9, true);
    check('instantaneous frequency stays within f_c ± Δf', L.fi.every((f) => f >= base.fc - base.df - 1e-9 && f <= base.fc + base.df + 1e-9), true);
    check('constant envelope (|s| ≤ 1)', L.s.every((v) => Math.abs(v) <= 1 + 1e-12), true);
    check('8 bits per character, 64 samples per bit', L.s.length, 3 * 8 * 64, 0);
  }

  mark('GFSK: receiver');
  for (const BT of [0.3, 0.5, 1, Infinity]) {
    const L = run('Hello world!', { BT });
    check(`no noise, BT ${BT}: message comes back exactly`, L.errors, 0, 0);
  }
  {
    const L = run('UUUU', { BT: Infinity }); // 01010101: worst case, alternating bits
    const mid = L.at.map((i) => L.fdet[i]);
    check('discriminator reads f_c + Δf for a 1 and f_c − Δf for a 0 (mid-bit, FSK)', Math.max(...mid.map((f, k) => Math.abs(f - (L.bits[k] === '1' ? 5500 : 4500)))), 0, 0.15 * 500);
    check('noise σ = √(spb / (4 E_b/N₀))', G.noiseSigma(64, 10), Math.sqrt(64 / 40), 1e-12);
    const errs = (offset, eb, BT = 0.3) => { let e = 0; for (let s = 1; s <= 6; s++) e += G.link('Hello world!', { ...base, BT, ebN0Db: eb, offset, gauss: gaussian(mulberry32(s)) }).errors; return e; };
    const centre = errs(0.5, 12), edge = errs(0.05, 12);
    check('sampling at the bit centre beats sampling at the edge', centre < edge, true);
    check('…by a wide margin at BT 0.3 (edge errors > 4 × centre)', edge > 4 * Math.max(centre, 1), true);
    check('more noise, more errors (centre)', errs(0.5, 4) > errs(0.5, 14), true);
    const sl = G.slice(new Float64Array(64 * 3).fill(6000), { spb: 64, fc: 5000, offset: 0.25, nBits: 3 });
    check('slicer samples bit k at k·spb + offset·spb', sl.at.join() === '16,80,144', true);
    check('slicer decides 1 above f_c', sl.bits === '111', true);
    check('offset is clamped inside the bit', G.slice(new Float64Array(128), { spb: 64, fc: 0, offset: 1, nBits: 2 }).at[0], 63, 0);
  }

  mark('GFSK: spectrum');
  {
    const g = G.spectrum(base, { rnd: mulberry32(5) }), f = G.spectrum({ ...base, BT: Infinity }, { rnd: mulberry32(5) });
    check('GFSK (BT 0.5) needs less 99% bandwidth than plain FSK', g.bw99 < f.bw99, true);
    const g3 = G.spectrum({ ...base, BT: 0.3 }, { rnd: mulberry32(5) });
    check('lower BT, narrower still', g3.bw99 <= g.bw99, true);
    check('spectrum peak normalised to 0 dB', Math.max(...g.db), 0, 1e-9);
  }

  mark('GFSK: determinism');
  {
    const a = G.link('Hi', { ...base, ebN0Db: 8, offset: 0.5, gauss: gaussian(mulberry32(42)) });
    const b = G.link('Hi', { ...base, ebN0Db: 8, offset: 0.5, gauss: gaussian(mulberry32(42)) });
    check('same seed, identical received signal', a.r.every((v, i) => v === b.r[i]), true);
  }
}
