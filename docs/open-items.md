# Open items

What is left, roughly in the order it should happen. Items that are decisions rather than work
are marked **decide**.

## 1. Getting it live

- [ ] Push to `interactive-hardware-interfacing/signal-modulation-lab` (the repo is still empty).
- [ ] Settings → Pages → Source: **GitHub Actions**, then check the first deploy and the live URL.
- [ ] Create the `numerics` and `content` labels (`bug` and `enhancement` exist by default);
      GitHub does not create labels from issue forms, so those two forms file unlabelled until then.
- [ ] Add the lab to the Simulations section of the org site, next to the EMF lab.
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

Still to bring over:

- [ ] **DSB-SC and SSB through the Demodulation tab** with a coherent receiver, and the
      received-signal spectrum in dB with noise (`demodulation_example.m`, right column). The
      spectrum is where AM, DSB-SC and SSB differ most.
- [ ] **Passband BPSK of the typed message** (carrier × bits) in the Digital tab, next to the
      baseband I/Q plot (`PSK_example.m`).
- [ ] **An overview grid**: message, carrier and modulated signal for AM, FM and PSK side by side
      (`modulation_comparison.m`), as a first tab or a view in the Analog tab.
- [ ] **A timing-offset slider in the Digital tab** too, so the constellation spreads as the
      sample moves off the eye's centre (the same idea as the GFSK sample point).
- [ ] **decide: notation.** The MATLAB uses k_a (AM) and k_f (FM sensitivity); the lab uses μ and
      β = Δf/f_m. Match the course notation, or show both.

## 2. Correctness and teaching choices to review

These are deliberate, but an instructor should agree with them before students use the lab.

- [ ] **BER theory curves (next).** 8-PSK and 16-QAM use the nearest-neighbour approximation,
      accurate above roughly 5 dB; at 0–3 dB the simulated points sit a little off the curve.
      Review whether to show exact or tighter expressions instead.
- [ ] **SSB is upper sideband only**; PM's Carson bandwidth uses an upper bound on the deviation for
      non-sine messages.
- [ ] **Square message** is truncated at the 7th harmonic (so AM with μ just under 1 overmodulates
      on the Gibbs overshoot; the warning is correct, but it can surprise).

## 3. Features (planned)

- [ ] **Superheterodyne / IF mixing together with hardware mode** (deferred on purpose): local
      oscillator, image frequency, IF filter; real ESP32 ADC samples over Web Serial into the
      same plots, with a `PROTOCOL.md` and wiring like the other hardware repos.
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
