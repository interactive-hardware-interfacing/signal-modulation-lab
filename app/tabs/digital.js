// Tab 3: digital modulation. Eleven schemes on one modem: PSK, QAM up to 256, OOK and 4-ASK,
// differential DBPSK and π/4-DQPSK, and offset QPSK. A typed message goes from characters to
// bits to symbols, through a pulse-shaped noisy waveform with phase, frequency and timing
// offsets, and back; the I/Q trajectory, eye diagram, passband signal and BER curve show why
// each scheme looks and behaves the way it does.

import * as D from '../../core/digital.js';
import { mulberry32, gaussian } from '../../core/rng.js';
import { slider, checkbox, button, textInput, select, selectGrouped, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

export const CLOUD_BITS = 1200, ALPHA = 0.35, BER_BITS = 12000, SWEEP_BITS = 20000, SWEEP_TOP = { '256-QAM': 30, '64-QAM': 24, '4-ASK': 22 }, SWEEP_DEFAULT_TOP = 16; // the About page quotes these
const SPS = 16; // BER through the waveform receiver: ~20 ms
const FAMILY = Object.fromEntries(D.FAMILIES.flatMap(([f, ss]) => ss.map((s) => [s, f])));
const COLOR_OF = { 'Phase (PSK)': 'blue', 'Amplitude and phase (QAM)': 'teal', 'Amplitude only (ASK)': 'orange', 'Differential (no carrier phase needed)': 'purple', 'Offset (envelope never through zero)': 'green' };
/** Theory curves drawn for comparison with each family. */
const REFS = {
  'Phase (PSK)': ['QPSK', '8-PSK', '16-QAM'],
  'Amplitude and phase (QAM)': ['QPSK', '16-QAM', '64-QAM', '256-QAM'],
  'Amplitude only (ASK)': ['BPSK', 'OOK', '4-ASK'],
  'Differential (no carrier phase needed)': ['BPSK', 'DBPSK', 'π/4-DQPSK'],
  'Offset (envelope never through zero)': ['QPSK', 'π/4-DQPSK'],
};
const DQPSK_NOTE = 'Δφ: 00 → +45°, 01 → +135°, 11 → −135°, 10 → −45°';

export default {
  id: 'digital',
  group: 'Digital',
  prefix: 'dg', // URL keys: dg_*
  title: 'Digital modulation',
  short: 'Digital',
  lead: 'Bits become symbols, symbols become points on the I/Q plane, and noise turns each point into a cloud. Eleven schemes, one receiver: type a message and follow it through.',
  cards: [
    { id: 'cons', title: 'Constellation (I/Q plane)', rows: 2, aspect: 1 },
    { id: 'iq', title: 'Transmitted I(t) and Q(t) for your message', aspect: 2.3 },
    { id: 'eye', title: 'Eye diagram, received I channel (root-raised-cosine pulses)', aspect: 2.3 },
    { id: 'traj', title: 'I/Q trajectory: does the signal pass through zero?', aspect: 1.45 },
    { id: 'ber', title: 'Bit error rate against E_b/N₀', aspect: 1.45 },
    { id: 'msg', title: 'Send a message', kind: 'html', span: 2 },
    { id: 'pass', title: 'Transmitted passband signal for your message: s(t) = I(t) cos(2π f_c t) − Q(t) sin(2π f_c t)', span: 2, aspect: 4.6 },
  ],
  tryThis: [
    'At 8 dB, compare QPSK with 16-QAM, then 64-QAM. What do you gain each step, and what does it cost? How many dB does 256-QAM need?',
    'OOK against BPSK: same 1 bit per symbol. How many dB apart are their curves, and where does OOK spend its energy?',
    'Add a 40° phase offset to QPSK, then switch to π/4-DQPSK. Why does the differential scheme not care?',
    'Compare the I/Q trajectories of QPSK, O-QPSK and π/4-DQPSK. Which pass through zero? Why would a battery-powered radio’s amplifier care?',
    'Type your name, pick 16-QAM, and lower E_b/N₀ until it garbles. Why does one wrong symbol usually flip only one bit?',
    'Move the sampling instant away from 0. Watch the sample line slide across the eye, the cloud smear and the BER point leave its curve.',
    'Show the passband signal with rectangular pulses and BPSK. Where does the carrier flip phase? Now try raised-cosine pulses: what changed?',
    'Turn the eye diagram’s matched filter off. Where does the extra noise come from, and why does the filter remove it without blurring the symbols?',
  ],

  init(shell, st) {
    this.shell = shell;
    this.s = getStr(st, 'dg_s', 'QPSK', D.SCHEMES);
    this.eb = getNum(st, 'dg_eb', 10, 0, 30);
    this.ph = getNum(st, 'dg_ph', 0, 0, 90);
    this.fo = getNum(st, 'dg_fo', 0, 0, 1);
    this.tm = getNum(st, 'dg_tm', 0, -0.5, 0.5);
    this.msg = D.sanitizeText(getStr(st, 'dg_msg', 'Hello!'));
    this.gray = getBool(st, 'dg_gray', true);
    this.bounds = getBool(st, 'dg_bnd', true);
    this.mf = getBool(st, 'dg_mf', true);
    this.shape = getStr(st, 'dg_ps', 'rect', ['rect', 'rc']);
    this.seed = Math.round(getNum(st, 'dg_seed', 1, 1, 1e6));
    this.sweep = null;
    const c = shell.controlsEl;
    c.append(selectGrouped('Scheme', D.FAMILIES.map(([f, ss]) => [f, ss.map((s) => [s, s])]), this.s, (v) => { this.s = v; this.sweep = null; shell.update(); }));
    c.append(slider('E_b/N₀ (energy per bit over noise density)', this.eb, { min: 0, max: 30, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.eb = v; shell.update(); } }));
    c.append(slider('Phase offset', this.ph, { min: 0, max: 90, step: 1, fmt: (v) => `${v}°`, onInput: (v) => { this.ph = v; this.sweep = null; shell.update(); } }));
    c.append(slider('Sampling instant (timing offset)', this.tm, { min: -0.5, max: 0.5, step: 0.0625, fmt: (v) => `${(+v) >= 0 ? '+' : ''}${(+v).toFixed(3)} symbol`, onInput: (v) => { this.tm = v; this.sweep = null; shell.update(); }, hint: '0 is the centre of the eye. Every decision (cloud, message, BER) samples the matched-filter output here.' }));
    c.append(slider('Carrier frequency offset', this.fo, { min: 0, max: 1, step: 0.02, fmt: (v) => `${(+v).toFixed(2)} % of R_s`, onInput: (v) => { this.fo = v; this.sweep = null; shell.update(); }, hint: 'Rotates symbol n by 2π·offset·n: the cloud spins.' }));
    c.append(checkbox('Show bit labels', this.gray, (v) => { this.gray = v; shell.update(); }));
    c.append(checkbox('Show decision boundaries', this.bounds, (v) => { this.bounds = v; shell.update(); }));
    c.append(checkbox('Receive (matched) filter on the eye diagram', this.mf, (v) => { this.mf = v; shell.update(); }));
    c.append(select('Pulse shape in the passband plot', [['rect', 'Rectangular (as in the PSK demo)'], ['rc', 'Raised cosine (α = 0.35)']], this.shape, (v) => { this.shape = v; shell.update(); }));
    c.append(el('div', { class: 'row' },
      button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet'),
      button('Measure the whole BER curve', () => { this.runSweep(); shell.update(); }, 'btn btn-small')));
  },

  link(points, seed) {
    return D.receivePoints(points, { sps: SPS, alpha: ALPHA, sigma: D.noiseSigma(this.cons, this.eb), phaseDeg: this.ph, freqOffset: this.fo / 100, gauss: gaussian(mulberry32(seed)), timing: this.tm, qOffset: this.cons.qOffset });
  },

  /** For each symbol: did its bits come back right? (differential reference symbols count as right) */
  symbolOk(tx, bits, got) {
    return tx.spans.map(([a, b]) => bits.slice(a, b) === got.slice(a, b));
  },

  compute() {
    const cons = this.cons = D.constellation(this.s);
    // cloud: random bits through the modem
    const r = mulberry32(this.seed * 7919);
    let cb = ''; for (let i = 0; i < CLOUD_BITS - (CLOUD_BITS % cons.k); i++) cb += r() < 0.5 ? '1' : '0';
    this.cloudTx = D.encode(cb, cons);
    this.cloudRx = this.link(this.cloudTx.points, this.seed);
    this.cloudOk = this.symbolOk(this.cloudTx, cb, D.detect(this.cloudRx, cons));
    // the message
    this.bits = D.textToBits(this.msg);
    this.msgTx = D.encode(this.bits, cons);
    this.rxBits = D.detect(this.link(this.msgTx.points, this.seed + 101), cons);
    this.msgOk = this.symbolOk(this.msgTx, this.bits.padEnd(this.msgTx.nBits, '0'), this.rxBits);
    this.rxBytes = D.bitsToBytes(this.rxBits.slice(0, this.bits.length));
    // I/Q waveforms of the first symbols, raised-cosine shaped (centred on each symbol instant)
    const shown = this.msgTx.points.slice(0, cons.k >= 3 ? 10 : 16), qo = cons.qOffset;
    const n = shown.length * SPS + Math.round(qo * SPS);
    this.iT = Float64Array.from({ length: n }, (_, j) => j / SPS);
    this.iI = new Float64Array(n); this.iQ = new Float64Array(n);
    shown.forEach(([a, b], s) => {
      for (let j = 0; j < n; j++) { this.iI[j] += a * D.raisedCosine(j / SPS - s, ALPHA); this.iQ[j] += b * D.raisedCosine(j / SPS - s - qo, ALPHA); }
    });
    this.iShown = shown.length;
    // eye: random bits through the same link, with or without the matched filter
    const e = mulberry32(this.seed * 31 + 5);
    let eb = ''; for (let i = 0; i < 100 * cons.k; i++) eb += e() < 0.5 ? '1' : '0';
    const w = D.linkWaveform(D.encode(eb, cons).points, { sps: SPS, alpha: ALPHA, sigma: D.noiseSigma(cons, this.eb), phaseDeg: this.ph, freqOffset: this.fo / 100, gauss: gaussian(mulberry32(this.seed * 31 + 6)), qOffset: cons.qOffset });
    this.eye = D.eyeTraces(this.mf ? w.mfI : w.rawI, SPS, { skip: 10, count: 70 });
    // trajectory: the transmitted baseband, no noise
    const tr = mulberry32(77);
    let tb = ''; for (let i = 0; i < 60 * cons.k; i++) tb += tr() < 0.5 ? '1' : '0';
    const sp = D.shapedPoints(D.encode(tb, cons).points, { sps: SPS, alpha: ALPHA, qOffset: cons.qOffset });
    const a0 = 10 * SPS, a1 = sp.I.length - 10 * SPS;
    this.traj = { I: sp.I.slice(a0, a1), Q: sp.Q.slice(a0, a1) };
    let mn = Infinity, ms = 0; for (let j = 0; j < this.traj.I.length; j++) { const v = Math.hypot(this.traj.I[j], this.traj.Q[j]); mn = Math.min(mn, v); ms += v * v; }
    this.envMin = mn / Math.sqrt(ms / this.traj.I.length);
    // BER
    this.ber = D.simulateBerModem(this.s, this.eb, { nBits: BER_BITS, timing: this.tm, phaseDeg: this.ph, freqOffset: this.fo / 100, seed: this.seed + 17 });
    // passband for the first symbols of the message
    this.pb = D.passbandPoints(this.msgTx.points.slice(0, cons.k >= 3 ? 8 : 12), { sps: 96, shape: this.shape, cycles: 3, qOffset: cons.qOffset });
    this.pbSpans = this.msgTx.spans.slice(0, cons.k >= 3 ? 8 : 12);
  },

  runSweep() {
    const pts = [], top = SWEEP_TOP[this.s] ?? SWEEP_DEFAULT_TOP;
    for (let eb = 0; eb <= top; eb += 2) pts.push({ eb, ...D.simulateBerModem(this.s, eb, { nBits: SWEEP_BITS, timing: this.tm, phaseDeg: this.ph, freqOffset: this.fo / 100, seed: this.seed + eb }) });
    this.sweep = { scheme: this.s, pts };
  },

  symLabel(span, bits) { return span[1] > span[0] ? bits.slice(span[0], span[1]) : 'ref'; },

  draw(id, P) {
    const cons = this.cons, fam = FAMILY[this.s], col = COLORS[COLOR_OF[fam]];
    if (id === 'cons') {
      const big = cons.points.length >= 64, ask = fam.startsWith('Amplitude only');
      const lim = ask ? 1.9 : big ? 1.4 : 1.6;
      P.begin({ x: ask ? [-0.9, 2.3] : [-lim, lim], y: [-lim, lim], xLabel: 'I (in-phase)', yLabel: 'Q (quadrature)', equal: true });
      P.hline(0, { dash: null, color: COLORS.axis }); P.vline(0, { dash: null, color: COLORS.axis });
      if (this.bounds) this.drawBounds(P);
      const ok = [], bad = [];
      this.cloudRx.forEach((p, i) => (this.cloudOk[i] ? ok : bad).push(p));
      P.points(ok.map((p) => p[0]), ok.map((p) => p[1]), { color: COLORS.blue, r: big ? 1.6 : 2.2, alpha: 0.5 });
      P.points(bad.map((p) => p[0]), bad.map((p) => p[1]), { color: COLORS.red, r: big ? 2.2 : 3, alpha: 0.9 });
      P.points(cons.points.map((p) => p[0]), cons.points.map((p) => p[1]), { r: big ? 3 : 7, stroke: COLORS.ink });
      if (this.gray && !cons.differential && cons.points.length <= 16) cons.points.forEach((p, j) => P.text(p[0], p[1], cons.labels[j], { dx: 9, dy: -11, font: '12px ui-monospace, Menlo, monospace', bg: COLORS.labelBg }));
      if (this.gray && cons.differential) P.text(-lim * 0.97, lim * 0.9, this.s === 'DBPSK' ? 'Δφ: 0 → 0°, 1 → 180°' : DQPSK_NOTE, { font: '11px system-ui, sans-serif', bg: COLORS.labelBg, color: COLORS.ink });
      if (this.gray && big) P.text(-lim * 0.97, lim * 0.9, `${cons.points.length} points, ${cons.k} bits each (labels hidden)`, { font: '11px system-ui, sans-serif', bg: COLORS.labelBg, color: COLORS.ink2 });
      P.legend([{ label: 'ideal symbol', color: COLORS.ink, width: 2 }, { label: 'received, bits right', color: COLORS.blue, dot: true }, { label: 'received, bits wrong', color: COLORS.red, dot: true }], { corner: 'bl' });
    } else if (id === 'iq') {
      const a = Math.max(1.2, ...this.iI.map(Math.abs), ...this.iQ.map(Math.abs)) * 1.18;
      P.begin({ x: [-0.5, this.iShown - 0.5 + cons.qOffset], y: [-a, a], xLabel: cons.qOffset ? 'time (symbols): Q is sent half a symbol after I' : 'time (symbols)', yLabel: 'amplitude' });
      P.hline(0, { dash: null, color: COLORS.axis });
      P.line(this.iT, this.iI, { color: COLORS.blue, width: 2 });
      const hasQ = !['BPSK', 'DBPSK', 'OOK', '4-ASK'].includes(this.s);
      if (hasQ) P.line(this.iT, this.iQ, { color: COLORS.orange, width: 2 });
      for (let i = 0; i < this.iShown; i++) P.text(i, a * 0.87, this.symLabel(this.msgTx.spans[i], this.bits.padEnd(this.msgTx.nBits, '0')), { align: 'center', font: '10.5px ui-monospace, Menlo, monospace', color: COLORS.ink2 });
      P.legend([{ label: 'I(t)', color: COLORS.blue }, ...(hasQ ? [{ label: 'Q(t)', color: COLORS.orange }] : [])], { corner: 'br' });
    } else if (id === 'eye') {
      const a = Math.max(1.6, ...cons.points.map((p) => Math.abs(p[0]))) * 1.2 * (this.mf ? 1 : 1.6);
      P.begin({ x: [-1, 1], y: [-a, a], xLabel: 'time around the sampling instant (symbols)', yLabel: 'I(t)' });
      const ts = Array.from({ length: 2 * SPS + 1 }, (_, j) => (j - SPS) / SPS);
      for (const tr of this.eye) P.line(ts, tr, { color: COLORS.blue, width: 1, alpha: 0.28 });
      P.vline(this.tm, { color: COLORS.orange, dash: null, width: 2, labelY: 'bottom', label: this.tm === 0 ? 'sample here' : `sample at ${this.tm > 0 ? '+' : ''}${this.tm.toFixed(3)}` });
      if (this.tm !== 0) P.vline(0, { color: COLORS.ink2, dash: [3, 4] });
      P.text(-0.97, a * 0.86, this.mf ? 'after the matched filter' : 'raw: no receive filter', { color: COLORS.ink, bg: COLORS.labelBg, font: '600 11px system-ui, sans-serif' });
    } else if (id === 'traj') {
      const r = Math.max(1.3, ...this.traj.I.map(Math.abs), ...this.traj.Q.map(Math.abs)) * 1.08;
      P.begin({ x: [-r, r], y: [-r, r], xLabel: 'I(t)', yLabel: 'Q(t)', equal: true });
      P.hline(0, { dash: null, color: COLORS.axis }); P.vline(0, { dash: null, color: COLORS.axis });
      P.line(this.traj.I, this.traj.Q, { color: col, width: 1, alpha: 0.55 });
      P.points(cons.points.map((p) => p[0]), cons.points.map((p) => p[1]), { r: 4, stroke: COLORS.ink });
      P.points([0], [0], { color: COLORS.red, r: 4 });
      P.text(-r * 0.95, -r * 0.9, `closest to zero: ${(100 * this.envMin).toFixed(0)} % of the rms level`, { color: COLORS.red, bg: COLORS.labelBg, font: '600 11px system-ui, sans-serif' });
    } else if (id === 'ber') {
      const xmax = ['256-QAM', '64-QAM', '4-ASK'].includes(this.s) ? 30 : 20;
      P.begin({ x: [0, xmax], y: [1e-7, 1], ylog: true, xLabel: 'E_b/N₀ (dB)', yLabel: 'bit error rate' });
      const refs = new Set([...(REFS[fam] ?? []), this.s]);
      for (const s of refs) {
        const on = s === this.s, xs = [], ys = [];
        for (let e = 0; e <= xmax; e += 0.25) { const b = D.berTheory(s, e); if (b < 1e-8) break; xs.push(e); ys.push(b); }
        P.line(xs, ys, { color: on ? col : COLORS.faint2, width: on ? 2.5 : 1.5 });
        const label = s === 'QPSK' || s === 'BPSK' ? 'BPSK, QPSK' : s;
        P.text(xs[xs.length - 1], ys[ys.length - 1], label, { dx: 4, dy: 4, align: 'left', color: on ? col : COLORS.ink2, font: '600 11px system-ui, sans-serif' });
      }
      P.vline(this.eb, { color: COLORS.ink2 });
      if (this.sweep?.scheme === this.s) {
        const pts = this.sweep.pts.filter((p) => p.bitErrors > 0);
        P.points(pts.map((p) => p.eb), pts.map((p) => p.ber), { r: 4, stroke: COLORS.orange });
      }
      const b = this.ber;
      if (b.bitErrors > 0) {
        const lo = Math.max(1e-7, (b.bitErrors - 1.96 * Math.sqrt(b.bitErrors)) / b.nBits), hi = (b.bitErrors + 1.96 * Math.sqrt(b.bitErrors)) / b.nBits;
        P.segment(this.eb, lo, this.eb, hi, { color: COLORS.orange, width: 2 });
        P.points([this.eb], [b.ber], { color: COLORS.orange, r: 5.5 });
      } else {
        const ub = 3 / b.nBits; // "rule of three": 95% upper bound with zero errors seen
        P.segment(this.eb, ub, this.eb, ub / 6, { color: COLORS.orange, width: 2 });
        P.text(this.eb, ub, '▼ no errors', { dx: 4, align: 'left', color: COLORS.orange });
      }
      P.legend([
        { label: 'theory', color: col, width: 2.5 },
        { label: `simulated, ${b.nBits.toLocaleString()} bits (95% bar)`, color: COLORS.orange, dot: true },
        ...(this.sweep?.scheme === this.s ? [{ label: 'measured sweep', color: COLORS.orange, width: 2 }] : []),
      ]);
    } else if (id === 'pass') {
      const { t, s, I, Q } = this.pb, nS = t.length ? t[t.length - 1] + (t[1] - t[0]) : 1;
      const env = Array.from(I, (v, j) => Math.hypot(v, Q[j]));
      const a = Math.max(1.2, ...env) * 1.18;
      P.begin({ x: [0, nS], y: [-a, a], xLabel: 'time (symbols), 3 carrier cycles per symbol', yLabel: 's(t)' });
      for (let k = 1; k < nS; k++) P.vline(k, { color: COLORS.faint3, dash: [2, 4] });
      P.line(t, env, { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.line(t, env.map((v) => -v), { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.line(t, s, { color: COLORS.red, width: 1.3 });
      const pb = this.bits.padEnd(this.msgTx.nBits, '0');
      this.pbSpans.forEach((sp, k) => P.text(k + 0.5, a * 0.88, this.symLabel(sp, pb), { align: 'center', font: '600 11px ui-monospace, Menlo, monospace', color: COLORS.ink2 }));
      P.legend([{ label: 's(t)', color: COLORS.red }, { label: 'envelope √(I² + Q²)', color: COLORS.orange, dash: [6, 4] }], { corner: 'br' });
    } else if (id === 'msg') this.drawMessage(P);
  },

  drawBounds(P) {
    const cons = this.cons, o = { color: COLORS.orange, dash: [4, 4] }, s = this.s;
    if (cons.differential) return; // decisions are on the phase change, not on the plane
    if (s === 'BPSK') P.vline(0, o);
    else if (s === 'OOK') P.vline(Math.SQRT1_2, o);
    else if (s === '4-ASK') { const a = 1 / Math.sqrt(3.5); for (let i = 0; i < 3; i++) P.vline((i + 0.5) * a, o); }
    else if (s.endsWith('QAM')) {
      const M = cons.points.length, L = Math.sqrt(M), sc = Math.sqrt(2 * (M - 1) / 3);
      for (let i = 1; i < L; i++) { const v = (2 * i - L) / sc; P.vline(v, o); P.hline(v, o); }
    } else {
      const M = cons.points.length, off = M === 4 ? Math.PI / 4 : 0;
      for (let i = 0; i < M; i++) { const a = 2 * Math.PI * (i + 0.5) / M + off; P.segment(0, 0, 3 * Math.cos(a), 3 * Math.sin(a), o); }
    }
  },

  drawMessage(root) {
    if (!root.dataset.built) {
      root.dataset.built = '1';
      const inp = textInput('Type up to 12 characters (printable ASCII)', this.msg, { maxlength: 12, onInput: (v) => {
        this.msg = D.sanitizeText(v); this.shell.update();
      } });
      inp.classList.add('msg-input');
      this.ui = {
        chars: el('div', { class: 'chips' }), syms: el('div', { class: 'chips' }), symHead: el('h3'),
        rx: el('div', { class: 'rx-text' }), rxHead: el('h3'),
      };
      root.append(inp,
        el('div', { class: 'msg-step' }, el('h3', { text: '1 · Characters → 8-bit ASCII' }), this.ui.chars),
        el('div', { class: 'msg-step' }, this.ui.symHead, this.ui.syms),
        el('div', { class: 'msg-step' }, this.ui.rxHead, this.ui.rx));
    }
    const bin = (n) => n.toString(2).padStart(8, '0');
    const show = (c) => (c === 32 ? '␣' : c >= 33 && c <= 126 ? String.fromCharCode(c) : '·');
    const codes = Array.from(this.msg, (c) => c.charCodeAt(0));
    this.ui.chars.replaceChildren(...codes.map((c) => el('div', { class: 'char-chip' }, el('b', { text: show(c) }), el('span', { text: `0x${c.toString(16).toUpperCase().padStart(2, '0')}` }), bin(c))));
    const pb = this.bits.padEnd(this.msgTx.nBits, '0'), nWrong = this.msgOk.filter((v) => !v).length;
    const diff = this.cons.differential ? ', after one reference symbol' : '';
    this.ui.symHead.textContent = `2 · Bits → ${this.s} symbols (${this.cons.k} bit${this.cons.k > 1 ? 's' : ''} each${diff}, ${this.msgTx.points.length} symbols, ${nWrong} with a wrong bit)`;
    this.ui.syms.replaceChildren(...this.msgTx.spans.map((sp, i) => {
      const lab = this.symLabel(sp, pb), ok = this.msgOk[i];
      return el('span', { class: `chip${ok ? '' : ' bad'}`, text: lab, title: ok ? '' : `sent ${lab}, received ${this.rxBits.slice(sp[0], sp[1])}` });
    }));
    let bad = 0;
    const rx = codes.map((c, i) => { const r = this.rxBytes[i]; if (r !== c) bad++; return el('span', { class: `rx-char${r !== c ? ' bad' : ''}`, text: show(r) }); });
    this.ui.rxHead.textContent = `3 · Received text at E_b/N₀ = ${this.eb.toFixed(1)} dB`;
    this.ui.rx.replaceChildren(...rx, el('span', { class: 'rx-summary', text: codes.length ? (bad ? `${bad} of ${codes.length} characters corrupted` : `all ${codes.length} characters correct`) : 'type something above' }));
  },

  readouts() {
    const b = this.ber, th = D.berTheory(this.s, this.eb), cons = this.cons;
    const cloudErr = this.cloudOk.filter((v) => !v).length;
    const out = [
      { label: 'Bits per symbol', value: String(cons.k) },
      { label: 'Data rate at 1 kBd', value: `${cons.k} kbit/s` },
      { label: 'BER, theory', value: th.toExponential(2), note: 'exact' },
      { label: `BER, simulated (${b.nBits.toLocaleString()} bits)`, value: b.bitErrors ? b.ber.toExponential(2) : `< ${(3 / b.nBits).toExponential(0)}` },
      { label: `Cloud: symbols with a wrong bit`, value: `${cloudErr} of ${this.cloudOk.length}` },
      { label: 'Noise σ per dimension', value: D.noiseSigma(cons, this.eb).toFixed(3) },
      { label: 'Envelope minimum / rms', value: `${(100 * this.envMin).toFixed(0)} %`, note: 'how close the transmitted signal comes to zero' },
      { label: 'Sampling instant', value: `${this.tm >= 0 ? '+' : ''}${this.tm.toFixed(3)} symbol` },
    ];
    if (Math.abs(this.tm) >= 0.25) out.push({ warn: 'Sampling well off the eye’s centre: the neighbouring symbols leak into every decision (inter-symbol interference), so the cloud smears even with little noise.' });
    if (cons.differential && this.ph > 0) out.push({ warn: `A constant phase offset rotates every symbol the same way, so the phase changes ${this.s} uses are untouched.` });
    else if (this.ph > 0 || this.fo > 0 || this.tm !== 0) out.push({ warn: 'With a phase, frequency or timing offset the theory curve assumes a perfect receiver, so the simulation sits above it.' });
    if (this.s === '256-QAM' && this.eb < 20) out.push({ warn: '256-QAM needs roughly 25 dB to approach 10⁻⁵: Wi-Fi only uses it close to the access point.' });
    return out;
  },

  status() {
    return `${this.s}, E_b/N₀ ${this.eb.toFixed(1)} dB, message “${this.msg}”`;
  },

  getState() {
    return { dg_s: this.s, dg_eb: this.eb, dg_ph: this.ph, dg_fo: this.fo, dg_msg: this.msg, dg_gray: this.gray ? '1' : '0', dg_bnd: this.bounds ? '1' : '0', dg_mf: this.mf ? '1' : '0', dg_tm: this.tm, dg_ps: this.shape, dg_seed: this.seed };
  },

  csv() {
    const tx = this.cloudTx, rx = this.cloudRx;
    return toCsv({ symbol: rx.map((_, i) => i), I_sent: tx.points.map((p) => p[0]), Q_sent: tx.points.map((p) => p[1]), I_rx: rx.map((p) => p[0]), Q_rx: rx.map((p) => p[1]), bits_right: this.cloudOk.map((v) => (v ? 1 : 0)) });
  },
};
