// Dump the lab's own numbers for a grid of cases; ref.py recomputes them independently.
// Usage (from the repo root): node bench/audit/dump.mjs > bench/audit/lab.json && python3 bench/audit/ref.py
const R = new URL('../../core/', import.meta.url).href;
const M = await import(R + 'modulation.js'), Dm = await import(R + 'demod.js'), D = await import(R + 'digital.js');
const G = await import(R + 'gfsk.js'), S = await import(R + 'sampling.js'), F = await import(R + 'dft.js');
const O = await import(R + 'ofdm.js'), SP = await import(R + 'spread.js'), TF = await import(R + 'timefreq.js'), SH = await import(R + 'superhet.js');
const out = {};
// 1. analog spectra, occupied and rule bandwidths
out.analog = [];
for (const [scheme, k] of [['AM', 0.6], ['AM', 1.2], ['DSB-SC', 1], ['SSB', 1], ['FM', 0.5], ['FM', 2], ['FM', 5], ['PM', 1.5], ['PM', 4]])
  for (const kind of ['sine', 'two-tone', 'square']) {
    const p = M.params(scheme, k, kind, 1000), lines = M.spectrumLines(p, 20000);
    out.analog.push({ scheme, k, kind, fm: 1000, fc: 20000, lines: lines.map((l) => [l.f, l.amp]), occ98: M.occupiedBandwidth(lines, 20000), rule: M.ruleBandwidth(scheme, k, kind, 1000).value, sbf: M.sidebandFraction(scheme, k, kind, 1000) });
  }
// 2. demod: the lab's own simulated output SNR and its theory, for a few cases (8 seeds averaged)
out.demod = [];
for (const [scheme, mu, rx] of [['AM', 0.6, 'coherent'], ['DSB-SC', 1, 'coherent'], ['SSB', 1, 'coherent'], ['AM', 0.6, 'envelope']])
  for (const snr of [5, 15, 25]) {
    let acc = 0;
    for (let seed = 1; seed <= 8; seed++) acc += Dm.simulateLink({ scheme, kind: 'sine', fm: 1000, fc: 20000, mu, snrDb: snr, receiver: rx, fs: 256000, N: 16384, seed, B: 8000 }).outSnrDb;
    out.demod.push({ scheme, mu, rx, snr, sim: acc / 8, theory: Dm.coherentOutputSnrDb('sine', 1000, mu, snr, { B: 8000, ref: 8000, scheme }) });
  }
// 3. BER theory curves
out.ber = {};
for (const s of D.SCHEMES) out.ber[s] = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20].map((x) => D.berTheory(s, x));
// 4. GFSK taps
out.gfsk = [0.3, 0.5].map((BT) => ({ BT, spb: 16, taps: Array.from(G.gaussianTaps(16, BT)) }));
// 5. sampling
out.alias = [[3, 10], [7, 10], [12, 10], [15, 10], [26, 10], [5, 10], [10, 10], [0.5, 1]].map(([f, fs]) => [f, fs, S.aliasFrequency(f, fs), S.nyquistZone(f, fs)]);
out.windows = Object.fromEntries(S.WINDOWS.map(([w]) => [w, Array.from(S.windowFn(w, 16))]));
// 6. DFT
const x = F.samples('square', { N: 16, f: 2 });
{ const X = F.dft(x); out.dft = { x: Array.from(x), re: Array.from(X.re), im: Array.from(X.im) }; }
// 7. OFDM BER with ideal equalization, QPSK, and with the estimate
// per-seed counts: errors within one frame share one channel estimate, so they are correlated and
// the uncertainty must come from the spread between seeds, not from the total count
const ofdm = (eq, eb) => { const per = []; for (let s = 1; s <= 100; s++) { const r = O.link({ N: 64, L: 16, scheme: 'QPSK', minSymbols: 40, ebN0Db: eb, eq, seed: s }); per.push([r.errors, r.nBits]); } return per; };
out.ofdm = [4, 6, 8].map((eb) => ({ eb, ideal: ofdm('ideal', eb), est: ofdm('estimated', eb) }));
// 8. LoRa SER table
out.lora = SP.LORA_SER_TABLE;
// 9. DSSS approximation
out.dsss = [[4, 5, 31], [8, 3, 11], [10, 10, 63]].map(([e, j, n]) => [e, j, n, SP.dsssBerApprox(e, j, n)]);
// 10. time-frequency closed forms
out.tf = TF.PULSES.map(([id]) => ({ id, X: [0, 0.3, 0.75, 1.6].map((f) => TF.pulseTransform(id, f, { width: 1 })) }));
// 11. superheterodyne: per-station IF power (analytic accounting) and the recovered audio
out.superhet = [
  { preset: 'image', dial: 600e3, fIF: 455e3, side: 'high', Q: 5, ifShape: 'ideal', ifBw: 10e3 },
  { preset: 'image', dial: 600e3, fIF: 455e3, side: 'high', Q: 1.5, ifShape: 'ceramic', ifBw: 12e3 },
  { preset: 'crowded', dial: 1000e3, fIF: 455e3, side: 'high', Q: 5, ifShape: 'ceramic', ifBw: 10e3 },
  { preset: 'crowded', dial: 1000e3, fIF: 455e3, side: 'low', Q: 20, ifShape: 'ideal', ifBw: 22e3 },
  { preset: 'quiet', dial: 1000e3, fIF: 700e3, side: 'high', Q: 5, ifShape: 'ideal', ifBw: 9e3, program: 'wide' },
  { preset: 'image', dial: 880e3, fIF: 262.5e3, side: 'low', Q: 8, ifShape: 'ceramic', ifBw: 8e3 },
].map((c) => {
  const r = SH.simulate({ ...c, noiseDb: -Infinity });
  const st = SH.stations(c.preset, { program: c.program ?? 'tone' }).map((s) => {
    const k = SH.CONTENT[s.content];
    let pk = 0; for (let i = 0; i < 8000; i++) { const t = i / 8000 / 125; let v = 0; for (const { f, a } of k.tones) v += a * Math.cos(2 * Math.PI * f * t); pk = Math.max(pk, Math.abs(v)); }
    return { f: s.f, A: s.A, tones: k.tones.map(({ f, a }) => [f, a * SH.MU / pk]) };
  });
  return { ...c, stations: st, fLO: r.fLO, powerIF: r.sta.map((s) => s.powerIF), audio: Array.from(r.audio), tAudio: Array.from(r.tAudio), agcRef: r.agcRef };
});
console.log(JSON.stringify(out));
