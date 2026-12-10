# Instructor guide

## Suggested order

1. **Sampling and aliasing** can come first or last. First if students will later use ADC data
   (the ESP32 demos); last if the course goes modulation → receivers → digital.
2. **Analog modulation**: what the signals look like. Start with AM and the envelope, then
   DSB-SC and SSB (power and bandwidth), then FM and PM (constant envelope, Bessel sidebands,
   Carson's rule).
3. **Demodulation**: the same AM signal through noise into two receivers. The phase-error and
   overmodulation experiments make the trade-off between the two receivers concrete.
4. **Digital modulation**: constellations, then the message box, then the BER curve. Start with
   BPSK/QPSK; bring in OOK for the simplest radios, 16- to 256-QAM for spectral efficiency, and
   the differential and offset schemes when carrier recovery and amplifiers come up.
5. **GFSK** (with the MSK and GMSK presets) for the nRF24L01 and Bluetooth.
6. **Superhet** after Demodulation: the receiver around the detector students already know. Start
   with the image layout and the Listen button, then the IF and Q sliders.
7. **Time ↔ Freq** before or alongside the FFT tab: the transform pairs, and what stretching, delaying and modulating do in each domain. It is a good bridge from Analog (a carrier copies the spectrum to ±f_c) to Digital (short symbols need wide bandwidth).
8. **OFDM** after the FFT tab: the transmitter is an inverse FFT, the receiver an FFT.
9. **Spread spectrum** last: DSSS against a jammer, then LoRa below the noise.

## Sharing a set-up

Set the controls, press **Share**, and paste the link into the assignment. The link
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
| Why does Wi-Fi drop from 256-QAM to 16-QAM far from the router? | Digital, 256-QAM vs 16-QAM BER curves at 15–20 dB |
| Why differential PSK? | Digital, DBPSK vs BPSK with a 60° phase offset |
| Why O-QPSK / π/4-DQPSK? | Digital, the I/Q trajectory card: QPSK goes through zero |
| Why does a radio need an IF at all? | Superhet: the preselector curve is far too wide to separate stations 10 kHz apart; the IF filter does it |
| What is an image, and why can't the IF filter remove it? | Superhet, image layout: 600 and 1510 kHz land on the same 455 kHz line |
| Why 455 kHz, and why the LO above? | Superhet: move the IF and watch the image and the IF filter's Q; switch the LO below and read the tuning ratio |
| Selectivity versus fidelity | Superhet: wideband program, then narrow the IF bandwidth and listen |
| Why does a shorter pulse need more bandwidth? | Time ↔ Freq, rectangular pulse: halve τ, or stretch with a = 2; duration × bandwidth stays put |
| What does a delay do to a spectrum? | Time ↔ Freq, delay the pulse: magnitude unchanged, phase tilts |
| Why does AM put copies at ±f_c? | Time ↔ Freq, any pulse on a carrier |
| What is a cyclic prefix for? | OFDM, echo delay above and below L |
| Why do some subcarriers fail? | OFDM, an echo with gain near 1: errors pile up at the notches of \|H[k]\| |
| What is processing gain? | Spread spectrum, DSSS: jammer on, compare with and without spreading |
| How does LoRa work below the noise? | Spread spectrum, LoRa at −15 dB: the dechirped FFT peak |

## Audio

Browsers start audio only after a click, so the Listen buttons work on the first press. The
Analog tab moves the modulation into the audio band (880 Hz carrier, 4 Hz message, FM/PM
deviation ×10). The Demodulation tab runs the full receiver at the audio sample rate, so what
students hear is the actual receiver output for the current settings.
