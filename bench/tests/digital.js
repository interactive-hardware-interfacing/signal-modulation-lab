// Digital modulation: constellations, Gray coding, text/bit/symbol round trips, the channel,
// BER theory against simulation, pulse shaping and determinism.
import * as D from '../../core/digital.js';
import { mulberry32, gaussian } from '../../core/rng.js';

export function digitalChecks(check, mark) {
  mark('digital: constellations');
  for (const s of D.SCHEMES.filter((x) => !D.constellation(x).differential)) {
    const c = D.constellation(s);
    const es = c.points.reduce((a, [i, q]) => a + i * i + q * q, 0) / c.points.length;
    check(`${s}: average symbol energy 1`, es, 1, 1e-12);
    check(`${s}: 2^k points`, c.points.length, 2 ** c.k, 0);
    check(`${s}: labels unique and k bits long`, new Set(c.labels).size === c.points.length && c.labels.every((l) => l.length === c.k), true);
    let worst = 0;
    c.points.forEach((p, a) => {
      const d = c.points.map((q, b) => (b === a ? Infinity : (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2));
      const dmin = Math.min(...d);
      d.forEach((dd, b) => { if (dd < dmin + 1e-9) { let h = 0; for (let j = 0; j < c.k; j++) if (c.labels[a][j] !== c.labels[b][j]) h++; worst = Math.max(worst, h); } });
    });
    check(`${s}: Gray coded (nearest neighbours differ by one bit)`, worst, 1, 0);
  }
  {
    let threw = false; try { D.constellation('1024-QAM'); } catch { threw = true; }
    check('unknown scheme is refused', threw, true);
  }

  mark('digital: text, bits, symbols');
  {
    const bits = D.textToBits('Hi!');
    check('8 bits per character', bits.length, 24, 0);
    check('"H" is 01001000', bits.slice(0, 8) === '01001000', true);
    check('sanitize replaces non-ASCII with ?', D.sanitizeText('é1') === '?1', true);
    check('sanitize cuts to 12 characters', D.sanitizeText('abcdefghijklmnop').length, 12, 0);
    check('sanitize handles empty and missing', D.sanitizeText('') === '' && D.sanitizeText(undefined) === '', true);
    const r = mulberry32(3);
    for (const s of D.SCHEMES.filter((x) => !D.constellation(x).differential)) {
      const c = D.constellation(s);
      const text = Array.from({ length: 12 }, () => String.fromCharCode(32 + Math.floor(r() * 95))).join('');
      const b = D.textToBits(text);
      const back = D.bitsToBytes(D.symbolsToBits(D.bitsToSymbols(b, c), c)).map((x) => String.fromCharCode(x)).join('');
      check(`${s}: random text → symbols → text round trip`, back === text, true);
      const sym = D.bitsToSymbols(b, c);
      check(`${s}: ⌈96 / k⌉ symbols (padding the last)`, sym.length, Math.ceil(96 / c.k), 0);
      check(`${s}: no unknown labels`, sym.every((i) => i >= 0), true);
    }
  }

  mark('digital: channel and decisions');
  {
    const q = D.constellation('QPSK'), g = gaussian(mulberry32(1));
    const idx = [0, 1, 2, 3];
    check('no noise: decisions are perfect', D.decide(D.channel(idx, q, { ebN0Db: 200, gauss: g }), q).every((v, i) => v === idx[i]), true);
    const rx = D.channel(idx, q, { ebN0Db: 200, phaseDeg: 90, gauss: g });
    check('90° phase offset rotates QPSK symbol 0 onto symbol 1', D.decide(rx, q)[0], 1, 0);
    const rx2 = D.channel([0, 0, 0, 0, 0], q, { ebN0Db: 200, freqOffset: 0.25, gauss: g });
    check('frequency offset of 1/4 cycle per symbol walks round the points 0,1,2,3,0', D.decide(rx2, q).join('') === '01230', true);
    check('noise σ = √(N₀/2), N₀ = 1/(k·E_b/N₀)', D.noiseSigma(q, 10), Math.sqrt(1 / (2 * 10) / 2), 1e-12);
    // the simulated noise has the variance noiseSigma promises
    const n = 100000, c1 = D.constellation('BPSK'), rx3 = D.channel(new Array(n).fill(1), c1, { ebN0Db: 3, gauss: gaussian(mulberry32(8)) });
    let v = 0; for (const [i] of rx3) v += (i - 1) ** 2; v /= n;
    check('channel noise variance per dimension matches', v, D.noiseSigma(c1, 3) ** 2, 0.02);
  }

  mark('digital: BER');
  {
    for (const s of ['BPSK', 'QPSK', '8-PSK', '16-QAM']) {
      const eb = { BPSK: 6, QPSK: 6, '8-PSK': 9, '16-QAM': 9 }[s];
      const sim = D.simulateBer(s, eb, { nBits: 400000, seed: 11 });
      check(`${s} at ${eb} dB: simulated BER matches theory`, sim.ber, D.berTheory(s, eb), 0.08);
      check(`${s}: bit errors ≤ k × symbol errors`, sim.bitErrors <= sim.symErrors * D.constellation(s).k, true);
    }
    check('BPSK at 9.6 dB ≈ 1e-5', D.berTheory('BPSK', 9.6), 1e-5, 0.1);
    check('BPSK and QPSK share a BER curve', D.berTheory('BPSK', 7), D.berTheory('QPSK', 7), 1e-15);
    let mono = true;
    for (const s of D.SCHEMES) for (let e = 0; e < 20; e++) if (D.berTheory(s, e + 1) >= D.berTheory(s, e)) mono = false;
    check('theory BER falls with E_b/N₀', mono, true);
    check('at 10 dB QPSK has the lowest BER of the four', D.SCHEMES.every((s) => D.berTheory('QPSK', 10) <= D.berTheory(s, 10)), true);
    const g8 = D.simulateBer('16-QAM', 10, { nBits: 200000, seed: 2 });
    check('Gray coding: at 10 dB most 16-QAM symbol errors cost one bit', g8.bitErrors / g8.symErrors, 1, 0.06);
    const off = D.simulateBer('8-PSK', 12, { nBits: 60000, seed: 3, phaseDeg: 15 });
    check('a phase offset pushes BER above theory', off.ber > 3 * D.berTheory('8-PSK', 12), true);
    const a = D.simulateBer('QPSK', 6, { seed: 5 }), b = D.simulateBer('QPSK', 6, { seed: 5 });
    check('same seed, same BER result', a.bitErrors, b.bitErrors, 0);
  }

  mark('digital: root-raised-cosine and the matched filter');
  {
    const a = 0.35, h = D.rrcTaps(16, a, 8);
    check('RRC taps have unit energy', h.reduce((s, v) => s + v * v, 0), 1, 1e-12);
    check('RRC peak value 1 − α + 4α/π', D.rootRaisedCosine(0, a), 1 - a + 4 * a / Math.PI, 1e-12);
    check('RRC continuous at t = 1/(4α)', Math.abs(D.rootRaisedCosine(1 / (4 * a) + 1e-7, a) - D.rootRaisedCosine(1 / (4 * a), a)), 0, 1e-5);
    check('RRC is even', D.rootRaisedCosine(0.9, a), D.rootRaisedCosine(-0.9, a), 1e-15);
    // RRC * RRC = RC: zero ISI at the symbol instants (up to the truncation at ±8 symbols)
    const hh = D.convolveCentred(Float64Array.from({ length: h.length }, (_, i) => (i === (h.length - 1) / 2 ? 1 : 0)), h);
    const rc = D.convolveCentred(hh, h), c = (h.length - 1) / 2;
    let isi = 0; for (let k = 1; k <= 6; k++) isi = Math.max(isi, Math.abs(rc[c + 16 * k]), Math.abs(rc[c - 16 * k]));
    check('RRC ∗ RRC is 1 at t = 0', rc[c], 1, 1e-9);
    check('RRC ∗ RRC has (almost) no ISI at other instants', isi, 0, 6e-3);
    check('convolveCentred with a unit impulse returns the input', Math.max(...hh.map((v, i) => Math.abs(v - h[i]))), 0, 1e-15);
    const cons = D.constellation('QPSK'), r = mulberry32(2);
    const idx = Array.from({ length: 400 }, () => Math.floor(r() * 4));
    const clean = D.rrcLink(idx, cons, { ebN0Db: 300, gauss: gaussian(mulberry32(1)) });
    let worst = 0; for (let s = 20; s < 380; s++) worst = Math.max(worst, Math.abs(clean.mfI[s * 16] - cons.points[idx[s]][0]));
    check('matched filter output hits each symbol at its instant', worst, 0, 0.01);
    let v = 0, vr = 0, n = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const zero = new Array(400).fill(0);
      const noisy = D.rrcLink(zero, cons, { ebN0Db: 10, gauss: gaussian(mulberry32(seed)) });
      const ref = D.rrcLink(zero, cons, { ebN0Db: 300, gauss: gaussian(mulberry32(seed)) });
      for (let s = 20; s < 380; s += 2) { v += (noisy.mfI[s * 16] - ref.mfI[s * 16]) ** 2; vr += (noisy.rawI[s * 16] - ref.rawI[s * 16]) ** 2; n++; }
    }
    check('after the matched filter the noise is the constellation’s σ²', v / n, D.noiseSigma(cons, 10) ** 2, 0.1);
    check('without it the noise is σ²/h₀² (the whole sampled band)', vr / v, 1 / clean.h0 ** 2, 0.15);
  }

  mark('digital: sampling instant (waveform receiver)');
  {
    const cons = D.constellation('QPSK'), r = mulberry32(4), idx = Array.from({ length: 300 }, () => Math.floor(r() * 4));
    const clean = D.rrcReceive(idx, cons, { ebN0Db: 300, gauss: gaussian(mulberry32(1)), timing: 0 });
    let e0 = 0; for (let s = 10; s < 290; s++) e0 = Math.max(e0, Math.hypot(clean[s][0] - cons.points[idx[s]][0], clean[s][1] - cons.points[idx[s]][1]));
    check('timing 0, no noise: every sample sits on its symbol', e0, 0, 0.01);
    const off = D.rrcReceive(idx, cons, { ebN0Db: 300, gauss: gaussian(mulberry32(1)), timing: 0.25 });
    let e1 = 0; for (let s = 10; s < 290; s++) e1 = Math.max(e1, Math.hypot(off[s][0] - cons.points[idx[s]][0], off[s][1] - cons.points[idx[s]][1]));
    check('timing 0.25, no noise: neighbours leak in (ISI > 0.1)', e1 > 0.1, true);
    let e = 0, n = 0;
    for (let seed = 1; seed <= 4; seed++) { const s = D.simulateBerWaveform('QPSK', 6, { nBits: 100000, seed }); e += s.bitErrors; n += s.nBits; }
    check('waveform receiver at timing 0: BER matches theory (QPSK, 6 dB)', e / n, D.berTheory('QPSK', 6), 0.05);
    const bers = [0, 0.125, 0.25, 0.375].map((tm) => D.simulateBerWaveform('QPSK', 9, { nBits: 40000, seed: 2, timing: tm }).ber);
    check('BER rises as the sample moves off the eye’s centre', bers.every((b, i) => i === 0 || b >= bers[i - 1]) && bers[3] > 20 * Math.max(bers[0], 1e-5), true);
    const m = D.simulateBerWaveform('8-PSK', 8, { nBits: 9000, seed: 1, timing: -0.2 }), p = D.simulateBerWaveform('8-PSK', 8, { nBits: 9000, seed: 1, timing: 0.2 });
    check('early and late sampling hurt about equally (±0.2 symbol)', m.ber / p.ber, 1, 0.5);
  }

  mark('digital: the added schemes (modem layer)');
  {
    for (const s of ['64-QAM', '256-QAM', 'OOK', '4-ASK']) {
      const c = D.constellation(s);
      const es = c.points.reduce((a, [i, q]) => a + i * i + q * q, 0) / c.points.length;
      check(`${s}: average symbol energy 1`, es, 1, 1e-12);
    }
    const eb = { BPSK: 6, QPSK: 6, '8-PSK': 9, '16-QAM': 9, '64-QAM': 14, '256-QAM': 18, OOK: 9, '4-ASK': 14, DBPSK: 7, 'π/4-DQPSK': 9, 'O-QPSK': 6 };
    for (const s of D.SCHEMES) {
      let e = 0, n = 0;
      for (let seed = 1; seed <= 3; seed++) { const r = D.simulateBerModem(s, eb[s], { nBits: 60000, seed }); e += r.bitErrors; n += r.nBits; }
      const approx = ['64-QAM', '256-QAM', '8-PSK', '4-ASK', '16-QAM'].includes(s);
      check(`${s} at ${eb[s]} dB: waveform modem BER matches theory${approx ? ' (nearest-neighbour approx.)' : ' (exact)'}`, e / n, D.berTheory(s, eb[s]), approx ? 0.2 : 0.15);
    }
    // exact theory against an independent reference (NumPy/SciPy: Cho–Yoon exact M-QAM, and 1.2 M-bit
    // Monte Carlo for 8-PSK and 4-ASK; docs/audit-2026-12.md)
    for (const [s, eb, ref, tol] of [['16-QAM', 0, 0.1410, 2e-3], ['64-QAM', 0, 0.1998, 2e-3], ['256-QAM', 0, 0.2546, 2e-3], ['256-QAM', 6, 0.1411, 2e-3], ['8-PSK', 0, 0.1231, 0.01], ['8-PSK', 6, 0.02068, 0.015], ['4-ASK', 0, 0.2487, 0.005]])
      check(`${s} at ${eb} dB: exact theory matches the independent reference`, D.berTheory(s, eb), ref, tol);
    check('the nearest-neighbour approximation is 30% low for 256-QAM at 0 dB (why the exact curve is drawn)', D.berNearestNeighbour('256-QAM', 0) / D.berTheory('256-QAM', 0), 0.70, 0.02);
    check('…and indistinguishable from exact by 12 dB', D.berNearestNeighbour('256-QAM', 12) / D.berTheory('256-QAM', 12), 1, 0.002);
    { let s = 0; for (const v of D.pskSectorProbs(8, 3)) s += v; check('8-PSK phase density integrates to 1', s, 1, 1e-6); }
    check('Marcum Q₁(0, b) = e^{−b²/2}', D.marcumQ1(0, 1.5), Math.exp(-1.125), 1e-7);
    check('Marcum Q₁(a, 0) = 1', D.marcumQ1(2, 0), 1, 1e-6);
    check('I₀e(0) = 1, I₀e(20) by the asymptotic series', D.besselI0e(0) + Math.abs(D.besselI0e(20) - 0.0897803119), 1, 1e-7);
    check('DBPSK BER is ½ e^{−E_b/N₀}', D.berTheory('DBPSK', 10), 0.5 * Math.exp(-10), 1e-12);
    check('π/4-DQPSK costs about 2.3 dB against QPSK at 10⁻⁵', (() => { let a = 0, b = 0; for (let x = 0; x < 20; x += 0.01) { if (!a && D.berTheory('QPSK', x) < 1e-5) a = x; if (!b && D.berTheory('π/4-DQPSK', x) < 1e-5) b = x; } return b - a; })(), 2.3, 0.15);
    for (const s of ['DBPSK', 'π/4-DQPSK', 'O-QPSK', '256-QAM', 'OOK']) {
      const c = D.constellation(s), bits = D.textToBits('Mod!');
      check(`${s}: text → points → bits round trip`, D.detect(D.encode(bits, c).points, c).slice(0, bits.length) === bits, true);
    }
    const rot = (pts, deg) => pts.map(([a, b]) => { const r = deg * Math.PI / 180; return [a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)]; });
    const bits = D.textToBits('Differential');
    for (const s of ['DBPSK', 'π/4-DQPSK']) { const c = D.constellation(s); check(`${s}: a 70° carrier phase offset changes nothing`, D.detect(rot(D.encode(bits, c).points, 70), c).slice(0, bits.length) === bits, true); }
    const q = D.constellation('QPSK');
    check('…while coherent QPSK breaks at 70°', D.detect(rot(D.encode(bits, q).points, 70), q).slice(0, bits.length) !== bits, true);
    const env = (s) => { const c = D.constellation(s), r = mulberry32(5); let b = ''; for (let i = 0; i < 400; i++) b += r() < 0.5 ? '1' : '0'; const sp = D.shapedPoints(D.encode(b, c).points, { qOffset: c.qOffset }); let mn = Infinity, ms = 0; for (let j = 300; j < sp.I.length - 300; j++) { const v = Math.hypot(sp.I[j], sp.Q[j]); mn = Math.min(mn, v); ms += v * v; } return mn / Math.sqrt(ms / (sp.I.length - 600)); };
    const eq = env('QPSK'), eo = env('O-QPSK'), ed = env('π/4-DQPSK');
    check('envelope: QPSK passes (almost) through zero', eq < 0.1, true);
    check('envelope: O-QPSK and π/4-DQPSK keep well away from zero', eo > 0.3 && ed > 0.15, true);
    const pb = D.passbandPoints(D.encode('1100', D.constellation('O-QPSK')).points, { qOffset: 0.5 });
    check('O-QPSK passband: Q starts half a symbol after I', pb.Q.slice(0, 16).every((v) => v === 0) && pb.I[0] !== 0, true);
  }

  mark('digital: passband signal');
  {
    const c = D.constellation('BPSK'), pb = D.passband([1, 1, 0], c, { sps: 32, cycles: 3, shape: 'rect' });
    check('rectangular BPSK: s = ±cos, constant envelope', pb.s.every((v, j) => Math.abs(Math.abs(v) - Math.abs(Math.cos(2 * Math.PI * 3 * pb.t[j]))) < 1e-12), true);
    check('…and the carrier flips sign at the 1 → 0 change', Math.sign(pb.s[2 * 32]) !== Math.sign(pb.s[2 * 32 - 1]) || Math.abs(pb.s[2 * 32]) > 0.9, true);
    const q = D.constellation('QPSK'), qp = D.passband([0, 2], q, { sps: 32, cycles: 3, shape: 'rect' });
    let pk = 0; for (const v of qp.s) pk = Math.max(pk, Math.abs(v));
    check('QPSK passband peak is the symbol magnitude 1', pk, 1, 1e-3);
    const rc = D.passband([1, 0, 1, 0, 1], c, { sps: 32, shape: 'rc' });
    check('raised-cosine passband: I passes through each symbol at mid-symbol', Math.abs(rc.I[2 * 32 + 16] - 1), 0, 0.02);
  }

  mark('digital: pulse shaping');
  {
    check('raised cosine: 1 at t = 0', D.raisedCosine(0), 1, 1e-12);
    let isi = 0; for (let t = 1; t <= 6; t++) isi = Math.max(isi, Math.abs(D.raisedCosine(t, 0.35)), Math.abs(D.raisedCosine(-t, 0.35)));
    check('raised cosine: zero at other symbol instants (no ISI)', isi, 0, 1e-12);
    check('raised cosine is even', D.raisedCosine(0.7, 0.35), D.raisedCosine(-0.7, 0.35), 1e-15);
    check('continuous at t = 1/(2α), α = 0.35', Math.abs(D.raisedCosine(1 / 0.7 + 1e-7, 0.35) - D.raisedCosine(1 / 0.7, 0.35)), 0, 1e-6);
    const c = D.constellation('16-QAM'), idx = [3, 7, 12, 0, 9, 15, 4, 1];
    const I = D.shapedBaseband(idx, c, 0, { sps: 16, alpha: 0.35, span: 8 });
    let err = 0; idx.forEach((s, n) => { err = Math.max(err, Math.abs(I[n * 16] - c.points[s][0])); });
    check('shaped baseband passes through each symbol at its instant', err, 0, 2e-3);
    const eye = D.eyeTraces(I, 16, { skip: 1, count: 4 });
    check('eye traces are two symbols long', eye.every((t) => t.length === 33), true);
  }
}
