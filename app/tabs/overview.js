// Tab: overview. AM, FM and PSK side by side on one carrier and one time axis: message, carrier,
// modulated signal (from the EGRE 201 MATLAB demo modulation_comparison.m). Shown at a scale
// where every cycle is visible: a 40 Hz carrier and a 4 Hz message.

import { slider, checkbox, textInput, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

export const T = 0.5, N = 3000; // seconds shown, points (the About page quotes these)
const COLS = [['am', 'AM'], ['fm', 'FM'], ['psk', 'PSK']];
const ROWS = [['m', 'message m(t)'], ['c', 'carrier c(t)'], ['s', 'modulated s(t)']];

/** Bits for the PSK column: only 0 and 1, 1 to 16 of them. */
export function sanitizeBits(v) {
  const b = String(v ?? '').replace(/[^01]/g, '').slice(0, 16);
  return b || '10110';
}

export default {
  id: 'overview',
  group: 'Analog',
  prefix: 'ov', // URL keys: ov_*
  title: 'Overview: AM, FM and PSK',
  short: 'Overview',
  lead: 'Three ways to put a message on the same carrier. Each column is one scheme; each row is a step: the message, the carrier, and the result.',
  columns: 3,
  cards: ROWS.flatMap(([r, rt]) => COLS.map(([c, ct]) => ({ id: `${c}-${r}`, title: `${ct}: ${rt}`, aspect: 1.75 }))),
  tryThis: [
    'Compare the three bottom plots. Which scheme changes the height of the carrier, which its spacing, and which its timing?',
    'Raise μ past 1 in the AM column. What happens to the envelope?',
    'Raise β in the FM column. Where in the message cycle are the carrier’s peaks closest together?',
    'Type a PSK bit pattern with a long run of 1s, then 1010…. What does the carrier do at each change of bit?',
    'Slow the carrier down until it is only a few times faster than the message. When can you no longer tell the message from the carrier?',
  ],

  init(shell, st) {
    this.fc = getNum(st, 'ov_fc', 40, 10, 100);
    this.fm = getNum(st, 'ov_fm', 4, 1, 10);
    this.mu = getNum(st, 'ov_mu', 0.8, 0, 1.5);
    this.beta = getNum(st, 'ov_beta', 3, 0, 10);
    this.bits = sanitizeBits(getStr(st, 'ov_bits', '10110'));
    this.env = getBool(st, 'ov_env', true);
    const c = shell.controlsEl;
    c.append(slider('Carrier frequency f_c (all columns)', this.fc, { min: 10, max: 100, step: 1, fmt: (v) => `${v} Hz`, onInput: (v) => { this.fc = v; shell.update(); } }));
    c.append(slider('Message frequency f_m (AM, FM)', this.fm, { min: 1, max: 10, step: 0.5, fmt: (v) => `${v} Hz`, onInput: (v) => { this.fm = v; shell.update(); } }));
    c.append(slider('AM modulation index μ', this.mu, { min: 0, max: 1.5, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { this.mu = v; shell.update(); } }));
    c.append(slider('FM modulation index β = Δf / f_m', this.beta, { min: 0, max: 10, step: 0.25, fmt: (v) => `${(+v).toFixed(2)} (Δf = ${(v * this.fm).toFixed(1)} Hz)`, onInput: (v) => { this.beta = v; shell.update(); } }));
    const b = textInput('PSK bits (0 and 1, up to 16)', this.bits, { maxlength: 16, onInput: (v) => { this.bits = sanitizeBits(v); shell.update(); } });
    c.append(b);
    c.append(checkbox('Overlay the AM envelope', this.env, (v) => { this.env = v; shell.update(); }));
    c.append(el('p', { class: 'hint', text: 'Shown slowed down so every cycle is visible: a real AM station’s carrier is about 1 MHz, an FM station’s about 100 MHz.' }));
  },

  compute() {
    const P2 = 2 * Math.PI, t = new Float64Array(N), nb = this.bits.length;
    const o = { t, m: new Float64Array(N), c: new Float64Array(N), am: new Float64Array(N), fm: new Float64Array(N), bits: new Float64Array(N), psk: new Float64Array(N) };
    for (let i = 0; i < N; i++) {
      const ti = i * T / N; t[i] = ti;
      const m = Math.cos(P2 * this.fm * ti), c = Math.cos(P2 * this.fc * ti);
      o.m[i] = m; o.c[i] = c;
      o.am[i] = (1 + this.mu * m) * c;
      o.fm[i] = Math.cos(P2 * this.fc * ti + this.beta * Math.sin(P2 * this.fm * ti));
      const b = this.bits[Math.min(nb - 1, Math.floor(ti / T * nb))] === '1' ? 1 : -1;
      o.bits[i] = b; o.psk[i] = b * c;
    }
    this.o = o;
  },

  draw(id, P) {
    const [col, row] = id.split('-'), o = this.o, t = o.t;
    const lim = row === 's' && col === 'am' ? Math.max(1.6, 1 + this.mu) * 1.1 : 1.5;
    P.begin({ x: [0, T], y: [-lim, lim], xLabel: row === 's' ? 'time (s)' : '', yLabel: '' });
    if (row === 'm') {
      P.line(t, col === 'psk' ? o.bits : o.m, { color: COLORS.blue, width: 2 });
      if (col === 'psk') this.bits.split('').forEach((b, k) => P.text((k + 0.5) * T / this.bits.length, 1.3, b, { align: 'center', font: '600 12px ui-monospace, Menlo, monospace', color: COLORS.ink2 }));
    } else if (row === 'c') {
      P.line(t, o.c, { color: COLORS.green, width: 1 });
    } else {
      P.line(t, col === 'am' ? o.am : col === 'fm' ? o.fm : o.psk, { color: COLORS.red, width: 1 });
      if (col === 'am' && this.env) {
        const e = Array.from(o.m, (v) => 1 + this.mu * v);
        P.line(t, e, { color: COLORS.ink, width: 1.3, dash: [6, 4] });
        P.line(t, e.map((v) => -v), { color: COLORS.ink, width: 1.3, dash: [6, 4] });
      }
      if (col === 'psk') for (let k = 1; k < this.bits.length; k++) if (this.bits[k] !== this.bits[k - 1]) P.vline(k * T / this.bits.length, { color: COLORS.orange, dash: [3, 3] });
    }
  },

  readouts() {
    const flips = [...this.bits].filter((b, k, a) => k > 0 && b !== a[k - 1]).length;
    const out = [
      { label: 'Carrier cycles shown', value: String(Math.round(this.fc * T)) },
      { label: 'AM: sidebands at', value: `${this.fc - this.fm} and ${this.fc + this.fm} Hz` },
      { label: 'FM: peak deviation Δf', value: `${(this.beta * this.fm).toFixed(1)} Hz` },
      { label: 'FM: carrier swings between', value: `${(this.fc - this.beta * this.fm).toFixed(1)} and ${(this.fc + this.beta * this.fm).toFixed(1)} Hz` },
      { label: 'PSK: bit rate', value: `${(this.bits.length / T).toFixed(0)} bit/s` },
      { label: 'PSK: 180° phase flips', value: String(flips) },
    ];
    if (this.mu > 1) out.push({ warn: 'μ > 1: the AM envelope crosses zero (overmodulation).' });
    if (this.fc - this.beta * this.fm <= 0) out.push({ warn: 'The FM deviation is larger than the carrier frequency: the instantaneous frequency goes negative.' });
    return out;
  },

  status() { return `f_c = ${this.fc} Hz, f_m = ${this.fm} Hz, μ = ${this.mu.toFixed(2)}, β = ${this.beta.toFixed(2)}, bits ${this.bits}`; },

  getState() {
    return { ov_fc: this.fc, ov_fm: this.fm, ov_mu: this.mu, ov_beta: this.beta, ov_bits: this.bits, ov_env: this.env ? '1' : '0' };
  },

  csv() {
    const o = this.o;
    return toCsv({ t_s: o.t, message: o.m, carrier: o.c, am: o.am, fm: o.fm, psk_bits: o.bits, psk: o.psk });
  },
};
