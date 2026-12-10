// Tab 4: sampling and aliasing. A tone (or two) sampled at f_s: the samples and what they
// reconstruct to, the spectrum the ADC reports, the folding diagram, and a chirp's spectrogram
// bouncing off f_s/2.

import * as S from '../../core/sampling.js';
import { slider, select, checkbox } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

const SOURCES = [['tone', 'Single tone f₀'], ['two', 'Two tones: f₀ and 1.6 f₀']];
export const NFFT = 1024, FMAX = 20; // kHz: the folding diagram and the chirp go to 20 kHz (the About page quotes these)

export default {
  id: 'sampling',
  group: 'Tools',
  prefix: 'sp', // URL keys: sp_*
  title: 'Sampling and aliasing',
  short: 'Sampling',
  lead: 'Before a receiver can demodulate in software it has to sample. Sample too slowly and a fast signal turns up as a slow one.',
  cards: [
    { id: 'time', title: 'Time domain: the signal, its samples, and what the samples describe', span: 2, aspect: 4.2 },
    { id: 'spec', title: 'Spectrum the ADC reports, 0 to f_s/2' },
    { id: 'fold', title: 'Where an input frequency lands after sampling' },
    { id: 'sgram', title: 'Spectrogram of a 0 → 20 kHz chirp sampled at f_s', span: 2, aspect: 4.2 },
  ],
  tryThis: [
    'Set f_s = 8 kHz and sweep f₀ from 1 to 12 kHz. Sketch the measured frequency against f₀, then compare with the folding diagram.',
    'Find an f₀ that looks like a constant (DC) after sampling. Why does it?',
    'Switch the window from Hann to Rectangular with f₀ between two FFT bins. Where does the energy go?',
    'An ESP32 ADC samples at a few kHz. Could it see a 20 kHz carrier directly? What would it see instead?',
  ],

  init(shell, st) {
    this.src = getStr(st, 'sp_src', 'tone', SOURCES.map((s) => s[0]));
    this.f0 = getNum(st, 'sp_f0', 7, 0.1, 20);
    this.fs = getNum(st, 'sp_fs', 8, 1, 20);
    this.win = getStr(st, 'sp_win', 'hann', S.WINDOWS.map((w) => w[0]));
    this.recon = getBool(st, 'sp_rec', true);
    const c = shell.controlsEl;
    c.append(select('Source', SOURCES, this.src, (v) => { this.src = v; shell.update(); }));
    c.append(slider('Input frequency f₀', this.f0, { min: 0.1, max: 20, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} kHz`, onInput: (v) => { this.f0 = v; shell.update(); } }));
    c.append(slider('Sample rate f_s', this.fs, { min: 1, max: 20, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} kHz`, onInput: (v) => { this.fs = v; shell.update(); } }));
    c.append(select('FFT window', S.WINDOWS, this.win, (v) => { this.win = v; shell.update(); }));
    c.append(checkbox('Show the band-limited reconstruction', this.recon, (v) => { this.recon = v; shell.update(); }));
  },

  tones() {
    return this.src === 'two' ? [[this.f0, 0.6], [1.6 * this.f0, 0.4]] : [[this.f0, 1]];
  },

  compute() {
    const fs = this.fs * 1000, tn = this.tones().map(([f, a]) => [f * 1000, a]);
    const x = (t) => tn.reduce((s, [f, a]) => s + a * Math.cos(2 * Math.PI * f * t), 0);
    const T = Math.max(0.002, 14 / fs);
    this.T = T;
    const nDense = Math.round(Math.min(24000, Math.max(1500, T * Math.max(...tn.map((t) => t[0])) * 24)));
    this.td = Float64Array.from({ length: nDense }, (_, i) => i * T / (nDense - 1));
    this.xd = Float64Array.from(this.td, x);
    // samples, with 60 extra on each side so the reconstruction has no edge effects
    const pad = 60, n0 = -pad, ns = Math.floor(T * fs) + 1 + 2 * pad;
    const samp = Array.from({ length: ns }, (_, i) => x((i + n0) / fs));
    this.sT = []; this.sX = [];
    for (let i = 0; i < ns; i++) { const t = (i + n0) / fs; if (t >= 0 && t <= T + 1e-12) { this.sT.push(t); this.sX.push(samp[i]); } }
    const tr = Float64Array.from({ length: 1200 }, (_, i) => i * T / 1199);
    this.tr = tr;
    this.xr = this.recon ? S.sincInterpolate(samp, fs, n0, tr) : null;
    // the spectrum the ADC reports
    const xs = Float64Array.from({ length: NFFT }, (_, i) => x(i / fs));
    this.spec = S.spectrumDb(xs, fs, this.win);
    // aliases
    this.aliases = this.tones().map(([f]) => ({ f, fa: S.aliasFrequency(f, this.fs), zone: S.nyquistZone(f, this.fs) }));
    // chirp spectrogram: 0 -> 20 kHz over 1 s, sampled at fs
    if (this.sgFs !== this.fs) {
      const ch = S.chirp(0, FMAX * 1000, 1, fs);
      const nfft = 128, hop = Math.max(1, Math.floor((ch.length - nfft) / 240));
      this.sg = S.spectrogram(ch, fs, { nfft, hop, window: 'hann' });
      this.sgFs = this.fs;
    }
  },

  draw(id, P) {
    const fsk = this.fs, ny = fsk / 2;
    if (id === 'time') {
      const ms = (a) => Array.from(a, (v) => v * 1e3), A = this.src === 'two' ? 1.15 : 1.25;
      P.begin({ x: [0, this.T * 1e3], y: [-A, A], xLabel: 'time (ms)', yLabel: 'x(t)' });
      P.line(ms(this.td), this.xd, { color: COLORS.faint, width: 1.2 });
      if (this.xr) P.line(ms(this.tr), this.xr, { color: COLORS.orange, width: 2.5 });
      P.stems(this.sT.map((t) => t * 1e3), this.sX, { color: COLORS.ink, width: 1, dot: 4 });
      P.legend([{ label: 'input signal', color: COLORS.faint }, { label: 'samples', color: COLORS.ink, dot: true }, ...(this.xr ? [{ label: 'what the samples describe (sinc reconstruction)', color: COLORS.orange }] : [])]);
    } else if (id === 'spec') {
      P.begin({ x: [0, ny], y: [-100, 5], xLabel: 'frequency (kHz)', yLabel: 'dB (0 = full-scale sine)' });
      P.line(Array.from(this.spec.f, (v) => v / 1000), this.spec.db, { color: COLORS.blue, width: 1.5 });
      for (const a of this.aliases) P.vline(a.fa, { color: a.zone > 1 ? COLORS.orange : COLORS.green, label: a.zone > 1 ? `${a.f.toFixed(1)} kHz shows up at ${a.fa.toFixed(2)}` : `${a.f.toFixed(1)} kHz`, labelY: 'top' });
    } else if (id === 'fold') {
      P.begin({ x: [0, FMAX], y: [0, Math.max(ny, 1) * 1.15], xLabel: 'input frequency (kHz)', yLabel: 'measured frequency (kHz)' });
      for (let z = 0; z * ny < FMAX; z++) if (z % 2 === 1) P.band(z * ny, Math.min((z + 1) * ny, FMAX), { fill: COLORS.bandWarn });
      const xs = [], ys = [];
      for (let f = 0; f <= FMAX + 1e-9; f += Math.min(ny / 40, 0.05)) { xs.push(f); ys.push(S.aliasFrequency(f, fsk)); }
      P.line(xs, ys, { color: COLORS.blue, width: 2 });
      P.hline(ny, { color: COLORS.ink2 });
      P.text(FMAX, ny, 'f_s/2', { align: 'right', dy: -8, color: COLORS.ink2 });
      for (let z = 1; z * ny < FMAX; z++) P.vline(z * ny, { color: COLORS.faint3, dash: [2, 4] });
      for (const a of this.aliases) {
        P.segment(a.f, 0, a.f, a.fa, { color: COLORS.orange, dash: [3, 3] });
        P.segment(0, a.fa, a.f, a.fa, { color: COLORS.orange, dash: [3, 3] });
        P.points([a.f], [a.fa], { color: COLORS.orange, r: 5 });
      }
      P.text(0.3, Math.max(ny, 1) * 1.08, 'shaded: odd zones, the spectrum is mirrored', { color: COLORS.ink2 });
    } else if (id === 'sgram') {
      const { frames, times } = this.sg;
      P.begin({ x: [0, 1], y: [0, ny], xLabel: 'time (s): the chirp sweeps 0 → 20 kHz', yLabel: 'kHz' });
      P.heatmap(frames, { x: [0, 1], y: [0, ny], vmin: -60, vmax: 0 });
      // where the chirp's true frequency crosses each multiple of f_s/2
      for (let z = 1; z * ny < FMAX; z++) P.vline(z * ny / FMAX, { color: 'rgba(255,255,255,0.55)', dash: [3, 5], label: z === 1 ? 'true f = f_s/2' : '' });
    }
  },

  readouts() {
    const out = [
      { label: 'Nyquist frequency f_s/2', value: `${(this.fs / 2).toFixed(2)} kHz` },
      { label: 'FFT bin spacing f_s/N', value: `${(this.fs * 1000 / NFFT).toFixed(2)} Hz` },
    ];
    for (const a of this.aliases) {
      out.push({ label: `${a.f.toFixed(2)} kHz is measured at`, value: `${a.fa.toFixed(2)} kHz` });
      out.push({ label: `  Nyquist zone`, value: String(a.zone) });
    }
    if (this.aliases.some((a) => a.zone > 1)) out.push({ warn: 'Aliased: an input above f_s/2 folds back below it, and the samples cannot tell the difference.' });
    if (this.aliases.some((a) => Math.abs(a.fa) < 1e-9)) out.push({ warn: 'f₀ is a multiple of f_s: every sample lands at the same point of the cycle, so the samples look like DC.' });
    return out;
  },

  status() {
    return `f₀ = ${this.f0.toFixed(1)} kHz, f_s = ${this.fs.toFixed(1)} kHz, ${this.win} window`;
  },

  getState() {
    return { sp_src: this.src, sp_f0: this.f0, sp_fs: this.fs, sp_win: this.win, sp_rec: this.recon ? '1' : '0' };
  },

  csv() {
    return toCsv({ sample_t_s: this.sT, sample_x: this.sX, fft_f_Hz: this.spec.f, fft_dB: this.spec.db });
  },
};
