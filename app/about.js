// The About page: what each tab shows, how its numbers are computed, and the equations.
// Numbers that the tabs own (sample counts, rates, defaults) are imported from them, so the text
// cannot drift from the code; the bench checks every equation parses and every tab has an entry.
// An equation is [title, TeX, what it says in a sentence or two, [[symbol in TeX, its meaning], ...]].

import { el } from './ui.js';
import { SEMESTER, REPO } from './version.js';
import { T as OV_T, N as OV_N } from './tabs/overview.js';
import { FM as DM_FM, FC as DM_FC, LONG_PERIODS } from './tabs/demod.js';
import { CLOUD_BITS, ALPHA, BER_BITS, SWEEP_BITS, SWEEP_TOP, SWEEP_DEFAULT_TOP } from './tabs/digital.js';
import { RB as GF_RB, FC as GF_FC, SPB as GF_SPB } from './tabs/gfsk.js';
import { NFFT as SP_NFFT, FMAX as SP_FMAX } from './tabs/sampling.js';
import { GRID as TF_GRID } from '../core/timefreq.js';
import { GRID as SH_GRID, DF as SH_DF, BAND as SH_BAND, MU as SH_MU } from '../core/superhet.js';

const k = (v) => `${v / 1000}`;
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'); // 131 072

