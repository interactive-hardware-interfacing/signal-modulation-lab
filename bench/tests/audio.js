// Audio clips: lengths, levels, and that what is heard matches what is plotted.
import { analogClip, demodClips, LISTEN, fade, normalize } from '../../core/audio.js';

const envelopeRange = (x, sr, f) => {
  // peak per carrier period, then min and max of those peaks
  const per = Math.round(sr / f), peaks = [];
  for (let i = 2000; i + per < x.length - 2000; i += per) { let p = 0; for (let j = i; j < i + per; j++) p = Math.max(p, Math.abs(x[j])); peaks.push(p); }
  return [Math.min(...peaks), Math.max(...peaks)];
};
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

export function audioChecks(check, mark) {
  mark('audio: analog clips');
  {
    const sr = 48000, a = analogClip('FM', 2, 'sine', sr);
    let pk = 0; for (const v of a) pk = Math.max(pk, Math.abs(v));
    check('2.5 s long', a.length, 120000, 0);
    check('peak ≤ 0.3 (no clipping)', pk <= 0.3 + 1e-6, true);
    check('starts and ends silent (faded)', Math.abs(a[0]) + Math.abs(a[a.length - 1]), 0, 1e-9);
    const [lo, hi] = envelopeRange(analogClip('AM', 0.5, 'sine', sr), sr, LISTEN.fc);
    check('AM μ = 0.5: loudness swings by (1−μ)/(1+μ)', lo / hi, 0.5 / 1.5, 0.05);
    const [flo, fhi] = envelopeRange(a, sr, LISTEN.fc);
    check('FM: constant loudness', flo / fhi, 1, 0.03);
    const quiet = analogClip('AM', 0, 'sine', sr);
    const [qlo, qhi] = envelopeRange(quiet, sr, LISTEN.fc);
    check('unmodulated carrier: steady', qlo / qhi, 1, 0.01);
    check('works at 44.1 kHz too', analogClip('PM', 1, 'two-tone', 44100).length, 110250, 0);
  }

  mark('audio: demodulation clips');
  {
    const opts = { kind: 'sine', mu: 0.7, snrDb: 30, receiver: 'coherent', phiDeg: 0 };
    const d = demodClips(opts, 48000);
    check('carrier at sr/8', d.fc, 6000, 0);
    check('message near 330 Hz', Math.abs(d.fm - 330) < 1, true);
    check('whole even number of message periods in the window', (d.fm * 131072 / 48000) % 2, 0, 1e-9);
    check('all finite', [...d.recovered, ...d.received].every(Number.isFinite), true);
    const d90 = demodClips({ ...opts, phiDeg: 90, snrDb: 200 }, 48000);
    check('φ = 90°: the recovered clip is (nearly) silent', rms(d90.recovered) / rms(d.recovered), 0, 0.02);
    const dlo = demodClips({ ...opts, snrDb: 0 }, 48000), d44 = demodClips(opts, 44100);
    check('noisy channel: recovered clip is louder with noise than the clean one', rms(dlo.recovered) > rms(d.recovered), true);
    check('44.1 kHz: carrier at 5512.5 Hz', d44.fc, 5512.5, 0);
  }

  mark('audio: helpers');
  {
    const x = normalize(new Float32Array([0.1, -0.5, 0.2]), 0.3);
    check('normalize sets the peak', Math.max(...x.map(Math.abs)), 0.3, 1e-6);
    const f = fade(new Float32Array(1000).fill(1), 1000, 100);
    check('fade ramps the first and last 100 samples', f[0] + f[999], 0, 0);
    check('fade leaves the middle alone', f[500], 1, 0);
  }
}
