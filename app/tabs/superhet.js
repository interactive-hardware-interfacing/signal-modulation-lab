// Tab: the superheterodyne AM receiver, single conversion, at real broadcast-band frequencies.
// Tune the dial, and follow the stations through the preselector, the mixer and the IF filter to
// the speaker. The default layout puts a strong station exactly at the image.

import * as SH from '../../core/superhet.js';
import { slider, select, segmented, button, el, fixed } from '../ui.js';
import { getNum, getStr, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { sampleRate } from '../audio.js';

const kHz = 1e3;
const PRESET_IDS = Object.keys(SH.PRESETS);
const NOISE_OFF = -80;
const dbAmp = (a) => 20 * Math.log10(Math.max(a, 1e-6)); // amplitude per bin → dB re the main carrier (amplitude 1)
/** kHz with a decimal only when it has one: 1510, 262.5 */
const n1 = (v) => (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : fixed(v, 1));

export default {
  id: 'superhet',
  group: 'Analog',
  prefix: 'sh', // URL keys: sh_*
  title: 'Superheterodyne receiver: tune, mix, filter at the IF',
  short: 'Superhet',
  lead: 'An AM radio cannot build a sharp filter that tunes across the band, so it moves every station to one fixed intermediate frequency (IF) and filters there. Tune the dial and follow the stations through the receiver. The catch: a second frequency, the image, lands on the same IF.',
  cards: [
    { id: 'chain', title: 'The receiver, with today’s frequencies', kind: 'html', span: 2 },
    { id: 'ant', title: 'At the antenna, and the preselector that tracks the dial', span: 2, aspect: 3.2 },
    { id: 'mix', title: 'After the mixer: difference and sum products', aspect: 1.6 },
    { id: 'if', title: 'Around the IF: before and after the IF filter', aspect: 1.6 },
    { id: 'audio', title: 'What the speaker gets (8 ms)', aspect: 1.6 },
    { id: 'through', title: 'What got through the IF filter', kind: 'html' },
  ],
  tryThis: [
    'Image problem: listen to the radio output. What else do you hear besides the 1 kHz tone? Which station is it, and why does a station at 1510 kHz reach a radio tuned to 600 kHz?',
    'Raise the preselector Q until the keyed station disappears. How much image rejection did that take? Now push Q to 100: what happens to the tuned station itself?',
    'Keep Q at 5 and move the IF from 455 kHz up to 1000 kHz instead. Where does the image go, and why does that help? What would a higher IF make harder?',
    'Switch the LO below the station. Compare the LO’s tuning range across the band with the LO above. Why do AM radios put the LO above?',
    'Crowded band: widen the IF filter to 25 kHz. What do you hear, and which stations are responsible? Then switch to the ceramic filter at 10 kHz.',
    'Choose the wideband program and narrow the IF filter to 4 kHz. Listen: what did you trade for the cleaner reception?',
    'Look at the IF zoom with the LO above: is the tuned station’s spectrum the right way round?',
  ],

  init(shell, st) {
    this.preset = getStr(st, 'sh_p', 'image', PRESET_IDS);
    this.dial = Math.round(getNum(st, 'sh_d', SH.PRESETS[this.preset].dial / kHz, 530, 1700));
    this.fIF = getNum(st, 'sh_if', 455, 200, 1000);
    this.side = getStr(st, 'sh_side', 'high', ['high', 'low']);
    this.Q = getNum(st, 'sh_q', 5, 1, 100);
    this.shape = getStr(st, 'sh_shape', 'ideal', ['ideal', 'ceramic']);
    this.bw = getNum(st, 'sh_bw', 10, 2, 30);
    this.program = getStr(st, 'sh_prog', 'tone', ['tone', 'wide']);
    this.others = getNum(st, 'sh_oth', 0, -20, 30);
    this.noise = getNum(st, 'sh_n', NOISE_OFF, NOISE_OFF, -10); // off by default: at −60 dB it is inaudible and buries the plots
    const c = shell.controlsEl;
    const mainF = () => SH.PRESETS[this.preset].stations.find((s) => s.main).f;
    c.append(select('Station layout', PRESET_IDS.map((id) => [id, SH.PRESETS[id].label]), this.preset, (v) => { this.preset = v; this.dial = SH.PRESETS[v].dial / kHz; shell.reload(); }));
    c.append(el('p', { class: 'hint', text: SH.PRESETS[this.preset].note }));
    c.append(slider('Dial (the station you want)', this.dial, { min: 530, max: 1700, step: 1, fmt: (v) => `${v} kHz`, onInput: (v) => { this.dial = v; shell.update(); } }));
    c.append(segmented(`Program on the ${mainF() / kHz} kHz station`, [['tone', '1 kHz tone'], ['wide', 'Wideband']], this.program, (v) => { this.program = v; shell.update(); }));
    c.append(el('h3', { class: 'ctl-sec', text: 'Receiver' }));
    c.append(slider('Intermediate frequency f_IF', this.fIF, { min: 200, max: 1000, step: 5, fmt: (v) => `${v} kHz`, onInput: (v) => { this.fIF = v; shell.update(); }, hint: 'AM radios use 455 kHz (some car radios 262.5 kHz).' }));
    c.append(segmented('Local oscillator', [['high', 'Above the station'], ['low', 'Below']], this.side, (v) => { this.side = v; shell.update(); }));
    c.append(slider('Preselector Q', this.Q, { min: 1, max: 100, step: 0.5, fmt: (v) => `Q = ${v} (${fixed(this.dial / v, 0)} kHz wide)`, onInput: (v) => { this.Q = v; shell.update(); } }));
    c.append(segmented('IF filter', [['ideal', 'Ideal (brick wall)'], ['ceramic', 'Ceramic (real skirts)']], this.shape, (v) => { this.shape = v; shell.update(); }));
    c.append(slider('IF bandwidth B', this.bw, { min: 2, max: 30, step: 0.5, fmt: (v) => `${v} kHz (audio to ${fixed(v / 2, 2)} kHz)`, onInput: (v) => { this.bw = v; shell.update(); } }));
    c.append(el('h3', { class: 'ctl-sec', text: 'On the air' }));
    c.append(slider('Other stations’ level', this.others, { min: -20, max: 30, step: 1, fmt: (v) => `${v > 0 ? '+' : ''}${v} dB`, onInput: (v) => { this.others = v; shell.update(); }, hint: 'Added to every station except the main one.' }));
    c.append(slider('Antenna noise (in 10 kHz)', this.noise, { min: NOISE_OFF, max: -10, step: 1, fmt: (v) => (v <= NOISE_OFF ? 'off' : `${v} dB re the main carrier`), onInput: (v) => { this.noise = v; shell.update(); } }));
    c.append(el('div', { class: 'row' }, button('Back to the layout’s start', () => { this.dial = SH.PRESETS[this.preset].dial / kHz; this.fIF = 455; this.side = 'high'; this.Q = 5; this.shape = 'ideal'; this.bw = 10; this.others = 0; shell.reload(); }, 'btn btn-small btn-quiet')));
  },

  get opts() {
    return { preset: this.preset, dial: this.dial * kHz, fIF: this.fIF * kHz, side: this.side, Q: this.Q, ifShape: this.shape, ifBw: this.bw * kHz, program: this.program, others: this.others, noiseDb: this.noise <= NOISE_OFF ? -Infinity : this.noise, seed: 1 };
  },

  compute() {
    this.R = SH.simulate(this.opts);
    const R = this.R, d = this.dial * kHz;
    this.imgRej = SH.imageRejectionDb(d, R.fImage, this.Q);
    this.adjRej = SH.adjacentRejectionDb(d, R.fLO, this.fIF * kHz, this.Q, this.bw * kHz, this.shape);
    this.range = SH.loRange(this.fIF * kHz, this.side);
    this.trim = 20 * Math.log10(SH.preselectorMag(d + Math.min(5 * kHz, this.bw * kHz / 2), d, this.Q));
  },

  /** Spectrum (amplitude per bin) as dB over [lo, hi] kHz. */
  span(arr, lo, hi) {
    const f = this.R.f, k0 = Math.max(0, Math.floor(lo * kHz / SH.DF)), k1 = Math.min(f.length - 1, Math.ceil(hi * kHz / SH.DF));
    const xs = new Float64Array(k1 - k0 + 1), ys = new Float64Array(k1 - k0 + 1);
    for (let j = k0; j <= k1; j++) { xs[j - k0] = f[j] / kHz; ys[j - k0] = dbAmp(arr[j]); }
    return { xs, ys };
  },

  draw(id, P) {
    const R = this.R;
    if (id === 'chain') return this.drawChain(P);
    if (id === 'through') return this.drawThrough(P);
    const yDb = [-100, 20], dial = this.dial, lo = Math.abs(R.fLO) / kHz, img = R.fImage / kHz;
    if (id === 'ant') {
      const xmax = Math.max(2800, img + 200, lo + 200);
      P.begin({ x: [0, xmax], y: yDb, xLabel: 'frequency (kHz)', yLabel: 'dB re main carrier' });
      P.band(SH.BAND.lo / kHz, SH.BAND.hi / kHz, { fill: COLORS.bandBlue });
      const a = this.span(R.ant, 0, xmax);
      P.line(a.xs, a.ys, { color: COLORS.blue, width: 1.2 });
      const hx = [], hy = [];
      for (let i = 1; i <= 800; i++) { const f = (xmax * i) / 800; hx.push(f); hy.push(dbAmp(SH.preselectorMag(f * kHz, dial * kHz, this.Q))); }
      P.line(hx, hy, { color: COLORS.purple, width: 2, dash: [6, 4] });
      // on a narrow plot (a phone) the labels shorten and stagger, and the legend goes: the
      // receiver card above names every line
      const narrow = P.px.r - P.px.l < 520;
      P.vline(dial, { color: COLORS.green, label: narrow ? 'tuned' : `tuned ${dial}`, labelY: 'top' });
      P.vline(img, { color: COLORS.red, label: narrow ? 'image' : `image ${n1(img)}`, labelY: 'top' });
      P.vline(lo, { color: COLORS.orange, label: narrow ? 'LO' : `LO ${n1(lo)}`, labelY: narrow ? 'bottom' : 'top' });
      if (!narrow) P.legend([{ label: 'stations at the antenna', color: COLORS.blue }, { label: 'preselector |H(f)|', color: COLORS.purple, dash: [6, 4], width: 2 }, { label: 'AM band', color: COLORS.bandBlueStrong, width: 8 }], { corner: 'tr' });
      return;
    }
    if (id === 'mix') {
      const xmax = Math.max(4200, lo + 1900);
      P.begin({ x: [0, xmax], y: yDb, xLabel: 'frequency (kHz)', yLabel: 'dB re main carrier' });
      P.band(this.fIF - this.bw / 2, this.fIF + this.bw / 2, { fill: COLORS.okBand });
      const m = this.span(R.mix, 0, xmax);
      P.line(m.xs, m.ys, { color: COLORS.blue, width: 1.2 });
      P.vline(this.fIF, { color: COLORS.green, label: `IF ${this.fIF}`, labelY: 'top' });
      P.text(lo + Math.min(600, xmax - lo - 50), 12, 'sum products (f + f_LO)', { color: COLORS.ink2, align: 'left', bg: COLORS.labelBg });
      return;
    }
    if (id === 'if') {
      const w = Math.max(30, 2.5 * this.bw), x0 = this.fIF - w, x1 = this.fIF + w;
      P.begin({ x: [x0, x1], y: yDb, xLabel: 'frequency (kHz)', yLabel: 'dB re main carrier' });
      const m = this.span(R.mix, x0, x1), o = this.span(R.ifo, x0, x1);
      P.line(m.xs, m.ys, { color: COLORS.faint, width: 2 });
      P.line(o.xs, o.ys, { color: COLORS.red, width: 1.6 });
      const hx = [], hy = [];
      for (let i = 0; i <= 600; i++) { const f = x0 + ((x1 - x0) * i) / 600; hx.push(f); hy.push(dbAmp(SH.ifFilter(f * kHz, this.fIF * kHz, this.bw * kHz, this.shape))); }
      P.line(hx, hy, { color: COLORS.purple, width: 2, dash: [6, 4] });
      // which station is which, where it lands
      const lab = [];
      for (const s of R.sta) {
        const g = Math.abs(s.f - Math.abs(R.fLO)) / kHz;
        if (g > x0 && g < x1 && (s.carrierIF > 0 || s.role !== 'other')) lab.push([g, `${s.f / kHz}${s.role === 'tuned' ? ' (tuned)' : s.role === 'image' ? ' (image)' : ''}`, s.role]);
      }
      lab.sort((a, b) => a[0] - b[0]);
      lab.forEach(([g, t, role], i) => P.text(g, 12 - 9 * (i % 3), t, { align: 'center', color: role === 'tuned' ? COLORS.green : role === 'image' ? COLORS.red : COLORS.ink2, bg: COLORS.labelBg, font: '600 11px system-ui, sans-serif' }));
      P.legend([{ label: 'mixer output', color: COLORS.faint, width: 3 }, { label: 'after the IF filter', color: COLORS.red }, { label: 'IF filter', color: COLORS.purple, dash: [6, 4], width: 2 }], { corner: 'br' });
      return;
    }
    if (id === 'audio') {
      const t = Array.from(R.tAudio, (v) => v * 1000);
      let pk = 1.2; for (const v of R.audio) pk = Math.max(pk, Math.abs(v) * 1.1);
      P.begin({ x: [0, 8], y: [-pk, pk], xLabel: 'time (ms)', yLabel: 'audio (1 = full modulation)' });
      P.hline(0, { dash: null, color: COLORS.axis });
      if (R.tuned) {
        // what the tuned station sends, for comparison (gates on)
        const c = SH.CONTENT[R.tuned.content];
        let peak = 0; const ref = t.map((ms) => { let s = 0; for (const { f, a } of c.tones) s += a * Math.cos(2 * Math.PI * f * ms / 1000); return s; });
        for (const v of ref) peak = Math.max(peak, Math.abs(v));
        P.line(t, ref.map((v) => v / peak), { color: COLORS.faint, width: 2.5 });
      }
      P.line(t, Array.from(R.audio), { color: COLORS.blue, width: 1.6 });
      P.legend([...(R.tuned ? [{ label: 'what the tuned station sends', color: COLORS.faint, width: 3 }] : []), { label: 'receiver output', color: COLORS.blue }], { corner: 'br' });
    }
  },

  drawChain(root) {
    if (!root.dataset.built) {
      root.dataset.built = '1';
      root.classList.add('sh-chain');
      const box = (key, title) => { const b = el('div', { class: 'sh-box', 'data-k': key }, el('div', { class: 'sh-box-t', text: title }), el('div', { class: 'sh-box-v' })); return b; };
      const arrow = () => el('div', { class: 'sh-arrow', 'aria-hidden': 'true', text: '→' });
      this.chainEls = {};
      const row = el('div', { class: 'sh-row' });
      [['ant', 'Antenna'], ['pre', 'RF preselector'], ['mix', 'Mixer ×'], ['if', 'IF filter'], ['det', 'Envelope detector'], ['out', 'Audio']].forEach(([key, t], i) => {
        if (i) row.append(arrow());
        const b = box(key, t); this.chainEls[key] = b.querySelector('.sh-box-v'); row.append(b);
      });
      this.chainLo = el('div', { class: 'sh-lo' });
      this.chainNote = el('p', { class: 'sh-note' });
      root.replaceChildren(row, this.chainLo, this.chainNote);
    }
    const R = this.R, e = this.chainEls, d = this.dial, L = Math.abs(R.fLO) / kHz;
    e.ant.textContent = `${SH.PRESETS[this.preset].stations.length} stations, ${SH.BAND.lo / kHz}–${SH.BAND.hi / kHz} kHz`;
    e.pre.textContent = `tracks the dial: ${d} kHz, Q ${this.Q} (${fixed(d / this.Q, 0)} kHz wide)`;
    e.mix.textContent = `|f − f_LO| and f + f_LO`;
    e.if.textContent = `${this.fIF} kHz, ${this.bw} kHz wide (${this.shape})`;
    e.det.textContent = 'envelope, AGC';
    e.out.textContent = `up to ${fixed(this.bw / 2, 2)} kHz`;
    this.chainLo.textContent = `Local oscillator into the mixer: f_LO = ${d} ${this.side === 'high' ? '+' : '−'} ${this.fIF} = ${n1(R.fLO / kHz)} kHz${R.fLO < 0 ? ` (a cosine does not care about the sign: ${n1(L)} kHz)` : ''}`;
    const imgSta = R.sta.find((s) => s.role === 'image');
    this.chainNote.textContent = `${d} kHz and ${n1(R.fImage / kHz)} kHz both land on ${this.fIF} kHz: |${d} − ${n1(L)}| = |${n1(R.fImage / kHz)} − ${n1(L)}|. ${imgSta ? `There is a station at ${imgSta.f / kHz} kHz.` : 'No station is on the image right now.'}`;
  },

  drawThrough(root) {
    const R = this.R, ref = R.wantedIF > 0 ? R.wantedIF : Math.max(1e-30, ...R.sta.map((s) => s.powerIF));
    const rows = [...R.sta].sort((a, b) => b.powerIF - a.powerIF).map((s) => ({ name: `${s.f / kHz} kHz`, role: s.role, what: SH.CONTENT[s.content].label, db: s.powerIF > 0 ? 10 * Math.log10(s.powerIF / ref) : -Infinity }));
    if (R.noiseIF > 0) rows.push({ name: 'noise', role: 'noise', what: 'antenna noise in the IF band (and its image band)', db: 10 * Math.log10(R.noiseIF / ref) });
    const out = rows.map((r) => {
      const w = Number.isFinite(r.db) ? Math.max(0, Math.min(100, (r.db + 60) / 70 * 100)) : 0;
      return el('div', { class: `sh-bar-row sh-${r.role}` },
        el('div', { class: 'sh-bar-name', text: `${r.name}${r.role === 'tuned' || r.role === 'image' || r.role === 'adjacent' ? ` · ${r.role}` : ''}` }),
        el('div', { class: 'sh-bar-track' }, el('div', { class: 'sh-bar', style: `width:${w.toFixed(1)}%` })),
        el('div', { class: 'sh-bar-val', text: Number.isFinite(r.db) ? `${fixed(r.db, 1)} dB` : 'blocked' }),
        el('div', { class: 'sh-bar-what', text: r.what }));
    });
    root.replaceChildren(el('p', { class: 'hint', text: R.wantedIF > 0 ? 'Power at the IF output, relative to the tuned station.' : 'Nothing is tuned: power relative to the strongest signal left.' }), ...out);
  },

  readouts() {
    const R = this.R, out = [];
    const imgSta = R.sta.find((s) => s.role === 'image');
    out.push(
      { label: 'Local oscillator f_LO', value: `${n1(Math.abs(R.fLO) / kHz)} kHz`, note: this.side === 'high' ? 'f_dial + f_IF' : 'f_dial − f_IF' },
      { label: 'Image frequency', value: `${n1(R.fImage / kHz)} kHz`, note: imgSta ? `a station is there (${imgSta.level > 0 ? '+' : ''}${imgSta.level} dB)` : 'no station there' },
      { label: 'Image rejection (preselector)', value: `${fixed(this.imgRej, 1)} dB` },
      { label: 'Adjacent-channel rejection (±10 kHz)', value: Number.isFinite(this.adjRej) ? `${fixed(this.adjRej, 1)} dB` : '∞ (brick wall)' },
      { label: 'Signal to interference at the IF', value: R.wantedIF > 0 ? (R.interfIF > 0 ? `${fixed(10 * Math.log10(R.wantedIF / R.interfIF), 1)} dB` : '∞') : '—' },
      { label: 'Signal to noise at the IF', value: R.wantedIF > 0 ? (R.noiseIF > 0 ? `${fixed(10 * Math.log10(R.wantedIF / R.noiseIF), 1)} dB` : '∞') : '—' },
      { label: 'IF filter Q (f_IF / B)', value: fixed(this.fIF / this.bw, 0), note: 'how hard the IF filter is to build' },
      { label: `LO range for ${SH.BAND.lo / kHz}–${SH.BAND.hi / kHz} kHz`, value: Number.isFinite(this.range.ratio) ? `${fixed(this.range.lo / kHz, 0)}–${fixed(this.range.hi / kHz, 0)} kHz (${fixed(this.range.ratio, 1)} : 1)` : 'passes through 0 Hz', note: 'a wide ratio is hard for one tuning capacitor' },
    );
    if (this.side === 'high') out.push({ label: 'IF spectrum', value: 'inverted', note: 'LO above: the upper sideband comes out below the IF' });
    if (!R.tuned) out.push({ warn: `Nothing is broadcasting on ${this.dial} kHz. The AGC turns the receiver up to whatever is left in the IF${R.agcRef > 0 ? '' : ', which is only noise'}.` });
    if (imgSta && imgSta.powerIF > 0 && R.wantedIF > 0 && imgSta.powerIF / R.wantedIF > 1e-3) out.push({ warn: `The ${imgSta.f / kHz} kHz station is at the image and reaches the IF only ${fixed(-10 * Math.log10(imgSta.powerIF / R.wantedIF), 1)} dB below the station you want. Raise the preselector Q, or move the IF up so the image moves away.` });
    const adj = R.sta.filter((s) => s.role === 'adjacent' && s.powerIF > 0 && R.wantedIF > 0 && s.powerIF / R.wantedIF > 1e-3);
    if (adj.length) out.push({ warn: `Neighbouring stations get through the IF filter (${adj.map((s) => `${s.f / kHz} kHz`).join(', ')}). Narrow the IF bandwidth${this.shape === 'ceramic' ? ' (a ceramic filter’s skirts let some through even then)' : ''}.` });
    if (this.trim < -1) out.push({ warn: `The preselector (${fixed(this.dial / this.Q, 0)} kHz wide at Q ${this.Q}) is narrower than the station: it cuts ${fixed(-this.trim, 1)} dB off the edge of the audio. A sharper front end is not always better.` });
    if (this.side === 'low' && this.dial * kHz < this.fIF * kHz) out.push({ warn: 'With the LO below, a dial frequency under the IF needs a negative LO; the mixer uses its magnitude and the station arrives through the sum product instead.' });
    if (this.fIF * kHz > SH.BAND.lo && this.fIF * kHz < SH.BAND.hi) out.push({ warn: `The IF is inside the AM band. A real mixer leaks a little of its input straight through, so a station on ${this.fIF} kHz would be heard on every setting of the dial (this mixer is ideal). Real radios keep the IF outside the band.` });
    return out;
  },

  get listen() {
    return [
      { label: 'Radio output', make: () => clip(SH.listen(this.opts, sampleRate())) },
      { label: 'Tuned station alone', make: () => clip(SH.listen(this.opts, sampleRate(), 1 << 17, { only: 'tuned' })) },
    ];
  },
  listenNote: 'Built from the same filter gains as the plots, so what you hear is what the receiver does. The keyed, warble and beep stations play their slow rhythms here; the 8 ms plots show them with the key down.',

  status() {
    return `Dial ${this.dial} kHz, LO ${n1(Math.abs(this.R?.fLO ?? 0) / kHz)} kHz (${this.side === 'high' ? 'above' : 'below'}), IF ${this.fIF} kHz, image ${n1((this.R?.fImage ?? 0) / kHz)} kHz`;
  },

  getState() {
    return { sh_p: this.preset, sh_d: this.dial, sh_if: this.fIF, sh_side: this.side, sh_q: this.Q, sh_shape: this.shape, sh_bw: this.bw, sh_prog: this.program, sh_oth: this.others, sh_n: this.noise };
  },

  csv() {
    const R = this.R, lo = Math.max(0, this.fIF - 40), hi = this.fIF + 40, s = this.span(R.ifo, lo, hi), m = this.span(R.mix, lo, hi);
    return toCsv({ t_ms: Array.from(R.tAudio, (v) => v * 1000), audio: Array.from(R.audio), f_kHz: Array.from(s.xs), mixer_dB: Array.from(m.ys), if_out_dB: Array.from(s.ys) });
  },
};

/** Audio clip for the speaker: AGC-scaled audio (±1 at full modulation) to a comfortable level, clipped. */
function clip(x) {
  const out = new Float32Array(x.length), n = Math.floor(x.length * 0.01);
  for (let i = 0; i < x.length; i++) { const g = Math.min(1, i / n, (x.length - 1 - i) / n); out[i] = Math.max(-0.95, Math.min(0.95, 0.3 * x[i])) * g; }
  return out;
}