export const INFO = {
  overview: {
    what: 'AM, FM and PSK side by side on one carrier and one time axis, from the EGRE 201 MATLAB demo modulation_comparison.m: the message, the carrier, and the modulated signal for each. Slowed down so every carrier cycle is visible (a 40 Hz carrier, a 4 Hz message by default).',
    how: `Closed form at ${OV_N} points over ${OV_T} s. AM is the envelope times the carrier, FM puts β sin(2π f_m t) into the carrier’s phase, and PSK multiplies the carrier by ±1 for each bit.`,
    eqs: [
      ['AM, FM and PSK on the same carrier', String.raw`s_{\text{AM}} = \big[1 + \mu\cos(2\pi f_m t)\big]\cos(2\pi f_c t) \qquad s_{\text{FM}} = \cos\!\big(2\pi f_c t + \beta\sin(2\pi f_m t)\big) \qquad s_{\text{PSK}} = \pm\cos(2\pi f_c t)`,
        'The same carrier carries the message three ways. AM scales the carrier’s height with the message, FM adds the message to the carrier’s phase so its cycles bunch up and spread out, and PSK flips the carrier’s sign with each bit.',
        [[String.raw`s_{\text{AM}},\ s_{\text{FM}},\ s_{\text{PSK}}`, 'the three modulated signals'], [String.raw`t`, 'time, in seconds'], [String.raw`f_c`, 'carrier frequency, Hz'], [String.raw`f_m`, 'message frequency, Hz'], [String.raw`\mu`, 'AM modulation index (depth): 0 is no modulation, 1 is the most before the envelope crosses zero'], [String.raw`\beta`, 'FM modulation index: the peak phase swing, in radians'], [String.raw`\pm`, '+ while the current bit is 1, − while it is 0']]],
    ],
    look: ['AM changes the carrier’s height, FM the spacing of its cycles, PSK its timing (a 180° flip at each change of bit).', 'Above μ = 1 the AM envelope crosses zero.'],
  },
  timefreq: {
    what: 'One signal in both domains at once. Pick a single pulse (an energy signal: rectangular, triangular, Gaussian, decaying exponential or sinc, width τ) or a periodic signal (a power signal: sine, two tones, square wave, pulse train, triangle, sawtooth, AM or FM tone, fundamental f₀). Then stretch it, delay it, or multiply it by a carrier, and see what each operation does to the waveform, to |Y(f)| and to the phase, with the original drawn faintly behind.',
    how: `Time in ms, frequency in kHz. A pulse’s spectrum is computed numerically: y(t) is sampled at ${TF_GRID.N / TF_GRID.Tw} kHz over a ${TF_GRID.Tw} ms window (${thousands(TF_GRID.N)} points, at the middle of each interval so a jump falls between samples and a rectangle’s energy and area come out exact), FFT’d, scaled by Δt and phase-corrected for the window’s start, giving X(f) every ${(1000 / TF_GRID.Tw).toFixed(1)} Hz; the closed-form pair, with the same operations applied by the theorems, is drawn dashed on top (the bench checks they agree). A periodic signal’s lines are its Fourier-series coefficients c_n (n = −200 … 200), from an FFT over exactly one period, with the jumps of the square wave and pulse train set to their midpoint; the operations then move and rotate the lines exactly. The time traces are evaluated directly, dense enough for the fastest thing on screen. Energy and power are computed in both domains; widths are the shortest spans holding 99% of the energy (or power). Spectra are two-sided: a real signal’s magnitude is symmetric about f = 0.`,
    eqs: [
      ['Fourier transform pair (energy signals)', String.raw`X(f) = \int_{-\infty}^{\infty} x(t)\, e^{-j2\pi f t}\, dt, \qquad x(t) = \int_{-\infty}^{\infty} X(f)\, e^{\,j2\pi f t}\, df`,
        'The first integral measures how much of each frequency f a pulse contains; the second adds those frequencies back up to rebuild the pulse. This is the pair for pulses, whose energy is finite.',
        [[String.raw`x(t)`, 'the signal as a function of time (t in ms on this tab)'], [String.raw`X(f)`, 'its spectrum: a complex number for each frequency, whose size is how much of f the signal contains and whose angle is the phase'], [String.raw`f`, 'frequency (kHz on this tab); negative f is the mirror half of a two-sided spectrum'], [String.raw`j`, 'the imaginary unit, √−1'], [String.raw`e^{-j2\pi f t}`, 'a complex sinusoid at frequency f: cos(2πft) − j sin(2πft)']]],
      ['Fourier series (period T₀ = 1/f₀)', String.raw`x(t) = \sum_{n} c_n\, e^{\,j2\pi n f_0 t}, \qquad c_n = \frac{1}{T_0}\int_{0}^{T_0} x(t)\, e^{-j2\pi n f_0 t}\, dt`,
        'A signal that repeats every T₀ contains only whole multiples of f₀. Each c_n is the complex amplitude of one of them, and the spectral lines the tab draws are these c_n.',
        [[String.raw`T_0`, 'the period'], [String.raw`f_0`, 'the fundamental frequency, 1/T₀'], [String.raw`n`, 'harmonic number: any integer, negative ones included'], [String.raw`c_n`, 'the coefficient of harmonic n: its magnitude is the line’s height, its angle the line’s phase']]],
      ['The pairs', String.raw`\operatorname{rect}\!\left(\tfrac{t}{\tau}\right) \leftrightarrow \tau \operatorname{sinc}(f\tau), \quad \Lambda\!\left(\tfrac{t}{\tau}\right) \leftrightarrow \tau \operatorname{sinc}^2(f\tau), \quad e^{-\pi (t/\tau)^2} \leftrightarrow \tau\, e^{-\pi (f\tau)^2}, \quad e^{-t/\tau}u(t) \leftrightarrow \frac{\tau}{1 + j2\pi f\tau}, \quad \operatorname{sinc}\!\left(\tfrac{t}{\tau}\right) \leftrightarrow \tau \operatorname{rect}(f\tau)`,
        'The five pulses the tab offers and their closed-form spectra. These are the dashed curves drawn over the FFT result.',
        [[String.raw`\tau`, 'the pulse width set by the slider (ms)'], [String.raw`\leftrightarrow`, '“is a Fourier transform pair with”: time on the left, frequency on the right'], [String.raw`\operatorname{rect}(x)`, 'rectangle: 1 for |x| < ½, 0 outside'], [String.raw`\Lambda(x)`, 'triangle: 1 − |x| for |x| < 1, 0 outside'], [String.raw`\operatorname{sinc}(x)`, 'sin(πx)/(πx), equal to 1 at x = 0'], [String.raw`u(t)`, 'unit step: 0 before t = 0, 1 after']]],
      ['Stretch (time scaling)', String.raw`x(at) \leftrightarrow \frac{1}{|a|}\, X\!\left(\frac{f}{a}\right)`,
        'Squeeze a signal in time by a factor a and its spectrum spreads out by the same factor and drops in height. Duration times bandwidth stays the same.',
        [[String.raw`a`, 'the scale factor: |a| > 1 shortens the signal, |a| < 1 stretches it, a negative a also reverses time'], [String.raw`x(t),\ X(f)`, 'the original signal and its spectrum']]],
      ['Delay (time shift)', String.raw`x(t - t_0) \leftrightarrow X(f)\, e^{-j2\pi f t_0}: \quad |X| \text{ unchanged, phase slope } -360^\circ\, t_0 \text{ per unit } f`,
        'A delay changes no magnitude. It only rotates the phase of each frequency, by an angle that grows in proportion to f, so the phase plot tilts.',
        [[String.raw`t_0`, 'the delay (ms)'], [String.raw`|X|`, 'the magnitude of the spectrum'], [String.raw`e^{-j2\pi f t_0}`, 'a pure phase rotation of −360° · f · t₀ at frequency f']]],
      ['Carrier (modulation)', String.raw`x(t)\cos 2\pi f_c t \leftrightarrow \tfrac{1}{2} X(f - f_c) + \tfrac{1}{2} X(f + f_c)`,
        'Multiplying by a cosine moves the spectrum from around 0 to around +f_c and −f_c, each copy at half height. This is how a modulator moves a message up to its channel.',
        [[String.raw`f_c`, 'the carrier frequency (kHz)'], [String.raw`X(f - f_c)`, 'the original spectrum shifted up to sit around +f_c'], [String.raw`X(f + f_c)`, 'the copy shifted down to sit around −f_c']]],
      ['Parseval', String.raw`\int |x(t)|^2\, dt = \int |X(f)|^2\, df, \qquad \frac{1}{T_0}\int_{T_0} |x(t)|^2\, dt = \sum_n |c_n|^2`,
        'Energy (for a pulse) or average power (for a periodic signal) comes out the same whether it is added up over time or over frequency. The tab computes both sides and shows them as a check.',
        [[String.raw`|x(t)|^2`, 'instantaneous power of the signal'], [String.raw`|X(f)|^2`, 'energy per unit of frequency (the energy spectral density)'], [String.raw`T_0`, 'the period of a periodic signal'], [String.raw`c_n`, 'its Fourier-series coefficients, from the card above']]],
    ],
    look: ['Short in time, wide in frequency: the duration × bandwidth readout does not move when you stretch.', 'A delay leaves |Y(f)| alone and tilts the phase; the steeper the tilt, the longer the delay.', 'A carrier makes two half-height copies at ±f_c: double-sideband AM, as on the Analog tab.', 'Rectangle and sinc swap roles between the two domains (duality); the Gaussian keeps its shape in both.', 'Jumps in time (rectangle, square wave, sawtooth) mean slowly falling spectra (1/f); smoother shapes (triangle) fall as 1/f².'],
  },
  fft: {
    what: 'How a block of N samples becomes a spectrum. Pick a bin k: the samples are multiplied by that bin’s cosine and sine and added up; the same sum drawn as N little phasors laid tip to tail ends at X[k]. Doing this for every k gives the spectrum. Going back, the signal is rebuilt from its M strongest bins.',
    how: 'Windows are in their periodic form (cosine series over N samples, not N − 1), the form for FFT analysis: a tone exactly on a bin then fills exactly three bins with Hann (½, 1, ½) and leaks nowhere else. The DFT is computed term by term (the slow way, so every term can be drawn); the bench checks it against the FFT. Amplitudes are one-sided and divided by the window’s sum, so a unit cosine on a bin reads 1 with any window. The rebuild uses the plain (unwindowed) DFT and evaluates the inverse sum between the samples too.',
    eqs: [
      ['The DFT: one correlation per bin', String.raw`X[k] = \sum_{n=0}^{N-1} x[n]\, w[n]\, e^{-j 2\pi k n / N} = \sum_n x[n] w[n] \cos\tfrac{2\pi k n}{N} \; - \; j \sum_n x[n] w[n] \sin\tfrac{2\pi k n}{N}`,
        'Each bin is a correlation. Multiply the windowed samples by a cosine and a sine that complete exactly k cycles in the block, and add up. A large sum means the block contains that frequency.',
        [[String.raw`x[n]`, 'sample number n of the block, n = 0 … N − 1'], [String.raw`w[n]`, 'the window’s weight for sample n (1 everywhere for a rectangular window)'], [String.raw`N`, 'the number of samples in the block'], [String.raw`k`, 'the bin number: how many cycles the test sinusoid completes in the block'], [String.raw`X[k]`, 'the result for bin k, a complex number: real part from the cosine sum, imaginary part from minus the sine sum'], [String.raw`j`, 'the imaginary unit, √−1']]],
      ['Bin k is the frequency', String.raw`f_k = k\,\frac{f_s}{N}, \qquad k = 0, 1, \dots, N/2`,
        'Bins sit f_s/N apart, so a longer block resolves finer frequency steps. Bins above N/2 repeat the negative frequencies, which is why a one-sided plot stops at N/2.',
        [[String.raw`f_k`, 'the frequency that bin k stands for'], [String.raw`f_s`, 'the sample rate'], [String.raw`N`, 'the block length'], [String.raw`k`, 'the bin number']]],
      ['Amplitude read from a bin', String.raw`A_k = \frac{2\,|X[k]|}{\sum_n w[n]} \quad (\text{not doubled at } k = 0,\ N/2)`,
        'Turns a bin’s raw sum into the amplitude of the cosine that produced it. The 2 accounts for the matching negative-frequency bin, and dividing by the window’s sum undoes the window’s gain.',
        [[String.raw`A_k`, 'the amplitude shown for bin k'], [String.raw`|X[k]|`, 'the magnitude of the DFT result in bin k'], [String.raw`\sum_n w[n]`, 'the sum of the window’s weights (N for a rectangular window)'], [String.raw`k = 0,\ N/2`, 'the DC and Nyquist bins, which have no mirror bin and so are not doubled']]],
      ['Back again: the inverse DFT', String.raw`x[n] = \frac{1}{N}\sum_{k=0}^{N-1} X[k]\, e^{\,j 2\pi k n / N}`,
        'The samples are the sum of all N bins, each one a phasor rotating at its bin’s frequency. Keeping only the M strongest bins in this sum gives the tab’s rebuilt signal.',
        [[String.raw`x[n]`, 'the rebuilt sample n'], [String.raw`X[k]`, 'the DFT result for bin k (no window)'], [String.raw`N`, 'the block length'], [String.raw`\tfrac{1}{N}`, 'the scale factor that pairs with an unscaled forward DFT']]],
      ['Why “fast”', String.raw`\text{DFT: } N^2 \text{ multiplications} \qquad \text{FFT: } \tfrac{N}{2}\log_2 N`,
        'The direct sum takes N multiplications for each of N bins. The FFT halves the block again and again and reuses the partial sums. For N = 1024 that is about 5 thousand multiplications in place of a million.',
        [[String.raw`N`, 'the block length (a power of two)'], [String.raw`\log_2 N`, 'the number of halving stages: 10 for N = 1024']]],
    ],
    look: ['On a bin the phasor chain runs straight out; off it, the chain curls back to nearly nothing.', 'A tone between bins leaks into every bin; a window trades a wider main lobe for much less leakage.', 'A square wave has only odd harmonics, falling as 1/n; rebuilding it shows the Gibbs overshoot at the corners.'],
  },
  analog: {
    what: 'A message m(t) (a sine, two tones, or a square wave to its 7th harmonic) modulates a carrier by AM, DSB-SC, SSB (upper sideband), FM or PM.',
    how: 'Every scheme is written as a complex envelope g(t); the plots, the envelope |g|, the instantaneous frequency and the spectrum all come from it. The spectrum is an FFT of g over exactly one message period, so every line falls on a bin and the amplitudes are exact (FM lines match |Jₙ(β)| to 10⁻⁹ in the bench). When a wide FM or PM signal on a low carrier reaches below 0 Hz, those components fold back onto positive frequencies, as they do for any real signal; the tab warns when more than 0.1% of the power folds.',
    eqs: [
      ['Every scheme from its complex envelope g(t)', String.raw`s(t) = \operatorname{Re}\{ g(t)\, e^{j 2\pi f_c t} \} = g_r(t)\cos(2\pi f_c t) - g_i(t)\sin(2\pi f_c t)`,
        'Any modulated signal is a slowly changing complex function g(t) riding on the carrier. The magnitude of g is the envelope and its angle is the phase. The tab computes every plot from g.',
        [[String.raw`s(t)`, 'the transmitted (real) signal'], [String.raw`g(t)`, 'the complex envelope: everything about the signal except the carrier itself'], [String.raw`g_r,\ g_i`, 'the real and imaginary parts of g: the in-phase (I) and quadrature (Q) components'], [String.raw`f_c`, 'carrier frequency'], [String.raw`\operatorname{Re}\{\cdot\}`, 'take the real part']]],
      ['AM, DSB-SC, SSB', String.raw`g_{\text{AM}} = 1 + \mu\, m(t) \qquad g_{\text{DSB}} = m(t) \qquad g_{\text{SSB}} = m(t) + j\,\hat m(t)`,
        'AM keeps a constant 1 (the carrier) and adds the message, so the envelope traces the message. DSB-SC leaves the carrier out. SSB adds the Hilbert transform in quadrature, which cancels the lower sideband.',
        [[String.raw`m(t)`, 'the message, scaled so its peak is about 1'], [String.raw`\mu`, 'AM modulation index: how deeply the message moves the envelope'], [String.raw`\hat m(t)`, 'the Hilbert transform of the message: the same signal with every frequency shifted by −90°']]],
      ['FM and PM', String.raw`g_{\text{FM}} = e^{\,j 2\pi \Delta f \int m\,dt},\ \ \Delta f = \beta f_m \qquad g_{\text{PM}} = e^{\,j k_p m(t)}`,
        'Both keep |g| = 1 and put the message in the angle. PM uses the message directly as the phase; FM uses its running integral, so the frequency follows the message.',
        [[String.raw`\Delta f`, 'peak frequency deviation: how far the frequency swings from f_c, in Hz'], [String.raw`\beta`, 'FM modulation index, Δf / f_m'], [String.raw`f_m`, 'message frequency'], [String.raw`k_p`, 'PM sensitivity: radians of phase per unit of message, so the peak phase swing for a unit message'], [String.raw`\int m\,dt`, 'the running integral of the message up to time t']]],
      ['Envelope and instantaneous frequency', String.raw`|g(t)| \qquad f_i(t) = f_c + \frac{1}{2\pi}\frac{d}{dt}\angle g(t)`,
        'The two things a receiver can read from a signal: how tall it is, and how fast its phase is turning. An envelope detector outputs the first, an FM discriminator the second.',
        [[String.raw`|g(t)|`, 'the envelope: the signal’s height at time t'], [String.raw`\angle g(t)`, 'the phase of the complex envelope, in radians'], [String.raw`f_i(t)`, 'instantaneous frequency, in Hz'], [String.raw`f_c`, 'carrier frequency']]],
      ['FM with a sine message', String.raw`s(t) = \sum_{n=-\infty}^{\infty} J_n(\beta)\cos\big(2\pi (f_c + n f_m) t\big)`,
        'An FM signal with a sine message is a set of spectral lines spaced f_m apart around the carrier. Bessel functions give their heights, and their powers always add up to the unmodulated carrier’s.',
        [[String.raw`J_n(\beta)`, 'the Bessel function of the first kind, order n: the amplitude of line n'], [String.raw`n`, 'line number: 0 is the carrier, positive above it, negative below'], [String.raw`\beta`, 'FM modulation index'], [String.raw`f_c,\ f_m`, 'carrier and message frequencies']]],
      ['Bandwidth', String.raw`B_{\text{AM}} = B_{\text{DSB}} = 2W \qquad B_{\text{SSB}} = W \qquad B_{\text{FM}} \approx 2(\Delta f + W)\ \text{(Carson)}`,
        'AM and DSB-SC send both sidebands, so they need twice the message bandwidth; SSB needs it once. FM has endless lines in principle, and Carson’s rule gives the band that holds about 98% of the power.',
        [[String.raw`B`, 'the transmitted bandwidth of each scheme'], [String.raw`W`, 'the message bandwidth: its highest frequency'], [String.raw`\Delta f`, 'peak frequency deviation']]],
      ['AM power in the sidebands', String.raw`\eta = \frac{\mu^2 \langle m^2 \rangle}{1 + \mu^2 \langle m^2 \rangle} \quad \left(= \tfrac{1}{3} \text{ at } \mu = 1 \text{ for a sine}\right)`,
        'The share of an AM signal’s power that carries the message; the rest is the carrier. Even at full modulation by a sine, two thirds of the power carries no information.',
        [[String.raw`\eta`, 'power efficiency: sideband power over total power'], [String.raw`\mu`, 'AM modulation index'], [String.raw`\langle m^2 \rangle`, 'the mean square of the message (½ for a unit sine)']]],
    ],
    look: ['AM above μ = 1: the envelope crosses zero (overmodulation).', 'DSB-SC: the envelope is |m(t)|, and the phase flips by 180° at every zero crossing.', 'FM at β ≈ 2.405: the carrier line vanishes (the first zero of J₀).'],
  },
  demod: {
    what: 'AM, DSB-SC or SSB (upper sideband) with additive white Gaussian noise passes a front-end band-pass filter (f_c ± B, or f_c to f_c + B for SSB) and then an envelope detector (rectifier and low-pass filter) or a coherent detector (mixer with a local oscillator, then low-pass filter). The spectrum card shows the transmitted lines and the noisy received spectrum in dB, from the EGRE 201 demodulation demo.',
    how: `The window holds a whole number of message periods and carrier cycles, so the receiver’s filters are exact FFT brick walls (band-pass f_c ± B, low-pass B), with no delay. Shown scaled: f_m = ${k(DM_FM)} kHz on a ${k(DM_FC)} kHz carrier; B is adjustable, 8 kHz (8 f_m) by default. The readouts come from a longer run (${LONG_PERIODS} message periods) of the same link so the output SNR is steady; the bench checks it against the coherent-receiver formula to within 0.06 dB. The noise is seeded, so a shared link reproduces the same noise.`,
    eqs: [
      ['Received signal', String.raw`r(t) = \big[1 + \mu\, m(t)\big]\cos(2\pi f_c t) + n(t)`,
        'What reaches the receiver: the AM signal plus noise. For DSB-SC and SSB, the first term is replaced by the signals on the last card.',
        [[String.raw`r(t)`, 'the received signal'], [String.raw`m(t)`, 'the message'], [String.raw`\mu`, 'AM modulation index'], [String.raw`f_c`, 'carrier frequency'], [String.raw`n(t)`, 'white Gaussian noise, with the same power density N₀ at every frequency']]],
      ['Channel SNR, quoted in the receiver band 2B (default) or the message band 2W', String.raw`\text{SNR}_{2B} = \frac{P_s}{N_0 \cdot 2B}, \qquad \text{SNR}_{2W} = \text{SNR}_{2B} + 10\log_{10}\frac{B}{W}\ \text{dB}, \qquad P_s = \frac{1 + \mu^2\langle m^2\rangle}{2}`,
        'Noise power depends on how wide a band it is measured in, so an SNR has to name its band. The same link reads higher in the message band 2W than in the wider receiver band 2B, by 10 log₁₀(B/W) dB.',
        [[String.raw`P_s`, 'signal power (the carrier has amplitude 1)'], [String.raw`N_0`, 'noise power density, in watts per Hz'], [String.raw`B`, 'receiver bandwidth: the band-pass filter keeps f_c ± B, and the low-pass filter cuts off at B'], [String.raw`W`, 'message bandwidth'], [String.raw`\mu,\ \langle m^2\rangle`, 'modulation index and the mean square of the message']]],
      ['Envelope detector', String.raw`\hat m(t) \propto \operatorname{LPF}\{ |r(t)| \} - \text{DC}`,
        'Rectify, smooth, and take off the constant part, as a diode and a capacitor do. It needs no knowledge of the carrier’s phase, but it only works when a carrier is sent (AM) and the noise is small.',
        [[String.raw`\hat m(t)`, 'the recovered message'], [String.raw`|r(t)|`, 'the rectified received signal'], [String.raw`\operatorname{LPF}\{\cdot\}`, 'low-pass filter with cutoff B'], [String.raw`\text{DC}`, 'the average value, removed so the output is centred on zero'], [String.raw`\propto`, 'proportional to: the overall gain is left out']]],
      ['Coherent (product) detector', String.raw`\hat m(t) \propto \operatorname{LPF}\{ 2\, r(t)\cos(2\pi f_c t + \varphi) \} - \text{DC} = \mu\, m(t)\cos\varphi + \text{noise}`,
        'Multiply by a local copy of the carrier and low-pass. If the local oscillator is off in phase by φ, the output shrinks by cos φ, down to nothing at 90°.',
        [[String.raw`\varphi`, 'phase error between the local oscillator and the incoming carrier'], [String.raw`2\,r(t)\cos(\cdot)`, 'the mixer output, before filtering'], [String.raw`\operatorname{LPF}\{\cdot\}`, 'low-pass filter with cutoff B, which removes the copy at 2f_c'], [String.raw`\mu\, m(t)\cos\varphi`, 'the wanted output']]],
      ['Coherent receiver output SNR (γ = P_s / N₀B = 2·SNR_2B)', String.raw`\text{AM: } \gamma\,\frac{\mu^2\langle m^2\rangle}{1 + \mu^2\langle m^2\rangle}\cos^2\varphi \qquad \text{DSB-SC: } \gamma\cos^2\varphi \qquad \text{SSB: } \gamma`,
        'The audio SNR for a given γ. AM loses the share of its power spent on the carrier (the efficiency η on the Analog tab). DSB-SC and SSB tie when they transmit the same power.',
        [[String.raw`\gamma`, 'signal power over the noise power in a band B wide, P_s / (N₀B)'], [String.raw`\varphi`, 'local-oscillator phase error'], [String.raw`\mu,\ \langle m^2\rangle`, 'modulation index and the mean square of the message']]],
      ['DSB-SC and SSB', String.raw`s_{\text{DSB}} = m(t)\cos(2\pi f_c t) \qquad s_{\text{SSB}} = m(t)\cos(2\pi f_c t) - \hat m(t)\sin(2\pi f_c t)`,
        'The other two transmitted signals. DSB-SC is the message times the carrier with no carrier term. SSB adds a quadrature term that cancels the lower sideband, leaving half the bandwidth.',
        [[String.raw`m(t)`, 'the message'], [String.raw`\hat m(t)`, 'its Hilbert transform (every frequency shifted by −90°)'], [String.raw`f_c`, 'carrier frequency']]],
    ],
    look: ['A phase error φ scales the coherent output by cos φ: it vanishes at 90°.', 'The envelope detector matches the coherent one at high SNR and falls apart below a threshold.', 'The signal at the antenna looks hopeless at 10 dB because it carries noise from the whole simulated band; the front-end filter keeps only 2B of it.'],
  },
  superhet: {
    what: `A single-conversion superheterodyne AM receiver at real broadcast-band frequencies. Stations from ${k(SH_BAND.lo)} to ${k(SH_BAND.hi)} kHz reach the antenna; a preselector (a tuned circuit that follows the dial) passes the wanted one loosely; the mixer multiplies everything by a local oscillator (LO) so the wanted station lands on a fixed intermediate frequency (IF, 455 kHz by default); a sharp IF filter keeps one channel; an envelope detector and AGC give the audio. The layouts put a strong station on the image, crowd the neighbours together, or leave the band quiet.`,
    how: `Sampled at ${SH_GRID.fs / 1e6} MHz over ${(1000 * SH_GRID.N / SH_GRID.fs).toFixed(0)} ms (${thousands(SH_GRID.N)} samples, ${SH_DF} Hz bins). Every carrier, tone, LO and IF is a multiple of ${SH_DF} Hz, so every signal is periodic in the window and every filter is exact bin by bin. The antenna spectrum is built bin by bin; the preselector is a second-order resonator, H(f) = 1/(1 + jQ(f/f₀ − f₀/f)), with its phase; the mixer is the exact spectral shift that a multiplication by cos(2πf_LO t) produces (the bench compares it with the time-domain product); the IF filter is an ideal brick wall or a fourth-order Butterworth-like skirt (zero-phase); the detector takes the magnitude of the analytic IF signal (an ideal envelope detector), low-passes it at B/2, removes the DC and divides by the tuned carrier’s IF level (AGC). Every station is AM with μ = ${SH_MU}. The per-station bars and the IF readouts come from the filter responses alone. Listening synthesizes seconds of the IF signal’s complex envelope from the same gains, with the slow keying and warble applied, and the bench checks it against the full chain; the plots show the ${(1000 * SH_GRID.N / SH_GRID.fs).toFixed(0)} ms snapshot with every key down.`,
    eqs: [
      ['Mixing: a product of cosines is a difference and a sum', String.raw`\cos(2\pi f t)\,\cos(2\pi f_{LO} t) = \tfrac{1}{2}\cos\big(2\pi (f - f_{LO}) t\big) + \tfrac{1}{2}\cos\big(2\pi (f + f_{LO}) t\big)`,
        'Multiplying two cosines gives a cosine at the difference of their frequencies and one at the sum. The receiver keeps the difference, which is how a station at f is moved to the IF.',
        [[String.raw`f`, 'the frequency of an incoming signal'], [String.raw`f_{LO}`, 'the local oscillator’s frequency'], [String.raw`t`, 'time']]],
      ['Local oscillator, above (high-side) or below (low-side) the station', String.raw`f_{LO} = f_{RF} \pm f_{IF}`,
        'To tune a station, set the LO exactly one IF away from it, so the difference frequency falls on the IF filter. The plus sign is high-side injection (LO above the station), the minus sign low-side.',
        [[String.raw`f_{RF}`, 'the carrier frequency of the wanted station'], [String.raw`f_{IF}`, 'the intermediate frequency (455 kHz by default)'], [String.raw`f_{LO}`, 'the local oscillator’s frequency']]],
      ['The image: the other frequency that lands on the IF', String.raw`|f - f_{LO}| = f_{IF} \;\Rightarrow\; f_{image} = |2 f_{LO} - f_{RF}| = f_{RF} \pm 2 f_{IF}`,
        'Two input frequencies sit one IF away from the LO, one on each side. The second one, the image, lands on the IF exactly as the wanted station does.',
        [[String.raw`f_{image}`, 'the image frequency'], [String.raw`f`, 'any input frequency that the mixer moves onto the IF'], [String.raw`\pm`, '+ with the LO above the station, − with it below']]],
      ['Preselector (tracks the dial f₀) and its image rejection', String.raw`H(f) = \frac{1}{1 + jQ\left(\dfrac{f}{f_0} - \dfrac{f_0}{f}\right)}, \qquad \text{IR} = 20\log_{10}\frac{|H(f_0)|}{|H(f_{image})|}`,
        'A tuned circuit ahead of the mixer, centred on the wanted station. Its job is to weaken the image, which is 2 f_IF away, so it can be fairly broad. IR says how many dB weaker the image comes out.',
        [[String.raw`H(f)`, 'the preselector’s complex gain at frequency f'], [String.raw`f_0`, 'its centre frequency, which follows the dial'], [String.raw`Q`, 'quality factor: f₀ divided by the 3 dB bandwidth, so a higher Q is a sharper filter'], [String.raw`\text{IR}`, 'image rejection, in dB']]],
      ['Why the IF is a compromise: the IF filter’s Q, and the LO’s tuning ratio', String.raw`Q_{IF} = \frac{f_{IF}}{B}, \qquad \frac{f_{LO,\max}}{f_{LO,\min}} = \frac{f_{RF,\max} \pm f_{IF}}{f_{RF,\min} \pm f_{IF}}`,
        'A low IF makes the narrow channel filter easy to build (low Q) but leaves the image close to the station; a high IF does the reverse. The second ratio is how far the LO has to tune to cover the band.',
        [[String.raw`Q_{IF}`, 'the quality factor the IF filter needs'], [String.raw`B`, 'the IF filter’s bandwidth: one channel'], [String.raw`f_{RF,\max},\ f_{RF,\min}`, 'the top and bottom of the band being received'], [String.raw`f_{LO,\max},\ f_{LO,\min}`, 'the LO frequencies that tune those two band edges']]],
      ['Envelope detection with AGC (A_c: the tuned carrier at the IF)', String.raw`\hat m(t) = \frac{\operatorname{LPF}_{B/2}\big\{|z_{IF}(t)|\big\} - \overline{|z_{IF}|}}{\mu\, A_c}`,
        'Take the size of the IF signal, low-pass it, subtract its average, and divide by the carrier’s level, so a strong station and a weak one come out equally loud.',
        [[String.raw`z_{IF}(t)`, 'the IF signal in complex (analytic) form, whose magnitude is its envelope'], [String.raw`\operatorname{LPF}_{B/2}`, 'low-pass filter with cutoff B/2'], [String.raw`\overline{|z_{IF}|}`, 'the average of the envelope (its DC part)'], [String.raw`A_c`, 'the tuned carrier’s amplitude at the IF'], [String.raw`\mu`, 'the stations’ modulation index'], [String.raw`\hat m(t)`, 'the recovered audio']]],
    ],
    look: ['The image lands on exactly the same IF frequency as the wanted station: no IF filter can remove it afterwards, only the preselector before the mixer.', 'A higher IF moves the image away (easy to reject) but makes the IF filter’s Q harder to build; that is why AM radios settled on 455 kHz, and why double-conversion receivers exist.', 'With the LO above, the station’s spectrum comes out mirrored at the IF.', 'A wider IF filter lets the neighbours in; a narrower one takes the treble off the station you want (try the wideband program).', 'Too sharp a preselector also trims the wanted station’s sidebands: Q has an upper limit too.'],
  },
  digital: {
    what: 'Bits are grouped into symbols and mapped to Gray-coded points (unit average energy) of one of eleven schemes in four families: phase (BPSK, QPSK, 8-PSK), amplitude and phase (16-, 64- and 256-QAM), amplitude only (OOK and 4-ASK, the simplest radios and remote keyfobs), and constant-envelope or differential (DBPSK and π/4-DQPSK, which need no carrier phase; O-QPSK, the Zigbee modulation, which delays Q by half a symbol so the envelope never passes through zero). The channel rotates each symbol by a phase and frequency offset and adds complex Gaussian noise; the receiver picks the nearest point (for the differential schemes: the nearest phase change).',
    how: `Every decision (the cloud, the message, the BER) goes through the waveform: root-raised-cosine pulses, the channel, white noise on every sample, and the matched filter, sampled at the chosen instant (0 = the centre of the eye); away from 0 the neighbouring symbols leak in. The passband plot multiplies I and Q by the carrier, with rectangular pulses as in the EGRE 201 PSK demo or raised-cosine pulses. The cloud shows ${thousands(CLOUD_BITS)} random bits (${thousands(CLOUD_BITS)}/k symbols). The BER point is a Monte Carlo run of ${thousands(BER_BITS)} bits through the same waveform receiver with a 95% error bar (with zero errors, the bar is the rule-of-three upper bound 3/N). “Measure the whole BER curve” runs ${thousands(SWEEP_BITS)} bits every 2 dB from 0 to ${SWEEP_DEFAULT_TOP} dB (${Object.entries(SWEEP_TOP).map(([sch, t]) => `${t} dB for ${sch}`).join(', ')}). The I/Q plot shows raised-cosine pulses (roll-off ${ALPHA}). The eye diagram sends root-raised-cosine pulses through the channel with white noise on every sample; with the matched filter on, the receiver applies the same root-raised-cosine, so the pair is a raised cosine (no inter-symbol interference at the sampling instants) and the noise at each instant is exactly the σ the constellation uses. With it off you see the raw waveform: a little ISI and the noise of the whole sampled band.`,
    eqs: [
      ['Energy and noise', String.raw`E_s = 1, \quad E_b = \frac{E_s}{k}, \quad N_0 = \frac{1}{k\,(E_b/N_0)}, \quad \sigma = \sqrt{N_0/2}\ \text{per dimension}`,
        'Sets the noise level for a chosen E_b/N₀. Every constellation is scaled to an average symbol energy of 1, so the more bits a symbol carries, the less energy each bit gets.',
        [[String.raw`E_s`, 'average energy per symbol'], [String.raw`E_b`, 'energy per bit'], [String.raw`k`, 'bits per symbol, log₂ M'], [String.raw`N_0`, 'noise power density'], [String.raw`E_b/N_0`, 'the slider’s value as a plain ratio, not in dB'], [String.raw`\sigma`, 'standard deviation of the noise added to each of I and Q']]],
      ['BPSK and QPSK (exact)', String.raw`P_b = Q\!\left(\sqrt{2E_b/N_0}\right)`,
        'The chance that a bit comes out wrong. QPSK is two independent BPSK links, one on I and one on Q, so bit for bit it does exactly as well as BPSK.',
        [[String.raw`P_b`, 'bit error probability (the BER)'], [String.raw`Q(\cdot)`, 'the Gaussian tail probability, defined on the “Gaussian tail” card below'], [String.raw`E_b/N_0`, 'energy per bit over noise density, as a ratio']]],
      ['Square M-QAM and 4-ASK (exact: each axis is a Gray-coded PAM; sum over every level i sent and region j decided, d_H = bits that differ)', String.raw`P_b = \frac{1}{L \log_2 L} \sum_{i} \sum_{j \ne i} d_H(i, j) \left[ Q\!\left(\frac{t_j - a_i}{\sigma}\right) - Q\!\left(\frac{t_{j+1} - a_i}{\sigma}\right) \right]`,
        'Each axis is a row of L evenly spaced levels. For every level sent, add the chance that noise carries it into each other level’s decision region, weighted by the number of bits that mistake gets wrong.',
        [[String.raw`L`, 'levels per axis: √M for square QAM, 4 for 4-ASK'], [String.raw`a_i`, 'the i-th level'], [String.raw`t_j,\ t_{j+1}`, 'the lower and upper thresholds of decision region j (−∞ and +∞ at the two ends)'], [String.raw`d_H(i, j)`, 'Hamming distance: how many bits differ between the labels of levels i and j'], [String.raw`\sigma`, 'noise standard deviation per dimension'], [String.raw`Q(\cdot)`, 'the Gaussian tail probability']]],
      ['8-PSK (exact: integrate the received phase’s density over each decision sector, γ = E_s/N₀)', String.raw`p(\theta) = \frac{e^{-\gamma}}{2\pi} + \frac{\sqrt{\gamma}\cos\theta}{2\sqrt{\pi}}\, e^{-\gamma \sin^2\theta}\, \operatorname{erfc}\!\left(-\sqrt{\gamma}\cos\theta\right), \qquad P_b = \tfrac{1}{3} \sum_{j} d_H(0, j) \int_{\text{sector } j} p(\theta)\, d\theta`,
        'Noise makes the angle of the received point random, with density p(θ). Integrating p over each wrong 45° sector, times the bits that sector gets wrong, gives the exact bit error rate.',
        [[String.raw`\theta`, 'the received point’s angle, measured from the point that was sent'], [String.raw`\gamma`, 'symbol energy over noise density, E_s/N₀ (3 times E_b/N₀ for 8-PSK)'], [String.raw`p(\theta)`, 'probability density of the received angle'], [String.raw`d_H(0, j)`, 'how many of the 3 bits are wrong if the receiver decides on sector j'], [String.raw`\operatorname{erfc}`, 'the complementary error function'], [String.raw`\tfrac{1}{3}`, 'converts wrong bits per symbol to a per-bit rate (3 bits per symbol)']]],
      ['The familiar nearest-neighbour approximations (not drawn: 30% low for 256-QAM at 0 dB, within 1% above about 10 dB)', String.raw`P_b^{\text{M-QAM}} \approx \frac{4}{k}\left(1 - \frac{1}{\sqrt M}\right) Q\!\left(\sqrt{\frac{3k}{M-1}\,\frac{E_b}{N_0}}\right), \qquad P_b^{\text{8-PSK}} \approx \tfrac{2}{3}\, Q\!\left(\sqrt{6E_b/N_0}\,\sin\tfrac{\pi}{8}\right)`,
        'Count only the mistakes for a next-door point. That is accurate at high E_b/N₀, where far misses are rare, and optimistic at low E_b/N₀. The lab draws the exact curves instead.',
        [[String.raw`M`, 'the number of constellation points'], [String.raw`k`, 'bits per symbol, log₂ M'], [String.raw`Q(\cdot)`, 'the Gaussian tail probability'], [String.raw`E_b/N_0`, 'energy per bit over noise density, as a ratio']]],
      ['OOK (exact; threshold half way, E_b = average energy per bit)', String.raw`P_b^{\text{OOK}} = Q\!\left(\sqrt{E_b/N_0}\right)`,
        'On-off keying sends a pulse for a 1 and nothing for a 0, and decides half way between. For the same average energy per bit it needs 3 dB more E_b/N₀ than BPSK.',
        [[String.raw`P_b`, 'bit error probability'], [String.raw`E_b`, 'average energy per bit (the “on” pulse carries 2E_b, the “off” one none)'], [String.raw`N_0`, 'noise power density']]],
      ['DBPSK (exact, differentially coherent detection)', String.raw`P_b = \tfrac{1}{2}\, e^{-E_b/N_0}`,
        'The bit is the change of phase from one symbol to the next, so the receiver needs no carrier phase reference. The price is a little under 1 dB at useful error rates.',
        [[String.raw`P_b`, 'bit error probability'], [String.raw`E_b/N_0`, 'energy per bit over noise density, as a ratio']]],
      ['π/4-DQPSK (exact, Gray coded; Q₁ is the Marcum Q function)', String.raw`P_b = Q_1(a, b) - \tfrac{1}{2} I_0(ab)\, e^{-(a^2+b^2)/2}, \quad a, b = \sqrt{2\tfrac{E_b}{N_0}\left(1 \mp \tfrac{1}{\sqrt2}\right)}`,
        'Two bits ride on each phase change (±45° or ±135°), read by comparing each symbol with the one before. It costs about 2.3 dB against coherent QPSK.',
        [[String.raw`Q_1(a, b)`, 'the Marcum Q function of order 1'], [String.raw`I_0`, 'the modified Bessel function of the first kind, order 0'], [String.raw`a,\ b`, 'the two arguments: a takes the minus sign, b the plus sign'], [String.raw`E_b/N_0`, 'energy per bit over noise density, as a ratio']]],
      ['O-QPSK (exact: the half-symbol delay changes the envelope, not the error rate)', String.raw`P_b = Q\!\left(\sqrt{2E_b/N_0}\right)`,
        'Delaying Q by half a symbol stops I and Q from changing at the same moment, so the signal never passes through zero. Each axis is still a BPSK link, so the error rate is QPSK’s.',
        [[String.raw`P_b`, 'bit error probability'], [String.raw`Q(\cdot)`, 'the Gaussian tail probability'], [String.raw`E_b/N_0`, 'energy per bit over noise density, as a ratio']]],
      ['Gaussian tail', String.raw`Q(z) = \tfrac{1}{2}\operatorname{erfc}\!\left(z/\sqrt{2}\right)`,
        'Q(z) is the probability that a standard Gaussian value exceeds z: the chance that noise pushes a point past a threshold z standard deviations away. Every BER formula above is built from it.',
        [[String.raw`z`, 'the distance to the threshold, in noise standard deviations'], [String.raw`\operatorname{erfc}`, 'the complementary error function']]],
      ['Root-raised-cosine pulse (transmit and matched receive filter)', String.raw`h(t) = \frac{\sin\big(\pi t(1-\alpha)\big) + 4\alpha t\cos\big(\pi t(1+\alpha)\big)}{\pi t\big(1 - (4\alpha t)^2\big)}, \quad t \text{ in symbols}`,
        'The pulse sent for each symbol. With the same filter at the transmitter and the receiver, the pair makes a raised cosine, which is zero at every other symbol’s sampling instant: no inter-symbol interference.',
        [[String.raw`h(t)`, 'the pulse shape (the filter’s impulse response)'], [String.raw`t`, 'time, in symbol periods'], [String.raw`\alpha`, `roll-off: the extra bandwidth beyond the minimum, from 0 (none) to 1 (double). The lab uses ${ALPHA}.`]]],
    ],
    look: ['Gray coding: neighbouring points differ by one bit, so a near miss costs one bit.', 'At the same E_b/N₀, 16-QAM carries twice the bits of QPSK and makes far more errors; each step to 64- and 256-QAM costs roughly another 4 dB.', 'A frequency offset spins the cloud into a ring: the receiver must track the carrier. DBPSK and π/4-DQPSK shrug off a fixed phase offset and pay about 1 and 2.3 dB for it.', 'The I/Q trajectory: QPSK passes through the origin, O-QPSK and π/4-DQPSK go round it (kinder to a power amplifier).'],
  },
  gfsk: {
    what: 'A typed message goes out as GFSK (the modulation of the nRF24L01 and Bluetooth), ported from the EGRE 201 MATLAB demos: each character becomes 8 ASCII bits, the ±1 bit stream is smoothed by a Gaussian filter, and the smoothed stream sets the carrier frequency, f_c ± Δf. White noise is added; the receiver recovers the instantaneous frequency and samples each bit at a point the student chooses, deciding 1 above f_c and 0 below.',
    how: `The Gaussian filter has σ = √(ln 2)/(2π BT) bit periods, so its response is −3 dB at B = BT/T_b (the bench checks this; note the MATLAB demos used √(ln 2 / 2), a √2 narrower filter). The phase is the running sum of the instantaneous frequency, so the carrier never jumps. The receiver mixes down with cos and −sin at f_c, low-passes (Blackman windowed sinc, cutoff Δf + R_b), takes the phase step between samples, and low-passes the frequency at R_b. Shown scaled: ${k(GF_RB)} kbit/s on a ${k(GF_FC)} kHz carrier, ${GF_SPB} samples per bit. The spectrum is a Welch average over 512 random bits.`,
    eqs: [
      ['Bit stream and Gaussian filter', String.raw`m(t) = \sum_k a_k\, \Pi\!\left(\frac{t - kT_b}{T_b}\right),\ a_k = \pm 1, \qquad h(t) = \frac{1}{\sqrt{2\pi}\,\sigma T_b}\, e^{-t^2 / (2\sigma^2 T_b^2)},\ \ \sigma = \frac{\sqrt{\ln 2}}{2\pi\, BT}`,
        'The bits become a ±1 square wave, and the Gaussian filter rounds off its edges before it reaches the frequency modulator. Smoother frequency changes mean a narrower transmitted spectrum.',
        [[String.raw`m(t)`, 'the bit stream as a ±1 waveform'], [String.raw`a_k`, 'bit k as +1 (a 1) or −1 (a 0)'], [String.raw`T_b`, 'bit period, 1/R_b'], [String.raw`\Pi(\cdot)`, 'a rectangular pulse one bit long'], [String.raw`h(t)`, 'the Gaussian filter’s impulse response'], [String.raw`\sigma`, 'the Gaussian’s standard deviation, in bit periods'], [String.raw`BT`, 'the filter’s 3 dB bandwidth times the bit period: lower means more smoothing']]],
      ['Instantaneous frequency and the transmitted signal', String.raw`f_i(t) = f_c + \Delta f\,(m * h)(t), \qquad s(t) = \cos\!\left(2\pi \int_0^t f_i(\tau)\, d\tau\right)`,
        'The smoothed bits push the frequency up and down around the carrier. The phase is the integral of the frequency, so the wave never jumps and its amplitude stays constant.',
        [[String.raw`f_i(t)`, 'instantaneous frequency'], [String.raw`f_c`, 'carrier frequency'], [String.raw`\Delta f`, 'peak frequency deviation'], [String.raw`(m * h)(t)`, 'the bit stream convolved with the Gaussian filter: the smoothed bits'], [String.raw`s(t)`, 'the transmitted signal'], [String.raw`\tau`, 'the integration variable (time from 0 to t)']]],
      ['Modulation index (presets: nRF24L01 h = 0.32, BT = 0.5; Bluetooth LE h = 0.5, BT = 0.5; GSM’s GMSK h = 0.5, BT = 0.3; MSK h = 0.5 without a filter)', String.raw`h = \frac{2\Delta f}{R_b}, \qquad h = \tfrac{1}{2}\ \text{(MSK): the smallest spacing at which the two tones stay orthogonal}`,
        'How far apart the two tones are, compared with the bit rate. It also sets how much the phase advances over one bit: h × 180°.',
        [[String.raw`h`, 'modulation index (not the filter h(t) above)'], [String.raw`\Delta f`, 'peak frequency deviation, so the tones are 2Δf apart'], [String.raw`R_b`, 'bit rate']]],
      ['Discriminator', String.raw`\hat f(t) = f_c + \frac{1}{2\pi}\frac{d}{dt}\angle\Big(\operatorname{LPF}\{ r(t)\, e^{-j 2\pi f_c t} \}\Big)`,
        'Mix the signal down to zero frequency, low-pass it, and measure how fast its phase is turning. That rate is the frequency, which carries the bits.',
        [[String.raw`r(t)`, 'the received signal'], [String.raw`e^{-j 2\pi f_c t}`, 'mixing down by the carrier frequency (the cos and −sin mixers)'], [String.raw`\operatorname{LPF}\{\cdot\}`, 'low-pass filter'], [String.raw`\angle`, 'the phase angle of a complex signal'], [String.raw`\hat f(t)`, 'the recovered instantaneous frequency']]],
      ['Bit decision at sample point x (0 = bit start, ½ = centre)', String.raw`\hat a_k = \operatorname{sign}\!\big(\hat f((k + x)\,T_b) - f_c\big)`,
        'Look at the recovered frequency once in every bit. Above the carrier is a 1, below it is a 0.',
        [[String.raw`\hat a_k`, 'the decision for bit k: +1 or −1'], [String.raw`x`, 'the sample point, as a fraction of the bit period'], [String.raw`k`, 'bit number'], [String.raw`T_b`, 'bit period'], [String.raw`\hat f`, 'the discriminator’s output from the card above']]],
    ],
    look: ['Moving the sample point toward the bit edge: errors appear first on bits whose neighbour is different.', 'Lower BT: narrower spectrum, but a lone 1 or 0 no longer reaches f_c ± Δf, so the eye closes and the safe sampling window shrinks.', 'Plain FSK: the sharp frequency steps spread the spectrum into wide sidelobes.', 'MSK and GMSK: h = ½ makes the phase move exactly ±90° per bit; the Gaussian filter (GMSK) then trims the sidelobes.'],
  },
  ofdm: {
    what: 'OFDM, the modulation of Wi-Fi, LTE and 5G, sends many slow QAM symbols side by side on N subcarriers instead of one fast stream. A typed message fills the subcarriers; an inverse FFT turns them into one time-domain OFDM symbol; a cyclic prefix (a copy of the last L samples) goes in front. The channel adds an echo (a second path, delayed and scaled) and white noise. The receiver drops the prefix, takes the FFT, divides each subcarrier by its channel estimate, and decides.',
    how: 'Complex baseband, N = 16–64 subcarriers with DC and N/2 left empty, FFTs scaled by 1/√N so power is the same in time and frequency. The first OFDM symbol is a known preamble; the receiver estimates Ĥ[k] = Y[k]/X[k] from it, as Wi-Fi does from its training fields. “Ideal” uses the true H[k] instead; “none” skips the equalizer. E_b/N₀ counts only the data subcarriers; the prefix and preamble overheads are not charged. The bench checks that the subcarriers are orthogonal, that the preamble estimate is exact without noise, and that BER with ideal equalization matches single-carrier theory.',
    eqs: [
      ['One OFDM symbol (inverse FFT of the subcarrier points)', String.raw`x[n] = \frac{1}{\sqrt N} \sum_{k=0}^{N-1} X[k]\, e^{\,j 2\pi k n / N}, \quad n = 0, \dots, N-1`,
        'Subcarrier k is a complex sinusoid that completes k cycles in the symbol, scaled by its QAM point. The inverse FFT adds all of them up in one step.',
        [[String.raw`x[n]`, 'time sample n of the OFDM symbol'], [String.raw`X[k]`, 'the QAM point carried by subcarrier k'], [String.raw`N`, 'the number of subcarriers (the FFT size)'], [String.raw`\tfrac{1}{\sqrt N}`, 'scaling that keeps the power equal in time and frequency']]],
      ['Two-path channel and its frequency response', String.raw`h[n] = \delta[n] + g\,\delta[n-d] \quad\Rightarrow\quad H[k] = 1 + g\, e^{-j 2\pi k d / N}`,
        'A direct path plus one echo. In frequency the echo adds to the direct path on some subcarriers and cancels it on others, which gives the channel its ripple and notches.',
        [[String.raw`h[n]`, 'the channel’s impulse response'], [String.raw`\delta[n]`, 'unit impulse: 1 at n = 0, 0 elsewhere'], [String.raw`g`, 'the echo’s gain relative to the direct path'], [String.raw`d`, 'the echo’s delay, in samples'], [String.raw`H[k]`, 'the channel’s complex gain on subcarrier k']]],
      ['With the cyclic prefix (d ≤ L), each subcarrier sees one multiplication', String.raw`Y[k] = H[k]\, X[k] + W[k], \qquad \hat X[k] = \frac{Y[k]}{\hat H[k]}`,
        'While the echo is no longer than the prefix, the channel just multiplies each subcarrier by one complex number. Dividing by that number undoes it: a one-tap equalizer.',
        [[String.raw`Y[k]`, 'what the receiver’s FFT gives on subcarrier k'], [String.raw`W[k]`, 'the noise on subcarrier k'], [String.raw`\hat H[k]`, 'the receiver’s estimate of the channel gain'], [String.raw`\hat X[k]`, 'the equalized point, ready for a decision'], [String.raw`d,\ L`, 'echo delay and prefix length, in samples']]],
      ['Channel estimate from the preamble P[k]', String.raw`\hat H[k] = \frac{Y_{\text{pre}}[k]}{P[k]}`,
        'Send one symbol the receiver already knows. What arrived divided by what was sent is the channel on each subcarrier, along with the noise from that one symbol.',
        [[String.raw`Y_{\text{pre}}[k]`, 'the received preamble on subcarrier k'], [String.raw`P[k]`, 'the known preamble point that was sent'], [String.raw`\hat H[k]`, 'the channel estimate']]],
      ['Subcarrier spacing and symbol time', String.raw`\Delta f = \frac{f_s}{N}, \qquad T_{\text{sym}} = \frac{N + L}{f_s}`,
        'More subcarriers in the same band sit closer together and make each symbol longer. The prefix adds L samples that carry no data.',
        [[String.raw`\Delta f`, 'spacing between neighbouring subcarriers'], [String.raw`f_s`, 'sample rate, which is also the total bandwidth'], [String.raw`N`, 'the number of subcarriers'], [String.raw`L`, 'cyclic prefix length, in samples'], [String.raw`T_{\text{sym}}`, 'the duration of one OFDM symbol with its prefix']]],
    ],
    look: ['Subcarriers near a notch of |H[k]| (where the echo cancels the direct path) come out noisiest after the equalizer.', 'Make the echo longer than the prefix: the constellation smears even with no noise, and no equalizer can fix it.', 'The estimated equalizer does worse than ideal: one noisy preamble is all the receiver knows about the channel.'],
  },
  spread: {
    what: 'Spread spectrum spends far more bandwidth than the data needs, on purpose. DSSS (802.11b Wi-Fi, GPS) multiplies each bit by a fast ±1 code of N_c chips; the receiver multiplies by the same code again and sums over the bit, which collapses the signal back to the narrow band and spreads a narrowband jammer out over the wide one. LoRa sends each symbol as a chirp, a sweep across the band starting at a frequency set by the symbol value; the receiver multiplies by a down-chirp and takes an FFT, so a whole symbol’s energy lands in one bin, and decodes signals well below the noise.',
    how: 'DSSS: Barker-11 (802.11b) or a maximal-length sequence (7, 15, 31 or 63 chips) from a linear feedback shift register, BPSK, a few samples per chip, a sine jammer at a chosen offset and J/S, and a correlate-and-sum receiver. The theory curve treats the jammer as extra Gaussian noise reduced by N_c, which holds when the jammer is narrow and the code long. LoRa: one complex sample per chip, 2^SF chips per symbol, SF 7–10, plain binary mapping (real LoRa adds Gray coding, interleaving and forward error correction). SNR is quoted in the whole band, as LoRa data sheets do. The symbol-error curves are Monte Carlo.',
    eqs: [
      ['DSSS transmit and despread', String.raw`s(t) = b_k\, c(t), \quad c(t) = \pm 1 \text{ chips at } R_c = N_c R_b, \qquad \hat b_k = \operatorname{sign}\!\int_{kT_b}^{(k+1)T_b} r(t)\, c(t)\, dt`,
        'Each bit is multiplied by a fast ±1 code. Multiplying by the same code again at the receiver undoes it, since c² = 1, and adding up over the bit collects its energy.',
        [[String.raw`b_k`, 'bit k, as +1 or −1'], [String.raw`c(t)`, 'the spreading code, a ±1 waveform'], [String.raw`R_c,\ R_b`, 'chip rate and bit rate'], [String.raw`N_c`, 'chips per bit'], [String.raw`r(t)`, 'the received signal'], [String.raw`T_b`, 'bit period'], [String.raw`\hat b_k`, 'the decided bit']]],
      ['Processing gain', String.raw`G_p = \frac{R_c}{R_b} = N_c \qquad (11 \text{ chips} \approx 10.4\ \text{dB},\ 63 \approx 18\ \text{dB})`,
        'How much wider the transmitted band is than the data needs. A narrowband jammer is weakened by this factor after despreading.',
        [[String.raw`G_p`, 'processing gain (10 log₁₀ N_c in dB)'], [String.raw`R_c,\ R_b`, 'chip rate and bit rate'], [String.raw`N_c`, 'chips per bit']]],
      ['Jammer treated as noise after despreading', String.raw`P_b \approx Q\!\left(\sqrt{\frac{2}{N_0/E_b + (J/S)/N_c}}\right)`,
        'Despreading smears the jammer across the whole spread band, so only 1/N_c of its power lands in the bit’s band. There it acts like extra noise.',
        [[String.raw`J/S`, 'jammer power over signal power, as a ratio'], [String.raw`N_0/E_b`, 'the inverse of E_b/N₀'], [String.raw`N_c`, 'chips per bit'], [String.raw`Q(\cdot)`, 'the Gaussian tail probability']]],
      ['m-sequence autocorrelation (period N)', String.raw`R[\tau] = \begin{cases} N, & \tau = 0 \\ -1, & \tau \neq 0 \end{cases}`,
        'A maximal-length sequence matches itself perfectly at zero shift and hardly at all at any other. That lets a receiver find the code’s timing and ignore delayed copies.',
        [[String.raw`R[\tau]`, 'the sum of the ±1 sequence times itself shifted round by τ chips'], [String.raw`\tau`, 'the shift, in chips'], [String.raw`N`, 'the sequence’s period: 7, 15, 31 or 63 chips']]],
      ['LoRa symbol s as a chirp of M = 2^SF chips', String.raw`x_s[n] = \exp\!\left( j 2\pi \left( \frac{n^2}{2M} + \Big(\frac{s}{M} - \frac12\Big) n \right) \right), \quad n = 0, \dots, M-1`,
        'Every symbol is the same upward sweep across the band. The symbol value sets the frequency it starts at, and the sweep wraps round at the top of the band.',
        [[String.raw`x_s[n]`, 'chip n of the chirp for symbol s'], [String.raw`s`, 'the symbol value, 0 … M − 1'], [String.raw`M`, 'chips per symbol, 2^SF'], [String.raw`n`, 'chip number']]],
      ['Dechirp and FFT: the peak bin is the symbol', String.raw`\hat s = \arg\max_k \left| \sum_{n} x_s[n]\, x_0^*[n]\, e^{-j 2\pi k n / M} \right|`,
        'Multiplying by the conjugate of the plain chirp cancels the sweep and leaves a steady tone whose frequency is the symbol value. An FFT then gathers all M chips’ energy into one bin.',
        [[String.raw`x_0^*[n]`, 'the conjugate of the symbol-0 chirp: a down-chirp'], [String.raw`k`, 'FFT bin number'], [String.raw`\arg\max_k`, 'the bin k with the largest magnitude'], [String.raw`\hat s`, 'the decided symbol'], [String.raw`M`, 'chips per symbol']]],
    ],
    look: ['With the jammer on, the received text is ruined without spreading and clean with it, at the same J/S.', 'With white noise only, spreading gives nothing back: the BER curves overlap.', 'Each SF step doubles the symbol time and buys about 2.5 dB of sensitivity.'],
  },
  sampling: {
    what: 'A tone (or two) is sampled at f_s. The page shows the samples, the band-limited signal they describe, the spectrum an ADC would report, where any input frequency lands, and a chirp’s spectrogram.',
    how: `The reconstruction is Whittaker–Shannon (sinc) interpolation of the samples. The spectrum is a ${SP_NFFT}-point FFT with the chosen window (in its periodic form, as for any FFT analysis), scaled so a full-scale sine reads 0 dB. The spectrogram is a 128-point Hann short-time FFT of a linear chirp from 0 to ${SP_FMAX} kHz over 1 s.`,
    eqs: [
      ['Measured (alias) frequency, always in [0, f_s/2]', String.raw`f_a = \left| f_0 - f_s \cdot \operatorname{round}\!\left(\frac{f_0}{f_s}\right) \right|`,
        'Once sampled, a tone cannot be told apart from one shifted by any multiple of f_s. The spectrum shows it at the shift that falls between 0 and f_s/2.',
        [[String.raw`f_a`, 'the frequency the samples appear to contain'], [String.raw`f_0`, 'the true input frequency'], [String.raw`f_s`, 'the sample rate'], [String.raw`\operatorname{round}(\cdot)`, 'round to the nearest whole number']]],
      ['Nyquist zone', String.raw`z = \left\lfloor \frac{f_0}{f_s/2} \right\rfloor + 1`,
        'Numbers the bands f_s/2 wide. Zone 1 runs from 0 to f_s/2, where nothing aliases. A tone in an even zone comes out with its spectrum mirrored; in an odd zone it comes out the right way round.',
        [[String.raw`z`, 'the Nyquist zone number'], [String.raw`f_0`, 'the input frequency'], [String.raw`f_s`, 'the sample rate'], [String.raw`\lfloor \cdot \rfloor`, 'round down to a whole number']]],
      ['Band-limited reconstruction', String.raw`\hat x(t) = \sum_n x[n]\, \operatorname{sinc}(f_s t - n)`,
        'Each sample contributes one sinc pulse, which is 1 at its own sample time and 0 at every other. Their sum is the one signal below f_s/2 that passes through all the samples.',
        [[String.raw`\hat x(t)`, 'the reconstructed signal'], [String.raw`x[n]`, 'sample number n'], [String.raw`\operatorname{sinc}(x)`, 'sin(πx)/(πx)'], [String.raw`f_s t - n`, 'time measured in sample periods from sample n']]],
    ],
    look: ['The measured frequency rises, then falls back, every f_s/2: the folding diagram.', 'The chirp bounces off f_s/2 instead of rising past it.', 'A rectangular window smears an off-bin tone across the spectrum; Hann and Blackman keep it local.'],
  },
};

