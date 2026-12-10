// Spread spectrum: PN codes, processing gain against a jammer, no gain against white noise,
// LoRa chirps and dechirping.
import * as S from '../../core/spread.js';
import { textToBits } from '../../core/digital.js';
import { mulberry32 } from '../../core/rng.js';

const rbits = (n, seed) => { const r = mulberry32(seed); let s = ''; for (let i = 0; i < n; i++) s += r() < 0.5 ? '1' : '0'; return s; };

export function spreadChecks(check, mark) {
  mark('spread spectrum: PN codes');
  for (const [name] of S.CODES) {
    const c = S.code(name), R = S.autocorrelation(c);
    check(`${name}: autocorrelation N in step`, R[0], c.length, 0);
    if (name === 'barker11') check('Barker 11: aperiodic sidelobes at most 1', Math.max(...Array.from({ length: 10 }, (_, t) => Math.abs(c.slice(t + 1).reduce((s, v, n) => s + v * c[n], 0)))), 1, 0);
    else {
      check(`${name}: −1 at every other shift (ideal m-sequence)`, R.slice(1).every((v) => v === -1), true);
      check(`${name}: one more +1 chip than −1`, c.reduce((a, b) => a + b, 0), 1, 0);
    }
  }
  check('m-sequence lengths 2^n − 1', [3, 4, 5, 6].map((n) => S.mSequence(n, [n, n - 1]).length).join() === '7,15,31,63', true);

  mark('spread spectrum: DSSS');
  {
    const bits = textToBits('Hello GPS!'), chips = S.code('barker11');
    const quiet = S.dsssLink(bits, { chips, ebN0Db: 200, jsDb: -200 });
    check('no noise, no jammer: despreading recovers the bits', quiet.errors, 0, 0);
    check('correlator output is ±1 (normalized) with negligible noise', quiet.corr.every((v) => Math.abs(Math.abs(v) - 1) < 1e-6), true);
    let sp = 0, un = 0;
    for (let s = 1; s <= 4; s++) { const b = rbits(2000, s); sp += S.dsssLink(b, { chips, ebN0Db: 30, jsDb: 3, seed: s }).errors; un += S.dsssLink(b, { chips: null, Nc: 11, ebN0Db: 30, jsDb: 3, seed: s }).errors; }
    check('jammer at J/S = +3 dB: spreading cuts errors at least 10×', sp * 10 < un, true);
    let a = 0, u = 0;
    for (let s = 1; s <= 4; s++) { const b = rbits(4000, s + 10); a += S.dsssLink(b, { chips, ebN0Db: 4, jsDb: -200, seed: s }).errors; u += S.dsssLink(b, { chips: null, Nc: 11, ebN0Db: 4, jsDb: -200, seed: s }).errors; }
    check('white noise only: spreading gives no gain (same BER within 25%)', a / u, 1, 0.25);
    let e = 0; for (let s = 1; s <= 6; s++) e += S.dsssLink(rbits(3000, s + 20), { chips: S.code('m31'), spc: 2, ebN0Db: 4, jsDb: 5, seed: s }).errors;
    check('31 chips, J/S 5 dB, E_b/N₀ 4 dB: BER near the jammer-as-noise approximation', e / 18000, S.dsssBerApprox(4, 5, 31), 0.35);
    check('processing gain of 63 chips is 18 dB', 10 * Math.log10(63), 18, 0.01);
  }

  mark('spread spectrum: LoRa');
  {
    for (const SF of [7, 8, 10]) {
      let worst = 0;
      for (const s of [0, 1, 37, (1 << SF) - 1]) { const c = S.chirpSymbol(s, SF); if (S.dechirp(c.re, c.im, SF).symbol !== s) worst++; }
      check(`SF ${SF}: dechirp + FFT finds every symbol exactly without noise`, worst, 0, 0);
    }
    const c = S.chirpSymbol(5, 7);
    check('chirp has constant envelope', c.re.every((v, n) => Math.abs(v * v + c.im[n] ** 2 - 1) < 1e-12), true);
    const d = S.dechirp(c.re, c.im, 7);
    check('dechirped symbol puts all its energy in one bin (M² of M²)', d.power[5], 128 * 128, 1e-9);
    const bits = textToBits('LoRa!');
    check('bits → chirps → bits round trip', S.chirpsToBits(S.bitsToChirps(bits, 9), 9).slice(0, bits.length) === bits, true);
    check('SF 9 at −10 dB SNR (signal below the noise): no symbol errors', S.loraSer(9, -10, { n: 150 }), 0, 0);
    check('SF 7 fails before SF 10 as the SNR drops (at −16 dB)', S.loraSer(7, -16, { n: 150 }) > S.loraSer(10, -16, { n: 100 }), true);
    for (const [sf, i] of [[7, 5], [8, 6], [9, 4], [10, 2]]) {
      const [snr, ser] = S.LORA_SER_TABLE[sf][i];
      check(`precomputed SER table matches a live run (SF ${sf}, ${snr} dB)`, S.loraSer(sf, snr, { n: sf >= 10 ? 80 : 120, seed: 3 }), ser, 1e-4);
    }
    check('more SF, more processing gain: SF 10 still mostly right at −18 dB', S.loraSer(10, -18, { n: 100 }) < 0.2, true);
  }
}
