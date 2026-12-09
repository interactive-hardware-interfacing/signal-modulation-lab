// Everything that arrives in a URL is untrusted: a share or assignment link can be edited by
// anyone before it reaches a student. This module is the one gate. It is pure (no DOM), so the
// bench tests it directly.
//
// Rules:
//   - Only known keys survive: the shell's own (tab, start, lock, note) and the keys the tabs read.
//     Everything else is dropped, including __proto__ and friends.
//   - Values are length-capped before any tab sees them.
//   - Numbers, choices and booleans are then validated by the tab's getNum / getStr / getBool
//     (clamped to the slider's range, or replaced by the default if not one of the options).
//   - The instructor's note is plain text: control, bidi-override and zero-width characters are
//     removed, whitespace collapsed, length capped. It is only ever shown with textContent.

export const NOTE_MAX = 280;
export const VALUE_MAX = 64;
export const SHELL_KEYS = ['tab', 'start', 'lock', 'note'];

// C0 and C1 controls (newline and tab are turned into spaces first), bidi embedding / override /
// isolate marks, zero-width characters and the byte-order mark.
const STRIP = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g;

/** Instructor's note -> safe plain text, at most NOTE_MAX characters. */
export function sanitizeNote(input) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(STRIP, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s); // cap by characters, not UTF-16 units, so no emoji is cut in half
  if (chars.length > NOTE_MAX) s = chars.slice(0, NOTE_MAX).join('').trimEnd();
  return s;
}

/**
 * Keep only known keys, with values of sane length. `tabKeys` is the list of keys the tabs
 * read (each tab's URL prefix). Returns a plain object with no prototype.
 */
export function cleanState(raw, tabPrefixes) {
  const out = Object.create(null);
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (typeof k !== 'string' || typeof v !== 'string') continue;
    if (!/^[a-z][a-zA-Z0-9_-]{0,23}$/.test(k)) continue;
    const known = SHELL_KEYS.includes(k) || tabPrefixes.some((p) => k.startsWith(`${p}_`));
    if (!known) continue;
    if (k === 'note') { const n = sanitizeNote(v.slice(0, NOTE_MAX * 4)); if (n) out.note = n; continue; }
    if (v.length > VALUE_MAX) continue; // longer than any legitimate value: drop it, the tab uses its default
    out[k] = v;
  }
  return out;
}

/** The assignment carried by a link, or null. */
export function parseAssignment(state) {
  if (state.start !== '1') return null;
  return { note: sanitizeNote(state.note ?? ''), lock: state.lock === '1' };
}

/** URL parameters that mark a link as an assignment. */
export function assignmentParams(a) {
  if (!a) return {};
  return { start: '1', lock: a.lock ? '1' : '', note: sanitizeNote(a.note) };
}