/** A symbol in a variable list: inline KaTeX when it has loaded, the TeX source as text otherwise. */
function symbol(tex) {
  const s = el('dt', { class: 'eq-sym' });
  if (window.katex) {
    try { window.katex.render(tex, s, { displayMode: false, throwOnError: false, output: 'html' }); } catch { s.textContent = tex; }
  } else {
    s.textContent = tex;
    s.classList.add('eq-sym-fallback');
  }
  return s;
}

/** One equation card: title, the equation (KaTeX when it has loaded, the TeX source as text
 * otherwise), what it says, and what each symbol stands for. */
function equation(title, tex, why, vars = []) {
  const body = el('div', { class: 'eq-tex' });
  if (window.katex) {
    try { window.katex.render(tex, body, { displayMode: true, throwOnError: false, output: 'html' }); } catch { body.textContent = tex; }
  } else {
    body.textContent = tex;
    body.classList.add('eq-fallback');
  }
  return el('div', { class: 'eq' },
    el('div', { class: 'eq-title', text: title }),
    body,
    why ? el('p', { class: 'eq-why', text: why }) : null,
    vars.length ? el('dl', { class: 'eq-vars', 'aria-label': 'Symbols' }, ...vars.flatMap(([sym, meaning]) => [symbol(sym), el('dd', { text: meaning })])) : null);
}

