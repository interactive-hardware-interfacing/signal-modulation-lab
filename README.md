# signal-modulation-lab

Browser simulations for an introduction to communication systems: what AM, FM and other
modulated signals look like, how demodulation and a superheterodyne receiver work, digital
constellations and bit error rate, GFSK, OFDM, spread spectrum, sampling, time and frequency,
and the FFT. One static page with eleven tabs and an About page. No board is needed; everything
runs in the page (hardware labs live in their own repositories). Served from GitHub Pages; plain
ES modules, no build step, no dependencies (KaTeX is vendored).

Live site: https://interactive-hardware-interfacing.github.io/signal-modulation-lab/

A sibling of [intro-emf-lab](https://github.com/interactive-hardware-interfacing/intro-emf-lab):
same look, same conventions (share links, semester-tagged exports, bench + smoke test before
every deploy).

## Tabs

| Tab | What it shows | Method |
| --- | --- | --- |
| Overview | AM, FM and PSK side by side on one carrier: message, carrier and modulated signal in a 3 × 3 grid (from `modulation_comparison.m`), slowed down so every cycle is visible. | Closed form |
| Analog modulation | AM, DSB-SC, SSB, FM and PM of a sine, two-tone or square message: the message, the modulated wave with its envelope, the line spectrum with the 2W / W / Carson bandwidth, the instantaneous frequency. Sideband power, 98% bandwidth, overmodulation warning. Listen: the same modulation moved into the audio band (AM as tremolo, FM as vibrato). | Complex envelope; spectrum by FFT over one message period (FM lines equal \|Jₙ(β)\|) |
| Demodulation | AM, DSB-SC or SSB through additive white Gaussian noise, a front-end band-pass, then an envelope detector or a coherent (product) detector with a phase-error knob. Settable receiver bandwidth B (default 8 kHz) and a choice of quoting the SNR in the receiver band 2B or the message band 2W, with both shown. A dB spectrum of the transmitted and noisy received signal shows where AM, DSB-SC and SSB differ; the output SNR follows γ·μ²P_m/(1+μ²P_m) for AM and γ for DSB-SC and SSB. Received, detector-output and recovered-vs-original traces; measured output SNR against 2μ²P_m/(1+μ²P_m)·SNR·cos²φ; envelope-detector threshold and overmodulation warnings. Listen: received signal, recovered message, original message, with the receiver running at the audio rate. | Periodic window, exact FFT brick-wall filters, seeded noise |
| Superhet | A single-conversion superheterodyne AM receiver at real broadcast-band frequencies (530–1700 kHz, 455 kHz IF): the antenna spectrum with a preselector that tracks the dial, the mixer's difference and sum products, a zoom on the IF before and after the IF filter (mirrored when the LO is above), the audio, and bars for how much of each station got through. Layouts: a strong station on the image, a crowded band, a quiet band. Controls for the IF, LO above or below, preselector Q, ideal or ceramic IF filter and its bandwidth, a tone or wideband program, other stations' level, noise. Listen to the radio output and to the tuned station alone. | 16.384 MHz over 8 ms, exact bin-by-bin filters; mixer as the exact spectral shift (checked against the time-domain product); ideal envelope; per-station accounting from the filter responses |
| Digital modulation | Eleven Gray-coded schemes in four groups: phase (BPSK, QPSK, 8-PSK), QAM (16, 64, 256), amplitude (OOK, 4-ASK) and constant-envelope / differential (DBPSK, π/4-DQPSK, O-QPSK). An I/Q trajectory card shows which schemes pass through zero. Differential schemes decode with no carrier phase. Constellation cloud with decision boundaries and wrong decisions in red; phase and frequency offset. **Send a message**: type text and follow it from ASCII to bits to symbols, through the channel, and back to (possibly garbled) text. A **sampling-instant slider**: every decision goes through the root-raised-cosine waveform and the matched filter, sampled where the student says, so the cloud smears and the BER rises as the sample leaves the eye's centre. The transmitted **passband** signal of the message (rectangular pulses as in `PSK_example.m`, or raised cosine). Transmitted I/Q waveforms, an eye diagram with a matched-filter toggle (root-raised-cosine pulses, so students see what the receive filter does), **BER vs E_b/N₀** with theory curves, a simulated point with a 95% bar, and a one-click measured sweep. | Monte Carlo over 24 000 bits; raised-cosine pulses (α = 0.35) |
| GFSK link | The nRF24L01 / Bluetooth modulation, ported from the EGRE 201 MATLAB demos: a typed message → 8-bit ASCII → NRZ → Gaussian filter (BT) → phase-continuous FM (index h) → noise → quadrature discriminator → bit slicer → received text. A **sample-point slider** moves where in each bit the receiver decides; the discriminator trace marks every sample (wrong ones red, wrong bits shaded) and an eye diagram shows why the edges fail. Spectrum against plain FSK with 99% bandwidths. | Standard Gaussian width σ = √ln2/(2πBT) (−3 dB at BT/T_b); FIR quadrature discriminator |
| OFDM | Wi-Fi's modulation: a typed message on N = 16–64 subcarriers (BPSK to 64-QAM), the overlapping-but-orthogonal subcarrier spectra, one OFDM symbol in time with its cyclic prefix, a two-path echo channel and its \|H[k]\| (true and estimated from a preamble), the constellation before and after the one-tap equalizer, and bit errors per subcarrier. An echo longer than the prefix causes ISI no equalizer can fix. | Unitary IFFT/FFT; preamble channel estimate; equalizer estimated / ideal / none |
| Spread spectrum | **DSSS**: a message spread by Barker-11 or an m-sequence (7–63 chips), a narrowband jammer, the spectrum before and after despreading, the code's autocorrelation, correlator outputs and BER against J/S, with and without spreading. **LoRa**: chirp symbols (SF 7–10) received below the noise, a spectrogram with the ideal chirp path drawn over it, the dechirp + FFT of one symbol, and symbol error rate against SNR. | Correlate-and-sum receiver; dechirp and FFT; Monte Carlo (LoRa curves precomputed and checked by the bench) |
| Sampling and aliasing | A tone (or two) sampled at f_s: samples and their sinc reconstruction, the windowed spectrum the ADC reports, the folding diagram, and a spectrogram of a 0 → 20 kHz chirp bouncing off f_s/2. | Whittaker–Shannon interpolation; 1024-point FFT; short-time FFT |
| Time ↔ Freq | One signal in both domains side by side: a pulse (rectangular, triangular, Gaussian, exponential, sinc) or a periodic signal (sine, two tones, square, pulse train, triangle, sawtooth, AM, FM). Stretch it, delay it or put it on a carrier and watch y(t), \|Y(f)\| and the phase change, with the original drawn faintly behind; a card states the theorem behind each operation with today's numbers. Energy or power in both domains (Parseval), 99% duration and bandwidth, duration × bandwidth. | Pulses: 16 384-point FFT over 64 ms, against the closed-form pairs; periodic: Fourier-series lines from one period |
| FFT | How samples become a spectrum: pick a bin k, multiply the samples by its cosine and sine, add up; the same sum drawn as phasors tip to tail ending at X[k]; the spectrum with that bin highlighted; and back again, the signal rebuilt from its M strongest bins. Signals: tone, tone + harmonic, square, pulse, AM, chirp, tone in noise; N from 8 to 128; windows; leakage and aliasing. | DFT term by term (checked against the FFT), inverse DFT between the samples |
| About | What each tab shows, how its numbers are computed, every equation (typeset with vendored KaTeX), and what to look for. | |

Every view is reproducible from its URL (the **Share** button), noise included: noise is seeded and the
seed is in the link ("New noise" draws another).

**Assignment links.** Set the controls, open "Assignment link (instructors)" at the bottom of
the right panel, type a note and copy the link. Students start from exactly that view with your
note in a banner, and can always go "Back to the starting point". "Lock" also hides the tab bar
and controls (students can still read, listen and export, and can open the full controls).
Everything in a link is treated as untrusted (`app/sanitize.js`): only known keys are kept,
values are length-capped and clamped to the controls' ranges, and the note is plain text with
control, bidi-override and zero-width characters removed, shown with `textContent` only.

**Dark mode.** The **Dark** / **Light** button in the top bar switches themes; the choice is remembered in the browser and
otherwise follows the system setting. It is not part of share or assignment links.

## Running it

Open `index.html` through any static server (ES modules do not load from `file://`):

```
npm run serve          # python3 -m http.server 8000, then open http://localhost:8000
npm test               # node bench/run.js: 989 checks, about 10 s
npm run smoke          # headless Chromium through every tab and control (needs playwright)
npm run verify         # independent re-derivation in NumPy/SciPy (needs both) + browser audit
```

## Tests

`npm test` runs plain node, no dependencies. Each file in `bench/tests/` covers one part:

| File | What it checks |
| --- | --- |
| `special.js` | erfc, Q, Bessel Jₙ against reference values; Σ Jₙ² = 1; FFT (Parseval, inverse); seeded noise statistics |
| `modulation.js` | AM, DSB-SC, SSB, FM, PM spectra against closed forms (FM lines = \|Jₙ(β)\|), envelopes, instantaneous frequency, bandwidth rules, power bookkeeping, every scheme × message |
| `demod.js` | exact filters, noise level before and after the front end, receiver gain cos φ, output SNR against 2μ²P_m/(1+μ²P_m)·SNR, receiver bandwidth and the 2B/2W SNR reference, threshold effect, overmodulation, determinism |
| `digital.js` | unit energy, Gray coding, text → symbols → text for every scheme, channel offsets, BER simulation against theory, exact theory against an independent NumPy/SciPy reference (and how far the nearest-neighbour approximation drifts), raised-cosine ISI, root-raised-cosine matched filter (zero ISI, noise back to σ²); for the added schemes: waveform BER of all eleven against theory, Marcum Q and I₀, differential decoding under a 70° rotation, envelope minima of QPSK vs O-QPSK and π/4-DQPSK, the O-QPSK half-symbol offset |
| `ofdm.js` | IFFT/FFT round trip and power, subcarrier orthogonality, the echo's \|H[k]\|, exact preamble estimate without noise, errors without an equalizer and with an echo longer than the prefix, BER with ideal equalization against theory, cost of estimating the channel |
| `superhet.js` | the frequency plan (LO, image, no aliasing at the extremes), preselector −3 dB width and image rejection, IF filter skirts, adjacent-channel rejection, the mixer's sum and difference lines, the wanted station and its image on one IF bin, the spectral-shift mixer against a time-domain multiplication, per-station IF power against the simulated spectra, IF noise density, recovered audio (level, phase delay, nothing else), sideband trimming by a sharp preselector, treble lost through a narrow IF, listening against the full chain |
| `timefreq.js` | FFT of every pulse against its closed-form pair (also after stretch, delay and carrier), Parseval, Y(0) = area, the scaling, delay (magnitude unchanged, phase slope) and modulation theorems, duration × bandwidth invariant under stretching; square, pulse-train, triangle, AM and FM lines against closed forms; the lines rebuild y(t) after all three operations |
| `spread.js` | Barker and m-sequence autocorrelation, DSSS despreading, ≥ 10× fewer errors with spreading against a jammer, no gain against white noise, BER near the jammer-as-noise approximation, LoRa chirp envelope and exact dechirping, bits ↔ chirps, sensitivity by SF, the precomputed SER table against a live run |
| `sampling.js` | alias frequency (range, periodicity, mirror), zones, sinc reconstruction, window leakage, periodic windows (a tone on a bin fills exactly three Hann bins), chirp spectrogram tracking |
| `dft.js` | slow DFT equals the FFT, terms add up to X[k], conjugate symmetry, Parseval, amplitudes (square-wave harmonics, windows), leakage, aliasing, exact rebuild from every bin |
| `gfsk.js` | Gaussian filter −3 dB at BT/T_b, phase continuity, noiseless round trips for BT 0.3 → ∞, discriminator levels, centre vs edge sampling, spectrum narrowing with BT, determinism |
| `audio.js` | clip lengths and levels, AM loudness swing (1−μ)/(1+μ), FM constant loudness, receiver clip silent at φ = 90° |
| `app.js` | link sanitizing (hostile notes, unknown keys, prototype pollution, long values), URL-state helpers, CSV and export names, plot ticks, theme palettes and contrast, KaTeX rendering of every equation, the report link against the issue forms, every tab listed in both bug forms, on/off settings written to the URL as 1/0, the tab registry, the page skeleton |
| `about.js` | every About equation parses in KaTeX strict mode (the vendored bundle, run under Node), every tab has a complete entry and none is orphaned, the numbers the text quotes are imported from the tabs and cores it describes, nothing it promises is already built |
| `golden.js` | 96 numbers the tabs show at their defaults, frozen in `bench/golden.json` |

### Audit (before each semester)

`npm run verify` runs two things that the everyday tests do not:

- `bench/audit/dump.mjs` + `bench/audit/ref.py`: the lab's numbers for 245 cases (analog line
  spectra and bandwidths, demodulated SNR, every BER curve, the GFSK filter, aliasing, windows,
  the DFT, OFDM with ideal and estimated channels, LoRa symbol errors, DSSS, Fourier pairs, the
  superheterodyne receiver's per-station IF power and audio)
  recomputed from textbook definitions in NumPy/SciPy, sharing no code with the lab.
- `bench/audit/browser.mjs`: on every tab, 20 random settings each reloaded from their own share
  link (every control and readout must come back identical), readouts scanned for NaN, Infinity
  and negative zeros, the time each slider takes to redraw, console errors, the phone layout,
  and hostile assignment links. `SHOTS=folder` also saves light, dark and phone screenshots.

The December 2026 audit and what it changed are in `docs/audit-2026-12.md`.

Options: `--only demod` runs matching sections, `--quiet` prints failures only. If you change a
number on purpose, re-freeze with `npm run freeze` and say why in the commit.

`npm run smoke` drives headless Chromium: every slider to both ends, every toggle, select and
button, the Listen buttons, URL round trips, accessible names, CSV and PNG downloads, the report
link, About-page links, tab switching and reset, keyboard operation, typing in the message box,
assignment links (including a hostile link that tries to inject markup), dark mode, typeset
equations, the audio marking, the GFSK sample-point slider (edge sampling must make more errors
than centre sampling), both modes of the Spread spectrum tab, the grouped top bar fitting on one line (also in DejaVu Sans, the CI runner's wider font), and a 390 px phone layout. Both run in CI before every deploy.

Open items, including tests still to write, are in `docs/open-items.md`.

For the smoke test: `npm install --no-save playwright && npx playwright install chromium`, or set
`CHROME_PATH` to an installed Chrome.

## Layout

```
index.html              the single page
app/
  main.js               boot: builds the Shell from the tab registry
  shell.js              tab bar, controls panel, plot cards, readouts, listen, try-this, URL state, export
  plot.js               small canvas plotter: linear/log axes, lines, stems, points, bands, heat map, legend
  ui.js                 control builders (slider with value, select, segmented buttons, checkbox, text)
  sanitize.js           the gate for everything in a URL: known keys only, capped values, plain-text notes
  theme.js              light / dark theme toggle
  audio.js              Web Audio playback of clips from core/audio.js
  state.js              URL query string <-> state; CSV and download helpers (semester tag in file names)
  version.js            the semester tag
  about.js              the About page: per-tab text and equations (TeX)
  style.css             same palette and type as intro-emf-lab
  tabs/                 one module per tab; tabs/index.js is the registry
core/                   the numerics, no DOM: everything runs under node in the bench
  special.js            erfc, Q, Bessel Jₙ, radix-2 FFT
  rng.js                seeded uniform (mulberry32) and Gaussian sources
  signals.js            messages as sums of cosines: tones, bandwidth W, power, integral, derivative
  modulation.js         complex envelopes for AM/DSB-SC/SSB/FM/PM, traces, line spectrum, bandwidths
  demod.js              the AM link: noise, front-end band-pass, envelope / coherent detector, output SNR
  digital.js            constellations (11 schemes), text <-> bits <-> symbols, differential encoding, channel, decisions, BER theory and simulation, pulse shaping, eye
  sampling.js           alias frequency, Nyquist zone, sinc reconstruction, windows, spectrum in dB, chirp, spectrogram
  gfsk.js               Gaussian filter, GFSK modulator, quadrature discriminator, bit slicer, spectrum
  dft.js                the DFT term by term, amplitudes, inverse DFT between samples, the FFT tab's signals
  ofdm.js               subcarriers, unitary IFFT/FFT, cyclic prefix, echo channel, preamble estimate, one-tap equalizer
  superhet.js           AM superheterodyne: stations, tracking preselector, mixer, IF filter, envelope + AGC, listening
  timefreq.js           pulses and periodic signals, numerical and closed-form transforms, Fourier-series lines, the three operations
  spread.js             PN codes (Barker, m-sequences), DSSS with a jammer, LoRa chirps, dechirp + FFT, SER table
  audio.js              audio clips built from the same numerics
bench/
  run.js                the test runner (`npm test`); also parses every module
  harness.js            check / mark / report
  tests/                one file per part (see Tests)
  golden.json           frozen default-view numbers (`npm run freeze`)
  smoke.mjs             headless-Chromium pass over every tab and control (`npm run smoke`)
  audit/                independent NumPy/SciPy reference and browser audit (`npm run verify`)
.github/ISSUE_TEMPLATE/  issue forms: bug, wrong result, idea, text fix
vendor/katex/           KaTeX 0.16.11 (MIT), as in intro-emf-lab
docs/
  architecture.md       how a tab plugs into the shell, and how to add one
  instructor-guide.md   suggested use in class, and which tab answers which question
  open-items.md         what is left: go-live steps, choices to review, features, tests
.github/workflows/deploy.yml   bench + smoke, then deploy to Pages
```

## Conventions worth knowing

- **Demodulation**: the antenna trace carries noise from the whole simulated band, so it looks
  much worse than the band-passed trace; that contrast is deliberate.
- **Digital** uses E_s = 1 for every constellation; N₀ = 1 / (k · E_b/N₀).
- **Demodulation SNR** can be quoted in 2B (pre-detection, the default) or 2W (textbook
  baseband); the readouts show the same noise in both.
- **Listening** moves things into the audio band: in the Analog tab the carrier is 880 Hz and
  the message 4 Hz, and the FM/PM deviation is multiplied by 10 so the vibrato is audible. The
  page marks this on the button and with a warning badge. In the Demodulation tab the whole
  receiver runs at the audio sample rate on a carrier of f_s/8, to scale.

## Roadmap

- **Double conversion** belongs in a separate demo: it answers the dilemma the Superhet tab
  poses (image rejection against IF selectivity) and deserves its own page.
- **Hardware stays out of this repository.** This lab is the no-hardware simulation, so it works
  for any course level and on any device. Labs with real boards (ESP32 ADC samples over Web
  Serial, a receiver chain on the bench) belong in their own repositories under the Wireless or
  Electronics lab tracks, like the other hardware tools in this organization, and can link here
  for the theory.

Also possible: an FM discriminator and a PLL in the Demodulation tab, ASK and FSK as time-domain
warm-ups before the I/Q plane, and microphone input for the spectrogram.

## Reporting problems

Use **Report** in the lab: it opens the bug form with the current share link and build
tag already filled in. The issue forms in `.github/ISSUE_TEMPLATE/` are:

| Form | For | Label |
| --- | --- | --- |
| Something is broken | blank plots, dead controls, audio, page errors | `bug` |
| A number or plot looks wrong | a readout or curve that disagrees with theory or a measurement | `numerics` |
| Idea for the lab | new controls, plots, tabs | `enhancement` |
| Text, wording or teaching content | typos, unclear labels, Try-this questions, About-page equations | `content` |

Each one asks for the share link, so a report reproduces exactly, noise included. Settled
"looks wrong" reports should end with a new check in `bench/run.js`.

## License

GPL-2.0 (see `LICENSE`), as for the other repositories in this organization.
