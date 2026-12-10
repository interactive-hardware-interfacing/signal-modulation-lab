// Tab 2: demodulation. An AM signal goes through a noisy channel into an envelope detector or a
// coherent (product) detector; the recovered message is compared with what was sent, and the
// whole receiver also runs at audio rate so students can hear the result.

import { interpPeriodic } from '../../core/special.js';
import { simulateLink, RECEIVERS, TX_SCHEMES, coherentOutputSnrDb, convertSnrDb } from '../../core/demod.js';
import { fft } from '../../core/special.js';
import { demodClips } from '../../core/audio.js';
import { MESSAGES, bandwidthW } from '../../core/signals.js';
import { slider, select, segmented, button, el } from '../ui.js';
import { getNum, getStr, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { sampleRate } from '../audio.js';

// The plotted link: f_m = 1 kHz, f_c = 10 kHz, two message periods in 2048 samples (f_s = 1.024 MHz).
export const FM = 1000, FC = 10000;
const N = 2048, FS = N * FM / 2;
// The readout link: 128 message periods, so the output SNR estimate is steady.
export const LONG_PERIODS = 128;
const NL = 65536, FSL = NL * FM / LONG_PERIODS;

export default {
  id: 'demod',
  group: 'Analog',
  prefix: 'dm', // URL keys: dm_*
  title: 'Demodulation',
  short: 'Demod',
  lead: 'Send AM, DSB-SC or SSB through a noisy channel, pick a receiver, and compare what comes out with what went in. The spectrum shows where the three really differ.',
  cards: [
    { id: 'chain', title: 'Inside the receiver', kind: 'html', span: 2 },
    { id: 'rx', title: 'Received signal, before and after the front-end filter' },
    { id: 'det', title: 'Detector output, before the filter' },
    { id: 'out', title: 'Recovered m̂(t) against the original m(t)', span: 2, aspect: 4.2 },
    { id: 'spec', title: 'Spectrum (dB): transmitted, and received with noise', span: 2, aspect: 4.2 },
  ],
  tryThis: [
    'Lower the SNR to −8 dB with the envelope detector, then switch to the coherent detector. Which copes better? Compare the output SNR with the theory line.',
    'Set the phase error φ to 90°. Why does the coherent output vanish even with no noise? Listen while you sweep φ.',
    'Push μ above 1 and compare the two receivers. Which one distorts, and why?',
    'Switch the transmitter to DSB-SC at the same SNR. Compare the output SNR with AM: where did the extra ≈ 6 dB come from? Look at the spectrum.',
    'Send DSB-SC into the envelope detector. What comes out, and why does it need a carrier to work?',
    'Send SSB and compare its spectrum with DSB-SC. Same information: how much bandwidth, and how much noise does the receiver let in?',
    'At 10 dB the signal at the antenna (grey) looks hopeless. Compare it with the trace after the front-end filter: what did the filter throw away?',
  ],
  listenNote: 'The same receiver runs at the audio sample rate on a carrier of f_s/8 (6 kHz at 48 kHz), with the message moved to about 330 Hz.',

  init(shell, st) {
    this.tx = getStr(st, 'dm_tx', 'AM', TX_SCHEMES);
    this.rxType = getStr(st, 'dm_rx', 'envelope', RECEIVERS.map((r) => r[0]));
    this.kind = getStr(st, 'dm_m', 'sine', MESSAGES.map((m) => m[0]));
    this.mu = getNum(st, 'dm_mu', 0.7, 0, 1.5);
    this.snr = getNum(st, 'dm_snr', 20, -10, 40);
    this.phi = getNum(st, 'dm_phi', 0, 0, 180);
    this.seed = Math.round(getNum(st, 'dm_seed', 1, 1, 1e6));
    this.bw = getNum(st, 'dm_bw', 8, 1, 9.5);           // receiver bandwidth B, kHz
    this.ref = getStr(st, 'dm_ref', 'B', ['B', 'W']);   // which band the SNR is quoted in
    const c = shell.controlsEl;
    c.append(segmented('Transmitter', TX_SCHEMES.map((s) => [s, s]), this.tx, (v) => { this.tx = v; this.muCtl.setDisabled(v !== 'AM'); shell.update(); }, { cols: 3 }));
    c.append(segmented('Receiver', RECEIVERS.map(([v]) => [v, v === 'envelope' ? 'Envelope' : 'Coherent']), this.rxType, (v) => { this.rxType = v; this.phiCtl.setDisabled(v !== 'coherent'); shell.update(); }));
    c.append(select('Message', MESSAGES, this.kind, (v) => { this.kind = v; shell.update(); }));
    this.muCtl = slider('AM modulation index μ', this.mu, { min: 0, max: 1.5, step: 0.05, fmt: (v) => (+v).toFixed(2), onInput: (v) => { this.mu = v; shell.update(); } });
    this.muCtl.setDisabled(this.tx !== 'AM');
    c.append(this.muCtl);
    c.append(slider('Channel SNR', this.snr, { min: -10, max: 40, step: 1, fmt: (v) => `${v} dB`, onInput: (v) => { this.snr = v; shell.update(); } }));
    c.append(select('SNR is measured in', [['B', 'receiver band 2B'], ['W', 'message band 2W (textbook)']], this.ref, (v) => { this.ref = v; shell.update(); }));
    c.append(slider('Receiver bandwidth B', this.bw, { min: 1, max: 9.5, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} kHz`, onInput: (v) => { this.bw = v; shell.update(); }, hint: 'Front-end band-pass f_c ± B and audio low-pass B. Wider lets in more noise; narrower than the message cuts the message.' }));
    this.phiCtl = slider('Local oscillator phase error φ', this.phi, { min: 0, max: 180, step: 5, fmt: (v) => `${v}°`, onInput: (v) => { this.phi = v; shell.update(); }, hint: 'Coherent detector only: its local oscillator is cos(2π f_c t + φ).' });
    this.phiCtl.setDisabled(this.rxType !== 'coherent');
    c.append(this.phiCtl);
    c.append(el('div', { class: 'row' }, button('New noise', () => { this.seed = (this.seed % 999983) + 1; shell.update(); }, 'btn btn-small btn-quiet')));
    c.append(el('p', { class: 'hint', text: 'Fixed here: f_m = 1 kHz, f_c = 10 kHz.' }));
  },

  opts(extra) {
    return { scheme: this.tx, kind: this.kind, fm: FM, fc: FC, mu: this.mu, snrDb: this.snr, receiver: this.rxType, phiDeg: this.phi, seed: this.seed, B: this.bw * 1000, snrRef: this.ref, ...extra };
  },

  compute() {
    this.L = simulateLink(this.opts({ fs: FS, N }));
    this.Llong = simulateLink(this.opts({ fs: FSL, N: NL }));
    this.W = bandwidthW(this.kind, FM);
    const B = this.bw * 1000, ref = this.ref === 'W' ? this.W : B;
    this.theory = coherentOutputSnrDb(this.kind, FM, this.mu, this.snr, { B, ref, scheme: this.tx });
    // spectra of the long run: clean transmission and what reaches the antenna, in dB of amplitude
    const spec = (x) => { const n = x.length, re = Float64Array.from(x), im = new Float64Array(n); fft(re, im); const out = new Float64Array(n / 2); for (let k = 0; k < n / 2; k++) out[k] = 20 * Math.log10(Math.max(2 * Math.hypot(re[k], im[k]) / n, 1e-9)); return out; };
    this.specTx = spec(this.Llong.s); this.specRx = spec(this.Llong.r); this.specDf = FSL / NL;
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
        blk(this.tx === 'SSB' ? `Band-pass f_c … f_c + ${this.bw} kHz` : `Band-pass f_c ± ${this.bw} kHz`), arr(),
        blk(coh ? `Mixer × 2cos(2π f_c t + ${this.phi}°)` : 'Rectifier |r|·π/2'), arr(),
        blk(`Low-pass filter, B = ${this.bw} kHz`), arr(),
        blk(this.tx === 'AM' ? 'Remove DC, ÷ μ' : 'Remove DC'), arr(),
        blk('m̂(t)', false),
        el('div', { class: 'chain-note', text: coh
          ? 'The product detector needs a local oscillator locked to the carrier. Any phase error scales the output by cos φ.'
          : this.tx === 'AM' ? 'The envelope detector needs no oscillator, but only works while 1 + μm(t) stays positive and the noise is small next to the carrier.'
            : `The envelope detector follows |g(t)|. ${this.tx === 'DSB-SC' ? 'For DSB-SC that is |m(t)|: the message folded up, at twice its frequency.' : 'For single-tone SSB the envelope is constant: nothing comes out.'} These signals need a coherent receiver.` })));
      return;
    }
    if (id === 'rx') {
      const pk = this.tx === 'AM' ? 1 + this.mu : 1.2;
      let a = pk; for (const v of L.rf) a = Math.max(a, Math.abs(v));
      a = Math.min(a * 1.15, pk * 3);
      P.begin({ x: [0, T], y: [-a, a], xLabel: 'time (ms)', yLabel: 'r(t)' });
      P.line(tms, L.r, { color: COLORS.faint2, width: 1 });
      // the band-passed signal is band-limited and the window periodic: interpolate it exactly so the carrier draws smooth
      if (!this.rfFine || this.rfFine.src !== L.rf) { const y = interpPeriodic(L.rf, 4), dt = (tms[1] - tms[0]) / 4; this.rfFine = { src: L.rf, y, t: Float64Array.from(y, (_, i) => i * dt + tms[0]) }; }
      P.line(this.rfFine.t.subarray(0, (tms.length - 1) * 4 + 1), this.rfFine.y.subarray(0, (tms.length - 1) * 4 + 1), { color: COLORS.blue, width: 1 });
      const envRef = this.tx === 'AM' ? Array.from(L.m, (v) => 1 + this.mu * v) : Array.from(L.m);
      P.line(tms, envRef, { color: COLORS.orange, width: 1.5, dash: [6, 4] });
      P.legend([{ label: 'at the antenna (all noise)', color: COLORS.faint2 }, { label: this.tx === 'SSB' ? 'after band-pass f_c … f_c + B' : 'after band-pass f_c ± B', color: COLORS.blue }, { label: this.tx === 'AM' ? '1 + μm(t)' : 'm(t)', color: COLORS.orange, dash: [6, 4] }]);
    } else if (id === 'det') {
      let lo = 0, hi = 0; for (const v of L.detected) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const cap = 4 * (this.tx === 'AM' ? 1 + this.mu : 1.2) * 1.6; lo = Math.max(lo, -cap); hi = Math.min(hi, cap);
      P.begin({ x: [0, T], y: [lo - 0.1, hi + 0.1], xLabel: 'time (ms)', yLabel: this.rxType === 'coherent' ? '2 r cos(…)' : '|r|·π/2' });
      P.line(tms, L.detected, { color: COLORS.gray, width: 1 });
      P.line(tms, L.filtered, { color: COLORS.blue, width: 2 });
      P.legend([{ label: 'before filter', color: COLORS.gray }, { label: 'after low-pass', color: COLORS.blue }]);
    } else if (id === 'spec') {
      const df = this.specDf, B = this.bw * 1000, lo = Math.max(0, FC - B - 3000), hi = FC + B + 3000;
      const k0 = Math.floor(lo / df), k1 = Math.ceil(hi / df), f = [], tx = [], rx = [];
      for (let k = k0; k <= k1; k++) { f.push(k * df / 1000); tx.push(this.specTx[k]); rx.push(this.specRx[k]); }
      P.begin({ x: [lo / 1000, hi / 1000], y: [-90, 6], xLabel: 'frequency (kHz)', yLabel: 'dB (carrier = 0)' });
      if (this.tx === 'SSB') P.band(FC / 1000, (FC + B) / 1000); else P.band((FC - B) / 1000, (FC + B) / 1000);
      P.line(f, rx, { color: COLORS.faint, width: 1 });
      P.line(f, tx, { color: COLORS.blue, width: 1.6 });
      P.vline(FC / 1000, { color: COLORS.ink2, label: this.tx === 'AM' ? 'carrier' : 'no carrier', labelY: 'top' });
      P.legend([{ label: 'transmitted', color: COLORS.blue }, { label: 'received, with noise', color: COLORS.faint }, { label: 'receiver front end', color: COLORS.bandBlueStrong, width: 8 }]);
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
      { label: 'Output SNR (measured)', value: L.outSnrDb < -60 ? '< −60 dB' : `${L.outSnrDb.toFixed(1)} dB`, note: `noise + distortion after the gain is taken out, over ${LONG_PERIODS} message periods` },
      coh
        ? (this.tx === 'SSB'
          ? { label: 'Theory 2·SNR_2B (at φ = 0)', value: Number.isFinite(this.theory) ? `${this.theory.toFixed(1)} dB` : '−∞ dB' }
          : { label: this.tx === 'AM' ? 'Theory 2μ²P_m/(1+μ²P_m)·SNR_2B·cos²φ' : 'Theory 2·SNR_2B·cos²φ', value: Number.isFinite(this.theoryPhi) ? `${this.theoryPhi.toFixed(1)} dB` : this.tx === 'AM' && this.mu === 0 ? '−∞ dB (μ = 0: no message)' : '−∞ dB' })
        : { label: 'A coherent receiver would get', value: Number.isFinite(this.theory) ? `${this.theory.toFixed(1)} dB` : '−∞ dB (μ = 0: no message)', note: this.tx === 'AM' ? '2μ²P_m/(1+μ²P_m)·SNR_2B' : '2·SNR_2B' },
      { label: 'Output gain', value: L.gain.toFixed(3), note: coh ? 'cos φ, slightly less from the filter edge' : '' },
    ];
    if (coh) out.push({ label: 'cos φ', value: Math.cos(this.phi * Math.PI / 180).toFixed(3) });
    out.push({ label: 'Channel SNR in 2B (receiver band)', value: `${this.snrB.toFixed(1)} dB` });
    out.push({ label: 'Same noise quoted in 2W (message band)', value: `${this.snrW.toFixed(1)} dB`, note: `differs by 10 log(B/W) = ${(10 * Math.log10(this.bw * 1000 / this.W)).toFixed(1)} dB` });
    out.push({ label: 'Receiver bandwidth B / message W', value: `${this.bw.toFixed(1)} / ${(this.W / 1000).toFixed(1)} kHz` });
    out.push({ label: 'Noise σ per sample (plot)', value: this.L.sigma.toFixed(2) });
    const am = this.tx === 'AM';
    if (am && this.mu > 1 && !coh) out.push({ warn: 'μ > 1: the envelope folds over at zero, so the envelope detector distorts the message.' });
    if (am && !coh && this.mu > 0 && L.outSnrDb < this.theory - 3) out.push({ warn: 'Below the envelope detector’s threshold: noise now dominates the carrier and the output collapses faster than the coherent receiver’s.' });
    if (!am && !coh) out.push({ warn: `An envelope detector cannot demodulate ${this.tx}: there is no carrier for the envelope to ride on. Switch to the coherent receiver.` });
    if (this.tx === 'SSB' && coh && this.phi > 10) out.push({ warn: 'SSB with a phase error gives m(t)cos φ + m̂(t)sin φ: the message with its phases shifted, not a weaker one. It sounds much the same, but the waveform no longer matches, so the SNR against m(t) drops.' });
    if (coh && this.phi >= 80 && this.phi <= 100) out.push({ warn: 'φ near 90°: the local oscillator is in quadrature with the carrier, so almost nothing comes out.' });
    if (am && this.mu === 0) out.push({ warn: 'μ = 0: there is no message on the carrier.' });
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
    return { scheme: this.tx, kind: this.kind, mu: this.mu, snrDb: this.snr, receiver: this.rxType, phiDeg: this.phi, bOverFm: this.bw * 1000 / FM, snrRef: this.ref };
  },

  status() {
    return `${this.tx} into ${this.rxType === 'coherent' ? 'a coherent' : 'an envelope'} detector${this.tx === 'AM' ? `, μ = ${this.mu.toFixed(2)}` : ''}, SNR ${this.snr} dB in 2${this.ref}, B = ${this.bw} kHz`;
  },

  getState() {
    return { dm_tx: this.tx, dm_rx: this.rxType, dm_m: this.kind, dm_mu: this.mu, dm_snr: this.snr, dm_ref: this.ref, dm_bw: this.bw, dm_phi: this.phi, dm_seed: this.seed };
  },

  csv() {
    const L = this.L;
    return toCsv({ t_s: L.t, m: L.m, r_antenna: L.r, r_bandpass: L.rf, detected: L.detected, filtered: L.filtered, m_hat: L.mhat });
  },
};
