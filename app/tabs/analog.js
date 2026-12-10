// Tab 1: analog modulation. AM, DSB-SC, SSB, FM and PM of a sine, two-tone or square message:
// the message, the modulated wave with its envelope, the line spectrum, and the instantaneous
// frequency, plus an audio version of the same modulation.

import * as M from '../../core/modulation.js';
import { MESSAGES, bandwidthW } from '../../core/signals.js';
import { analogClip, LISTEN } from '../../core/audio.js';
import { slider, select, segmented, checkbox, fmtKHz } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { sampleRate } from '../audio.js';

const kHz = 1000;

export default {
  id: 'analog',
  group: 'Analog',
  prefix: 'am', // URL keys: am_*
  title: 'Analog modulation',
  short: 'Analog',
  lead: 'Put a message on a carrier five ways. Compare what each does to the waveform, the envelope, the spectrum and the instantaneous frequency.',
  cards: [
    { id: 'msg', title: 'Message m(t)' },
    { id: 'mod', title: 'Modulated signal s(t)' },
    { id: 'spec', title: 'Spectrum |S(f)|: line amplitudes' },
    { id: 'fi', title: 'Instantaneous frequency f_i(t)' },
  ],
  tryThis: [
    'Push AM past μ = 1. What happens to the envelope, and why does that matter for a cheap envelope-detector radio?',
    'Switch to DSB-SC. Where did the carrier line go, and what fraction of the power now carries the message?',
    'Compare DSB-SC and SSB with the two-tone message: same information, how much bandwidth?',
    'In FM, raise β until the carrier line almost vanishes (β ≈ 2.4). Check the 98% bandwidth against Carson’s rule.',
    'Listen to AM, then FM. Which property of the sound does each change?',
  ],
  listenNote: `Moved into the audio band: carrier ${LISTEN.fc} Hz, message slowed to ${LISTEN.fm} Hz. AM is heard as a loudness wobble (tremolo), FM and PM as a pitch wobble (vibrato).`,

  /** Shown as a warning badge under the Listen buttons whenever the clip is not to scale. */
  get listenWarn() {
    return this.s === 'FM' || this.s === 'PM'
      ? `Exaggerated: the ${this.s} deviation is ×${LISTEN.exaggerate} what the slider says, so the vibrato is audible. The plots are not exaggerated.`
      : null;
  },

  init(shell, st) {
    this.shell = shell;
    this.s = getStr(st, 'am_s', 'AM', M.SCHEMES);
    this.kind = getStr(st, 'am_m', 'sine', MESSAGES.map((m) => m[0]));
    this.fm = getNum(st, 'am_fm', 1, 0.5, 5);
    this.fc = getNum(st, 'am_fc', 10, 4, 100);
    this.k = {};
    for (const [s, d] of Object.entries(M.INDEX)) this.k[s] = getNum(st, `am_k${s}`, d.def, d.min, d.max);
    this.env = getBool(st, 'am_env', true);

    const c = shell.controlsEl;
    c.append(segmented('Scheme', M.SCHEMES.map((s) => [s, s]), this.s, (v) => { this.s = v; this.syncIndex(); shell.update(); }, { cols: 3 }));
    c.append(select('Message', MESSAGES, this.kind, (v) => { this.kind = v; shell.update(); }));
    this.kCtl = slider('Index', 0, { min: 0, max: 1, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { if (M.INDEX[this.s]) this.k[this.s] = v; shell.update(); } });
    c.append(this.kCtl);
    c.append(slider('Message frequency f_m', this.fm, { min: 0.5, max: 5, step: 0.5, fmt: fmtKHz, onInput: (v) => { this.fm = v; shell.update(); } }));
    c.append(slider('Carrier frequency f_c', this.fc, { min: 4, max: 100, step: 1, fmt: fmtKHz, onInput: (v) => { this.fc = v; shell.update(); } }));
    c.append(checkbox('Overlay the envelope |g(t)|', this.env, (v) => { this.env = v; shell.update(); }));
    this.syncIndex();
  },

  syncIndex() {
    const d = M.INDEX[this.s];
    const label = this.kCtl.querySelector('label');
    if (d) {
      Object.assign(this.kCtl.input, { min: d.min, max: d.max, step: d.step });
      label.textContent = d.label;
      this.kCtl.set(this.k[this.s]);
      this.kCtl.setDisabled(false);
    } else {
      label.textContent = `Index (not used by ${this.s})`;
      this.kCtl.setDisabled(true);
    }
  },

  compute() {
    const fm = this.fm * kHz, fc = this.fc * kHz, k = this.k[this.s] ?? 1;
    this.p = M.params(this.s, k, this.kind, fm);
    const T = 2 / fm;
    const n = Math.round(Math.min(16000, Math.max(2000, 60 * fc * T)));
    this.tr = M.traces(this.p, fc, T, n);
    this.lines = M.spectrumLines(this.p, fc);
    this.rule = M.ruleBandwidth(this.s, k, this.kind, fm);
    this.obw = M.occupiedBandwidth(this.lines, fc);
    this.W = bandwidthW(this.kind, fm);
    this.over = M.overmodulated(this.p);
    this.fcHz = fc;
  },

  draw(id, P) {
    const t = this.tr.t, tms = Array.from(t, (v) => v * 1e3), T = t[t.length - 1] * 1e3;
    if (id === 'msg') {
      P.begin({ x: [0, T], y: [-1.3, 1.3], xLabel: 'time (ms)', yLabel: 'm(t)' });
      P.hline(0, { dash: null, color: COLORS.grid });
      P.line(tms, this.tr.m, { color: COLORS.orange, width: 2 });
    } else if (id === 'mod') {
      const a = this.s === 'AM' ? 1 + (this.k.AM ?? 0) * 1.05 : this.s === 'SSB' ? 1.1 : 1.15;
      P.begin({ x: [0, T], y: [-a * 1.08, a * 1.08], xLabel: 'time (ms)', yLabel: 's(t)' });
      P.line(tms, this.tr.s, { color: COLORS.blue, width: 1 });
      if (this.env) {
        P.line(tms, this.tr.env, { color: COLORS.orange, width: 2, dash: [6, 4] });
        P.line(tms, Array.from(this.tr.env, (v) => -v), { color: COLORS.orange, width: 2, dash: [6, 4] });
        if (this.s === 'AM') P.line(tms, Array.from(this.tr.m, (v) => 1 + this.k.AM * v), { color: COLORS.red, width: 1.5, alpha: this.over ? 1 : 0 });
        P.legend([{ label: 's(t)', color: COLORS.blue }, { label: '±|g(t)| envelope', color: COLORS.orange, dash: [6, 4] }, ...(this.over ? [{ label: '1 + μm(t) < 0 here', color: COLORS.red }] : [])]);
      }
    } else if (id === 'spec') {
      const fc = this.fcHz;
      let span = Math.max(3 * this.W, ...this.lines.map((l) => Math.abs(l.f - fc))) * 1.15;
      span = Math.max(span, this.rule.value * 0.6);
      const x0 = Math.max(0, (fc - span) / kHz), x1 = (fc + span) / kHz;
      const top = Math.max(...this.lines.map((l) => l.amp), 0.1) * 1.18;
      P.begin({ x: [x0, x1], y: [0, top], xLabel: 'frequency (kHz)', yLabel: 'amplitude' });
      const bw = this.rule.value / kHz;
      if (this.s === 'SSB') P.band(fc / kHz, fc / kHz + bw);
      else P.band(fc / kHz - bw / 2, fc / kHz + bw / 2);
      P.vline(fc / kHz, { color: COLORS.ink2, label: 'f_c' });
      P.stems(this.lines.map((l) => l.f / kHz), this.lines.map((l) => l.amp), { color: COLORS.blue });
      const carrier = this.lines.find((l) => Math.abs(l.f - fc) < 1e-6);
      if (carrier && carrier.amp > 0.02) P.text(fc / kHz, carrier.amp, carrier.amp.toFixed(2), { align: 'left', dx: 6, dy: 10, color: COLORS.ink2 });
      P.legend([{ label: `${this.rule.rule}: ${(this.rule.value / kHz).toFixed(1)} kHz`, color: COLORS.bandBlueStrong, width: 8 }]);
    } else if (id === 'fi') {
      const fc = this.fcHz / kHz;
      const fi = Array.from(this.tr.fi, (v) => v / kHz);
      let lo = fc, hi = fc;
      for (const v of fi) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const pad = Math.max((hi - lo) * 0.15, this.fm * 0.5);
      P.begin({ x: [0, T], y: [lo - pad, hi + pad], xLabel: 'time (ms)', yLabel: 'f_i (kHz)' });
      P.hline(fc, { color: COLORS.ink2 });
      P.line(tms, fi, { color: COLORS.blue, width: 2 });
      if (this.s === 'DSB-SC') P.text(T / 2, hi + pad * 0.5, 'phase jumps 180° where m(t) crosses zero (gaps)', { align: 'center', color: COLORS.ink2 });
      if (this.s === 'AM') P.text(T / 2, hi + pad * 0.5, 'AM leaves the frequency alone: f_i = f_c', { align: 'center', color: COLORS.ink2 });
    }
  },

  readouts() {
    const fm = this.fm * kHz, k = this.k[this.s];
    const out = [
      { label: `Bandwidth, ${this.rule.rule}`, value: `${(this.rule.value / kHz).toFixed(2)} kHz` },
      { label: 'Bandwidth holding 98% of power', value: `${(this.obw / kHz).toFixed(2)} kHz`, note: 'measured from the line spectrum' },
      { label: 'Message bandwidth W', value: `${(this.W / kHz).toFixed(2)} kHz` },
    ];
    const frac = M.sidebandFraction(this.s, k, this.kind, fm);
    if (frac !== null) out.push({ label: 'Power in the sidebands', value: `${(100 * frac).toFixed(1)} %` });
    if (this.s === 'FM') out.push({ label: 'Peak deviation Δf = β f_m', value: `${(k * this.fm).toFixed(2)} kHz` });
    if (this.s === 'FM' || this.s === 'PM') {
      const c = this.lines.find((l) => Math.abs(l.f - this.fcHz) < 1e-6);
      out.push({ label: 'Carrier line amplitude', value: (c?.amp ?? 0).toFixed(3), note: 'J₀(β) for a sine message' });
    }
    out.push({ label: 'Lines above 0.001', value: String(this.lines.length) });
    if (this.over) out.push({ warn: 'Overmodulated: 1 + μm(t) goes negative, so the envelope no longer follows the message.' });
    if (this.lines.folded) out.push({ warn: 'The spectrum reaches 0 Hz: this signal is wider than 2f_c, so the part of the lower sideband below 0 Hz folds back onto positive frequencies and mixes with the rest (a real signal has no separate negative frequencies). The lines shown include the fold; raise f_c to pull them apart.' });
    if (this.fcHz < 2 * this.W && this.s !== 'FM' && this.s !== 'PM') out.push({ warn: 'f_c is below 2W: the envelope can no longer be read off the waveform cleanly.' });
    return out;
  },

  get listen() {
    return [
      { label: this.s === 'FM' || this.s === 'PM' ? `Listen to ${this.s} (deviation ×${LISTEN.exaggerate})` : `Listen to ${this.s}`, make: () => analogClip(this.s, this.k[this.s] ?? 1, this.kind, sampleRate()) },
      { label: 'Unmodulated carrier', make: () => analogClip('AM', 0, 'sine', sampleRate()) },
    ];
  },

  status() {
    return `${this.s}, ${MESSAGES.find((m) => m[0] === this.kind)[1].toLowerCase()}, f_m = ${this.fm} kHz, f_c = ${this.fc} kHz`;
  },

  getState() {
    const st = { am_s: this.s, am_m: this.kind, am_fm: this.fm, am_fc: this.fc, am_env: this.env ? '1' : '0' };
    for (const s of Object.keys(M.INDEX)) st[`am_k${s}`] = this.k[s];
    return st;
  },

  csv() {
    return toCsv({ t_s: this.tr.t, m: this.tr.m, s: this.tr.s, envelope: this.tr.env, f_inst_Hz: this.tr.fi });
  },
};
