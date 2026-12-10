// Sampling: alias frequency and zones, reconstruction, windowed spectra, the chirp spectrogram.
import * as S from '../../core/sampling.js';
import { fft } from '../../core/special.js';

export function samplingChecks(check, mark) {
  mark('sampling: aliasing');
  check('7 kHz at 8 kHz → 1 kHz', S.aliasFrequency(7, 8), 1, 1e-12);
  check('3 kHz at 8 kHz → itself', S.aliasFrequency(3, 8), 3, 1e-12);
  check('8 kHz at 8 kHz → DC', S.aliasFrequency(8, 8), 0, 1e-12);
  check('13 kHz at 8 kHz → 3 kHz', S.aliasFrequency(13, 8), 3, 1e-12);
  check('exactly f_s/2 stays at f_s/2', S.aliasFrequency(4, 8), 4, 1e-12);
  {
    let inRange = true, periodic = true, mirror = true;
    for (let f = 0; f <= 40; f += 0.37) {
      const a = S.aliasFrequency(f, 8);
      if (a < -1e-12 || a > 4 + 1e-12) inRange = false;
      if (Math.abs(a - S.aliasFrequency(f + 8, 8)) > 1e-9) periodic = false;
      if (Math.abs(a - S.aliasFrequency(Math.abs(8 - f), 8)) > 1e-9) mirror = false;
    }
    check('alias always lands in [0, f_s/2]', inRange, true);
    check('alias is periodic in f_s', periodic, true);
    check('alias is mirrored about f_s/2', mirror, true);
  }
  check('7 kHz at 8 kHz is in Nyquist zone 2', S.nyquistZone(7, 8), 2, 0);
  check('3 kHz at 8 kHz is in zone 1', S.nyquistZone(3, 8), 1, 0);
  check('13 kHz at 8 kHz is in zone 4', S.nyquistZone(13, 8), 4, 0);

  mark('sampling: reconstruction');
  {
    const fs = 8, n0 = -60, N = 160, t = Float64Array.from({ length: 40 }, (_, i) => i * 0.05);
    const rec = (f0) => S.sincInterpolate(Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * f0 * (i + n0) / fs)), fs, n0, t);
    let e1 = 0; rec(7).forEach((v, i) => { e1 = Math.max(e1, Math.abs(v - Math.cos(2 * Math.PI * 1 * t[i]))); });
    check('7 kHz samples reconstruct the 1 kHz alias', e1, 0, 0.05);
    let e2 = 0; rec(3).forEach((v, i) => { e2 = Math.max(e2, Math.abs(v - Math.cos(2 * Math.PI * 3 * t[i]))); });
    check('3 kHz (below Nyquist) reconstructs itself', e2, 0, 0.05);
    const at = S.sincInterpolate([0, 0, 1, 0, 0], 1, 0, [2, 1]);
    check('reconstruction passes through the samples', Math.abs(at[0] - 1) + Math.abs(at[1]), 0, 1e-12);
  }

  mark('sampling: spectra');
  {
    const n = 1024, fs = 8000, k = 100, onBin = new Float64Array(n), offBin = new Float64Array(n);
    for (let i = 0; i < n; i++) { onBin[i] = Math.cos(2 * Math.PI * (k * fs / n) * i / fs); offBin[i] = Math.cos(2 * Math.PI * ((k + 0.5) * fs / n) * i / fs); }
    for (const w of ['rect', 'hann', 'blackman']) check(`${w}: an on-bin full-scale tone reads 0 dB`, S.spectrumDb(onBin, fs, w).db[k], 0, 0.1);
    const far = (w) => S.spectrumDb(offBin, fs, w).db[k + 60];
    check('off-bin tone: Hann leaks far less than rectangular (> 40 dB)', far('rect') - far('hann') > 40, true);
    check('off-bin tone: Blackman leaks less than Hann', far('blackman') < far('hann'), true);
    const sp = S.spectrumDb(onBin, fs, 'hann');
    check('frequency axis spacing f_s/N', sp.f[1] - sp.f[0], fs / n, 1e-12);
    check('one-sided: N/2 + 1 bins up to f_s/2', sp.f.length === n / 2 + 1 && sp.f[n / 2] === fs / 2, true);
    const w = S.windowFn('hann', 8);
    check('Hann window (periodic): 0 at n = 0, 1 at n = N/2, w[n] = w[N − n]', w[0] + Math.abs(w[4] - 1) + Math.abs(w[1] - w[7]) + Math.abs(w[3] - w[5]), 0, 1e-12);
    // the reason for the periodic form: a tone exactly on a bin lands in exactly three bins
    const N = 32, x = Float64Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * 3 * i / N)), hw = S.windowFn('hann', N);
    const re = Float64Array.from(x, (v, i) => v * hw[i]), im = new Float64Array(N);
    fft(re, im);
    const mag = Array.from(re, (r, k) => Math.hypot(r, im[k]));
    check('periodic Hann, tone on bin 3: bins 2, 3, 4 are ½ : 1 : ½', Math.abs(mag[2] / mag[3] - 0.5) + Math.abs(mag[4] / mag[3] - 0.5), 0, 1e-12);
    check('…and every other bin up to N/2 is empty (no leakage)', Math.max(...mag.slice(5, 17), mag[0], mag[1]) / mag[3], 0, 1e-12);
    for (const k of ['hann', 'blackman']) {
      const wv = S.windowFn(k, 64);
      check(`${k}: periodic form matches its cosine series over N (not N − 1)`, wv[16], k === 'hann' ? 0.5 : 0.42 - 0.5 * Math.cos(Math.PI / 2) + 0.08 * Math.cos(Math.PI), 1e-12);
    }
  }

  mark('sampling: chirp spectrogram');
  {
    const fs = 8000, sg = S.spectrogram(S.chirp(0, 20000, 1, fs), fs, { nfft: 128, hop: 64 });
    check('frame count', sg.frames.length, Math.floor((8000 - 128) / 64) + 1, 0);
    // at time t the chirp is at 20 kHz · t, folded into [0, 4 kHz]
    let worst = 0;
    for (const [j, t] of sg.times.entries()) {
      if (j % 7) continue;
      const fr = sg.frames[j]; let best = 0; for (let b = 1; b < fr.length; b++) if (fr[b] > fr[best]) best = b;
      const want = S.aliasFrequency(20000 * t, fs);
      if (want > 200 && want < 3800) worst = Math.max(worst, Math.abs(sg.freqs[best] - want));
    }
    check('spectrogram peak follows the folded chirp frequency (within 2 bins)', worst, 0, 2 * fs / 128);
  }
}