/** Sections after the tabs: conventions, checks, simplifications, source. */
const GENERAL = [
  {
    id: 'conventions', title: 'Conventions used throughout',
    items: [
      'Frequencies in Hz, kHz or MHz as the tab says; times in s or ms. Angles in degrees on the controls, radians in the equations.',
      'Every SNR says what it is measured in. The Demodulation tab quotes the channel SNR in the receiver band 2B (or, as a textbook does, the message band 2W). The digital tabs use E_b/N₀, energy per bit over noise density. The Spread spectrum tab quotes LoRa’s SNR in the whole band, as data sheets do.',
      'Spectra are drawn one-sided, as a spectrum analyser shows them, except on the Time ↔ Freq tab, which is two-sided on purpose. Spectral lines are cosine amplitudes; dB plots say what 0 dB means.',
      'Theory curves are exact unless the equation’s title says “approximation”. Every simulated point comes from the same waveform path the plots show, not from a shortcut.',
      'Noise is seeded. A shared link reproduces exactly the view it was copied from, noise included; the Reset button and a new seed give a fresh draw.',
      'Where a tab is shown scaled (a 5 kHz GFSK carrier, a 20 kHz AM carrier), it says so beside the controls and gives the real numbers.',
    ],
  },
  {
    id: 'checks', title: 'How the numbers are checked',
    items: [
      'A numerics bench (`npm test`) runs several hundred checks against closed forms: Bessel lines, Carson’s rule, BER theory, the Nyquist criterion, Parseval, the mixer’s products, and so on. A golden file holds the numbers every tab shows at its defaults, so a change that moves one is noticed.',
      'A browser test drives every tab, control, export and link in headless Chromium, and a second browser run reloads random settings from their own share links and reads every readout back.',
      'An independent reference in NumPy and SciPy, sharing no code with the lab, recomputes 245 of its numbers from textbook definitions.',
    ],
  },
  {
    id: 'simplifications', title: 'Deliberate simplifications',
    items: [
      'SSB is upper sideband only.',
      'The Demodulation and Superhet tabs use exact (zero-phase, brick-wall) filters where a radio would use real ones, so that what you see is the modulation, not the filter; the Superhet tab offers a ceramic-filter shape for comparison.',
      'The DSSS theory curve treats a jammer as Gaussian noise after despreading; the simulated points show where that holds.',
      'LoRa is the chirp and the dechirp only: no Gray coding, interleaving, forward error correction or sync preamble, so its curves sit a little below a real LoRa radio’s.',
      'OFDM charges E_b/N₀ to the data subcarriers only; the prefix and preamble overheads are not counted against it.',
      'The receivers know the carrier frequency and symbol timing (apart from the offsets you dial in): there is no synchronization loop.',
      'Hardware stays out of this lab. It is the no-board simulation, usable at any level; labs with real boards live in their own repositories in this organization and can link here for the theory.',
    ],
  },
];

