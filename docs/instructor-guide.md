# Instructor guide

## Suggested order

1. **Sampling and aliasing** can come first or last. First if students will later use ADC data
   (the ESP32 demos); last if the course goes modulation → receivers → digital.
2. **Analog modulation**: what the signals look like. Start with AM and the envelope, then
   DSB-SC and SSB (power and bandwidth), then FM and PM (constant envelope, Bessel sidebands,
   Carson's rule).
3. **Demodulation**: the same AM signal through noise into two receivers. The phase-error and
   overmodulation experiments make the trade-off between the two receivers concrete.
4. **Digital modulation**: constellations, then the message box, then the BER curve.

## Sharing a set-up

Set the controls, press **Share link**, and paste the link into the assignment. The link
carries every control and the noise seed, so every student sees the same cloud, the same noisy
trace and the same garbled message.

## Assignment links

For a set-up with instructions, open **Assignment link (instructors)** at the bottom of the right
panel after setting the controls:

1. Type a note (plain text, up to 280 characters), e.g. *"Find the β where the carrier vanishes
   and compare with the first zero of J₀."*
2. Tick **Lock** if students should not wander off: the tab bar and controls are hidden, but
   they can still read the readouts, listen, export, and open the full controls if they need to.
3. **Copy assignment link**. Students see your note in a banner and start from exactly your
   view; **Back to the starting point** returns there at any time.

The note is shown as plain text: formatting, links and HTML appear literally.

Exports (CSV of the traces, PNG of the plots) carry the semester tag in the file name
(`app/version.js`), so a number in a lab report can be traced to the build that produced it.
Bump the tag at the start of each term.

## Which tab answers which question

| Question | Tab, setting |
| --- | --- |
| Why does an AM radio distort when the station overmodulates? | Analog, AM, μ > 1; then Demodulation, envelope detector, μ > 1 |
| Where does the power go in AM? | Analog, AM: "Power in the sidebands" (1/3 at best for a sine) |
| Why SSB? | Analog, two-tone message, DSB-SC vs SSB bandwidth |
| What sets FM bandwidth? | Analog, FM: sweep β and compare the 98% bandwidth with Carson's rule |
| Why do coherent receivers need carrier recovery? | Demodulation, coherent, sweep φ; Digital, frequency offset |
| What is the AM threshold effect? | Demodulation, envelope vs coherent, SNR from 20 dB down to −8 dB |
| Why Gray coding? | Digital, 16-QAM at ~8 dB: bit errors ≈ symbol errors |
| Spectral efficiency vs robustness | Digital, QPSK vs 16-QAM: the BER curves and the data-rate readout |
| What does an ADC see of a signal above f_s/2? | Sampling, the folding diagram and the chirp |
| AM vs FM vs PSK at a glance | Overview |
| Why bother with DSB-SC and SSB? | Demodulation, switch the transmitter at a fixed SNR: output SNR and spectrum |
| Why does timing recovery matter? | Digital, the sampling-instant slider; GFSK, the sample-point slider |
| What does an FFT actually compute? | FFT: one tone on a bin vs between bins; the phasor chain for k on and off the tone |
| Where do a square wave's harmonics come from? | FFT, square wave, rebuild from 1, 2, 3 … bins |

## Audio

Browsers start audio only after a click, so the Listen buttons work on the first press. The
Analog tab moves the modulation into the audio band (880 Hz carrier, 4 Hz message, FM/PM
deviation ×10). The Demodulation tab runs the full receiver at the audio sample rate, so what
students hear is the actual receiver output for the current settings.
