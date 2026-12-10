// Test runner for signal-modulation-lab. Plain node, no dependencies.
// Each file in bench/tests checks one part against closed forms, identities or textbook numbers;
// golden.json freezes what the tabs show at their defaults.
//
//   node bench/run.js              everything
//   node bench/run.js --only demod  sections whose name contains "demod"
//   node bench/run.js --quiet       print failures and the summary only
//   node bench/run.js --freeze      rewrite bench/golden.json (say why in the commit)

import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { makeRunner } from './harness.js';
import { specialChecks } from './tests/special.js';
import { modulationChecks } from './tests/modulation.js';
import { demodChecks } from './tests/demod.js';
import { digitalChecks } from './tests/digital.js';
import { samplingChecks } from './tests/sampling.js';
import { gfskChecks } from './tests/gfsk.js';
import { dftChecks } from './tests/dft.js';
import { ofdmChecks } from './tests/ofdm.js';
import { spreadChecks } from './tests/spread.js';
import { timefreqChecks } from './tests/timefreq.js';
import { superhetChecks } from './tests/superhet.js';
import { aboutChecks } from './tests/about.js';
import { audioChecks } from './tests/audio.js';
import { appChecks } from './tests/app.js';
import { goldenChecks } from './tests/golden.js';

const t0 = Date.now();
const runner = makeRunner();
const { check, mark } = runner;

specialChecks(check, mark);
modulationChecks(check, mark);
demodChecks(check, mark);
digitalChecks(check, mark);
samplingChecks(check, mark);
gfskChecks(check, mark);
dftChecks(check, mark);
ofdmChecks(check, mark);
spreadChecks(check, mark);
timefreqChecks(check, mark);
superhetChecks(check, mark);
await aboutChecks(check, mark);
audioChecks(check, mark);
appChecks(check, mark);
goldenChecks(check, mark, { freeze: process.argv.includes('--freeze') });

mark('modules parse');
if (!runner.skipping) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.m?js$/.test(p)) files.push(p); } };
  for (const d of ['app', 'core', 'bench']) walk(join(root, d));
  let bad = 0;
  for (const f of files) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad++; console.log(`FAIL parse ${f}\n${e.stderr}`); } }
  check(`${files.length} modules parse`, bad, 0, 0);
}

const ok = runner.report();
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(ok ? 0 : 1);
