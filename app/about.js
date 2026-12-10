// The About page: what each tab shows, how its numbers are computed, and the equations.

import { el } from './ui.js';
import { SEMESTER } from './version.js';

export const INFO = {
  overview: {
    what: 'AM, FM and PSK side by side on one carrier and one time axis, from the EGRE 201 MATLAB demo modulation_comparison.m: the message, the carrier, and the modulated signal for each. Slowed down so every carrier cycle is visible (a 40 Hz carrier, a 4 Hz message).',
    how: 'Closed form at 3000 points over 0.5 s. AM is the envelope times the carrier, FM puts β sin(2π f_m t) into the carrier’s phase, and PSK multiplies the carrier by ±1 for each bit.',
    eqs: [
      ['AM, FM and PSK on the same carrier', String.raw`s_{\text{AM}} = \big[1 + \mu\cos(2\pi f_m t)\big]\cos(2\pi f_c t) \qquad s_{\text{FM}} = \cos\!\big(2\pi f_c t + \beta\sin(2\pi f_m t)\big) \qquad s_{\text{PSK}} = \pm\cos(2\pi f_c t)`],
    ],
    look: ['AM changes the carrier’s height, FM the spacing of its cycles, PSK its timing (a 180° flip at each change of bit).', 'Above μ = 1 the AM envelope crosses zero.'],
  },
  fft: {
    what: 'How a block of N samples becomes a spectrum. Pick a bin k: the samples are multiplied by that bin’s cosine and sine and added up; the same sum drawn as N little phasors laid tip to tail ends at X[k]. Doing this for every k gives the spectrum. Going back, the signal is rebuilt from its M strongest bins.',
    how: 'The DFT is computed term by term (the slow way, so every term can be drawn); the bench checks it against the FFT. Amplitudes are one-sided and divided by the window’s sum, so a unit cosine on a bin reads 1 with any window. The rebuild uses the plain (unwindowed) DFT and evaluates the inverse sum between the samples too.',
    eqs: [
      ['The DFT: one correlation per bin', String.raw`X[k] = \sum_{n=0}^{N-1} x[n]\, w[n]\, e^{-j 2\pi k n / N} = \sum_n x[n] w[n] \cos\tfrac{2\pi k n}{N} \; - \; j \sum_n x[n] w[n] \sin\tfrac{2\pi k n}{N}`],
      ['Bin k is the frequency', String.raw`f_k = k\,\frac{f_s}{N}, \qquad k = 0, 1, \dots, N/2`],
      ['Amplitude read from a bin', String.raw`A_k = \frac{2\,|X[k]|}{\sum_n w[n]} \quad (\text{not doubled at } k = 0,\ N/2)`],
      ['Back again: the inverse DFT', String.raw`x[n] = \frac{1}{N}\sum_{k=0}^{N-1} X[k]\, e^{\,j 2\pi k n / N}`],
      ['Why “fast”', String.raw`\text{DFT: } N^2 \text{ multiplications} \qquad \text{FFT: } \tfrac{N}{2}\log_2 N`],
    ],
    look: ['On a bin the phasor chain runs straight out; off it, the chain curls back to nearly nothing.', 'A tone between bins leaks into every bin; a window trades a wider main lobe for much less leakage.', 'A square wave has only odd harmonics, falling as 1/n; rebuilding it shows the Gibbs overshoot at the corners.'],
  },
  analog: {
    what: 'A message m(t) (a sine, two tones, or a square wave to its 7th harmonic) modulates a carrier by AM, DSB-SC, SSB (upper sideband), FM or PM.',
    how: 'Every scheme is written as a complex envelope g(t); the plots, the envelope |g|, the instantaneous frequency and the spectrum all come from it. The spectrum is an FFT of g over exactly one message period, so every line falls on a bin and the amplitudes are exact (FM lines match |Jₙ(β)| to 10⁻⁹ in the bench).',
    eqs: [
      ['Every scheme from its complex envelope g(t)', String.raw`s(t) = \operatorname{Re}\{ g(t)\, e^{j 2\pi f_c t} \} = g_r(t)\cos(2\pi f_c t) - g_i(t)\sin(2\pi f_c t)`],
      ['AM, DSB-SC, SSB', String.raw`g_{\text{AM}} = 1 + \mu\, m(t) \qquad g_{\text{DSB}} = m(t) \qquad g_{\text{SSB}} = m(t) + j\,\hat m(t)`],
      ['FM and PM', String.raw`g_{\text{FM}} = e^{\,j 2\pi \Delta f \int m\,dt},\ \ \Delta f = \beta f_m \qquad g_{\text{PM}} = e^{\,j k_p m(t)}`],
      ['Envelope and instantaneous frequency', String.raw`|g(t)| \qquad f_i(t) = f_c + \frac{1}{2\pi}\frac{d}{dt}\angle g(t)`],
      ['FM with a sine message', String.raw`s(t) = \sum_{n=-\infty}^{\infty} J_n(\beta)\cos\big(2\pi (f_c + n f_m) t\big)`],
      ['Bandwidth', String.raw`B_{\text{AM}} = B_{\text{DSB}} = 2W \qquad B_{\text{SSB}} = W \qquad B_{\text{FM}} \approx 2(\Delta f + W)\ \text{(Carson)}`],
      ['AM power in the sidebands', String.raw`\eta = \frac{\mu^2 \langle m^2 \rangle}{1 + \mu^2 \langle m^2 \rangle} \quad \left(= \tfrac{1}{3} \text{ at } \mu = 1 \text{ for a sine}\right)`],
    ],
    look: ['AM above μ = 1: the envelope crosses zero (overmodulation).', 'DSB-SC: the envelope is |m(t)|, and the phase flips by 180° at every zero crossing.', 'FM at β ≈ 2.405: the carrier line vanishes (the first zero of J₀).'],
  },
  demod: {
    what: 'AM, DSB-SC or SSB (upper sideband) with additive white Gaussian noise passes a front-end band-pass filter (f_c ± B, or f_c to f_c + B for SSB) and then an envelope detector (rectifier and low-pass filter) or a coherent detector (mixer with a local oscillator, then low-pass filter). The spectrum card shows the transmitted lines and the noisy received spectrum in dB, from the EGRE 201 demodulation demo.',
    how: 'The window holds a whole number of message periods and carrier cycles, so the receiver’s filters are exact FFT brick walls (band-pass f_c ± B, low-pass B, with B = 8 f_m), with no delay. The readouts come from a longer run (128 message periods) of the same link so the output SNR is steady; the bench checks it against the coherent-receiver formula to within 0.1 dB.',
    eqs: [
      ['Received signal', String.raw`r(t) = \big[1 + \mu\, m(t)\big]\cos(2\pi f_c t) + n(t)`],
      ['Channel SNR, quoted in the receiver band 2B (default) or the message band 2W', String.raw`\text{SNR}_{2B} = \frac{P_s}{N_0 \cdot 2B}, \qquad \text{SNR}_{2W} = \text{SNR}_{2B} + 10\log_{10}\frac{B}{W}\ \text{dB}, \qquad P_s = \frac{1 + \mu^2\langle m^2\rangle}{2}`],
      ['Envelope detector', String.raw`\hat m(t) \propto \operatorname{LPF}\{ |r(t)| \} - \text{DC}`],
      ['Coherent (product) detector', String.raw`\hat m(t) \propto \operatorname{LPF}\{ 2\, r(t)\cos(2\pi f_c t + \varphi) \} - \text{DC} = \mu\, m(t)\cos\varphi + \text{noise}`],
      ['Coherent receiver output SNR (γ = P_s / N₀B = 2·SNR_2B)', String.raw`\text{AM: } \gamma\,\frac{\mu^2\langle m^2\rangle}{1 + \mu^2\langle m^2\rangle}\cos^2\varphi \qquad \text{DSB-SC: } \gamma\cos^2\varphi \qquad \text{SSB: } \gamma`],
      ['DSB-SC and SSB', String.raw`s_{\text{DSB}} = m(t)\cos(2\pi f_c t) \qquad s_{\text{SSB}} = m(t)\cos(2\pi f_c t) - \hat m(t)\sin(2\pi f_c t)`],
    ],
    look: ['A phase error φ scales the coherent output by cos φ: it vanishes at 90°.', 'The envelope detector matches the coherent one at high SNR and falls apart below a threshold.', 'The signal at the antenna looks hopeless at 10 dB because it carries noise from the whole simulated band; the front-end filter keeps only 2B of it.'],
  },
  digital: {
    what: 'Bits are grouped into symbols and mapped to Gray-coded points of BPSK, QPSK, 8-PSK or 16-QAM (unit average energy). The channel rotates each symbol by a phase and frequency offset and adds complex Gaussian noise; the receiver picks the nearest point.',
    how: 'Every decision (the cloud, the message, the BER) goes through the waveform: root-raised-cosine pulses, the channel, white noise on every sample, and the matched filter, sampled at the chosen instant (0 = the centre of the eye); away from 0 the neighbouring symbols leak in. The passband plot multiplies I and Q by the carrier, with rectangular pulses as in the EGRE 201 PSK demo or raised-cosine pulses. The cloud shows 400 random symbols. The BER point is a Monte Carlo run of 12 000 bits through the same waveform receiver with a 95% error bar (with zero errors, the bar is the rule-of-three upper bound 3/N). “Measure the whole BER curve” runs 60 000 bits at every dB from 0 to 16. The I/Q plot shows raised-cosine pulses (roll-off 0.35). The eye diagram sends root-raised-cosine pulses through the channel with white noise on every sample; with the matched filter on, the receiver applies the same root-raised-cosine, so the pair is a raised cosine (no inter-symbol interference at the sampling instants) and the noise at each instant is exactly the σ the constellation uses. With it off you see the raw waveform: a little ISI and the noise of the whole sampled band.',
    eqs: [
      ['Energy and noise', String.raw`E_s = 1, \quad E_b = \frac{E_s}{k}, \quad N_0 = \frac{1}{k\,(E_b/N_0)}, \quad \sigma = \sqrt{N_0/2}\ \text{per dimension}`],
      ['BPSK and QPSK (exact)', String.raw`P_b = Q\!\left(\sqrt{2E_b/N_0}\right)`],
      ['8-PSK (nearest-neighbour approximation)', String.raw`P_b \approx \tfrac{2}{3}\, Q\!\left(\sqrt{6E_b/N_0}\,\sin\tfrac{\pi}{8}\right)`],
      ['16-QAM (nearest-neighbour approximation)', String.raw`P_b \approx \tfrac{3}{4}\, Q\!\left(\sqrt{0.8\,E_b/N_0}\right)`],
      ['Gaussian tail', String.raw`Q(z) = \tfrac{1}{2}\operatorname{erfc}\!\left(z/\sqrt{2}\right)`],
      ['Root-raised-cosine pulse (transmit and matched receive filter)', String.raw`h(t) = \frac{\sin\big(\pi t(1-\alpha)\big) + 4\alpha t\cos\big(\pi t(1+\alpha)\big)}{\pi t\big(1 - (4\alpha t)^2\big)}, \quad t \text{ in symbols}`],
    ],
    look: ['Gray coding: neighbouring points differ by one bit, so a near miss costs one bit.', 'At the same E_b/N₀, 16-QAM carries twice the bits of QPSK and makes far more errors.', 'A frequency offset spins the cloud into a ring: the receiver must track the carrier.'],
  },
  gfsk: {
    what: 'A typed message goes out as GFSK (the modulation of the nRF24L01 and Bluetooth), ported from the EGRE 201 MATLAB demos: each character becomes 8 ASCII bits, the ±1 bit stream is smoothed by a Gaussian filter, and the smoothed stream sets the carrier frequency, f_c ± Δf. White noise is added; the receiver recovers the instantaneous frequency and samples each bit at a point the student chooses, deciding 1 above f_c and 0 below.',
    how: 'The Gaussian filter has σ = √(ln 2)/(2π BT) bit periods, so its response is −3 dB at B = BT/T_b (the bench checks this; note the MATLAB demos used √(ln 2 / 2), a √2 narrower filter). The phase is the running sum of the instantaneous frequency, so the carrier never jumps. The receiver mixes down with cos and −sin at f_c, low-passes (Blackman windowed sinc, cutoff Δf + R_b), takes the phase step between samples, and low-passes the frequency at R_b. Shown scaled: 1 kbit/s on a 5 kHz carrier, 64 samples per bit. The spectrum is a Welch average over 512 random bits.',
    eqs: [
      ['Bit stream and Gaussian filter', String.raw`m(t) = \sum_k a_k\, \Pi\!\left(\frac{t - kT_b}{T_b}\right),\ a_k = \pm 1, \qquad h(t) = \frac{1}{\sqrt{2\pi}\,\sigma T_b}\, e^{-t^2 / (2\sigma^2 T_b^2)},\ \ \sigma = \frac{\sqrt{\ln 2}}{2\pi\, BT}`],
      ['Instantaneous frequency and the transmitted signal', String.raw`f_i(t) = f_c + \Delta f\,(m * h)(t), \qquad s(t) = \cos\!\left(2\pi \int_0^t f_i(\tau)\, d\tau\right)`],
      ['Modulation index', String.raw`h = \frac{2\Delta f}{R_b} \quad (\text{nRF24L01, Bluetooth: } h \approx 0.32,\ BT = 0.5)`],
      ['Discriminator', String.raw`\hat f(t) = f_c + \frac{1}{2\pi}\frac{d}{dt}\angle\Big(\operatorname{LPF}\{ r(t)\, e^{-j 2\pi f_c t} \}\Big)`],
      ['Bit decision at sample point x (0 = bit start, ½ = centre)', String.raw`\hat a_k = \operatorname{sign}\!\big(\hat f((k + x)\,T_b) - f_c\big)`],
    ],
    look: ['Moving the sample point toward the bit edge: errors appear first on bits whose neighbour is different.', 'Lower BT: narrower spectrum, but a lone 1 or 0 no longer reaches f_c ± Δf, so the eye closes and the safe sampling window shrinks.', 'Plain FSK: the sharp frequency steps spread the spectrum into wide sidelobes.'],
  },
  sampling: {
    what: 'A tone (or two) is sampled at f_s. The page shows the samples, the band-limited signal they describe, the spectrum an ADC would report, where any input frequency lands, and a chirp’s spectrogram.',
    how: 'The reconstruction is Whittaker–Shannon (sinc) interpolation of the samples. The spectrum is a 1024-point FFT with the chosen window, scaled so a full-scale sine reads 0 dB. The spectrogram is a 128-point Hann short-time FFT of a linear chirp from 0 to 20 kHz over 1 s.',
    eqs: [
      ['Measured (alias) frequency, always in [0, f_s/2]', String.raw`f_a = \left| f_0 - f_s \cdot \operatorname{round}\!\left(\frac{f_0}{f_s}\right) \right|`],
      ['Nyquist zone', String.raw`z = \left\lfloor \frac{f_0}{f_s/2} \right\rfloor + 1`],
      ['Band-limited reconstruction', String.raw`\hat x(t) = \sum_n x[n]\, \operatorname{sinc}(f_s t - n)`],
    ],
    look: ['The measured frequency rises, then falls back, every f_s/2: the folding diagram.', 'The chirp bounces off f_s/2 instead of rising past it.', 'A rectangular window smears an off-bin tone across the spectrum; Hann and Blackman keep it local.'],
  },
};

