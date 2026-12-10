// Tab: time and frequency side by side. One signal, both views, and three operations (stretch,
// delay, put on a carrier) so students see what each does in each domain. The original stays
// drawn faintly behind, so the change is the thing you see.

import * as TF from '../../core/timefreq.js';
import { slider, select, segmented, checkbox, button, el, fixed } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';

const KINDS = [['pulse', 'One pulse (energy)'], ['periodic', 'Periodic (power)']];
const DEG = 180 / Math.PI;
const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const fmtK = (v, d = 2) => `${(+v).toFixed(d)} kHz`;
const fmtMs = (v, d = 2) => `${(+v).toFixed(d)} ms`;

export default {
  id: 'timefreq',
  group: 'Tools',
  prefix: 'tf', // URL keys: tf_*
  title: 'Time and frequency: one signal, two views',
  short: 'Time↔Freq',
  lead: 'Every signal can be described by how it changes in time or by which frequencies it contains. Change it in one view and watch the other: short in time means wide in frequency, a delay only turns the phase, and a carrier moves the whole spectrum.',
  cards: [
    { id: 'time', title: 'Time domain: y(t)', aspect: 1.55 },
    { id: 'mag', title: 'Frequency domain: |Y(f)|', aspect: 1.55 },
    { id: 'phase', title: 'Frequency domain: phase ∠Y(f)', aspect: 1.8 },
    { id: 'rule', title: 'What you did, in both domains', kind: 'html' },
  ],
  tryThis: [
    'Rectangular pulse: halve τ. What happens to the width of the main lobe of |Y(f)|, and to its height? Why does the area under y(t) equal Y(0)?',
    'Stretch with a = 2, then a = 0.5. Watch the "duration × bandwidth" readout: why does it not change?',
    'Delay the pulse by 1 ms. Did |Y(f)| change at all? What happened to the phase, and how steep is it?',
    'Put the Gaussian pulse on a 10 kHz carrier. Where did the spectrum go, and how tall is each copy? This is AM, and also how a radio burst occupies a channel.',
    'Choose the sinc pulse, then the rectangular pulse. Compare the two views: this is duality. Why does the sinc’s spectrum ripple at its edges?',
    'Periodic: square wave, then the pulse train at 25% duty. Which harmonics vanish, and where is the sinc envelope’s first null?',
    'FM tone: compare the line heights with the Bessel functions J_n(2.5). Then stretch it: what happens to the line spacing?',
  ],

  init(shell, st) {
    this.kind = getStr(st, 'tf_kind', 'pulse', KINDS.map((k) => k[0]));
    this.pid = getStr(st, 'tf_p', 'rect', TF.PULSES.map((p) => p[0]));
    this.qid = getStr(st, 'tf_q', 'square', TF.PERIODIC.map((p) => p[0]));
    this.w = getNum(st, 'tf_w', 1, 0.2, 4);
    this.f0 = getNum(st, 'tf_f0', 1, 0.25, 4);
    this.duty = getNum(st, 'tf_d', 0.5, 0.05, 0.95);
    this.a = getNum(st, 'tf_a', 1, 0.25, 4);
    this.t0 = getNum(st, 'tf_t0', 0, -3, 3);
    this.fc = getNum(st, 'tf_fc', 0, 0, 30);
    this.ghost = getBool(st, 'tf_ghost', true);
    this.exact = getBool(st, 'tf_exact', true);
    this.db = getBool(st, 'tf_db', false);
    this.tspan = getNum(st, 'tf_ts', 4, 0.5, 16);
    this.fspan = getNum(st, 'tf_fs', 8, 1, 64);
    const c = shell.controlsEl;
    c.append(segmented('Kind of signal', KINDS, this.kind, (v) => { this.kind = v; this.show(); shell.update(); }));
    this.pBox = el('div', {},
      select('Pulse', TF.PULSES.map((p) => [p[0], p[1]]), this.pid, (v) => { this.pid = v; shell.update(); }),
      slider('Pulse width τ', this.w, { min: 0.2, max: 4, step: 0.05, fmt: (v) => fmtMs(v), onInput: (v) => { this.w = v; shell.update(); } }),
      checkbox('Overlay the closed-form transform', this.exact, (v) => { this.exact = v; shell.update(); }));
    this.dCtl = slider('Duty cycle d', this.duty, { min: 0.05, max: 0.95, step: 0.05, fmt: (v) => `${Math.round(v * 100)} %`, onInput: (v) => { this.duty = v; shell.update(); }, hint: 'Square wave and pulse train only.' });
    this.qBox = el('div', {},
      select('Periodic signal', TF.PERIODIC.map((p) => [p[0], p[1]]), this.qid, (v) => { this.qid = v; this.show(); shell.update(); }),
      slider('Fundamental f₀', this.f0, { min: 0.25, max: 4, step: 0.25, fmt: (v) => fmtK(v), onInput: (v) => { this.f0 = v; shell.update(); } }),
      this.dCtl);
    c.append(this.pBox, this.qBox);
    c.append(el('h3', { class: 'ctl-sec', text: 'Operations' }), el('p', { class: 'hint', text: 'y(t) = x(a(t − t₀)) · cos(2πf_c t)' }));
    c.append(slider('Stretch: time scale a', this.a, { min: 0.25, max: 4, step: 0.05, fmt: (v) => `a = ${(+v).toFixed(2)}${v > 1 ? ' (faster, shorter)' : v < 1 ? ' (slower, longer)' : ''}`, onInput: (v) => { this.a = v; shell.update(); } }));
    c.append(slider('Delay t₀', this.t0, { min: -3, max: 3, step: 0.05, fmt: (v) => fmtMs(v), onInput: (v) => { this.t0 = v; shell.update(); } }));
    c.append(slider('Carrier f_c (0 = none)', this.fc, { min: 0, max: 30, step: 0.5, fmt: (v) => (+v ? fmtK(v, 1) : 'off'), onInput: (v) => { this.fc = v; shell.update(); } }));
    c.append(el('div', { class: 'row' }, button('Undo the operations', () => { this.a = 1; this.t0 = 0; this.fc = 0; shell.reload(); }, 'btn btn-small btn-quiet')));
    c.append(el('h3', { class: 'ctl-sec', text: 'View' }));
    c.append(checkbox('Show the original faintly', this.ghost, (v) => { this.ghost = v; shell.update(); }));
    c.append(checkbox('Magnitude in dB', this.db, (v) => { this.db = v; shell.update(); }));
    c.append(slider('Time axis ±', this.tspan, { min: 0.5, max: 16, step: 0.5, fmt: (v) => fmtMs(v, 1), onInput: (v) => { this.tspan = v; shell.update(); } }));
    c.append(slider('Frequency axis ±', this.fspan, { min: 1, max: 64, step: 1, fmt: (v) => fmtK(v, 0), onInput: (v) => { this.fspan = v; shell.update(); } }));
    this.show();
  },

  show() {
    this.pBox.hidden = this.kind !== 'pulse';
    this.qBox.hidden = this.kind !== 'periodic';
    this.dCtl.querySelector('input').disabled = !['square', 'pulses'].includes(this.qid);
  },

  get ops() { return { a: this.a, t0: this.t0, fc: this.fc }; },
  get changed() { return this.a !== 1 || this.t0 !== 0 || this.fc !== 0; },

  /** Samples of y(t) across the time axis, dense enough for the fastest thing on screen. */
  timeTrace(fn, fmax) {
    const T = this.tspan, n = Math.min(80000, Math.max(2000, Math.ceil(2 * T * fmax * 24)));
    const t = new Float64Array(n), y = new Float64Array(n);
    for (let i = 0; i < n; i++) { t[i] = -T + (2 * T * i) / (n - 1); y[i] = fn(t[i]); }
    return { t, y };
  },

  compute() {
    if (this.kind === 'pulse') {
      const o = { width: this.w, ...this.ops }, o0 = { width: this.w };
      const fmax = this.fc + 12 * this.a / this.w;
      this.tr = this.timeTrace((t) => TF.pulseAt(this.pid, t, o), fmax);
      this.tr0 = this.timeTrace((t) => TF.pulseAt(this.pid, t, o0), 12 / this.w);
      this.S = TF.pulseSpectrum(this.pid, o);
      this.S0 = this.changed ? TF.pulseSpectrum(this.pid, o0) : this.S;
      const { S } = this, p = Array.from(S.re, (r, i) => r * r + S.im[i] ** 2);
      this.Et = TF.energyTime(S.y, S.dt);
      this.Ef = TF.energyFreq(S.re, S.im, S.df);
      this.area = S.y.reduce((a, b) => a + b, 0) * S.dt;
      this.dur = TF.durationHolding(S.t, S.y, 0.99);
      this.bw = TF.spanHolding(S.f, p, 0.99);
      // energy near the simulation's Nyquist limit means the pulse is too narrow to simulate
      let hi = 0; for (let j = 0; j < S.f.length; j++) if (Math.abs(S.f[j]) > 96) hi += p[j];
      this.aliasFrac = hi * S.df / this.Ef;
    } else {
      const o = { f0: this.f0, duty: this.duty, ...this.ops }, o0 = { f0: this.f0, duty: this.duty };
      this.lines = TF.periodicLines(this.qid, o);
      this.lines0 = this.changed ? TF.periodicLines(this.qid, o0) : this.lines;
      const fmax = Math.min(200, Math.max(...this.lines.map((l) => Math.abs(l.f))));
      this.tr = this.timeTrace((t) => TF.periodicAt(this.qid, t, o), Math.max(fmax, 30 * this.a * this.f0 + this.fc));
      this.tr0 = this.timeTrace((t) => TF.periodicAt(this.qid, t, o0), 30 * this.f0);
      this.Pf = this.lines.reduce((s, l) => s + l.mag ** 2, 0);
      // average power from the waveform itself, over 64 ms
      const n = 65536; let s = 0;
      for (let i = 0; i < n; i++) s += TF.periodicAt(this.qid, -32 + (64 * i) / n, o) ** 2;
      this.Pt = s / n;
      this.bw = TF.spanHolding(this.lines.map((l) => l.f), this.lines.map((l) => l.mag ** 2), 0.99);
    }
  },

  draw(id, P) {
    if (id === 'rule') return this.drawRule(P);
    const pulse = this.kind === 'pulse', ghost = this.ghost && this.changed;
    if (id === 'time') {
      const { t, y } = this.tr;
      let lo = Math.min(...y), hi = Math.max(...y);
      if (ghost) { lo = Math.min(lo, ...this.tr0.y); hi = Math.max(hi, ...this.tr0.y); }
      const pad = 0.12 * Math.max(0.5, hi - lo);
      P.begin({ x: [-this.tspan, this.tspan], y: [Math.min(lo, 0) - pad, hi + pad], xLabel: 'time t (ms)', yLabel: 'y(t)' });
      P.hline(0, { dash: null, color: COLORS.axis });
      if (ghost) P.line(this.tr0.t, this.tr0.y, { color: COLORS.faint, width: 2.5 });
      P.line(t, y, { color: COLORS.blue, width: 1.8 });
      if (this.t0) P.vline(this.t0, { color: COLORS.orange, label: `t₀ = ${this.t0} ms` });
      if (ghost) P.legend([{ label: 'original x(t)', color: COLORS.faint, width: 3 }, { label: 'y(t)', color: COLORS.blue }]);
      return;
    }
    const F = this.fspan;
    if (id === 'mag') {
      const toDb = (v, ref) => 20 * Math.log10(Math.max(v / ref, 1e-6));
      if (pulse) {
        const pick = (S) => { const f = [], m = []; for (let j = 0; j < S.f.length; j++) if (Math.abs(S.f[j]) <= F * 1.02) { f.push(S.f[j]); m.push(Math.hypot(S.re[j], S.im[j])); } return { f, m }; };
        const cur = pick(this.S), org = pick(this.S0);
        const ref = Math.max(...cur.m, ...(ghost ? org.m : []));
        const y = (m) => (this.db ? m.map((v) => toDb(v, ref)) : m);
        P.begin({ x: [-F, F], y: this.db ? [-60, 3] : [0, ref * 1.12], xLabel: 'frequency f (kHz)', yLabel: this.db ? '|Y(f)| (dB, peak = 0)' : '|Y(f)| (amplitude · ms)' });
        if (ghost) P.line(org.f, y(org.m), { color: COLORS.faint, width: 2.5 });
        P.line(cur.f, y(cur.m), { color: COLORS.red, width: 1.8 });
        if (this.exact) {
          const xs = Float64Array.from({ length: 1201 }, (_, i) => -F + (2 * F * i) / 1200);
          const ms = Array.from(xs, (f) => Math.hypot(...TF.pulseTransform(this.pid, f, { width: this.w, ...this.ops })));
          P.line(xs, y(ms), { color: COLORS.ink, width: 1.2, dash: [5, 4] });
        }
        if (this.fc) for (const s of [-1, 1]) P.vline(s * this.fc, { color: COLORS.orange, label: s > 0 ? 'f_c' : '−f_c', labelY: 'bottom' });
        const items = [];
        if (ghost) items.push({ label: 'original |X(f)|', color: COLORS.faint, width: 3 });
        items.push({ label: 'FFT of y(t)', color: COLORS.red });
        if (this.exact) items.push({ label: 'closed form', color: COLORS.ink, dash: [5, 4], width: 1.2 });
        P.legend(items);
      } else {
        const inR = (L) => L.filter((l) => Math.abs(l.f) <= F);
        const cur = inR(this.lines), org = inR(this.lines0);
        const ref = Math.max(1e-9, ...cur.map((l) => l.mag), ...(ghost ? org.map((l) => l.mag) : []));
        const v = (l) => (this.db ? toDb(l.mag, ref) : l.mag);
        const base = this.db ? -60 : 0;
        P.begin({ x: [-F, F], y: this.db ? [-60, 3] : [0, ref * 1.15], xLabel: 'frequency f (kHz)', yLabel: this.db ? '|c_n| (dB, largest = 0)' : 'line height |c_n|' });
        if (ghost) P.stems(org.map((l) => l.f), org.map(v), { color: COLORS.faint, width: 4, dot: 0, base });
        P.stems(cur.map((l) => l.f), cur.map(v), { color: COLORS.red, width: 2, dot: cur.length > 120 ? 0 : 3, base });
        if (this.fc) for (const s of [-1, 1]) P.vline(s * this.fc, { color: COLORS.orange, label: s > 0 ? 'f_c' : '−f_c', labelY: 'bottom' });
        if (ghost) P.legend([{ label: 'original lines', color: COLORS.faint, width: 4 }, { label: 'lines of y(t)', color: COLORS.red }]);
      }
      return;
    }
    if (id === 'phase') {
      P.begin({ x: [-F, F], y: [-200, 200], xLabel: 'frequency f (kHz)', yLabel: 'phase (degrees)', yTicks: [-180, -90, 0, 90, 180] });
      if (pulse) {
        const S = this.S; let pk = 0;
        for (let j = 0; j < S.f.length; j++) pk = Math.max(pk, Math.hypot(S.re[j], S.im[j]));
        const f = [], ph = [];
        let prev = null;
        for (let j = 0; j < S.f.length; j++) {
          if (Math.abs(S.f[j]) > F * 1.02) continue;
          const m = Math.hypot(S.re[j], S.im[j]);
          // a real spectrum (|Im| at rounding level) has phase 0° or 180°: show it as such, not as ±180° noise
          const imv = Math.abs(S.im[j]) < 1e-9 * pk ? 0 : S.im[j];
          let d = m > 0.01 * pk ? Math.atan2(imv, S.re[j]) * DEG : NaN;
          if (prev !== null && Number.isFinite(d) && Math.abs(d - prev) > 180) { f.push(S.f[j]); ph.push(NaN); }
          f.push(S.f[j]); ph.push(d); prev = Number.isFinite(d) ? d : null;
        }
        P.line(f, ph, { color: COLORS.purple, width: 1.6 });
        if (this.exact && !this.fc) {
          const xs = [], ys = []; let pv = null;
          for (let i = 0; i <= 1200; i++) {
            const fq = -F + (2 * F * i) / 1200, [r, im] = TF.pulseTransform(this.pid, fq, { width: this.w, ...this.ops });
            const d = Math.hypot(r, im) > 0.01 * pk ? Math.atan2(Math.abs(im) < 1e-12 * pk ? 0 : im, r) * DEG : NaN;
            if (pv !== null && Number.isFinite(d) && Math.abs(d - pv) > 180) { xs.push(fq); ys.push(NaN); }
            xs.push(fq); ys.push(d); pv = Number.isFinite(d) ? d : null;
          }
          P.line(xs, ys, { color: COLORS.ink, width: 1, dash: [5, 4] });
        }
      } else {
        const pk = Math.max(...this.lines.map((l) => l.mag));
        const L = this.lines.filter((l) => Math.abs(l.f) <= F && l.mag > 0.01 * pk);
        P.stems(L.map((l) => l.f), L.map((l) => wrapDeg(l.ph * DEG)), { color: COLORS.purple, width: 2, dot: L.length > 120 ? 0 : 3 });
      }
      P.end();
      P.text(P.px.l + 6, P.px.t + 10, 'shown where |Y| is above 1% of its peak', { color: COLORS.ink2, baseline: 'top', bg: COLORS.labelBg });
    }
  },

  /** The theorem behind each operation, with today's numbers; inactive ones greyed. */
  drawRule(root) {
    if (!root.dataset.built) { root.dataset.built = '1'; root.classList.add('rules'); }
    const pulse = this.kind === 'pulse';
    const sig = pulse ? TF.pulse(this.pid) : TF.periodic(this.qid);
    const a = this.a, t0 = this.t0, fc = this.fc;
    const row = (on, head, pair, said) => el('div', { class: `rule${on ? ' on' : ''}` },
      el('div', { class: 'rule-head', text: head }), el('div', { class: 'rule-pair', text: pair }), el('div', { class: 'rule-said', text: said }));
    let base;
    if (pulse) {
      const extra = { rect: `first nulls at ±1/τ = ±${(1 / this.w).toFixed(2)} kHz`, tri: `first nulls at ±1/τ = ±${(1 / this.w).toFixed(2)} kHz; the sides fall as 1/f², faster than the rectangle’s 1/f`, gauss: 'a Gaussian in both domains: the only shape that is its own transform', exp: 'never quite band-limited: the magnitude falls as 1/f, and the phase turns from 0 to −90°', sinc: `flat out to ±1/(2τ) = ±${(0.5 / this.w).toFixed(2)} kHz; cut off at ±32 ms, so the edges ring (Gibbs)` }[this.pid];
      base = row(true, `Your signal: ${sig[1].toLowerCase()}, τ = ${this.w} ms`, sig[4], `${extra}.`);
    } else {
      base = row(true, `Your signal: ${sig[1].toLowerCase()}, f₀ = ${this.f0} kHz`, 'x(t) = Σ c_n e^(j2πnf₀t): lines at multiples of f₀', `${sig[3]}.`);
    }
    const shorter = a > 1 ? `${a.toFixed(2)}× shorter in time, ${a.toFixed(2)}× wider in frequency and ${(1 / a).toFixed(2)}× as tall` : a < 1 ? `${(1 / a).toFixed(2)}× longer in time, ${(1 / a).toFixed(2)}× narrower in frequency and ${(1 / a).toFixed(2)}× as tall` : 'no change (a = 1)';
    const scaleSaid = pulse ? `${shorter}.` : a === 1 ? 'no change (a = 1).' : `the fundamental moves to ${(a * this.f0).toFixed(2)} kHz: the lines spread ${a > 1 ? 'out' : 'in'}, but keep their heights (a periodic signal’s power does not change).`;
    root.replaceChildren(
      base,
      row(a !== 1, `Stretch: a = ${a.toFixed(2)}`, pulse ? 'x(at) ↔ (1/|a|) X(f/a)' : 'x(at): lines at n·a·f₀', scaleSaid),
      row(t0 !== 0, `Delay: t₀ = ${t0} ms`, 'x(t − t₀) ↔ X(f) e^(−j2πft₀)', t0 ? `magnitude unchanged; the phase falls by 360° × t₀ = ${Math.abs(360 * t0).toFixed(0)}° per kHz${t0 < 0 ? ' (an advance: it rises)' : ''}.` : 'no change (t₀ = 0).'),
      row(fc !== 0, `Carrier: f_c = ${fc} kHz`, 'x(t) cos(2πf_c t) ↔ ½X(f − f_c) + ½X(f + f_c)', fc ? `the whole spectrum is copied to ±${fc} kHz at half the height; each copy holds a quarter of the energy, half in total, because cos² averages to ½.` : 'no change (no carrier).'),
    );
  },

  readouts() {
    const out = [];
    if (this.kind === 'pulse') {
      out.push(
        { label: 'Energy, from y(t)', value: this.Et.toFixed(4), note: '∫|y(t)|² dt (amplitude² · ms)' },
        { label: 'Energy, from Y(f)', value: this.Ef.toFixed(4), note: '∫|Y(f)|² df: equal (Parseval)' },
        { label: 'Area under y(t) = Y(0)', value: fixed(this.area, 4) },
        { label: 'Duration holding 99% of the energy', value: fmtMs(this.dur, 3) },
        { label: 'Bandwidth holding 99% (−B … B)', value: `B = ${fmtK(this.bw, 3)}` },
        { label: 'Duration × bandwidth', value: (this.dur * this.bw).toFixed(3), note: 'unchanged by stretching' },
      );
      if (this.aliasFrac > 1e-3) out.push({ warn: `This pulse is too narrow for the simulation’s 256 kHz sample rate: ${(100 * this.aliasFrac).toFixed(1)}% of its energy is above 96 kHz, so the FFT aliases. Widen τ or lower a.` });
      if (this.pid === 'sinc') out.push({ warn: 'The sinc pulse is cut off at ±32 ms (it never really ends), so its spectrum ripples at the edges: the Gibbs effect, here in the frequency domain.' });
    } else {
      out.push(
        { label: 'Fundamental a·f₀', value: fmtK(this.a * this.f0) },
        { label: 'Average power, from y(t)', value: this.Pt.toFixed(4) },
        { label: 'Σ|c_n|², from the lines', value: this.Pf.toFixed(4), note: 'equal (Parseval for power signals)' },
        { label: 'Lines above 10⁻⁶ of the largest', value: String(this.lines.length) },
        { label: 'Bandwidth holding 99% of the power', value: `B = ${fmtK(this.bw, 2)}` },
      );
      if (['square', 'pulses', 'saw'].includes(this.qid)) out.push({ warn: 'Jumps in the waveform need infinitely many harmonics; this uses 200, which is why the power from the lines is a little short.' });
    }
    return out;
  },

  status() {
    const what = this.kind === 'pulse' ? `${TF.pulse(this.pid)[1]}, τ = ${this.w} ms` : `${TF.periodic(this.qid)[1]}, f₀ = ${this.f0} kHz`;
    return `${what}; a = ${this.a}, t₀ = ${this.t0} ms, f_c = ${this.fc} kHz`;
  },

  getState() {
    return { tf_kind: this.kind, tf_p: this.pid, tf_q: this.qid, tf_w: this.w, tf_f0: this.f0, tf_d: this.duty, tf_a: this.a, tf_t0: this.t0, tf_fc: this.fc, tf_ghost: this.ghost ? '1' : '0', tf_exact: this.exact ? '1' : '0', tf_db: this.db ? '1' : '0', tf_ts: this.tspan, tf_fs: this.fspan };
  },

  csv() {
    if (this.kind === 'pulse') {
      const S = this.S, keep = [];
      for (let j = 0; j < S.f.length; j++) if (Math.abs(S.f[j]) <= this.fspan) keep.push(j);
      return toCsv({ t_ms: this.tr.t, y: this.tr.y, f_kHz: keep.map((j) => S.f[j]), Y_re: keep.map((j) => S.re[j]), Y_im: keep.map((j) => S.im[j]) });
    }
    return toCsv({ t_ms: this.tr.t, y: this.tr.y, f_kHz: this.lines.map((l) => l.f), c_re: this.lines.map((l) => l.re), c_im: this.lines.map((l) => l.im) });
  },
};