export function renderAbout(tabs, go) {
  const page = el('article', { class: 'about-page' });
  const tabLink = (t, text) => { const a = el('a', { href: `?tab=${t.id}`, class: 'link', text }); a.addEventListener('click', (e) => { e.preventDefault(); go(t.id); }); return a; };
  page.append(
    el('h1', { text: 'Signals & Modulation Lab' }),
    el('p', { text: 'Browser simulations for an introduction to communication systems: analog modulation, demodulation in noise, a superheterodyne AM receiver, digital constellations and bit error rate, a GFSK link (the nRF24L01 and Bluetooth modulation), OFDM, spread spectrum (DSSS and LoRa), sampling, time and frequency views, and the FFT. Everything runs in the page; no board is needed. Every view can be shared as a link, and the noise is seeded so a link reproduces exactly what a student saw.' }),
    el('p', { text: `Build: ${SEMESTER}. Exported files carry this tag in their names.` }),
  );
  // contents: the tabs in their top-bar groups, then the general sections
  const nav = el('nav', { class: 'about-nav', 'aria-label': 'On this page' });
  const groups = new Map();
  for (const t of tabs) { const g = t.group ?? 'Other'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
  for (const [g, ts] of groups) nav.append(el('div', { class: 'about-nav-group' }, el('span', { class: 'about-nav-label', text: g }), ...ts.map((t) => el('a', { href: `#about-${t.id}`, text: t.short ?? t.title }))));
  nav.append(el('div', { class: 'about-nav-group' }, el('span', { class: 'about-nav-label', text: 'Also' }), ...GENERAL.map((sec) => el('a', { href: `#about-${sec.id}`, text: sec.title })), el('a', { href: '#about-source', text: 'Source and reporting' })));
  page.append(nav);
  for (const t of tabs) {
    const info = INFO[t.id];
    page.append(el('h2', { id: `about-${t.id}` }, el('span', {}, el('span', { class: 'about-group', text: t.group ?? '' }), el('span', { text: t.title })), tabLink(t, 'Open tab →')));
    if (!info) continue;
    page.append(
      el('h3', { text: 'What it shows' }), el('p', { text: info.what }),
      el('h3', { text: 'How the numbers are computed' }), el('p', { text: info.how }),
      el('h3', { text: 'Equations' }), ...info.eqs.map((eq) => equation(...eq)),
      el('h3', { text: 'Look for' }), el('ul', {}, ...info.look.map((l) => el('li', { text: l }))),
    );
  }
  for (const sec of GENERAL) page.append(el('h2', { id: `about-${sec.id}`, text: sec.title }), el('ul', {}, ...sec.items.map((l) => el('li', { text: l }))));
  page.append(
    el('h2', { id: 'about-source', text: 'Source, licence and reporting' }),
    el('p', {}, el('span', { text: 'The lab is plain ES modules with no build step, GPL-2.0, at ' }), el('a', { href: REPO, class: 'link', target: '_blank', rel: 'noopener', text: REPO.replace('https://', '') }), el('span', { text: '. Equations are typeset by KaTeX (MIT licence), shipped with the page so nothing is fetched from elsewhere.' })),
    el('p', { text: 'Something wrong or unclear? The Report button at the top opens an issue form with a link to the exact view you were looking at. Instructors: the Assignment link panel under the exports makes a link that starts students at a chosen view with a note.' }),
  );
  return page;
}