/** One equation: KaTeX when it has loaded, the TeX source as text otherwise. */
function equation(title, tex) {
  const body = el('div', { class: 'eq-tex' });
  if (window.katex) {
    try { window.katex.render(tex, body, { displayMode: true, throwOnError: false, output: 'html' }); } catch { body.textContent = tex; }
  } else {
    body.textContent = tex;
    body.classList.add('eq-fallback');
  }
  return el('div', { class: 'eq' }, el('div', { class: 'eq-title', text: title }), body);
}

export function renderAbout(tabs, go) {
  const page = el('article', { class: 'about-page' });
  page.append(
    el('h1', { text: 'Signals & Modulation Lab' }),
    el('p', { text: 'Browser simulations for an introduction to communication systems: analog modulation, demodulation in noise, digital constellations and bit error rate, a GFSK link (the nRF24L01 and Bluetooth modulation), and sampling. Everything runs in the page; no board is needed. Every view can be shared as a link, and the noise is seeded so a link reproduces exactly what a student saw.' }),
    el('p', { text: `Build: ${SEMESTER}. Exported files carry this tag in their names.` }),
  );
  for (const t of tabs) {
    const info = INFO[t.id];
    const link = el('a', { href: `?tab=${t.id}`, class: 'link', text: 'Open tab →' });
    link.addEventListener('click', (e) => { e.preventDefault(); go(t.id); });
    page.append(el('h2', {}, el('span', { text: t.title }), link));
    if (!info) continue;
    page.append(
      el('h3', { text: 'What it shows' }), el('p', { text: info.what }),
      el('h3', { text: 'How the numbers are computed' }), el('p', { text: info.how }),
      el('h3', { text: 'Equations' }), ...info.eqs.map(([title, tex]) => equation(title, tex)),
      el('h3', { text: 'Look for' }), el('ul', {}, ...info.look.map((l) => el('li', { text: l }))),
    );
  }
  page.append(
    el('h2', { text: 'Coming later' }),
    el('p', { text: 'A superheterodyne receiver (mixing to an intermediate frequency, image frequencies) together with a hardware mode that feeds real ESP32 ADC samples into these plots over Web Serial.' }),
  );
  return page;
}
