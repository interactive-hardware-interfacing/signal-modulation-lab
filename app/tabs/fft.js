// Tab: the FFT as a conversion. Pick one frequency bin k and watch how its value is made:
// multiply the samples by the bin's cosine and sine, add up, and see the same sum as a chain of
// phasors winding to X[k]. Then go back: rebuild the signal from its strongest bins.

import * as F from '../../core/dft.js';
import { WINDOWS } from '../../core/sampling.js';
import { slider, select, checkbox, button, el, fixed } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

const SIZES = ['8', '16', '32', '64', '128'];

export default {
  id: 'fft',
  group: 'Tools',
  prefix: 'ft', // URL keys: ft_*
  title: 'FFT: from samples to a spectrum',
  short: 'FFT',
  lead: 'The DFT (the FFT is a fast way to compute it) asks one question per frequency bin: how much of this frequency is in my samples? Pick a bin and watch the answer being built, then rebuild the signal from the answers.',
  cards: [
    { id: 'time', title: 'Samples x[n], with the cosine of the bin you are testing', span: 2, aspect: 4.4 },
    { id: 'prod', title: 'Step 1 · multiply by bin k’s cosine and sine', aspect: 2 },
    { id: 'wind', title: 'Step 2 · add up: the terms tip to tail end at X[k]', aspect: 1.25 },
    { id: 'spec', title: 'Step 3 · do it for every k: the spectrum', aspect: 2 },
    { id: 'rebuild', title: 'Back again · rebuild x[n] from its strongest bins', aspect: 2 },
  ],
  tryThis: [
    'One tone at 3 bins: set k = 3, then k = 4. Why does the phasor chain run away in one case and curl back to nearly nothing in the other?',
    'Move the tone to 3.5 bins. Which bins light up now? This spreading is spectral leakage. Try the Hann window.',
    'Square wave: which bins are non-zero, and how fast do they shrink? Rebuild it from 1, 2, 3… bins and watch the corners appear.',
    'Short pulse: how wide is its spectrum compared with a long tone? What does that say about short bursts on a radio channel?',
    'Push the tone above N/2 bins. Where does it show up? Compare with the Sampling tab.',
  ],

  init(shell, st) {
    this.kind = getStr(st, 'ft_sig', 'tone', F.SIGNALS.map((s) => s[0]));
    this.N = Number(getStr(st, 'ft_n', '32', SIZES));
    this.f = getNum(st, 'ft_f', 3, 0, 128); // ranges of the largest N; clamp() narrows them
    this.k = Math.round(getNum(st, 'ft_k', 3, 0, 64));
    this.M = Math.round(getNum(st, 'ft_m', 2, 1, 65));
    this.win = getStr(st, 'ft_w', 'rect', WINDOWS.map((w) => w[0]));
    this.db = getBool(st, 'ft_db', false);
    this.seed = Math.round(getNum(st, 'ft_seed', 1, 1, 1e6));
    const c = shell.controlsEl;
    c.append(select('Signal', F.SIGNALS, this.kind, (v) => { this.kind = v; shell.update(); }));
    c.append(select('Number of samples N', SIZES.map((n) => [n, n]), String(this.N), (v) => { this.N = Number(v); this.clamp(); shell.update(); }));
    this.fCtl = slider('Frequency, in bins (cycles per N samples)', this.f, { min: 0, max: 64, step: 0.25, fmt: (v) => `${(+v).toFixed(2)} bins`, onInput: (v) => { this.f = v; shell.update(); }, hint: 'A whole number of cycles lands exactly on a bin; anything in between leaks into its neighbours.' });
    c.append(this.fCtl);
    this.kCtl = slider('Bin under the microscope, k', this.k, { min: 0, max: 64, step: 1, fmt: (v) => `k = ${v}`, onInput: (v) => { this.k = v; shell.update(); } });
    c.append(this.kCtl);
    this.mCtl = slider('Rebuild from the strongest M bins', this.M, { min: 1, max: 65, step: 1, fmt: (v) => `M = ${v}`, onInput: (v) => { this.M = v; shell.update(); } });
    c.append(this.mCtl);
    c.append(select('Window', WINDOWS, this.win, (v) => { this.win = v; shell.update(); }));
    c.append(checkbox('Spectrum in dB', this.db, (v) => { this.db = v; shell.update(); }));
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet')));
    this.clamp();
  },

  /** Keep f, k and M inside what this N allows, and the sliders' ranges with them. */
  clamp() {
    const h = this.N / 2;
    this.f = Math.min(this.f, this.N); this.k = Math.min(this.k, h); this.M = Math.min(this.M, h + 1);
    Object.assign(this.fCtl.input, { max: this.N }); this.fCtl.set(this.f);
    Object.assign(this.kCtl.input, { max: h }); this.kCtl.set(this.k);
    Object.assign(this.mCtl.input, { max: h + 1 }); this.mCtl.set(this.M);
  },

  compute() {
    const { N } = this;
    this.x = F.samples(this.kind, { N, f: this.f, seed: this.seed });
    this.w = this.win === 'rect' ? null : F.windowFn(this.win, N);
    this.X = F.dft(this.x, this.w);
    this.A = F.amplitudes(this.X, this.w);
    this.T = F.terms(this.x, this.k, this.w);
    this.Xr = F.dft(this.x); // the rebuild uses the plain DFT, so it can return the samples exactly
    this.keep = F.strongest(this.Xr, this.M);
    const fine = 12;
    this.u = Float64Array.from({ length: N * fine + 1 }, (_, i) => i / fine);
    this.rec = Float64Array.from(this.u, (u) => F.synthesize(this.Xr, this.keep, u));
    this.cont = this.kind === 'noisy' ? null : Float64Array.from(this.u, (u) => F.signalAt(this.kind, u, { N, f: this.f }));
    let e = 0, p = 0;
    for (let n = 0; n < N; n++) { const r = F.synthesize(this.Xr, this.keep, n); e += (r - this.x[n]) ** 2; p += this.x[n] ** 2; }
    this.recErr = p > 0 ? Math.sqrt(e / p) : 0;
  },

  draw(id, P) {
    const { N, k, x } = this, n = Array.from({ length: N }, (_, i) => i);
    const probe = Array.from(this.u, (u) => Math.cos(2 * Math.PI * k * u / N));
    const lim = Math.max(1.3, ...Array.from(x, Math.abs)) * 1.12;
    if (id === 'time') {
      P.begin({ x: [-0.5, N - 0.5], y: [-lim, lim], xLabel: 'sample n', yLabel: 'x[n]' });
      P.line(this.u, probe, { color: COLORS.orange, width: 1.3, dash: [5, 4] });
      if (this.cont) P.line(this.u, this.cont, { color: COLORS.faint, width: 1.2 });
      if (this.w) P.line(n, this.w, { color: COLORS.green, width: 1.5, dash: [2, 3] });
      P.stems(n, x, { color: COLORS.blue, width: 2, dot: 4 });
      P.legend([{ label: 'samples x[n]', color: COLORS.blue, dot: true }, { label: `cos(2π·${k}·n/N): the bin being tested`, color: COLORS.orange, dash: [5, 4] }, ...(this.w ? [{ label: `${this.win} window`, color: COLORS.green, dash: [2, 3] }] : [])]);
    } else if (id === 'prod') {
      const re = this.T.map((t) => t[0]), im = this.T.map((t) => t[1]);
      const a = Math.max(0.5, ...re.map(Math.abs), ...im.map(Math.abs)) * 1.2;
      P.begin({ x: [-0.5, N - 0.5], y: [-a, a], xLabel: 'sample n', yLabel: 'product' });
      P.hline(0, { dash: null, color: COLORS.axis });
      P.stems(n.map((v) => v - 0.15), re, { color: COLORS.blue, width: 2, dot: 3 });
      P.stems(n.map((v) => v + 0.15), im, { color: COLORS.orange, width: 2, dot: 3 });
      P.legend([{ label: `x·cos → sum ${this.X.re[k].toFixed(2)} (real part)`, color: COLORS.blue, dot: true }, { label: `−x·sin → sum ${this.X.im[k].toFixed(2)} (imag. part)`, color: COLORS.orange, dot: true }]);
    } else if (id === 'wind') {
      let px = 0, py = 0;
      const xs = [0], ys = [0];
      for (const [a, b] of this.T) { px += a; py += b; xs.push(px); ys.push(py); }
      const r = Math.max(1, ...xs.map(Math.abs), ...ys.map(Math.abs)) * 1.15;
      P.begin({ x: [-r, r], y: [-r, r], xLabel: 'real', yLabel: 'imaginary', equal: true });
      P.hline(0, { dash: null, color: COLORS.axis }); P.vline(0, { dash: null, color: COLORS.axis });
      P.line(xs, ys, { color: COLORS.blue, width: 1.6 });
      P.points(xs.slice(1, -1), ys.slice(1, -1), { color: COLORS.blue, r: 2.2 });
      P.segment(0, 0, px, py, { color: COLORS.red, width: 3 });
      P.points([px], [py], { color: COLORS.red, r: 5 });
      // keep the label inside the plot: put it on whichever side of the point has room
      const right = P.X(px) > (P.px.l + P.px.r) / 2;
      P.text(px, py, `X[${k}] = ${fixed(Math.hypot(px, py), 2)} ∠ ${fixed(Math.atan2(py, px) * 180 / Math.PI, 0)}°`, { dx: right ? -8 : 8, dy: -12, align: right ? 'right' : 'left', color: COLORS.red, bg: COLORS.labelBg, font: '600 12px system-ui, sans-serif' });
    } else if (id === 'spec') {
      const ks = Array.from({ length: N / 2 + 1 }, (_, i) => i);
      const vals = this.db ? Array.from(this.A, (v) => 20 * Math.log10(Math.max(v, 1e-6))) : Array.from(this.A);
      const top = this.db ? 6 : Math.max(1.1, ...vals) * 1.12, bot = this.db ? -80 : 0;
      P.begin({ x: [-0.5, N / 2 + 0.5], y: [bot, top], xLabel: 'bin k (cycles per N samples)', yLabel: this.db ? 'amplitude (dB)' : 'amplitude' });
      P.band(k - 0.45, k + 0.45);
      P.stems(ks, vals, { color: COLORS.blue, width: 2, dot: 3, base: bot });
      P.stems([k], [vals[k]], { color: COLORS.red, width: 3, dot: 5, base: bot });
      if (this.f > 0 && this.f <= N / 2 && ['tone', 'noisy', 'harm', 'am'].includes(this.kind)) P.vline(this.f, { color: COLORS.orange, label: `tone at ${this.f.toFixed(2)}`, labelY: 'top' });
    } else if (id === 'rebuild') {
      P.begin({ x: [-0.5, N - 0.5], y: [-lim, lim], xLabel: 'sample n', yLabel: 'x[n]' });
      P.line(this.u, this.rec, { color: COLORS.red, width: 2 });
      P.points(n, Array.from(x), { color: COLORS.blue, r: 3.5 });
      P.legend([{ label: 'samples', color: COLORS.blue, dot: true }, { label: `sum of bins ${this.keep.slice().sort((a, b) => a - b).join(', ')}`, color: COLORS.red }], { corner: 'br' });
    }
  },

  readouts() {
    const { N, k } = this, X = this.X;
    const binHz = 'f_s / N';
    const out = [
      { label: `X[${k}]`, value: `${fixed(X.re[k], 3)} ${X.im[k] < -5e-4 ? '−' : '+'} j${fixed(Math.abs(X.im[k]), 3)}` },
      { label: `|X[${k}]|, phase`, value: `${fixed(Math.hypot(X.re[k], X.im[k]), 3)}, ${Math.hypot(X.re[k], X.im[k]) < 5e-4 ? '—' : `${fixed(Math.atan2(X.im[k], X.re[k]) * 180 / Math.PI, 1)}°`}` },
      { label: `Amplitude at bin ${k}`, value: this.A[k].toFixed(3) },
      { label: 'Bin spacing', value: binHz },
      { label: 'Bins kept in the rebuild', value: `${this.M} of ${N / 2 + 1}` },
      { label: 'Rebuild error (rms, relative)', value: `${(100 * this.recErr).toFixed(1)} %` },
      { label: 'Multiplications, DFT vs FFT', value: `${N * N} vs ${Math.round(N / 2 * Math.log2(N))}` },
    ];
    if (Math.abs(this.f - Math.round(this.f)) > 1e-9 && ['tone', 'noisy', 'harm', 'am'].includes(this.kind)) out.push({ warn: 'The tone is between bins: its energy leaks into the neighbouring bins. A window (Hann, Blackman) keeps the leakage closer.' });
    if (this.f > N / 2 && ['tone', 'noisy', 'harm', 'am'].includes(this.kind)) out.push({ warn: 'The tone is above N/2 bins (above f_s/2): it aliases and shows up at N − f.' });
    return out;
  },

  status() { return `${F.SIGNALS.find((s) => s[0] === this.kind)[1]}, N = ${this.N}, f = ${this.f} bins, k = ${this.k}, ${this.win} window`; },

  getState() {
    return { ft_sig: this.kind, ft_n: String(this.N), ft_f: this.f, ft_k: this.k, ft_m: this.M, ft_w: this.win, ft_db: this.db ? '1' : '0', ft_seed: this.seed };
  },

  csv() {
    const N = this.N;
    return toCsv({ n: Array.from({ length: N }, (_, i) => i), x: this.x, k: Array.from({ length: N }, (_, i) => i), X_re: this.X.re, X_im: this.X.im });
  },
};
