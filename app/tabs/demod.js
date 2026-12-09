// Tab 2: demodulation. An AM signal goes through a noisy channel into an envelope detector or a
// coherent (product) detector; the recovered message is compared with what was sent, and the
// whole receiver also runs at audio rate so students can hear the result.

import { simulateLink, RECEIVERS, coherentOutputSnrDb, convertSnrDb } from '../../core/demod.js';
import { demodClips } from '../../core/audio.js';
import { MESSAGES, bandwidthW } from '../../core/signals.js';
import { slider, select, segmented, button, el } from '../ui.js';
import { getNum, getStr, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { sampleRate } from '../audio.js';

// The plotted link: f_m = 1 kHz, f_c = 10 kHz, two message periods in 2048 samples (f_s = 1.024 MHz).
const FM = 1000, FC = 10000, N = 2048, FS = N * FM / 2;
// The readout link: 128 message periods, so the output SNR estimate is steady.
const NL = 65536, FSL = NL * FM / 128;

export default {
  id: 'demod',
  prefix: 'dm', // URL keys: dm_*
  title: 'Demodulation',
  lead: 'Send an AM signal through a noisy channel, pick a receiver, and compare what comes out with what went in.',
  cards: [
    { id: 'chain', title: 'Inside the receiver', kind: 'html', span: 2 },
    { id: 'rx', title: 'Received signal, before and after the front-end filter' },
    { id: 'det', title: 'Detector output, before the filter' },
    { id: 'out', title: 'Recovered m̂(t) against the original m(t)', span: 2, aspect: 4.2 },
  ],
  tryThis: [
    'Lower the SNR to −8 dB with the envelope detector, then switch to the coherent detector. Which copes better? Compare the output SNR with the theory line.',
    'Set the phase error φ to 90°. Why does the coherent output vanish even with no noise? Listen while you sweep φ.',
    'Push μ above 1 and compare the two receivers. Which one distorts, and why?',
    'At 10 dB the signal at the antenna (grey) looks hopeless. Compare it with the trace after the front-end filter: what did the filter throw away?',
  ],
  listenNote: 'The same receiver runs at the audio sample rate on a carrier of f_s/8 (6 kHz at 48 kHz), with the message moved to about 330 Hz.',

  init(shell, st) {
    this.rxType = getStr(st, 'dm_rx', 'envelope', RECEIVERS.map((r) => r[0]));
    this.kind = getStr(st, 'dm_m', 'sine', MESSAGES.map((m) => m[0]));
    this.mu = getNum(st, 'dm_mu', 0.7, 0, 1.5);
    this.snr = getNum(st, 'dm_snr', 20, -10, 40);
    this.phi = getNum(st, 'dm_phi', 0, 0, 180);
    this.seed = Math.round(getNum(st, 'dm_seed', 1, 1, 1e6));
    this.bw = getNum(st, 'dm_bw', 8, 1, 9.5);           // receiver bandwidth B, kHz
    this.ref = getStr(st, 'dm_ref', 'B', ['B', 'W']);   // which band the SNR is quoted in
    const c = shell.controlsEl;
    c.append(segmented('Receiver', RECEIVERS.map(([v]) => [v, v === 'envelope' ? 'Envelope' : 'Coherent']), this.rxType, (v) => { this.rxType = v; this.phiCtl.setDisabled(v !== 'coherent'); shell.update(); }));
    c.append(select('Message', MESSAGES, this.kind, (v) => { this.kind = v; shell.update(); }));
    c.append(slider('AM modulation index μ', this.mu, { min: 0, max: 1.5, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { this.mu = v; shell.update(); } }));
    c.append(slider('Channel SNR', this.snr, { min: -10, max: 40, step: 1, fmt: (v) => `${v} dB`, onInput: (v) => { this.snr = v; shell.update(); } }));
    c.append(select('SNR is measured in', [['B', 'the receiver band 2B (pre-detection)'], ['W', 'the message band 2W (textbook baseband)']], this.ref, (v) => { this.ref = v; shell.update(); }));
    c.append(slider('Receiver bandwidth B', this.bw, { min: 1, max: 9.5, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} kHz`, onInput: (v) => { this.bw = v; shell.update(); }, hint: 'Front-end band-pass f_c ± B and audio low-pass B. Wider lets in more noise; narrower than the message cuts the message.' }));
    this.phiCtl = slider('Local oscillator phase error φ', this.phi, { min: 0, max: 180, step: 5, fmt: (v) => `${v}°`, onInput: (v) => { this.phi = v; shell.update(); }, hint: 'Coherent detector only: its local oscillator is cos(2π f_c t + φ).' });
    this.phiCtl.setDisabled(this.rxType !== 'coherent');
    c.append(this.phiCtl);
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet')));
    c.append(el('p', { class: 'hint', text: 'Fixed here: f_m = 1 kHz, f_c = 10 kHz.' }));
  },

  opts(extra) {
    return { kind: this.kind, fm: FM, fc: FC, mu: this.mu, snrDb: this.snr, receiver: this.rxType, phiDeg: this.phi, seed: this.seed, B: this.bw * 1000, snrRef: this.ref, ...extra };
  },

  compute() {
    this.L = simulateLink(this.opts({ fs: FS, N }));
    this.Llong = simulateLink(this.opts({ fs: FSL, N: NL }));
    this.W = bandwidthW(this.kind, FM);
    const B = this.bw * 1000, ref = this.ref === 'W' ? this.W : B;
    this.theory = coherentOutputSnrDb(this.kind, FM, this.mu, this.snr, { B, ref });
    this.snrB = convertSnrDb(this.snr, ref, B);
    this.snrW = convertSnrDb(this.snr, ref, this.W);
    this.theoryPhi = this.theory + 20 * Math.log10(Math.abs(Math.cos(this.phi * Math.PI / 180)));
  },

  draw(id, P) {
    const L = this.L, tms = Array.from(L.t, (v) => v * 1e3), T = tms[tms.length - 1];
    if (id === 'chain') {
      const coh = this.rxType === 'coherent';
      const blk = (t, on = true) => el('span', { class: `blk${on ? ' on' : ''}`, text: t });
      const arr = () => el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' });
      P.replaceChildren(el('div', { class: 'chain' },
        blk('r(t)', false), arr(),
        blk(`Band-pass f_c ± ${this.bw} kHz`), arr(),
        blk(coh ? `Mixer × 2cos(2π f_c t + ${this.phi}°)` : 'Rectifier |r|·π/2'), arr(),
        blk(`Low-pass filter, B = ${this.bw} kHz`), arr(),
        blk('Remove DC, ÷ μ'), arr(),
        blk('m̂(t)', false),
        el('div', { class: 'chain-note', text: coh
          ? 'The product detector needs a local oscillator locked to the carrier. Any phase error scales the output by cos φ.'
          : 'The envelope detector needs no oscillator, but only works while 1 + μm(t) stays positive and the noise is small next to the carrier.' })));
      return;
    }
    if (id === 'rx') {
      let a = 1 + this.mu; for (const v of L.rf) a = Math.max(a, Math.abs(v));
      a = Math.min(a * 1.15, (1 + this.mu) * 3);
      P.begin({ x: [0, T], y: [-a, a], xLabel: 'time (ms)', yLabel: 'r(t)' });
      P.line(tms, L.r, { color: COLORS.faint2, width: 1 });
      P.line(tms, L.rf, { color: COLORS.blue, width: 1 });
      P.line(tms, Array.from(L.m, (v) => 1 + this.mu * v), { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.legend([{ label: 'at the antenna (all noise)', color: COLORS.faint2 }, { label: 'after band-pass f_c ± B', color: COLORS.blue }, { label: '1 + μm(t)', color: COLORS.orange, dash: [6, 4] }]);
    } else if (id === 'det') {
      let lo = 0, hi = 0; for (const v of L.detected) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const cap = 4 * (1 + this.mu) * 1.6; lo = Math.max(lo, -cap); hi = Math.min(hi, cap);
      P.begin({ x: [0, T], y: [lo - 0.1, hi + 0.1], xLabel: 'time (ms)', yLabel: this.rxType === 'coherent' ? '2 r cos(…)' : '|r|·π/2' });
      P.line(tms, L.detected, { color: COLORS.gray, width: 1 });
      P.line(tms, L.filtered, { color: COLORS.blue, width: 2 });
      P.legend([{ label: 'before filter', color: COLORS.gray }, { label: 'after low-pass', color: COLORS.blue }]);
    } else if (id === 'out') {
      let a = 1.3; for (const v of L.mhat) a = Math.max(a, Math.abs(v));
      a = Math.min(a, 4);
      P.begin({ x: [0, T], y: [-a, a], xLabel: 'time (ms)', yLabel: 'message' });
      P.hline(0, { dash: null, color: COLORS.grid });
      P.line(tms, L.m, { color: COLORS.orange, width: 2, dash: [7, 5] });
      P.line(tms, L.mhat, { color: COLORS.blue, width: 2 });
      P.legend([{ label: 'original m(t)', color: COLORS.orange, dash: [7, 5] }, { label: 'recovered m̂(t)', color: COLORS.blue }]);
    }
  },

  readouts() {
    const L = this.Llong, coh = this.rxType === 'coherent';
    const out = [
      { label: 'Output SNR (measured)', value: `${L.outSnrDb.toFixed(1)} dB`, note: 'noise + distortion after the gain is taken out, over 128 message periods' },
      coh
        ? { label: 'Theory 2μ²P_m/(1+μ²P_m)·SNR_2B·cos²φ', value: Number.isFinite(this.theoryPhi) ? `${this.theoryPhi.toFixed(1)} dB` : '−∞ dB' }
        : { label: 'Coherent receiver would get', value: `${this.theory.toFixed(1)} dB`, note: '2μ²P_m/(1+μ²P_m)·SNR_2B' },
      { label: 'Output gain', value: L.gain.toFixed(3), note: coh ? 'cos φ, slightly less from the filter edge' : '' },
    ];
    if (coh) out.push({ label: 'cos φ', value: Math.cos(this.phi * Math.PI / 180).toFixed(3) });
    out.push({ label: 'Channel SNR in 2B (receiver band)', value: `${this.snrB.toFixed(1)} dB` });
    out.push({ label: 'Same noise quoted in 2W (message band)', value: `${this.snrW.toFixed(1)} dB`, note: `differs by 10 log(B/W) = ${(10 * Math.log10(this.bw * 1000 / this.W)).toFixed(1)} dB` });
    out.push({ label: 'Receiver bandwidth B / message W', value: `${this.bw.toFixed(1)} / ${(this.W / 1000).toFixed(1)} kHz` });
    out.push({ label: 'Noise σ per sample (plot)', value: this.L.sigma.toFixed(2) });
    if (this.mu > 1 && !coh) out.push({ warn: 'μ > 1: the envelope folds over at zero, so the envelope detector distorts the message.' });
    if (!coh && this.mu > 0 && L.outSnrDb < this.theory - 3) out.push({ warn: 'Below the envelope detector’s threshold: noise now dominates the carrier and the output collapses faster than the coherent receiver’s.' });
    if (coh && this.phi >= 80 && this.phi <= 100) out.push({ warn: 'φ near 90°: the local oscillator is in quadrature with the carrier, so almost nothing comes out.' });
    if (this.mu === 0) out.push({ warn: 'μ = 0: there is no message on the carrier.' });
    if (this.bw * 1000 < this.W) out.push({ warn: `B is narrower than the message (W = ${(this.W / 1000).toFixed(1)} kHz): the filter cuts part of the message off.` });
    return out;
  },

  get listen() {
    return [
      { label: 'Received signal (6 kHz carrier)', make: () => demodClips(this.clipOpts(), sampleRate()).received },
      { label: 'Recovered message', make: () => demodClips(this.clipOpts(), sampleRate()).recovered },
      { label: 'Original message', make: () => demodClips({ ...this.clipOpts(), snrDb: 200, receiver: 'coherent', phiDeg: 0, mu: Math.max(this.mu, 0.5) }, sampleRate()).recovered },
    ];
  },

  clipOpts() {
    return { kind: this.kind, mu: this.mu, snrDb: this.snr, receiver: this.rxType, phiDeg: this.phi, bOverFm: this.bw * 1000 / FM, snrRef: this.ref };
  },

  status() {
    return `${this.rxType === 'coherent' ? 'Coherent' : 'Envelope'} detector, μ = ${this.mu.toFixed(2)}, SNR ${this.snr} dB in 2${this.ref}, B = ${this.bw} kHz`;
  },

  getState() {
    return { dm_rx: this.rxType, dm_m: this.kind, dm_mu: this.mu, dm_snr: this.snr, dm_ref: this.ref, dm_bw: this.bw, dm_phi: this.phi, dm_seed: this.seed };
  },

  csv() {
    const L = this.L;
    return toCsv({ t_s: L.t, m: L.m, r_antenna: L.r, r_bandpass: L.rf, detected: L.detected, filtered: L.filtered, m_hat: L.mhat });
  },
};
