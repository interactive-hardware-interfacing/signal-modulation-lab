// Tab: spread spectrum. DSSS (802.11b, GPS, Zigbee): a PN code spreads each bit, a jammer is
// shrugged off by despreading. LoRa: chirps found with a dechirp and an FFT, below the noise.

import * as S from '../../core/spread.js';
import { textToBits, bitsToBytes, sanitizeText } from '../../core/digital.js';
import { mulberry32 } from '../../core/rng.js';
import { slider, select, segmented, checkbox, button, textInput, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { fft as fftInPlace } from '../../core/special.js';

const SPC = 4; // samples per chip
const MODES = [['dsss', 'DSSS (direct sequence)'], ['lora', 'LoRa (chirps)']];
const DS_CARDS = ['chips', 'ant', 'desp', 'auto', 'corr', 'dber'], LR_CARDS = ['lsg', 'ldc', 'lser'];

const randomBits = (n, seed) => { const r = mulberry32(seed); let s = ''; for (let i = 0; i < n; i++) s += r() < 0.5 ? '1' : '0'; return s; };

export default {
  id: 'spread',
  group: 'Digital',
  prefix: 'ss', // URL keys: ss_*
  title: 'Spread spectrum: DSSS and LoRa',
  short: 'Spread',
  lead: 'Spend more bandwidth than the data needs, on purpose. DSSS multiplies every bit by a fast code and shrugs off a jammer; LoRa sends each symbol as a chirp and finds it with an FFT, even below the noise.',
  cards: [
    { id: 'chips', title: 'DSSS: each bit (thick) is multiplied by the PN code’s chips (thin)', span: 2, aspect: 4.6 },
    { id: 'ant', title: 'At the antenna: spread signal, unspread for comparison, and the jammer' },
    { id: 'desp', title: 'After despreading (× the code again): the signal collapses, the jammer spreads' },
    { id: 'auto', title: 'The code’s autocorrelation: why only the right code, in step, despreads' },
    { id: 'corr', title: 'Correlator output for each bit: with and without spreading' },
    { id: 'dber', title: 'Bit error rate against jammer power (J/S)', span: 2, aspect: 3.6 },
    { id: 'lsg', title: 'LoRa: the received chirps, frequency against time (white dashes: where each chirp is; one symbol between the vertical lines)', span: 2, aspect: 4.2 },
    { id: 'ldc', title: 'Dechirp + FFT of one symbol: the peak bin is the symbol' },
    { id: 'lser', title: 'LoRa symbol error rate against SNR, SF 7 to 10 (simulated)' },
    { id: 'msg', title: 'Your message', kind: 'html', span: 2 },
  ],
  tryThis: [
    'DSSS: raise the jammer to J/S = 5 dB. Compare the received text with and without spreading. How many dB of processing gain does an 11-chip code give?',
    'DSSS: switch from 11 to 63 chips. What happens to the bandwidth at the antenna, and to how strong a jammer you can survive?',
    'DSSS: turn the jammer off and compare the two BER curves at the left edge. Why does spreading not help against white noise?',
    'LoRa: lower the SNR until the message breaks, at SF 7 and then at SF 10. How far below the noise can each go, and what does SF 10 cost?',
    'LoRa: look at the dechirped FFT at −15 dB. Can you see the symbol’s peak above the noise floor? Why does one bin gather the whole symbol’s energy?',
  ],

  init(shell, st) {
    this.shell = shell;
    this.mode = getStr(st, 'ss_mode', 'dsss', MODES.map((m) => m[0]));
    this.msg = sanitizeText(getStr(st, 'ss_msg', 'Hello GPS!'));
    this.code = getStr(st, 'ss_code', 'barker11', S.CODES.map((c) => c[0]));
    this.eb = getNum(st, 'ss_eb', 8, 0, 20);
    this.jam = getBool(st, 'ss_jam', true);
    this.js = getNum(st, 'ss_js', 3, -20, 20);
    this.jf = getNum(st, 'ss_jf', 0.3, 0, 2);
    this.sf = Math.round(getNum(st, 'ss_sf', 8, 7, 10));
    this.snr = getNum(st, 'ss_snr', -10, -25, 10);
    this.look = Math.round(getNum(st, 'ss_sym', 1, 1, 40));
    this.seed = Math.round(getNum(st, 'ss_seed', 1, 1, 1e6));
    const c = shell.controlsEl;
    c.append(segmented('Technique', MODES, this.mode, (v) => { this.mode = v; this.show(); shell.update(); }));
    const inp = textInput('Message (up to 12 characters, printable ASCII)', this.msg, { maxlength: 12, onInput: (v) => { this.msg = sanitizeText(v); shell.update(); } });
    inp.classList.add('msg-input');
    c.append(inp);
    this.ds = el('div', {},
      select('PN code', S.CODES, this.code, (v) => { this.code = v; shell.update(); }),
      slider('E_b/N₀', this.eb, { min: 0, max: 20, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.eb = v; shell.update(); } }),
      checkbox('Narrowband jammer on', this.jam, (v) => { this.jam = v; shell.update(); }),
      slider('Jammer power J/S', this.js, { min: -20, max: 20, step: 1, fmt: (v) => `${v} dB`, onInput: (v) => { this.js = v; shell.update(); }, hint: 'A single tone near the carrier, as from a microwave oven or another narrow transmitter.' }),
      slider('Jammer offset from the carrier', this.jf, { min: 0, max: 2, step: 0.05, fmt: (v) => `${(+v).toFixed(2)} × bit rate`, onInput: (v) => { this.jf = v; shell.update(); } }));
    this.lr = el('div', {},
      slider('Spreading factor SF (bits per chirp)', this.sf, { min: 7, max: 10, step: 1, fmt: (v) => `SF ${v} (${1 << v} chips)`, onInput: (v) => { this.sf = v; shell.update(); } }),
      slider('SNR (in the whole band)', this.snr, { min: -25, max: 10, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dB`, onInput: (v) => { this.snr = v; shell.update(); }, hint: 'Negative: the signal is weaker than the noise.' }),
      this.lookCtl = slider('Symbol to inspect', this.look, { min: 1, max: 40, step: 1, fmt: (v) => `#${v}`, onInput: (v) => { this.look = v; shell.update(); } }));
    c.append(this.ds, this.lr);
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; this.dberKey = null; shell.update(); }, 'btn btn-small btn-quiet')));
    this.show();
  },

  show() { this.ds.hidden = this.mode !== 'dsss'; this.lr.hidden = this.mode !== 'lora'; },

  cardVisible(id) {
    if (id === 'msg') return true;
    return this.mode === 'dsss' ? DS_CARDS.includes(id) : LR_CARDS.includes(id);
  },

  compute() {
    this.bits = textToBits(this.msg);
    if (this.mode === 'dsss') this.computeDsss(); else this.computeLora();
  },

  computeDsss() {
    const chips = S.code(this.code), Nc = chips.length, js = this.jam ? this.js : -200;
    const o = { spc: SPC, ebN0Db: this.eb, jsDb: js, jamFreq: this.jf, seed: this.seed };
    this.chips = chips;
    this.withS = S.dsssLink(this.bits || '0', { ...o, chips });
    this.without = S.dsssLink(this.bits || '0', { ...o, chips: null, Nc });
    // spectra from a longer random stream
    const rb = randomBits(64, 7);
    const sp = S.dsssLink(rb, { ...o, chips, ebN0Db: 200 }), un = S.dsssLink(rb, { ...o, chips: null, Nc, ebN0Db: 200 });
    const despSig = sp.tx.map((v, i) => v * chips[Math.floor((i % sp.spb) / SPC)]), despJam = sp.jam.map((v, i) => v * chips[Math.floor((i % sp.spb) / SPC)]);
    const seg = Math.min(1024, 1 << Math.floor(Math.log2(sp.tx.length / 4)));
    this.specAnt = S.psdDb(this.jam ? [sp.tx, un.tx, sp.jam] : [sp.tx, un.tx], { seg });
    this.specDesp = S.psdDb(this.jam ? [despSig, despJam] : [despSig], { seg });
    this.spb = sp.spb;
    // BER against J/S, simulated (cached) and approximate
    const key = `${this.code}|${this.eb}|${this.jf}|${this.seed}`;
    if (this.dberKey !== key) {
      const pts = [];
      for (let j = -15; j <= 20; j += 5) {
        const b = randomBits(1500, 11 + j), a = S.dsssLink(b, { ...o, jsDb: j, chips, seed: this.seed + j + 50 }), u = S.dsssLink(b, { ...o, jsDb: j, chips: null, Nc, seed: this.seed + j + 50 });
        pts.push({ js: j, s: a.errors / 1500, u: u.errors / 1500 });
      }
      this.dber = pts; this.dberKey = key;
    }
  },

  computeLora() {
    const SF = this.sf, M = 1 << SF;
    this.syms = S.bitsToChirps(this.bits || '0', SF);
    this.L = S.loraLink(this.syms, { SF, snrDb: this.snr, seed: this.seed });
    this.rxBits = S.chirpsToBits(this.L.dec, SF);
    this.look = Math.max(1, Math.min(this.look, this.syms.length));
    // the slider must not offer symbols that were never sent (it showed #31 while the plot showed #10)
    if (this.lookCtl && +this.lookCtl.input.max !== Math.max(1, this.syms.length)) { this.lookCtl.input.max = Math.max(1, this.syms.length); this.lookCtl.set(this.look); }
    else if (this.lookCtl && +this.lookCtl.input.value !== this.look) this.lookCtl.set(this.look);
    // spectrogram of the first symbols: complex short-time FFT
    const nShow = Math.min(5, this.syms.length), nfft = 32, hop = 8, frames = [];
    for (let s = 0; s < nShow; s++) {
      const { re, im } = this.L.rx[s];
      for (let st = 0; st + nfft <= M; st += hop * (M / 128)) {
        const r = new Float64Array(nfft), i = new Float64Array(nfft);
        for (let n = 0; n < nfft; n++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (nfft - 1)); r[n] = re[st + n] * w; i[n] = im[st + n] * w; }
        frames.push({ r, i });
      }
    }
    this.sg = frames.map(({ r, i }) => { const a = Float64Array.from(r), b = Float64Array.from(i); fftInPlace(a, b); const col = new Float64Array(nfft); for (let k = 0; k < nfft; k++) { const kk = (k + nfft / 2) % nfft; col[k] = 10 * Math.log10(a[kk] ** 2 + b[kk] ** 2 + 1e-9); } return col; });
    this.nShow = nShow;
    // symbol error rate curves (cached: they do not depend on the message)
    if (!this.serCache) {
      this.serCache = {};
      for (const [sf, pts] of Object.entries(S.LORA_SER_TABLE)) this.serCache[sf] = pts.map(([snr, ser]) => ({ snr, ser }));
    }
  },

  draw(id, P) {
    if (id === 'msg') return this.drawMsg(P);
    if (this.mode === 'dsss') this.drawDsss(id, P); else this.drawLora(id, P);
  },

  drawDsss(id, P) {
    const W = this.withS, spb = W.spb, Nc = this.chips.length;
    if (id === 'chips') {
      const nb = Math.min(3, this.bits.length || 1), n = nb * spb, t = Array.from({ length: n }, (_, i) => i / spb);
      const data = Array.from({ length: n }, (_, i) => (this.bits[Math.floor(i / spb)] === '1' ? 1 : -1));
      P.begin({ x: [0, nb], y: [-1.6, 1.6], xLabel: `time (bits): ${Nc} chips per bit`, yLabel: 'bit × chip (±1)', yTicks: [-1, 0, 1] });
      for (let b = 1; b < nb; b++) P.vline(b, { color: COLORS.ink2, dash: [4, 4] });
      P.line(t, Array.from(W.tx.slice(0, n)), { color: COLORS.red, width: 1.2 });
      P.line(t, data.map((v) => v * 1.25), { color: COLORS.blue, width: 3, alpha: 0.6 });
      for (let b = 0; b < nb; b++) P.text(b + 0.5, 1.45, `bit ${this.bits[b] ?? '0'}`, { align: 'center', color: COLORS.blue, font: '600 12px system-ui, sans-serif' });
      P.legend([{ label: 'data bit (±1)', color: COLORS.blue, width: 3 }, { label: 'transmitted chips = bit × code', color: COLORS.red }], { corner: 'br' });
    } else if (id === 'ant' || id === 'desp') {
      const S2 = id === 'ant' ? this.specAnt : this.specDesp, cpb = (f) => f * spb; // cycles per sample → cycles per bit
      const span = Math.min(spb / 2, 1.6 * Nc);
      P.begin({ x: [-span, span], y: [-60, 3], xLabel: 'frequency offset from the carrier (× bit rate)', yLabel: 'dB' });
      const cols = id === 'ant' ? [COLORS.red, COLORS.blue, COLORS.orange] : [COLORS.blue, COLORS.orange];
      const names = id === 'ant' ? ['spread signal', 'unspread signal', 'jammer'] : ['signal, despread', 'jammer, now spread'];
      S2.forEach((s, j) => P.line(s.f.map(cpb), s.db, { color: cols[j], width: j === 0 ? 2 : 1.5, alpha: 0.9 }));
      P.legend(S2.map((_, j) => ({ label: names[j], color: cols[j] })));
    } else if (id === 'auto') {
      const R = S.autocorrelation(this.chips), lag = R.map((_, i) => i);
      P.begin({ x: [-0.5, Nc - 0.5], y: [-Nc * 0.25, Nc * 1.15], xLabel: 'shift (chips)', yLabel: 'R[shift]' });
      P.hline(0, { dash: null, color: COLORS.axis });
      P.stems(lag, R, { color: COLORS.purple, width: 2, dot: 3 });
      P.text(0, Nc, `${Nc} in step`, { dx: 8, color: COLORS.purple });
      P.text(Nc / 2, -Nc * 0.15, 'out of step: −1', { align: 'center', color: COLORS.ink2 });
    } else if (id === 'corr') {
      const n = Math.min(this.bits.length, 48), k = Array.from({ length: n }, (_, i) => i);
      const a = Math.max(1.6, ...this.without.corr.slice(0, n).map(Math.abs), ...W.corr.slice(0, n).map(Math.abs)) * 1.1;
      P.begin({ x: [-0.5, n - 0.5], y: [-a, a], xLabel: 'bit', yLabel: 'correlator output' });
      P.hline(0, { color: COLORS.ink2 });
      P.points(k, this.without.corr.slice(0, n), { colors: k.map((i) => (this.without.rxBits[i] === this.bits[i] ? COLORS.faint : COLORS.red)), r: 3 });
      P.points(k, W.corr.slice(0, n), { colors: k.map((i) => (W.rxBits[i] === this.bits[i] ? COLORS.blue : COLORS.red)), r: 3.5 });
      P.legend([{ label: 'with spreading', color: COLORS.blue, dot: true }, { label: 'without', color: COLORS.faint, dot: true }, { label: 'wrong decision', color: COLORS.red, dot: true }], { corner: 'br' });
    } else if (id === 'dber') {
      P.begin({ x: [-20, 20], y: [1e-4, 1], ylog: true, xLabel: 'jammer-to-signal power J/S (dB)', yLabel: 'bit error rate' });
      const xs = Array.from({ length: 81 }, (_, i) => -20 + i * 0.5);
      P.line(xs, xs.map((j) => Math.max(1e-6, S.dsssBerApprox(this.eb, j, Nc))), { color: COLORS.blue, width: 2.2 });
      P.line(xs, xs.map((j) => Math.max(1e-6, S.dsssBerApprox(this.eb, j, 1))), { color: COLORS.faint, width: 2 });
      const sp = this.dber.filter((p) => p.s > 0), up = this.dber.filter((p) => p.u > 0);
      P.points(sp.map((p) => p.js), sp.map((p) => p.s), { stroke: COLORS.blue, r: 4 });
      P.points(up.map((p) => p.js), up.map((p) => p.u), { stroke: COLORS.faint, r: 4 });
      if (this.jam) P.vline(this.js, { color: COLORS.orange, label: `J/S = ${this.js} dB` });
      P.text(10 * Math.log10(Nc) - 18, 3e-4, `processing gain 10 log ${Nc} = ${(10 * Math.log10(Nc)).toFixed(1)} dB`, { color: COLORS.blue, bg: COLORS.labelBg });
      P.legend([{ label: `with spreading (${Nc} chips), ○ simulated`, color: COLORS.blue }, { label: 'without spreading', color: COLORS.faint }, { label: 'curves: jammer treated as noise after despreading', color: COLORS.ink2, width: 0 }], { corner: 'br' });
    }
  },

  drawLora(id, P) {
    const SF = this.sf, M = 1 << SF;
    if (id === 'lsg') {
      const n = this.nShow;
      P.begin({ x: [0, n], y: [-0.5, 0.5], xLabel: 'time (symbols)', yLabel: 'frequency (× bandwidth)' });
      let top = -Infinity; for (const col of this.sg) for (const v of col) top = Math.max(top, v);
      P.heatmap(this.sg, { x: [0, n], y: [-0.5, 0.5], vmin: top - 40, vmax: top });
      for (let s = 1; s < n; s++) P.vline(s, { color: 'rgba(255,255,255,0.7)', dash: [4, 4] });
      // where each chirp should be: frequency rises across the band and wraps round
      const xs = [], ys = [];
      for (let s = 0; s < n; s++) {
        let prev = null;
        for (let j = 0; j <= 64; j++) {
          const u = j / 64, f = ((u + this.syms[s] / M) % 1) - 0.5;
          if (prev !== null && f < prev) { xs.push(s + u); ys.push(NaN); }
          xs.push(s + u); ys.push(f); prev = f;
        }
      }
      P.line(xs, ys, { color: '#ffffff', width: 1.5, dash: [5, 4], alpha: 0.85 });
      for (let s = 0; s < n; s++) P.text(s + 0.5, 0.42, `symbol ${this.syms[s]}`, { align: 'center', color: '#ffffff', font: '600 11px system-ui, sans-serif' });
    } else if (id === 'ldc') {
      const p = this.L.spectra[this.look - 1], k = Array.from(p, (_, i) => i), sum = p.reduce((a, b) => a + b, 0) / M;
      const db = Array.from(p, (v) => 10 * Math.log10(v / sum + 1e-12));
      const sent = this.syms[this.look - 1], got = this.L.dec[this.look - 1];
      P.begin({ x: [0, M], y: [-15, Math.max(...db) + 4], xLabel: 'FFT bin', yLabel: 'dB above the average bin' });
      P.line(k, db, { color: COLORS.blue, width: 1 });
      P.vline(sent, { color: COLORS.green, label: `sent ${sent}`, labelY: 'top' });
      if (got !== sent) P.vline(got, { color: COLORS.red, label: `decided ${got}`, labelY: 'bottom' });
      P.text(M * 0.98, Math.max(...db) + 2, got === sent ? `symbol #${this.look}: right` : `symbol #${this.look}: wrong`, { align: 'right', color: got === sent ? COLORS.green : COLORS.red, font: '600 12px system-ui, sans-serif', bg: COLORS.labelBg });
    } else if (id === 'lser') {
      P.begin({ x: [-26, -2], y: [1e-3, 1], ylog: true, xLabel: 'SNR (dB, in the whole band)', yLabel: 'symbol error rate' });
      const cols = { 7: COLORS.blue, 8: COLORS.teal, 9: COLORS.purple, 10: COLORS.orange };
      for (let sf = 7; sf <= 10; sf++) {
        const pts = this.serCache[sf].filter((p) => p.ser > 0);
        P.line(pts.map((p) => p.snr), pts.map((p) => p.ser), { color: cols[sf], width: sf === SF ? 3 : 1.5, alpha: sf === SF ? 1 : 0.6 });
        if (pts.length) P.text(pts[pts.length - 1].snr, pts[pts.length - 1].ser, `SF ${sf}`, { dx: 4, color: cols[sf], font: '600 11px system-ui, sans-serif' });
      }
      P.vline(this.snr, { color: COLORS.ink2, label: `${this.snr} dB` });
    }
  },

  drawMsg(root) {
    const show = (c) => (c === 32 ? '␣' : c >= 33 && c <= 126 ? String.fromCharCode(c) : '·');
    const codes = Array.from(this.msg, (c) => c.charCodeAt(0));
    const row = (label, bits) => {
      const bytes = bitsToBytes(bits.slice(0, this.bits.length));
      let bad = 0;
      const chars = codes.map((c, i) => { const ok = bytes[i] === c; if (!ok) bad++; return el('span', { class: `rx-char${ok ? '' : ' bad'}`, text: show(bytes[i]) }); });
      return el('div', { class: 'msg-step' }, el('h3', { text: label }), el('div', { class: 'rx-text' }, ...chars, el('span', { class: 'rx-summary', text: codes.length ? (bad ? `${bad} of ${codes.length} characters corrupted` : 'all characters correct') : 'type a message' })));
    };
    if (this.mode === 'dsss') {
      root.replaceChildren(row(`With spreading (${this.chips.length}-chip code)`, this.withS.rxBits), row('Without spreading (same bit rate, same power, same jammer)', this.without.rxBits));
    } else {
      const chips = this.syms.map((s, i) => el('span', { class: `chip${this.L.dec[i] === s ? '' : ' bad'}`, text: String(s), title: this.L.dec[i] === s ? '' : `sent ${s}, decided ${this.L.dec[i]}` }));
      root.replaceChildren(el('div', { class: 'msg-step' }, el('h3', { text: `Bits → ${this.syms.length} chirps of SF ${this.sf} bits (symbol values 0 to ${(1 << this.sf) - 1})` }), el('div', { class: 'chips' }, ...chips)), row(`Received at ${this.snr} dB SNR`, this.rxBits));
    }
  },

  readouts() {
    if (this.mode === 'dsss') {
      const Nc = this.chips.length;
      const out = [
        { label: 'Chips per bit N_c', value: String(Nc) },
        { label: 'Processing gain 10 log N_c', value: `${(10 * Math.log10(Nc)).toFixed(1)} dB` },
        { label: 'Bandwidth, spread / unspread', value: `× ${Nc}` },
        { label: 'Bit errors, with spreading', value: `${this.withS.errors} of ${this.bits.length}` },
        { label: 'Bit errors, without', value: `${this.without.errors} of ${this.bits.length}` },
      ];
      if (this.code === 'barker11') out.push({ label: 'Used by', value: '802.11b at 1 and 2 Mbit/s' });
      if (!this.jam) out.push({ warn: 'No jammer: against white noise alone, spreading gives no gain, since the same energy per bit meets the same noise density.' });
      return out;
    }
    const SF = this.sf, errs = this.L.dec.filter((d, i) => d !== this.syms[i]).length;
    return [
      { label: 'Bits per chirp', value: String(SF) },
      { label: 'Chips (samples) per chirp', value: String(1 << SF) },
      { label: 'Symbol errors', value: `${errs} of ${this.syms.length}` },
      { label: 'Processing gain 10 log 2^SF', value: `${(10 * Math.log10(1 << SF)).toFixed(1)} dB` },
      { label: 'Bit rate at 125 kHz bandwidth', value: `${(SF * 125000 / (1 << SF) / 1000).toFixed(2)} kbit/s`, note: 'before forward error correction' },
      ...(this.snr < 0 ? [{ warn: `The signal is ${(-this.snr).toFixed(1)} dB below the noise, and the dechirp + FFT still ${errs ? 'mostly' : ''} finds it: all ${1 << SF} samples of a symbol pile into one FFT bin.` }] : []),
    ];
  },

  status() {
    return this.mode === 'dsss' ? `DSSS, ${this.code}, E_b/N₀ ${this.eb} dB, jammer ${this.jam ? `${this.js} dB` : 'off'}` : `LoRa SF ${this.sf}, SNR ${this.snr} dB`;
  },

  getState() {
    return { ss_mode: this.mode, ss_msg: this.msg, ss_code: this.code, ss_eb: this.eb, ss_jam: this.jam ? '1' : '0', ss_js: this.js, ss_jf: this.jf, ss_sf: this.sf, ss_snr: this.snr, ss_sym: this.look, ss_seed: this.seed };
  },

  csv() {
    if (this.mode === 'dsss') return toCsv({ bit: this.withS.corr.map((_, i) => i), correlator_spread: this.withS.corr, correlator_unspread: this.without.corr });
    return toCsv({ symbol: this.syms.map((_, i) => i), sent: this.syms, decided: this.L.dec });
  },
};

