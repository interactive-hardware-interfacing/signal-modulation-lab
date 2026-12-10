// Golden numbers: what the tabs show at their default settings (and a few teaching set-ups),
// frozen in bench/golden.json. A change here is not necessarily wrong, but it must be on
// purpose: re-freeze with `npm run freeze` and say why in the commit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as M from '../../core/modulation.js';
import { simulateLink } from '../../core/demod.js';
import * as D from '../../core/digital.js';
import * as S from '../../core/sampling.js';
import * as G from '../../core/gfsk.js';
import * as F from '../../core/dft.js';
import * as await_ofdm from '../../core/ofdm.js';
import * as SP from '../../core/spread.js';
import * as TFQ from '../../core/timefreq.js';
import * as SH from '../../core/superhet.js';
import { mulberry32 as rngG, gaussian as gaussG } from '../../core/rng.js';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'golden.json');

export function goldenValues() {
  const g = {};
  const fc = 10000, fm = 1000;
  for (const s of M.SCHEMES) for (const kind of ['sine', 'two-tone', 'square']) {
    const k = (M.INDEX[s] ?? { def: 1 }).def, p = M.params(s, k, kind, fm), L = M.spectrumLines(p, fc);
    g[`analog.${s}.${kind}.rule_bw`] = M.ruleBandwidth(s, k, kind, fm).value;
    g[`analog.${s}.${kind}.bw98`] = M.occupiedBandwidth(L, fc);
    g[`analog.${s}.${kind}.lines`] = L.length;
  }
  // Demodulation tab defaults: f_m = 1 kHz, f_c = 10 kHz, μ = 0.7, SNR 20 dB, seed 1, readout run
  for (const receiver of ['envelope', 'coherent']) {
    const L = simulateLink({ kind: 'sine', fm, fc, mu: 0.7, snrDb: 20, receiver, phiDeg: 0, seed: 1, fs: 65536 * fm / 128, N: 65536 });
    g[`demod.${receiver}.out_snr_db`] = L.outSnrDb;
    g[`demod.${receiver}.gain`] = L.gain;
  }
  // Digital tab defaults: E_b/N0 10 dB, seed 1 (+17 for the BER run), 24 000 bits
  for (const s of ['BPSK', 'QPSK', '8-PSK', '16-QAM']) {
    const r = D.simulateBer(s, 10, { nBits: 24000, seed: 18 });
    g[`digital.${s}.ber_errors_10dB`] = r.bitErrors;
    g[`digital.${s}.ber_theory_10dB`] = D.berTheory(s, 10);
  }
  g['digital.hello_bits'] = D.textToBits('Hello!').length;
  // the schemes added later: theory at 10 dB and the waveform modem's errors over 12 000 bits
  for (const s of ['64-QAM', '256-QAM', 'OOK', '4-ASK', 'DBPSK', 'π/4-DQPSK', 'O-QPSK']) {
    g[`digital.${s}.ber_theory_10dB`] = D.berTheory(s, 10);
    g[`digital.${s}.modem_errors_10dB`] = D.simulateBerModem(s, 10, { nBits: 12000, seed: 18 }).bitErrors;
  }
  // GFSK tab defaults: "Hello world!", BT 0.5, h 1, E_b/N0 14 dB, sample at 50 %, seed 1
  {
    const p = { spb: 64, Rb: 1000, fc: 5000, df: 500, BT: 0.5 };
    g['gfsk.default.bit_errors'] = G.link('Hello world!', { ...p, ebN0Db: 14, offset: 0.5, gauss: gaussG(rngG(14)) }).errors;
    g['gfsk.bw99.bt05'] = G.spectrum(p, { rnd: rngG(5) }).bw99;
    g['gfsk.bw99.fsk'] = G.spectrum({ ...p, BT: Infinity }, { rnd: rngG(5) }).bw99;
  }
  // Demodulation, DSB-SC and SSB through the coherent receiver at the tab's defaults
  for (const scheme of ['DSB-SC', 'SSB']) {
    g[`demod.${scheme}.coherent.out_snr_db`] = simulateLink({ scheme, kind: 'sine', fm, fc, mu: 0.7, snrDb: 20, receiver: 'coherent', phiDeg: 0, seed: 1, fs: 65536 * fm / 128, N: 65536 }).outSnrDb;
  }
  // Digital tab: BER through the waveform receiver at its defaults (12 000 bits, seed 18)
  g['digital.QPSK.waveform_errors_10dB'] = D.simulateBerWaveform('QPSK', 10, { nBits: 12000, seed: 18 }).bitErrors;
  // OFDM tab default and spread-spectrum defaults
  {
    const O = await_ofdm;
    g['ofdm.default.bit_errors'] = O.link({ N: 32, L: 8, scheme: 'QPSK', bits: D.textToBits('Hello Wi-Fi!'), gain: 0, delay: 3, ebN0Db: 20, eq: 'estimated', seed: 1 }).errors;
    g['ofdm.echo.notch_db'] = 20 * Math.log10(Math.min(...O.channelResponse(32, 0.7, 3).map(([a, b]) => Math.hypot(a, b))));
    g['spread.barker11.sum'] = SP.code('barker11').reduce((a, b) => a + b, 0);
    g['spread.dsss.default.errors'] = SP.dsssLink(D.textToBits('Hello GPS!'), { chips: SP.code('barker11'), spc: 4, ebN0Db: 8, jsDb: 3, jamFreq: 0.3, seed: 1 }).errors;
    g['spread.lora.sf8.-10dB.errors'] = SP.loraLink(SP.bitsToChirps(D.textToBits('Hello GPS!'), 8), { SF: 8, snrDb: -10, seed: 1 }).dec.filter((d, i, a) => d !== SP.bitsToChirps(D.textToBits('Hello GPS!'), 8)[i]).length;
  }
  // Time and frequency tab defaults: rect pulse τ = 1 ms; square wave f₀ = 1 kHz
  {
    const S = TFQ.pulseSpectrum('rect', { width: 1 });
    g['timefreq.rect.energy'] = TFQ.energyTime(S.y, S.dt);
    g['timefreq.rect.bw99_kHz'] = TFQ.spanHolding(S.f, Array.from(S.re, (r, i) => r * r + S.im[i] ** 2), 0.99);
    g['timefreq.rect.dur99_ms'] = TFQ.durationHolding(S.t, S.y, 0.99);
    const L = TFQ.periodicLines('square', { f0: 1 });
    g['timefreq.square.lines'] = L.length;
    g['timefreq.square.power_lines'] = L.reduce((s, l) => s + l.mag ** 2, 0);
  }
  // Superhet tab defaults: image preset, 600 kHz, 455 kHz IF, LO above, Q 5, ideal 10 kHz IF filter
  {
    const r = SH.simulate({ noiseDb: -Infinity });
    g['superhet.default.lo_khz'] = r.fLO / 1e3;
    g['superhet.default.image_rejection_db'] = SH.imageRejectionDb(600e3, r.fImage, 5);
    g['superhet.default.image_at_if_db'] = 10 * Math.log10(r.sta.find((s) => s.role === 'image').powerIF / r.wantedIF);
    g['superhet.default.audio_rms'] = Math.sqrt(r.audio.reduce((a, v) => a + v * v, 0) / r.audio.length);
    g['superhet.crowded.ceramic.adjacent_db'] = SH.adjacentRejectionDb(1000e3, 1455e3, 455e3, 5, 10e3, 'ceramic');
    g['superhet.lo_ratio.low_side'] = SH.loRange(455e3, 'low').ratio;
  }
  // FFT tab default: one tone at 3 bins, N = 32
  g['fft.default.amp_k3'] = F.amplitudes(F.dft(F.samples('tone', { N: 32, f: 3 })))[3];
  // Sampling tab default: 7 kHz at 8 kHz
  g['sampling.alias_7_at_8'] = S.aliasFrequency(7, 8);
  return g;
}

export function goldenChecks(check, mark, { freeze = false } = {}) {
  mark('golden numbers');
  const now = goldenValues();
  if (freeze || !existsSync(FILE)) {
    writeFileSync(FILE, JSON.stringify(now, null, 2) + '\n');
    console.log(`froze ${Object.keys(now).length} values to bench/golden.json`);
    return;
  }
  const want = JSON.parse(readFileSync(FILE, 'utf8'));
  for (const [k, v] of Object.entries(want)) check(k, now[k], v, v === 0 ? 1e-12 : 1e-9);
  const added = Object.keys(now).filter((k) => !(k in want));
  check('no new golden keys left unfrozen', added.length, 0, 0);
}
