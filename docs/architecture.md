# Architecture

How the page is put together, how a tab plugs into the shell, and how to add one.

## The parts

```
index.html ─ app/main.js ─ Shell (app/shell.js) ─┬─ tab modules (app/tabs/*.js)
                                                 ├─ plot cards: one canvas + Plot (app/plot.js) each, or an HTML card
                                                 ├─ readouts, listen buttons, try-this list
                                                 ├─ URL state (app/state.js)
                                                 └─ audio playback (app/audio.js)
                                                      └─ clips from core/audio.js
```

- **core/** is pure numerics. Nothing in it touches the DOM, so every module runs under node
  in the bench (`bench/run.js`).
- **app/shell.js** owns what the tabs share: the tab bar, the control panel, the grid of plot
  cards, the right-hand panel, URL state, CSV and PNG export. It redraws on the next animation
  frame after any control change, and again whenever the stage is resized.
- **app/tabs/** holds one module per tab; `tabs/index.js` lists them in tab-bar order.

## The tab contract

```js
export default {
  id, title, lead,                 // id is the URL `tab=`; lead is the sentence under the title
  group, short,                    // top-bar group ('Analog' | 'Digital' | 'Tools') and optional short button label
  columns,                         // optional: 3 for a three-column stage (default 2)
  prefix,                          // two letters; every URL key the tab reads starts with `${prefix}_`
  cards: [{ id, title, kind: 'plot' | 'html', span: 1 | 2, rows: 1 | 2, aspect }],
  tryThis: ['...'],                // questions for students, shown on the right
  listen: [{ label, make }],       // optional; make() returns a Float32Array at the audio sample rate
  listenNote: '...',               // optional line under the listen buttons

  init(shell, state)               // read state (getNum / getStr / getBool), build controls into shell.controlsEl
  compute()                        // recompute everything the cards and readouts need
  draw(cardId, target)             // target is a Plot (call target.begin(...) first) or the card's HTML element
  readouts()                       // -> [{ label, value, note }] and [{ warn }] rows
  status()                         // one line for the footer
  getState()                       // every control that changes the picture, as URL params
  csv()                            // text for "Traces CSV"
  cardVisible(cardId)              // optional: false hides a card (e.g. the other mode's plots)
  destroy()                        // optional
};
```

Controls call `shell.update()` after a change.

**URL input is untrusted.** The shell passes the query string through `app/sanitize.js` before
`init` sees it: only the shell's keys and keys under a tab's prefix survive, and values are
length-capped. In `init`, read every value with `getNum` (clamped to the control's range),
`getStr` with the list of allowed values, or `getBool`; text goes through a sanitizer (see
`sanitizeText` for the message box, `sanitizeNote` for assignment notes) and is shown with
`textContent` only. There is no `innerHTML` anywhere in `app/`; keep it that way.

**Colours** come from `COLORS` in `app/plot.js`, read at draw time, so the theme toggle can swap
the palette (`PALETTES.light` / `PALETTES.dark`). Don't hard-code colours in a tab. `listen` may be a getter, so its labels can follow
the current settings; the shell only rebuilds the buttons when the labels change.

HTML cards are redrawn on every update too. Build the DOM once (mark the element) and update its
contents, so a text input keeps its focus while the student types: see the message card in
`tabs/digital.js`.

## Adding a tab

1. Put the numerics in `core/<topic>.js` (no DOM) and their checks in a new `bench/tests/<topic>.js`
   (export `xChecks(check, mark)` and call it from `bench/run.js`), against a closed form or a
   textbook number. Add the tab's default readouts to `bench/tests/golden.js` and re-freeze.
2. Create `app/tabs/<id>.js` following the contract and register it in `app/tabs/index.js`.
3. Add its entry to `INFO` in `app/about.js` (what / how / equations / look for).
4. Prefix its URL keys (`ov_`, `am_`, `dm_`, `dg_`, `gf_`, `of_`, `ss_`, `sp_`, `tf_`, `ft_` are taken); on/off settings go into the URL as `'1'`/`'0'` (the bench checks this) and put every control in `getState()`.
5. `npm test` and `npm run smoke` must pass; `bench/tests/app.js` also lints the tab against the contract. The smoke test drags every slider to both ends,
   clicks every toggle and button, round-trips the URL and checks every control has a name.

## Numerical notes

**Drawing dense traces.** `Plot.line` draws every sample unless there are more than about six
per device pixel; then each device-pixel column keeps its first, lowest, highest and last sample
in time order (M4 reduction), which draws the same picture as the full trace. Give a carrier at
least ~16 samples per cycle on screen, or it will look angular however it is drawn: evaluate it
densely for display, or use `interpPeriodic` (core/special.js) for a band-limited periodic record.

- **Analog spectra**: an FFT of the complex envelope over exactly one message period (2 / f_m;
  the two-tone message repeats every 2 / f_m). Every component is on a bin, so line amplitudes are
  exact; the bench checks FM against Bessel functions to 10⁻⁶.
- **Demodulation**: the window holds a whole number of message periods and carrier cycles, so all
  signals are periodic and the filters are exact FFT brick walls with zero phase. The plotted link
  uses 2048 samples; the readouts come from a 65 536-sample run (128 message periods) of the same
  link so the measured output SNR is steady.
- **BER**: Monte Carlo with a seeded generator; the 95% bar is ±1.96√e on the error count e, and
  with no errors the plot shows the rule-of-three bound 3/N.
