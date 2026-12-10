// Tab 3: digital modulation. Gray-coded BPSK / QPSK / 8-PSK / 16-QAM on the I/Q plane, a typed
// message followed from characters to bits to symbols and back through the noisy channel, the
// transmitted I/Q waveforms, an eye diagram, and bit error rate against theory.

import * as D from '../../core/digital.js';
import { mulberry32, gaussian } from '../../core/rng.js';
import { slider, segmented, checkbox, button, textInput, select, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

const CLOUD = 400, SPS = 16, ALPHA = 0.35, BER_BITS = 12000; // BER through the waveform receiver: ~20 ms
const SCHEME_COLOR = { BPSK: 'blue', QPSK: 'blue', '8-PSK': 'purple', '16-QAM': 'teal' }; // keys into the live palette

export default {
  id: 'digital',
  prefix: 'dg', // URL keys: dg_*
  title: 'Digital modulation',
  short: 'Digital',
  lead: 'Bits become symbols, symbols become points on the I/Q plane, and noise turns each point into a cloud. Type a message and follow it through.',
  cards: [
    { id: 'cons', title: 'Constellation (I/Q plane)', rows: 2, aspect: 1 },
    { id: 'iq', title: 'Transmitted I(t) and Q(t) for your message', aspect: 2.3 },
    { id: 'eye', title: 'Eye diagram, received I channel (root-raised-cosine pulses)', aspect: 2.3 },
    { id: 'msg', title: 'Send a message', kind: 'html' },
    { id: 'ber', title: 'Bit error rate against E_b/N₀', aspect: 1.45 },
    { id: 'pass', title: 'Transmitted passband signal for your message: s(t) = I(t) cos(2π f_c t) − Q(t) sin(2π f_c t)', span: 2, aspect: 4.6 },
  ],
  tryThis: [
    'At 8 dB, compare QPSK with 16-QAM. Which makes errors first, and what do you get in exchange?',
    'Type your name, pick 16-QAM, and lower E_b/N₀ until it garbles. Why does one wrong symbol usually flip only one bit?',
    'Read the BER curve: how many dB more does 16-QAM need than QPSK to reach 10⁻⁴?',
    'Add a 20° phase offset to 8-PSK. Does the measured point still sit on its theory curve?',
    'Add a small frequency offset. What does the cloud do, and why does a real receiver need carrier recovery?',
    'Move the sampling instant away from 0. Watch the sample line slide across the eye, the cloud smear and the BER point leave its curve. How far can you go before the message breaks?',
    'Show the passband signal with rectangular pulses and BPSK. Where does the carrier flip phase? Now try raised-cosine pulses: what changed, and why would a radio prefer it?',
    'Turn the eye diagram’s matched filter off. Where does the extra noise come from, and why does the filter remove it without blurring the symbols?',
  ],

  init(shell, st) {
    this.shell = shell;
    this.s = getStr(st, 'dg_s', 'QPSK', D.SCHEMES);
    this.eb = getNum(st, 'dg_eb', 10, 0, 20);
    this.ph = getNum(st, 'dg_ph', 0, 0, 45);
    this.fo = getNum(st, 'dg_fo', 0, 0, 1);
    this.msg = D.sanitizeText(getStr(st, 'dg_msg', 'Hello!'));
    this.gray = getBool(st, 'dg_gray', true);
    this.bounds = getBool(st, 'dg_bnd', true);
    this.mf = getBool(st, 'dg_mf', true);
    this.tm = getNum(st, 'dg_tm', 0, -0.5, 0.5);                 // sampling offset, symbols
    this.shape = getStr(st, 'dg_ps', 'rect', ['rect', 'rc']);    // pulse shape for the passband plot
    this.seed = Math.round(getNum(st, 'dg_seed', 1, 1, 1e6));
    this.sweep = null;
    const c = shell.controlsEl;
    c.append(segmented('Scheme', D.SCHEMES.map((s) => [s, s]), this.s, (v) => { this.s = v; this.sweep = null; shell.update(); }, { cols: 2 }));
    c.append(slider('E_b/N₀ (energy per bit over noise density)', this.eb, { min: 0, max: 20, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.eb = v; shell.update(); } }));
    c.append(slider('Phase offset', this.ph, { min: 0, max: 45, step: 1, fmt: (v) => `${v}°`, onInput: (v) => { this.ph = v; this.sweep = null; shell.update(); } }));
    c.append(slider('Sampling instant (timing offset)', this.tm, { min: -0.5, max: 0.5, step: 0.0625, fmt: (v) => `${(+v) >= 0 ? '+' : ''}${(+v).toFixed(3)} symbol`, onInput: (v) => { this.tm = v; this.sweep = null; shell.update(); }, hint: '0 is the centre of the eye. Every decision (cloud, message, BER) samples the matched-filter output here.' }));
    c.append(slider('Carrier frequency offset', this.fo, { min: 0, max: 1, step: 0.02, fmt: (v) => `${(+v).toFixed(2)} % of R_s`, onInput: (v) => { this.fo = v; this.sweep = null; shell.update(); }, hint: 'Rotates symbol n by 2π·offset·n: the cloud spins.' }));
    c.append(checkbox('Show Gray-code labels', this.gray, (v) => { this.gray = v; shell.update(); }));
    c.append(checkbox('Show decision boundaries', this.bounds, (v) => { this.bounds = v; shell.update(); }));
    c.append(checkbox('Receive (matched) filter on the eye diagram', this.mf, (v) => { this.mf = v; shell.update(); }));
    c.append(select('Pulse shape in the passband plot', [['rect', 'Rectangular (as in the PSK demo)'], ['rc', 'Raised cosine (α = 0.35)']], this.shape, (v) => { this.shape = v; shell.update(); }));
    c.append(el('div', { class: 'row' },
      button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet'),
      button('Measure the whole BER curve', () => { this.runSweep(); shell.update(); }, 'btn btn-small')));
  },

  /** Every decision goes through the waveform receiver, sampled at the chosen instant. */
  chan(idx, seed) {
    const g = gaussian(mulberry32(seed));
    return D.rrcReceive(idx, this.cons, { sps: SPS, alpha: ALPHA, ebN0Db: this.eb, phaseDeg: this.ph, freqOffset: this.fo / 100, gauss: g, timing: this.tm });
  },

  compute() {
    const cons = this.cons = D.constellation(this.s);
    const M = cons.points.length;
    // cloud of random symbols
    const r = mulberry32(this.seed * 7919);
    this.cloudIdx = Array.from({ length: CLOUD }, () => Math.floor(r() * M));
    this.cloudRx = this.chan(this.cloudIdx, this.seed);
    this.cloudDec = D.decide(this.cloudRx, cons);
    // the message
    this.bits = D.textToBits(this.msg);
    this.msgIdx = D.bitsToSymbols(this.bits, cons);
    this.msgDec = D.decide(this.chan(this.msgIdx, this.seed + 101), cons);
    this.rxBytes = D.bitsToBytes(D.symbolsToBits(this.msgDec, cons));
    // transmitted I/Q for the first symbols of the message
    const shown = this.msgIdx.slice(0, cons.k >= 3 ? 10 : 16); // fewer symbols when the labels are long
    this.iqIdx = shown;
    this.iI = D.shapedBaseband(shown, cons, 0, { sps: SPS, alpha: ALPHA });
    this.iQ = D.shapedBaseband(shown, cons, 1, { sps: SPS, alpha: ALPHA });
    // eye: random symbols through the root-raised-cosine link, with or without the matched filter
    const e = mulberry32(this.seed * 31 + 5);
    const eyeIdx = Array.from({ length: 100 }, () => Math.floor(e() * M));
    const link = D.rrcLink(eyeIdx, cons, { sps: SPS, alpha: ALPHA, ebN0Db: this.eb, phaseDeg: this.ph, freqOffset: this.fo / 100, gauss: gaussian(mulberry32(this.seed * 31 + 6)) });
    this.eye = D.eyeTraces(this.mf ? link.mfI : link.rawI, SPS, { skip: 10, count: 70 });
    this.ber = D.simulateBerWaveform(this.s, this.eb, { nBits: BER_BITS, timing: this.tm, phaseDeg: this.ph, freqOffset: this.fo / 100, seed: this.seed + 17 });
    // passband signal for the first symbols of the message
    this.pb = D.passband(this.msgIdx.slice(0, this.cons.k >= 3 ? 8 : 12), cons, { shape: this.shape, cycles: 3 });
  },

  runSweep() {
    const pts = [];
    for (let eb = 0; eb <= 16; eb += 1) {
      const r = D.simulateBerWaveform(this.s, eb, { nBits: 30000, timing: this.tm, phaseDeg: this.ph, freqOffset: this.fo / 100, seed: this.seed + eb });
      pts.push({ eb, ...r });
    }
    this.sweep = { scheme: this.s, pts };
  },

  draw(id, P) {
    const cons = this.cons;
    if (id === 'cons') {
      const lim = this.s === '16-QAM' ? 1.45 : 1.6;
      P.begin({ x: [-lim, lim], y: [-lim, lim], xLabel: 'I (in-phase)', yLabel: 'Q (quadrature)', equal: true });
      P.hline(0, { dash: null, color: COLORS.axis }); P.vline(0, { dash: null, color: COLORS.axis });
      if (this.bounds) this.drawBounds(P);
      const ok = [], bad = [];
      this.cloudRx.forEach((p, i) => (this.cloudDec[i] === this.cloudIdx[i] ? ok : bad).push(p));
      P.points(ok.map((p) => p[0]), ok.map((p) => p[1]), { color: COLORS.blue, r: 2.2, alpha: 0.5 });
      P.points(bad.map((p) => p[0]), bad.map((p) => p[1]), { color: COLORS.red, r: 3, alpha: 0.9 });
      P.points(cons.points.map((p) => p[0]), cons.points.map((p) => p[1]), { r: 7, stroke: COLORS.ink });
      if (this.gray) cons.points.forEach((p, j) => P.text(p[0], p[1], cons.labels[j], { dx: 9, dy: -11, font: '12px ui-monospace, Menlo, monospace', bg: COLORS.labelBg }));
      P.legend([{ label: 'ideal symbol', color: COLORS.ink, width: 2 }, { label: 'received, decided right', color: COLORS.blue, dot: true }, { label: 'received, decided wrong', color: COLORS.red, dot: true }], { corner: 'bl' });
    } else if (id === 'iq') {
      const n = this.iI.length, ts = Array.from({ length: n }, (_, j) => j / SPS);
      const a = Math.max(1.2, ...this.iI.map(Math.abs), ...this.iQ.map(Math.abs)) * 1.15;
      P.begin({ x: [-0.5, this.iqIdx.length - 0.5], y: [-a, a], xLabel: 'time (symbols)', yLabel: 'amplitude' });
      P.hline(0, { dash: null, color: COLORS.axis });
      P.line(ts, this.iI, { color: COLORS.blue, width: 2 });
      if (this.s !== 'BPSK') P.line(ts, this.iQ, { color: COLORS.orange, width: 2 });
      this.iqIdx.forEach((s, i) => {
        P.points([i], [cons.points[s][0]], { color: COLORS.blue, r: 3 });
        P.text(i, a * 0.86, cons.labels[s], { align: 'center', font: '10.5px ui-monospace, Menlo, monospace', color: COLORS.ink2 });
      });
      P.legend([{ label: 'I(t)', color: COLORS.blue }, ...(this.s !== 'BPSK' ? [{ label: 'Q(t)', color: COLORS.orange }] : [])], { corner: 'br' });
    } else if (id === 'eye') {
      const a = (this.s === 'BPSK' || this.s === 'QPSK' ? 1.9 : 1.6) * (this.mf ? 1 : 1.6);
      P.begin({ x: [-1, 1], y: [-a, a], xLabel: 'time around the sampling instant (symbols)', yLabel: 'I(t)' });
      const ts = Array.from({ length: 2 * SPS + 1 }, (_, j) => (j - SPS) / SPS);
      for (const tr of this.eye) P.line(ts, tr, { color: COLORS.blue, width: 1, alpha: 0.28 });
      P.vline(this.tm, { color: COLORS.orange, dash: null, width: 2, labelY: 'bottom', label: this.tm === 0 ? 'sample here' : `sample at ${this.tm > 0 ? '+' : ''}${this.tm.toFixed(3)}` });
      if (this.tm !== 0) P.vline(0, { color: COLORS.ink2, dash: [3, 4] });
      P.text(-0.97, a * 0.86, this.mf ? 'after the matched filter' : 'raw: no receive filter', { color: COLORS.ink, bg: COLORS.labelBg, font: '600 11px system-ui, sans-serif' });
    } else if (id === 'ber') {
      P.begin({ x: [0, 20], y: [1e-7, 1], ylog: true, xLabel: 'E_b/N₀ (dB)', yLabel: 'bit error rate' });
      for (const s of ['QPSK', '8-PSK', '16-QAM']) {
        const on = s === this.s || (s === 'QPSK' && this.s === 'BPSK');
        const xs = [], ys = [];
        for (let e = 0; e <= 20; e += 0.25) { const b = D.berTheory(s, e); if (b < 1e-8) break; xs.push(e); ys.push(b); }
        P.line(xs, ys, { color: on ? COLORS[SCHEME_COLOR[s]] : COLORS.faint2, width: on ? 2.5 : 1.5 });
        P.text(xs[xs.length - 1], ys[ys.length - 1], s === 'QPSK' ? 'BPSK, QPSK' : s, { dx: 4, dy: 4, align: 'left', color: on ? COLORS[SCHEME_COLOR[s]] : COLORS.ink2, font: '600 11px system-ui, sans-serif' });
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
        { label: 'theory', color: COLORS[SCHEME_COLOR[this.s]], width: 2.5 },
        { label: `simulated, ${b.nBits.toLocaleString()} bits (95% bar)`, color: COLORS.orange, dot: true },
        ...(this.sweep?.scheme === this.s ? [{ label: 'measured sweep', color: COLORS.orange, width: 2 }] : []),
      ]);
    } else if (id === 'pass') {
      const { t, s, I, Q } = this.pb, nS = t.length ? t[t.length - 1] + 1 / 32 : 1;
      const env = Array.from(I, (v, j) => Math.hypot(v, Q[j]));
      const a = Math.max(1.2, ...env) * 1.18;
      P.begin({ x: [0, nS], y: [-a, a], xLabel: 'time (symbols), 3 carrier cycles per symbol', yLabel: 's(t)' });
      for (let k = 1; k < nS; k++) P.vline(k, { color: COLORS.faint3, dash: [2, 4] });
      P.line(t, env, { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.line(t, env.map((v) => -v), { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.line(t, s, { color: COLORS.red, width: 1.3 });
      this.msgIdx.slice(0, Math.round(nS)).forEach((sym, k) => P.text(k + 0.5, a * 0.88, cons.labels[sym], { align: 'center', font: '600 11px ui-monospace, Menlo, monospace', color: COLORS.ink2 }));
      P.legend([{ label: 's(t)', color: COLORS.red }, { label: 'envelope √(I² + Q²)', color: COLORS.orange, dash: [6, 4] }], { corner: 'br' });
    } else if (id === 'msg') this.drawMessage(P);
  },

  drawBounds(P) {
    const o = { color: COLORS.orange, dash: [4, 4] };
    if (this.s === 'BPSK') P.vline(0, o);
    else if (this.s === '16-QAM') { const g = 2 / Math.sqrt(10); for (const v of [-g, 0, g]) { P.vline(v, o); P.hline(v, o); } }
    else {
      const M = this.cons.points.length, off = M === 4 ? Math.PI / 4 : 0;
      for (let i = 0; i < M; i++) { const a = 2 * Math.PI * (i + 0.5) / M + off; P.segment(0, 0, 3 * Math.cos(a), 3 * Math.sin(a), o); }
    }
  },

  drawMessage(root) {
    if (!root.dataset.built) {
      root.dataset.built = '1';
      const inp = textInput('Type up to 12 characters (printable ASCII)', this.msg, { maxlength: 12, onInput: (v) => {
        const clean = D.sanitizeText(v);
        this.msg = clean; this.shell.update();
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
    const nWrong = this.msgIdx.filter((s, i) => s !== this.msgDec[i]).length;
    this.ui.symHead.textContent = `2 · Bits → ${this.s} symbols (${this.cons.k} bit${this.cons.k > 1 ? 's' : ''} each, ${this.msgIdx.length} symbols, ${nWrong} decided wrong)`;
    this.ui.syms.replaceChildren(...this.msgIdx.map((s, i) => el('span', { class: `chip${s !== this.msgDec[i] ? ' bad' : ''}`, text: this.cons.labels[s], title: s !== this.msgDec[i] ? `sent ${this.cons.labels[s]}, decided ${this.cons.labels[this.msgDec[i]]}` : '' })));
    let bad = 0;
    const rx = codes.map((c, i) => { const r = this.rxBytes[i]; if (r !== c) bad++; return el('span', { class: `rx-char${r !== c ? ' bad' : ''}`, text: show(r) }); });
    this.ui.rxHead.textContent = `3 · Received text at E_b/N₀ = ${this.eb.toFixed(1)} dB`;
    this.ui.rx.replaceChildren(...rx, el('span', { class: 'rx-summary', text: codes.length ? (bad ? `${bad} of ${codes.length} characters corrupted` : `all ${codes.length} characters correct`) : 'type something above' }));
  },

  readouts() {
    const b = this.ber, th = D.berTheory(this.s, this.eb);
    const cloudErr = this.cloudIdx.filter((s, i) => s !== this.cloudDec[i]).length;
    const out = [
      { label: 'Bits per symbol', value: String(this.cons.k) },
      { label: 'Data rate at 1 kBd', value: `${this.cons.k} kbit/s` },
      { label: 'BER, theory', value: th.toExponential(2) },
      { label: `BER, simulated (${b.nBits.toLocaleString()} bits)`, value: b.bitErrors ? b.ber.toExponential(2) : `< ${(3 / b.nBits).toExponential(0)}` },
      { label: 'Bit errors / symbol errors', value: `${b.bitErrors} / ${b.symErrors}`, note: 'with Gray coding most symbol errors cost one bit' },
      { label: `Cloud: wrong decisions of ${CLOUD}`, value: String(cloudErr) },
      { label: 'Noise σ per dimension', value: D.noiseSigma(this.cons, this.eb).toFixed(3) },
      { label: 'Sampling instant', value: `${this.tm >= 0 ? '+' : ''}${this.tm.toFixed(3)} symbol` },
    ];
    if (Math.abs(this.tm) >= 0.25) out.push({ warn: 'Sampling well off the eye’s centre: the neighbouring symbols leak into every decision (inter-symbol interference), so the cloud smears even with little noise.' });
    if (this.ph > 0 || this.fo > 0 || this.tm !== 0) out.push({ warn: 'With a phase, frequency or timing offset the theory curve assumes a perfect receiver, so the simulation sits above it.' });
    return out;
  },

  status() {
    return `${this.s}, E_b/N₀ ${this.eb.toFixed(1)} dB, message “${this.msg}”`;
  },

  getState() {
    return { dg_s: this.s, dg_eb: this.eb, dg_ph: this.ph, dg_fo: this.fo, dg_msg: this.msg, dg_gray: this.gray ? '1' : '0', dg_bnd: this.bounds ? '1' : '0', dg_mf: this.mf ? '1' : '0', dg_tm: this.tm, dg_ps: this.shape, dg_seed: this.seed };
  },

  csv() {
    const sent = this.cloudIdx, rx = this.cloudRx;
    return toCsv({
      symbol: sent.map((_, i) => i), sent_label: sent.map((s) => this.cons.labels[s]),
      I_rx: rx.map((p) => p[0]), Q_rx: rx.map((p) => p[1]),
      decided_label: this.cloudDec.map((s) => this.cons.labels[s]),
    });
  },
};
