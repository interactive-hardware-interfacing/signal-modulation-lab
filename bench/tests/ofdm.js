// OFDM: orthogonality, the transforms, the cyclic prefix against echoes, channel estimation and
// equalization, and BER against theory.
import * as O from '../../core/ofdm.js';
import { textToBits, bitsToBytes, berTheory } from '../../core/digital.js';

export function ofdmChecks(check, mark) {
  mark('OFDM');
  {
    check('N = 32: 30 data subcarriers (DC and N/2 left empty)', O.dataBins(32).length, 30, 0);
    const re = Float64Array.from({ length: 32 }, (_, i) => Math.cos(i)), im = Float64Array.from({ length: 32 }, (_, i) => Math.sin(2 * i));
    const t = O.ifftUnitary(re, im), back = O.fftUnitary(t.re, t.im);
    let e = 0, pf = 0, pt = 0;
    for (let i = 0; i < 32; i++) { e = Math.max(e, Math.abs(back.re[i] - re[i]), Math.abs(back.im[i] - im[i])); pf += re[i] ** 2 + im[i] ** 2; pt += t.re[i] ** 2 + t.im[i] ** 2; }
    check('FFT undoes the inverse FFT', e, 0, 1e-12);
    check('unitary scaling keeps the power', pt, pf, 1e-12);
    let orth = 0; for (let k = 2; k < 30; k++) if (k !== 7) orth = Math.max(orth, O.subcarrierShape(k, 7, 32));
    check('orthogonal: subcarrier 7’s spectrum is zero at every other bin', orth, 0, 1e-12);
    check('…and 1 at its own', O.subcarrierShape(7, 7, 32), 1, 1e-12);
    const H = O.channelResponse(16, 0.5, 2);
    check('echo response: |H[0]| = 1 + g', Math.hypot(...H[0]), 1.5, 1e-12);
    check('echo response: |H| = 1 − g at the notch (k = N/(2d))', Math.hypot(...H[4]), 0.5, 1e-12);
  }
  {
    const bits = textToBits('Hello Wi-Fi!'), txt = (r) => bitsToBytes(r.rxBits.slice(0, bits.length)).map((c) => String.fromCharCode(c)).join('');
    const clean = O.link({ N: 32, L: 8, bits, ebN0Db: 200, gain: 0.8, delay: 5, eq: 'estimated' });
    check('no noise, echo inside the prefix, estimated EQ: message exact', txt(clean) === 'Hello Wi-Fi!' && clean.errors === 0, true);
    let e = 0; clean.Hest.forEach((h, j) => { e = Math.max(e, Math.hypot(h[0] - clean.Htrue[j][0], h[1] - clean.Htrue[j][1])); });
    check('no noise: the preamble estimates H[k] exactly', e, 0, 1e-9);
    const noEq = O.link({ N: 32, L: 8, bits, ebN0Db: 200, gain: 0.8, delay: 5, eq: 'none' });
    check('no equalizer with an echo: errors even without noise', noEq.errors > 0, true);
    const isi = O.link({ N: 32, L: 4, bits, ebN0Db: 200, gain: 0.8, delay: 9, eq: 'ideal' });
    check('echo longer than the prefix: errors even with perfect channel knowledge', isi.isi && isi.errors > 0, true);
    const noCp = O.link({ N: 32, L: 0, bits, ebN0Db: 200, gain: 0, delay: 0, eq: 'estimated' });
    check('no prefix and no echo: still perfect', noCp.errors, 0, 0);
    const a = O.link({ N: 64, L: 16, bits, ebN0Db: 12, seed: 4 }), b = O.link({ N: 64, L: 16, bits, ebN0Db: 12, seed: 4 });
    check('same seed, same received bits', a.rxBits === b.rxBits, true);
    for (const scheme of ['BPSK', 'QPSK', '16-QAM']) {
      let er = 0, n = 0;
      for (let s = 1; s <= 20; s++) { const r = O.link({ N: 64, L: 16, scheme, minSymbols: 30, ebN0Db: scheme === '16-QAM' ? 10 : 6, eq: 'ideal', seed: s }); er += r.errors; n += r.nBits; }
      check(`${scheme} over flat OFDM, perfect channel knowledge: BER matches theory`, er / n, berTheory(scheme, scheme === '16-QAM' ? 10 : 6), 0.2);
    }
    let ee = 0, ei = 0, n = 0;
    for (let s = 1; s <= 12; s++) { ee += O.link({ N: 64, L: 16, minSymbols: 12, ebN0Db: 6, eq: 'estimated', seed: s }).errors; const r = O.link({ N: 64, L: 16, minSymbols: 12, ebN0Db: 6, eq: 'ideal', seed: s }); ei += r.errors; n += r.nBits; }
    check('estimating the channel from one preamble costs something (more errors than ideal)', ee > 2 * ei, true);
  }
}
