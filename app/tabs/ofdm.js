// Tab: OFDM. A message spread over many subcarriers at once: inverse FFT at the transmitter, FFT
// at the receiver, a cyclic prefix against echoes, and a one-tap equalizer per subcarrier.

import * as O from '../../core/ofdm.js';
import { textToBits, bitsToBytes, sanitizeText } from '../../core/digital.js';
import { slider, select, button, textInput, el } from '../ui.js';
import { getNum, getStr, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

const SIZES = ['16', '32', '64'];
const EQ = [['estimated', 'Estimated from a preamble'], ['ideal', 'Perfect channel knowledge'], ['none', 'No equalizer']];

export default {
  id: 'ofdm',
  group: 'Digital',
  prefix: 'of', // URL keys: of_*
  title: 'OFDM: many subcarriers at once',
  short: 'OFDM',
  lead: 'Wi-Fi, LTE and the ESP32’s own radio split one fast stream into many slow ones on closely packed subcarriers. The transmitter is an inverse FFT and the receiver an FFT (see the FFT tab). An echo in the channel only scales and rotates each subcarrier, as long as the cyclic prefix is long enough.',
  cards: [
    { id: 'sub', title: 'Subcarriers: they overlap, yet each one is zero at every other’s centre (orthogonal)', span: 2, aspect: 4.4 },
    { id: 'time', title: 'One OFDM symbol in time (real part): the inverse FFT, with the cyclic prefix copied to the front', span: 2, aspect: 4.4 },
    { id: 'chan', title: 'The echo’s frequency response |H[k]|, true and estimated', aspect: 1.9 },
    { id: 'cons', title: 'Received subcarriers: before and after the equalizer', rows: 2, aspect: 1 },
    { id: 'persc', title: 'Bit errors on each subcarrier', aspect: 1.9 },
    { id: 'msg', title: 'Your message over OFDM', kind: 'html', span: 2 },
  ],
  tryThis: [
    'Add an echo (gain 0.7, delay 3 samples). Look at |H[k]|: which subcarriers fade? Turn the equalizer off and on: which subcarriers make the errors?',
    'Make the echo longer than the cyclic prefix. Why can the equalizer no longer fix it? Now lengthen the prefix.',
    'Set the prefix to 0 with no echo. Does anything go wrong? Then add even a short echo.',
    'Compare "estimated" with "perfect channel knowledge" at 8 dB. How much does learning the channel from one preamble cost?',
    'The prefix is wasted airtime. How much of each symbol is it at N = 64, L = 16 (Wi-Fi uses 64 and 16)?',
  ],

  init(shell, st) {
    this.shell = shell;
    this.N = Number(getStr(st, 'of_n', '32', SIZES));
    this.scheme = getStr(st, 'of_s', 'QPSK', O.SCHEMES);
    this.L = Math.round(getNum(st, 'of_cp', 8, 0, 32)); // the largest N allows N/2; clamp() narrows
    this.gain = getNum(st, 'of_g', 0, 0, 0.95);
    this.delay = Math.round(getNum(st, 'of_d', 3, 0, 32));
    this.eb = getNum(st, 'of_eb', 20, 0, 35);
    this.eq = getStr(st, 'of_eq', 'estimated', EQ.map((e) => e[0]));
    this.msg = sanitizeText(getStr(st, 'of_msg', 'Hello Wi-Fi!'));
    this.seed = Math.round(getNum(st, 'of_seed', 1, 1, 1e6));
    const c = shell.controlsEl;
    const inp = textInput('Message (up to 12 characters, printable ASCII)', this.msg, { maxlength: 12, onInput: (v) => { this.msg = sanitizeText(v); shell.update(); } });
    inp.classList.add('msg-input');
    c.append(inp);
    c.append(select('FFT size N (subcarriers)', SIZES.map((n) => [n, `${n} (${n - 2} carry data)`]), String(this.N), (v) => { this.N = Number(v); this.clamp(); shell.update(); }));
    c.append(select('Modulation on each subcarrier', O.SCHEMES.map((s) => [s, s]), this.scheme, (v) => { this.scheme = v; shell.update(); }));
    this.cpCtl = slider('Cyclic prefix L', this.L, { min: 0, max: 16, step: 1, fmt: (v) => `${v} samples`, onInput: (v) => { this.L = v; shell.update(); } });
    c.append(this.cpCtl);
    c.append(slider('Echo gain', this.gain, { min: 0, max: 0.95, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { this.gain = v; shell.update(); }, hint: 'A second path, as from a reflection off a wall. 0 = no echo.' }));
    this.dCtl = slider('Echo delay', this.delay, { min: 0, max: 32, step: 1, fmt: (v) => `${v} samples`, onInput: (v) => { this.delay = v; shell.update(); } });
    c.append(this.dCtl);
    c.append(slider('E_b/N₀', this.eb, { min: 0, max: 35, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.eb = v; shell.update(); } }));
    c.append(select('Equalizer', EQ, this.eq, (v) => { this.eq = v; shell.update(); }));
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet')));
    this.clamp();
  },

  clamp() {
    const maxCp = this.N / 2, maxD = this.N / 2;
    this.L = Math.min(this.L, maxCp); this.delay = Math.min(this.delay, maxD);
    Object.assign(this.cpCtl.input, { max: maxCp }); this.cpCtl.set(this.L);
    Object.assign(this.dCtl.input, { max: maxD }); this.dCtl.set(this.delay);
  },

  compute() {
    this.bits = textToBits(this.msg);
    this.R = O.link({ N: this.N, L: this.L, scheme: this.scheme, bits: this.bits, gain: this.gain, delay: this.delay, ebN0Db: this.eb, eq: this.eq, seed: this.seed });
    this.rxBytes = bitsToBytes(this.R.rxBits.slice(0, this.bits.length));
  },

  draw(id, P) {
    const R = this.R, N = this.N, bins = R.bins;
    if (id === 'sub') {
      P.begin({ x: [-0.5, N - 0.5], y: [0, 1.25], xLabel: 'frequency (subcarrier number, = bin of the FFT)', yLabel: 'amplitude' });
      const f = Array.from({ length: N * 24 + 1 }, (_, i) => -0.5 + i / 24);
      const show = N <= 16 ? bins : bins.filter((_, j) => j % Math.ceil(bins.length / 16) === 0);
      show.forEach((k, j) => P.line(f, f.map((x) => O.subcarrierShape(x, k, N)), { color: j % 2 ? COLORS.blue : COLORS.orange, width: 1.2, alpha: 0.55 }));
      P.stems(bins, bins.map(() => 1), { color: COLORS.ink, width: 1, dot: 2.5 });
      P.stems([0, N / 2], [0.0001, 0.0001], { color: COLORS.red, width: 1, dot: 4 });
      P.text(0, 0.06, 'DC empty', { dx: 4, color: COLORS.red, align: 'left', bg: COLORS.labelBg });
      P.text(N / 2, 0.06, 'N/2 empty', { dx: 4, color: COLORS.red, align: 'left', bg: COLORS.labelBg });
      if (show.length < bins.length) P.text(N - 1, 1.15, `spectrum drawn for 1 in ${Math.ceil(bins.length / 16)} subcarriers`, { align: 'right', color: COLORS.ink2 });
    } else if (id === 'time') {
      const L = this.L, sl = R.symLen, o = sl; // the first data symbol (after the preamble)
      const tx = Array.from(R.tx.re.slice(o, o + sl)), rx = Array.from(R.rx.re.slice(o, o + sl)), n = tx.map((_, i) => i - L);
      const a = Math.max(1.5, ...tx.map(Math.abs), ...rx.map(Math.abs)) * 1.12;
      P.begin({ x: [-L - 0.5, N - 0.5], y: [-a, a], xLabel: 'sample (0 = start of the FFT window; negative = the cyclic prefix)', yLabel: 'Re x[n]' });
      if (L > 0) { P.band(-L - 0.5, -0.5, { fill: COLORS.bandWarn }); P.band(N - L - 0.5, N - 0.5, { fill: COLORS.bandWarn }); }
      P.line(n, rx, { color: COLORS.faint, width: 1.2 });
      P.line(n, tx, { color: COLORS.blue, width: 1.8 });
      P.points(n, tx, { color: COLORS.blue, r: 2 });
      if (L > 0) P.text(-L / 2 - 0.5, a * 0.86, 'prefix', { align: 'center', color: COLORS.warn ?? COLORS.orange, font: '600 11px system-ui, sans-serif' });
      if (L > 0) P.text(N - L / 2 - 0.5, a * 0.86, 'copied from here', { align: 'center', color: COLORS.orange, font: '600 11px system-ui, sans-serif' });
      if (this.gain > 0) P.text(-L - 0.3, -a * 0.86, `echo: ${this.delay} samples late`, { color: COLORS.ink2, align: 'left' });
      P.legend([{ label: 'transmitted', color: COLORS.blue }, { label: 'received (echo + noise)', color: COLORS.faint }], { corner: 'br' });
    } else if (id === 'chan') {
      const ht = R.Htrue.map(([a, b]) => 20 * Math.log10(Math.max(Math.hypot(a, b), 1e-3)));
      const he = R.Hest.map(([a, b]) => 20 * Math.log10(Math.max(Math.hypot(a, b), 1e-3)));
      P.begin({ x: [0, N], y: [-30, 10], xLabel: 'subcarrier', yLabel: '|H[k]| (dB)' });
      P.hline(0, { color: COLORS.ink2 });
      P.line(bins, ht, { color: COLORS.blue, width: 2 });
      if (this.eq !== 'ideal') P.points(bins, he, { color: COLORS.orange, r: 2.6 });
      P.legend([{ label: 'true channel', color: COLORS.blue }, ...(this.eq !== 'ideal' ? [{ label: 'estimated from the preamble', color: COLORS.orange, dot: true }] : [])], { corner: 'bl' });
    } else if (id === 'cons') {
      const raw = R.Y.flat(), z = R.Z.flat();
      let lim = 1.6; for (const p of [...raw, ...z]) lim = Math.max(lim, Math.min(3, Math.abs(p[0]), Math.abs(p[1])) * 1.05);
      P.begin({ x: [-lim, lim], y: [-lim, lim], xLabel: 'I', yLabel: 'Q', equal: true });
      P.hline(0, { dash: null, color: COLORS.axis }); P.vline(0, { dash: null, color: COLORS.axis });
      P.points(raw.map((p) => p[0]), raw.map((p) => p[1]), { color: COLORS.faint, r: 1.8, alpha: 0.6 });
      if (this.eq !== 'none') P.points(z.map((p) => p[0]), z.map((p) => p[1]), { color: COLORS.blue, r: 2, alpha: 0.6 });
      P.points(R.cons.points.map((p) => p[0]), R.cons.points.map((p) => p[1]), { r: R.cons.points.length > 16 ? 3 : 6, stroke: COLORS.ink });
      P.legend([{ label: 'before the equalizer', color: COLORS.faint, dot: true }, ...(this.eq !== 'none' ? [{ label: 'after', color: COLORS.blue, dot: true }] : [])], { corner: 'bl' });
    } else if (id === 'persc') {
      const top = Math.max(4, ...R.errPerSub) * 1.15;
      P.begin({ x: [0, N], y: [0, top], xLabel: 'subcarrier', yLabel: 'bit errors' });
      R.errPerSub.forEach((e, j) => { if (e) P.segment(bins[j], 0, bins[j], e, { color: COLORS.red, width: Math.max(2, 300 / N) }); });
      if (!R.errors) P.text(N / 2, top / 2, 'no bit errors on any subcarrier', { align: 'center', color: COLORS.ink2 });
    } else if (id === 'msg') this.drawMsg(P);
  },

  drawMsg(root) {
    const R = this.R, show = (c) => (c === 32 ? '␣' : c >= 33 && c <= 126 ? String.fromCharCode(c) : '·');
    const perSym = R.bins.length * R.cons.k;
    let bad = 0;
    const chars = Array.from(this.msg).map((ch, i) => { const r = this.rxBytes[i], ok = r === ch.charCodeAt(0); if (!ok) bad++; return el('span', { class: `rx-char${ok ? '' : ' bad'}`, text: show(r) }); });
    root.replaceChildren(
      el('p', { class: 'hint', text: `${this.bits.length} message bits fill ${Math.ceil(this.bits.length / perSym) || 0} of ${R.nSym} OFDM symbols (${perSym} bits each: ${R.bins.length} subcarriers × ${R.cons.k} bits); the rest carry filler so every subcarrier has data. One preamble symbol goes first for channel estimation.` }),
      el('div', { class: 'rx-text' }, ...chars, el('span', { class: 'rx-summary', text: this.msg ? (bad ? `${bad} of ${this.msg.length} characters corrupted · ${R.msgErrors} message bits wrong` : 'all characters correct') : 'type a message in the controls' })));
  },

  readouts() {
    const R = this.R, N = this.N, L = this.L;
    const out = [
      { label: 'Data subcarriers', value: `${R.bins.length} of ${N}` },
      { label: 'Bits per OFDM symbol', value: String(R.bins.length * R.cons.k) },
      { label: 'Bit errors (all symbols)', value: `${R.errors} of ${R.nBits}` },
      { label: 'Cyclic prefix overhead', value: `${(100 * L / (N + L)).toFixed(1)} % (${(10 * Math.log10((N + L) / N)).toFixed(2)} dB)`, note: 'share of airtime, and the energy it costs' },
      { label: 'Deepest fade |H[k]|', value: `${(20 * Math.log10(Math.max(1e-3, Math.min(...R.Htrue.map(([a, b]) => Math.hypot(a, b)))))).toFixed(1)} dB` },
      { label: 'Echo delay / prefix', value: `${this.delay} / ${L} samples` },
    ];
    if (R.isi && this.gain > 0) out.push({ warn: 'The echo is longer than the cyclic prefix: each symbol leaks into the next (inter-symbol interference) and the subcarriers stop being orthogonal. No one-tap equalizer can undo that; lengthen the prefix.' });
    if (this.eq === 'none' && this.gain > 0) out.push({ warn: 'No equalizer: every subcarrier is scaled and rotated by H[k], so the constellation is smeared even with no noise.' });
    if (this.eq === 'estimated') out.push({ label: 'Channel estimate from', value: 'one preamble symbol' });
    return out;
  },

  status() { return `OFDM N = ${this.N}, ${this.scheme}, CP ${this.L}, echo ${this.gain.toFixed(2)} at ${this.delay}, E_b/N₀ ${this.eb} dB, EQ ${this.eq}`; },

  getState() {
    return { of_n: String(this.N), of_s: this.scheme, of_cp: this.L, of_g: this.gain, of_d: this.delay, of_eb: this.eb, of_eq: this.eq, of_msg: this.msg, of_seed: this.seed };
  },

  csv() {
    const R = this.R;
    return toCsv({ subcarrier: R.bins, H_true_dB: R.Htrue.map(([a, b]) => 20 * Math.log10(Math.hypot(a, b))), H_est_dB: R.Hest.map(([a, b]) => 20 * Math.log10(Math.hypot(a, b))), bit_errors: R.errPerSub });
  },
};
