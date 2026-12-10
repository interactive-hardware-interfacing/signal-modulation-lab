// Tab: GFSK link, from the EGRE 201 MATLAB demos (gfsk_example.m, gfsk_fm_example.m,
// demodulation_example.m). A typed message goes out as GFSK, through a noisy channel, into a
// frequency discriminator and a bit slicer whose sampling point the student moves.

import * as G from '../../core/gfsk.js';
import { sanitizeText } from '../../core/digital.js';
import { mulberry32, gaussian } from '../../core/rng.js';
import { slider, checkbox, button, textInput, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

// Scaled so the waveform is visible: 1 kbit/s on a 5 kHz carrier, 64 samples per bit.
export const RB = 1000, FC = 5000, SPB = 64; // the About page quotes these

/** Real radios, as (h, BT); BT = null means no Gaussian filter. MSK is FSK with h = ½. */
export const PRESETS = [
  ['nRF24L01', 'nRF24L01: h 0.32, BT 0.5', 0.32, 0.5],
  ['ble', 'Bluetooth LE: h 0.5, BT 0.5', 0.5, 0.5],
  ['gmsk', 'GMSK (GSM phones): h 0.5, BT 0.3', 0.5, 0.3],
  ['msk', 'MSK: h 0.5, no filter', 0.5, null],
  ['fsk', 'Wide FSK: h 1, no filter', 1, null],
];

export default {
  id: 'gfsk',
  group: 'Digital',
  prefix: 'gf', // URL keys: gf_*
  title: 'GFSK link',
  short: 'GFSK',
  lead: 'GFSK is FM for bits, as used by the nRF24L01 and Bluetooth: FSK with a Gaussian filter on the bit stream. Send a message, add noise, and choose where in each bit the receiver takes its sample.',
  cards: [
    { id: 'bits', title: 'Bit stream: raw NRZ (dashed) and after the Gaussian filter (solid)', span: 2, aspect: 4.8 },
    { id: 'pass', title: 'Transmitted GFSK signal, zoomed on one character', span: 2, aspect: 4.8 },
    { id: 'det', title: 'Receiver: discriminator output, with the sample taken in each bit', span: 2, aspect: 4.2 },
    { id: 'eye', title: 'Eye diagram of the discriminator output' },
    { id: 'spec', title: 'Spectrum: GFSK against plain FSK' },
    { id: 'rx', title: 'Received message', kind: 'html', span: 2 },
  ],
  tryThis: [
    'Move the sample point from the middle of the bit toward its start. Where do the first errors appear, and why there?',
    'Lower BT to 0.2. The spectrum narrows, but what happens to the eye, and to how far you can move the sample point before errors appear?',
    'Tick "plain FSK". Compare the spectrum with GFSK: which would you rather put next to someone else’s channel on a crowded 2.4 GHz band?',
    'At 10 dB, compare the received text with the sample point at 50% and at 15%.',
    'Lower the modulation index h. What happens to the gap between the "1" and "0" frequencies, and to the errors at the same E_b/N₀?',
    'Press MSK, then GMSK. MSK is FSK with h = ½, the smallest spacing at which the two tones stay orthogonal over a bit; GMSK adds the Gaussian filter. Compare their spectra.',
  ],

  init(shell, st) {
    this.shell = shell;
    this.msg = sanitizeText(getStr(st, 'gf_msg', 'Hello world!'));
    this.bt = getNum(st, 'gf_bt', 0.5, 0.15, 2);
    this.fsk = getBool(st, 'gf_fsk', false);
    this.h = getNum(st, 'gf_h', 1, 0.2, 2);
    this.eb = getNum(st, 'gf_eb', 14, 0, 30);
    this.off = getNum(st, 'gf_off', 50, 0, 100);
    this.zoom = Math.round(getNum(st, 'gf_zoom', 1, 1, 12));
    this.seed = Math.round(getNum(st, 'gf_seed', 1, 1, 1e6));
    const c = shell.controlsEl;
    const inp = textInput('Message (up to 12 characters, printable ASCII)', this.msg, { maxlength: 12, onInput: (v) => { this.msg = sanitizeText(v); shell.update(); } });
    inp.classList.add('msg-input');
    c.append(inp);
    this.offCtl = slider('Sample point within each bit', this.off, { min: 0, max: 100, step: 1, fmt: (v) => `${Math.round(v)} % of the bit`, onInput: (v) => { this.off = v; shell.update(); }, hint: '50 % is the middle of the bit, where the MATLAB demo samples. 0 % is the bit edge.' });
    c.append(this.offCtl);
    c.append(slider('E_b/N₀', this.eb, { min: 0, max: 30, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.eb = v; shell.update(); } }));
    this.btCtl = slider('Gaussian filter BT', this.bt, { min: 0.15, max: 2, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { this.bt = v; shell.update(); }, hint: 'Lower BT: more smoothing, narrower spectrum, more overlap between neighbouring bits. nRF24L01 and Bluetooth use 0.5.' });
    this.btCtl.setDisabled(this.fsk);
    c.append(this.btCtl);
    this.fskCtl = checkbox('Plain FSK (no Gaussian filter)', this.fsk, (v) => { this.fsk = v; this.btCtl.setDisabled(v); shell.update(); });
    c.append(this.fskCtl);
    this.hCtl = slider('Modulation index h = 2Δf / R_b', this.h, { min: 0.2, max: 2, step: 0.01, fmt: (v) => `${(+v).toFixed(2)} (Δf = ${Math.round(v * RB / 2)} Hz)`, onInput: (v) => { this.h = v; shell.update(); } });
    c.append(this.hCtl);
    c.append(el('div', { class: 'ctl' }, el('span', { class: 'ctl-label', text: 'Presets: real radios' }),
      el('div', { class: 'preset-row' }, ...PRESETS.map(([, label, h, bt]) => button(label, () => this.preset(h, bt), 'btn btn-small btn-quiet')))));
    this.zoomCtl = slider('Zoom on character', this.zoom, { min: 1, max: 12, step: 1, fmt: (v) => `${v}`, onInput: (v) => { this.zoom = v; shell.update(); } });
    c.append(this.zoomCtl);
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet')));
    c.append(el('p', { class: 'hint', text: `Scaled so you can see it: R_b = 1 kbit/s on a ${FC / 1000} kHz carrier. A real nRF24L01 runs 250 kbit/s to 2 Mbit/s at 2.4 GHz (thousands of carrier cycles per bit) with BT = 0.5 and h ≈ 0.32.` }));
  },

  preset(h, bt) {
    this.h = h; this.hCtl.set(h);
    this.fsk = bt === null; this.fskCtl.input.checked = this.fsk; this.btCtl.setDisabled(this.fsk);
    if (bt !== null) { this.bt = bt; this.btCtl.set(bt); }
    this.shell.update();
  },

  params() {
    return { spb: SPB, Rb: RB, fc: FC, df: this.h * RB / 2, BT: this.fsk ? Infinity : this.bt };
  },

  compute() {
    this.empty = this.msg.length === 0;
    const p = this.params();
    if (!this.empty) this.L = G.link(this.msg, { ...p, ebN0Db: this.eb, offset: this.off / 100, gauss: gaussian(mulberry32(this.seed * 13 + 1)) });
    const key = `${p.df}|${p.BT}`;
    if (this.specKey !== key) {
      this.spec = G.spectrum(p, { rnd: mulberry32(5) });
      this.specFsk = G.spectrum({ ...p, BT: Infinity }, { rnd: mulberry32(5) });
      this.specKey = key;
    }
  },

  draw(id, P) {
    if (id === 'rx') return this.drawRx(P);
    if (this.empty) { P.begin({ x: [0, 1], y: [0, 1] }); P.text(0.5, 0.5, 'Type a message in the controls', { align: 'center', color: COLORS.ink2 }); return; }
    const L = this.L, n = L.bits.length, tb = Array.from(L.tx.t, (v) => v * RB); // time in bits
    const df = this.h * RB / 2;
    if (id === 'bits') {
      P.begin({ x: [0, n], y: [-1.35, 1.9], xLabel: 'time (bits)', yLabel: 'm(t)', yTicks: [-1, 0, 1] });
      for (let k = 8; k < n; k += 8) P.vline(k, { color: COLORS.faint3, dash: [2, 4] });
      P.line(tb, L.tx.raw, { color: COLORS.faint, width: 1.2, dash: [5, 4] });
      P.line(tb, L.tx.shaped, { color: COLORS.blue, width: 2 });
      Array.from(this.msg).forEach((ch, i) => {
        P.text(i * 8 + 4, 1.62, ch === ' ' ? '␣' : ch, { align: 'center', font: '700 14px system-ui, sans-serif', color: COLORS.ink });
        P.text(i * 8 + 4, 1.3, L.bits.slice(i * 8, i * 8 + 8), { align: 'center', font: '10.5px ui-monospace, Menlo, monospace', color: COLORS.ink2 });
      });
    } else if (id === 'pass') {
      const z = Math.min(this.zoom, this.msg.length) - 1, a = z * 8 - 1, b = z * 8 + 9;
      const lo = Math.max(0, a), hi = Math.min(n, b);
      const i0 = lo * SPB, i1 = hi * SPB;
      const t = tb.slice(i0, i1);
      P.begin({ x: [lo, hi], y: [-1.9, 1.9], xLabel: `time (bits): character ${z + 1}, “${this.msg[z]}”`, yLabel: 's(t)' });
      P.line(t, L.r.slice(i0, i1), { color: COLORS.faint2, width: 1 });
      // redraw the transmitted carrier from its phase at 8× the simulation rate (the phase is smooth)
      const K = 8, ph = new Float64Array(i1 - i0 + 1), fs = SPB * RB;
      let acc = 0; for (let i = 0; i < i0; i++) acc += 2 * Math.PI * L.tx.fi[i] / fs;
      for (let i = i0; i <= i1 && i < L.tx.fi.length; i++) { acc += 2 * Math.PI * L.tx.fi[i] / fs; ph[i - i0] = acc; }
      const tf = [], sf = [];
      for (let i = i0; i < i1 - 1; i++) for (let k = 0; k < K; k++) { const u = k / K; tf.push((i + u) / SPB); sf.push(Math.cos(ph[i - i0] + u * (ph[i - i0 + 1] - ph[i - i0]))); }
      P.line(tf, sf, { color: COLORS.red, width: 1.3 });
      for (let k = lo; k < hi; k++) P.text(k + 0.5, 1.68, L.bits[k] ?? '', { align: 'center', font: '600 12px ui-monospace, Menlo, monospace', color: L.bits[k] === '1' ? COLORS.blue : COLORS.orange });
      P.legend([{ label: 'transmitted', color: COLORS.red }, { label: 'received (+ noise)', color: COLORS.faint2 }], { corner: 'br' });
    } else if (id === 'det') {
      P.begin({ x: [0, n], y: [FC - 2.2 * df, FC + 2.2 * df], xLabel: 'time (bits)', yLabel: 'frequency (Hz)' });
      for (let k = 0; k < n; k++) P.band(k, k + 1, { fill: L.bits[k] === L.rxBits[k] ? COLORS.okBand : COLORS.badBand });
      P.hline(FC, { color: COLORS.ink2 });
      P.hline(FC + df, { color: COLORS.green, dash: [2, 3] }); P.hline(FC - df, { color: COLORS.green, dash: [2, 3] });
      P.line(tb, L.fdet, { color: COLORS.blue, width: 1.4 });
      const xs = L.at.map((i) => tb[i]), ys = L.at.map((i) => L.fdet[i]);
      P.points(xs, ys, { colors: L.at.map((_, k) => (L.bits[k] === L.rxBits[k] ? COLORS.ink : COLORS.red)), r: 3.2 });
      P.text(n * 0.005, FC + 1.95 * df, 'f_c + Δf  → bit 1', { color: COLORS.green, align: 'left' });
      P.text(n * 0.005, FC - 1.95 * df, 'f_c − Δf  → bit 0', { color: COLORS.green, align: 'left' });
      P.legend([{ label: 'recovered frequency', color: COLORS.blue }, { label: 'sample: right / wrong', color: COLORS.ink, dot: true }, { label: 'bit decided wrong', color: COLORS.badBand, width: 8 }], { corner: 'tr' });
    } else if (id === 'eye') {
      P.begin({ x: [-0.25, 1.25], y: [FC - 2.2 * df, FC + 2.2 * df], xLabel: 'time within the bit (bits)', yLabel: 'Hz' });
      P.band(0, 1, { fill: COLORS.bandBlue });
      const w = Math.round(0.25 * SPB), ts = Array.from({ length: SPB + 2 * w + 1 }, (_, j) => (j - w) / SPB);
      for (let k = 1; k < n - 1; k++) {
        const s0 = k * SPB - w;
        P.line(ts, L.fdet.slice(s0, s0 + ts.length), { color: COLORS.blue, width: 1, alpha: 0.3 });
      }
      P.hline(FC, { color: COLORS.ink2 });
      P.vline(this.off / 100, { color: COLORS.orange, dash: null, width: 2, label: `sample at ${Math.round(this.off)} %` });
    } else if (id === 'spec') {
      const span = 4 * RB, x0 = (FC - span) / 1000, x1 = (FC + span) / 1000;
      P.begin({ x: [x0, x1], y: [-60, 3], xLabel: 'frequency (kHz)', yLabel: 'dB (peak = 0)' });
      const cut = (S) => { const f = [], d = []; S.f.forEach((v, i) => { if (v >= FC - span && v <= FC + span) { f.push(v / 1000); d.push(S.db[i]); } }); return [f, d]; };
      const [ff, fd] = cut(this.specFsk), [gf, gd] = cut(this.spec);
      P.line(ff, fd, { color: COLORS.faint, width: 1.5, dash: [5, 4] });
      if (!this.fsk) P.line(gf, gd, { color: COLORS.blue, width: 2 });
      P.vline(FC / 1000, { color: COLORS.ink2 });
      P.legend([{ label: `plain FSK: 99% in ${(this.specFsk.bw99 / 1000).toFixed(2)} kHz`, color: COLORS.faint, dash: [5, 4] }, ...(this.fsk ? [] : [{ label: `GFSK BT ${this.bt.toFixed(2)}: 99% in ${(this.spec.bw99 / 1000).toFixed(2)} kHz`, color: COLORS.blue }])], { corner: 'tr' });
    }
  },

  drawRx(root) {
    if (this.empty) { root.replaceChildren(el('p', { class: 'hint', text: 'Type a message in the controls.' })); return; }
    const L = this.L, show = (c) => (c === 32 ? '␣' : c >= 33 && c <= 126 ? String.fromCharCode(c) : '·');
    let bad = 0;
    const chars = Array.from(this.msg).map((ch, i) => { const r = L.rxBytes[i], ok = r === ch.charCodeAt(0); if (!ok) bad++; return el('span', { class: `rx-char${ok ? '' : ' bad'}`, text: show(r), title: ok ? '' : `sent “${ch}” (${L.bits.slice(i * 8, i * 8 + 8)}), received ${L.rxBits.slice(i * 8, i * 8 + 8)}` }); });
    root.replaceChildren(el('div', { class: 'rx-text' }, ...chars,
      el('span', { class: 'rx-summary', text: `${L.errors} of ${L.bits.length} bits wrong · ${bad ? `${bad} of ${this.msg.length} characters corrupted` : 'all characters correct'}` })));
  },

  readouts() {
    if (this.empty) return [{ label: 'Message', value: 'empty' }];
    const L = this.L, n = L.bits.length, df = this.h * RB / 2;
    const out = [
      { label: 'Bits sent', value: String(n) },
      { label: 'Bit errors', value: `${L.errors} (${(100 * L.errors / n).toFixed(1)} %)` },
      { label: 'Sample point', value: `${Math.round(this.off)} % into each bit` },
      { label: 'Deviation Δf, index h', value: `${Math.round(df)} Hz, ${this.h.toFixed(2)}` },
      { label: '“1” and “0” frequencies', value: `${(FC + df) / 1000} / ${(FC - df) / 1000} kHz` },
      { label: 'Gaussian filter', value: this.fsk ? 'off (plain FSK)' : `BT ${this.bt.toFixed(2)}, σ = ${(Math.sqrt(Math.log(2)) / (2 * Math.PI * this.bt)).toFixed(2)} bit` },
      { label: '99% bandwidth', value: `${(this.spec.bw99 / 1000).toFixed(2)} kHz${this.fsk ? '' : ` (FSK ${(this.specFsk.bw99 / 1000).toFixed(2)})`}` },
    ];
    if (this.off < 20 || this.off > 80) out.push({ warn: 'Sampling near the bit edge: the frequency is still swinging over from the neighbouring bit, so that bit leaks into this decision.' });
    if (!this.fsk && this.bt < 0.3) out.push({ warn: 'Heavy smoothing (BT < 0.3): each bit spreads into its neighbours, so a lone 1 or 0 may never reach f_c ± Δf.' });
    return out;
  },

  status() {
    return this.empty ? 'no message' : `GFSK ${this.fsk ? '(plain FSK)' : `BT ${this.bt.toFixed(2)}`}, h ${this.h.toFixed(2)}, E_b/N₀ ${this.eb} dB, sample at ${Math.round(this.off)} %`;
  },

  getState() {
    return { gf_msg: this.msg, gf_bt: this.bt, gf_fsk: this.fsk ? '1' : '0', gf_h: this.h, gf_eb: this.eb, gf_off: this.off, gf_zoom: this.zoom, gf_seed: this.seed };
  },

  csv() {
    if (this.empty) return 'no message\n';
    const L = this.L;
    return toCsv({ t_s: L.tx.t, nrz: L.tx.raw, gaussian_shaped: L.tx.shaped, f_inst_Hz: L.tx.fi, s_tx: L.tx.s, r_rx: L.r, f_recovered_Hz: L.fdet });
  },
};
