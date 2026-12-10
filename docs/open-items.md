# Open items

What is left, roughly in the order it should happen. Items that are decisions rather than work
are marked **decide**.

## Timeline

Functionality testing with TAs now (spring 2027 deployment, at least three months out); an
accessibility audit (WCAG 2.1 AA) once TA testing is done, before students use it.

## 1. Getting it live

- [ ] Push to `interactive-hardware-interfacing/signal-modulation-lab` (the repo is still empty).
- [ ] Settings → Pages → Source: **GitHub Actions**, then check the first deploy and the live URL.
- [ ] Create the `numerics` and `content` labels (`bug` and `enhancement` exist by default);
      GitHub does not create labels from issue forms, so those two forms file unlabelled until then.
- [x] Add the lab to the Simulations section of the org site, next to the EMF lab (patches for
      `interactive-hardware-interfacing.github.io` and `.github/profile/README.md`, with an
      *in testing* chip to delete at launch).
- [ ] Open it on the classroom machines and one phone: audio, layout, speed. The smoke test covers
      Chromium only; Safari and Firefox have not been tried.
- [ ] **decide**: page title "Signals & Modulation Lab" vs the repo name "signal-modulation-lab".

## Done in this round

- [x] Demodulation: receiver bandwidth B is a slider (default 8 kHz) and the SNR can be quoted in
      2B or 2W, with both values in the readouts.
- [x] Exaggerated FM/PM audio is marked on the button and with a warning badge.
- [x] Eye diagram: root-raised-cosine pulses with a matched-filter on/off toggle.
- [x] About-page equations typeset with vendored KaTeX.
- [x] Assignment links (note, optional lock, back to the starting point), with all URL input
      sanitized.
- [x] Dark mode.

## From the EGRE 201 MATLAB demos

Done: the GFSK transmit → channel → discriminator → slicer → text chain (`gfsk_example.m`,
`gfsk_fm_example.m`, `demodulation_example.m`) is the **GFSK link** tab, with a slider for where
in each bit the sample is taken. Its Gaussian filter uses the standard σ = √(ln 2)/(2π BT); the
MATLAB's √(ln 2 / 2) made "BT = 0.5" behave like BT ≈ 0.71 (worth fixing in the .m files too).

Also done: DSB-SC and SSB in the Demodulation tab with the dB spectrum; the passband signal of
the message in the Digital tab; the Overview grid; a sampling-instant slider in the Digital tab.
Notation stays as the lab has it (μ, β).

## Modulation schemes added

- [x] **OOK / 4-ASK** (Digital tab, amplitude group).
- [x] **OFDM** (its own tab): subcarriers, cyclic prefix, echo channel, preamble estimate, equalizer.
- [x] **DBPSK, π/4-DQPSK** (Digital tab): differential detection, exact theory curves.
- [x] **O-QPSK** (Digital tab) and **MSK / GMSK** (GFSK tab presets).
- [x] **Spread spectrum** (its own tab): DSSS with a jammer; LoRa chirps.
- [x] **64- and 256-QAM** (Digital tab).

Follow-ups: OFDM pilots and a frequency offset (inter-carrier interference); LoRa with
Gray coding / FEC and a sync preamble; 802.11b's CCK; adaptive modulation (Wi-Fi falling back
from 256-QAM as the SNR drops) as a guided exercise.

## 2. Correctness and teaching choices to review

These are deliberate, but an instructor should agree with them before students use the lab.

- [x] **BER theory curves.** Reviewed in the December 2026 audit (`docs/audit-2026-12.md`): every
      digital theory curve is now exact. 8-PSK, 16/64/256-QAM and 4-ASK used the nearest-neighbour
      approximation, which was 30% low for 256-QAM at 0 dB.
- [ ] **DSSS theory** still treats the jammer as Gaussian noise after despreading (labelled as such);
      it is close for a narrow jammer and a long code, and the simulated points show where it is not.
- [ ] **SSB is upper sideband only.** (PM's Carson bandwidth is exact for the lab's three messages:
      their harmonics' slopes all peak together, so k_p·Σ|a_i|f_i is the true peak deviation.)
- [ ] **Square message** is truncated at the 7th harmonic (so AM with μ just under 1 overmodulates
      on the Gibbs overshoot; the warning is correct, but it can surprise).

## 3. Features (planned)

- [x] **Superheterodyne / IF mixing** as a simulation tab (single conversion, real broadcast-band
      numbers, tone/wideband program, station layouts).
- [ ] **Double conversion**: a separate demo, not a mode of the Superhet tab (it resolves the
      image-versus-selectivity dilemma that tab poses; first IF high, second IF at 455 kHz).
- **decide → decided:** hardware is a **separate repository**, not a mode of this lab, so the
      simulation stays usable at every level of instruction. A hardware lab (ESP32 ADC samples
      over Web Serial, a receiver chain) gets its own repo with `PROTOCOL.md`, firmware and
      wiring, in the Wireless or Electronics lab track, and links here for the theory.
- [ ] FM discriminator and a PLL that visibly locks, in the Demodulation tab.
- [ ] ASK and FSK as time-domain warm-ups before the I/Q plane.
- [ ] Microphone input for the spectrogram (needs a permission flow; does not work in sandboxed previews).

## 4. Parity with intro-emf-lab

- [ ] **Resizable side panels** (planned next).
- [ ] Probe / click-to-read values on plots, and a probe log to CSV.

## 5. Accessibility (later, once the features settle)

- [ ] Plots are canvases with an `aria-label` title only. Add a text summary per plot (or a
      "Show data as a table" toggle) for screen-reader users.
- [ ] Check colour contrast of the orange and grey traces against the white plot background
      for colour-blind students (blue/orange were chosen for that, red/blue in the constellation was not).
- [ ] Audio has no captions or visual equivalent beyond the plots (probably fine, but say so).

## 6. Tests

Done: 424 node checks in `bench/` (closed forms, identities, determinism, sanitizing, app layer,
golden numbers) and a Chromium smoke test (every control, exports, report link, keyboard, URL
round trips, assignment links with hostile input, dark mode, phone width). Still open:

- [ ] Cross-browser smoke runs (Firefox and WebKit via Playwright) in CI.
- [ ] Visual regression: screenshot each tab at its defaults and compare with stored images.
- [ ] A headless check that the Listen buttons actually start Web Audio (the smoke test clicks
      them and only checks for errors).
- [ ] Performance budget: fail CI if a tab's compute exceeds, say, 150 ms on the runner.
