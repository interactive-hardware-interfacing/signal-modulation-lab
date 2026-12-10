// App-layer checks that run in node: URL-state helpers, CSV, export names, plot ticks, the
// report link and the issue forms it fills in, the tab registry, and the page skeleton.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { num, getNum, getStr, getBool, toCsv, taggedName } from '../../app/state.js';
import { niceTicks, fmtTick, viridis } from '../../app/plot.js';
import { reportUrl, REPO } from '../../app/shell.js';
import { INFO } from '../../app/about.js';
import { TABS } from '../../app/tabs/index.js';
import { SEMESTER } from '../../app/version.js';
import { sanitizeNote, cleanState, parseAssignment, assignmentParams, NOTE_MAX, VALUE_MAX } from '../../app/sanitize.js';
import { PALETTES } from '../../app/plot.js';
import { sanitizeBits } from '../../app/tabs/overview.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

export function appChecks(check, mark) {
  mark('app: URL state helpers');
  check('num keeps 6 significant digits', num(1 / 3) === '0.333333', true);
  check('num drops NaN', num(NaN) === '', true);
  check('getNum reads a number', getNum({ a: '2.5' }, 'a', 1), 2.5, 0);
  check('getNum falls back on junk', getNum({ a: 'x' }, 'a', 7), 7, 0);
  check('getNum clamps to the slider range', getNum({ a: '99' }, 'a', 1, 0, 10), 10, 0);
  check('getStr refuses values outside the allowed list', getStr({ s: 'QAM-1024' }, 's', 'QPSK', ['BPSK', 'QPSK']) === 'QPSK', true);
  check('getStr accepts allowed values', getStr({ s: 'BPSK' }, 's', 'QPSK', ['BPSK', 'QPSK']) === 'BPSK', true);
  check('getBool', getBool({ b: '0' }, 'b', true) === false && getBool({}, 'b', true) === true, true);

  mark('app: sanitizing links (assignment notes and URL state)');
  {
    const prefixes = TABS.map((t) => t.prefix);
    check('note: HTML stays literal text (it is shown with textContent)', sanitizeNote('<img src=x onerror=alert(1)>') === '<img src=x onerror=alert(1)>', true);
    check('note: control characters removed', sanitizeNote('a\u0000b\u0007c\u009bd') === 'abcd', true);
    check('note: bidi overrides removed (no right-to-left spoofing)', sanitizeNote('safe\u202Eexe.txt') === 'safeexe.txt', true);
    check('note: zero-width and BOM removed', sanitizeNote('a\u200Bb\uFEFFc\u2060d') === 'abcd', true);
    check('note: newlines and tabs become single spaces', sanitizeNote('line one\r\n\tline two') === 'line one line two', true);
    check('note: whitespace trimmed and collapsed', sanitizeNote('   a    b   ') === 'a b', true);
    check(`note: capped at ${NOTE_MAX} characters`, Array.from(sanitizeNote('x'.repeat(5000))).length, NOTE_MAX, 0);
    check('note: cap counts characters, so emoji are not cut in half', sanitizeNote('😀'.repeat(400)).length, NOTE_MAX * 2, 0);
    check('note: keeps maths and accents', sanitizeNote('Find β where J₀(β) = 0 — café') === 'Find β where J₀(β) = 0 — café', true);
    check('note: non-strings give an empty note', sanitizeNote(undefined) === '' && sanitizeNote(42) === '' && sanitizeNote({}) === '', true);
    const raw = { tab: 'digital', dg_s: '16-QAM', evil: 'x', __proto__: 'polluted', constructor: 'x', toString: 'x', 'dg_s"><svg': 'x', am_fm: '9'.repeat(VALUE_MAX + 1), start: '1', note: 'Hi\u202E', lock: '1' };
    const c = cleanState({ ...raw, ['__proto__']: 'x' }, prefixes);
    check('state: unknown keys dropped', !('evil' in c) && !('constructor' in c) && !('toString' in c), true);
    check('state: odd key names dropped', Object.keys(c).every((k) => /^[a-z][a-zA-Z0-9_-]*$/.test(k)), true);
    check('state: has no prototype to pollute', Object.getPrototypeOf(c) === null && ({}).polluted === undefined, true);
    check('state: over-long values dropped (tab default applies)', !('am_fm' in c), true);
    check('state: known keys kept', c.tab === 'digital' && c.dg_s === '16-QAM', true);
    check('state: note sanitized on the way in', c.note === 'Hi', true);
    const a = parseAssignment(c);
    check('assignment parsed from start=1', a && a.lock === true && a.note === 'Hi', true);
    check('no start=1, no assignment', parseAssignment(cleanState({ note: 'x' }, prefixes)) === null, true);
    const ap = assignmentParams({ note: 'x\u0000y', lock: false });
    check('assignment params: start, no lock, sanitized note', ap.start === '1' && ap.lock === '' && ap.note === 'xy', true);
    check('every tab declares a URL prefix', TABS.every((t) => /^[a-z]{2}$/.test(t.prefix)), true);
    check('overview PSK bits: only 0/1 kept, 16 max, never empty', sanitizeBits('1<b>0x1') === '101' && sanitizeBits('1'.repeat(40)).length === 16 && sanitizeBits('abc') === '10110', true);
  }

  mark('app: issue forms know every tab');
  for (const form of ['bug_report.yml', 'wrong_result.yml']) {
    const y = readFileSync(join(ROOT, '.github', 'ISSUE_TEMPLATE', form), 'utf8');
    const missing = TABS.map((t) => t.short ?? t.title).filter((name) => !y.includes(`        - ${name}\n`));
    check(`${form}: the Tab dropdown lists every tab by its top-bar name${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`, missing.length, 0, 0);
  }
  for (const f of readdirSync(join(ROOT, '.github', 'ISSUE_TEMPLATE')))
    check(`${f}: refers to the buttons by their current names`, /Share link"|\*\*Share link\*\*|Report a problem/.test(readFileSync(join(ROOT, '.github', 'ISSUE_TEMPLATE', f), 'utf8')), false);

  mark('app: themes');
  {
    const l = Object.keys(PALETTES.light).sort().join(), d = Object.keys(PALETTES.dark).sort().join();
    check('light and dark palettes define the same colours', l === d, true);
    const lum = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const [name, p] of Object.entries(PALETTES)) {
      check(`${name}: text on the plot background ≥ 4.5:1`, contrast(p.ink, p.bg) >= 4.5 && contrast(p.ink2, p.bg) >= 4.5, true);
      check(`${name}: blue and orange traces ≥ 3:1 against the background`, contrast(p.blue, p.bg) >= 3 && contrast(p.orange, p.bg) >= 3, true);
    }
    const css = read('app/style.css');
    check('stylesheet has a dark theme block', css.includes(':root[data-theme=dark]'), true);
    check('page sets the theme before first paint', read('index.html').indexOf('dataset.theme') < read('index.html').indexOf('app/style.css'), true);
  }

  mark('app: exports');
  check('CSV header and rows', toCsv({ t: [0, 0.5], x: [1, NaN] }) === 't,x\n0,1\n0.5,\n', true);
  check('CSV keeps text columns', toCsv({ label: ['01', '10'] }) === 'label\n01\n10\n', true);
  check('export names carry the semester tag', taggedName('analog-traces.csv') === `analog-traces.${SEMESTER}.csv`, true);
  check('tagging is idempotent', taggedName(taggedName('x.png')) === `x.${SEMESTER}.png`, true);
  check('semester tag looks like term-year', /^(spring|summer|fall|winter)-\d{4}$/.test(SEMESTER), true);

  mark('app: plot ticks and colours');
  {
    const t = niceTicks(0, 10, 5);
    check('ticks 0..10 include both ends', t[0] === 0 && t[t.length - 1] === 10, true);
    const t2 = niceTicks(-1.75, 1.75, 3);
    check('ticks over ±1.75 give more than one tick', t2.length >= 3, true);
    check('ticks are evenly spaced', niceTicks(0.13, 7.9, 6).every((v, i, a) => i < 2 || Math.abs((a[i] - a[i - 1]) - (a[1] - a[0])) < 1e-9), true);
    check('degenerate range gives one tick', niceTicks(3, 3).length, 1, 0);
    check('fmtTick tidies floating point', fmtTick(0.30000000000000004) === '0.3', true);
    check('fmtTick goes exponential for large values', fmtTick(20000) === '2e4', true);
    check('viridis ends', viridis(0).join() === '68,1,84' && viridis(1).join() === '253,231,37', true);
  }

  mark('app: report link and issue forms');
  {
    const u = new URL(reportUrl('https://example.org/?tab=digital&dg_s=16-QAM'));
    check('report link goes to this repo', u.href.startsWith(`${REPO}/issues/new?`), true);
    check('report link names the bug form', u.searchParams.get('template') === 'bug_report.yml', true);
    check('report link carries the share link', u.searchParams.get('share_link') === 'https://example.org/?tab=digital&dg_s=16-QAM', true);
    check('report link carries the build', u.searchParams.get('build') === SEMESTER, true);
    const dir = '.github/ISSUE_TEMPLATE';
    const forms = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.yml') && f !== 'config.yml');
    check('four issue forms', forms.length, 4, 0);
    const bug = read(`${dir}/bug_report.yml`);
    for (const id of ['share_link', 'build']) check(`bug form has the "${id}" field the report link fills`, new RegExp(`id: ${id}\\b`).test(bug), true);
    for (const f of forms) {
      const y = read(`${dir}/${f}`);
      const ids = [...y.matchAll(/^\s+id: (\S+)/gm)].map((m) => m[1]);
      check(`${f}: name, description and body`, /^name: /m.test(y) && /^description: /m.test(y) && /^body:/m.test(y), true);
      check(`${f}: field ids unique`, new Set(ids).size === ids.length, true);
      check(`${f}: no tabs in the YAML`, y.includes('\t'), false);
    }
    check('PR template exists', read('.github/pull_request_template.md').includes('npm test'), true);
  }

  mark('app: tab registry');
  {
    const ids = TABS.map((t) => t.id);
    check('tab ids unique', new Set(ids).size === ids.length, true);
    for (const t of TABS) {
      const fns = ['init', 'compute', 'draw', 'readouts', 'getState', 'csv', 'status'];
      check(`${t.id}: implements the tab contract`, fns.every((f) => typeof t[f] === 'function'), true);
      check(`${t.id}: title and lead`, Boolean(t.title && t.lead), true);
      const cids = t.cards.map((c) => c.id);
      check(`${t.id}: card ids unique`, new Set(cids).size === cids.length, true);
      check(`${t.id}: card kinds valid`, t.cards.every((c) => (c.kind ?? 'plot') === 'plot' || c.kind === 'html'), true);
      check(`${t.id}: at least three Try-this questions`, (t.tryThis ?? []).length >= 3, true);
      check(`${t.id}: has an About-page entry`, Boolean(INFO[t.id]?.what && INFO[t.id]?.eqs?.length), true);
      const src = read(`app/tabs/${t.id}.js`);
      const keys = [...src.matchAll(/getNum\(st, '([a-z]+)_|getStr\(st, '([a-z]+)_|getBool\(st, '([a-z]+)_/g)].map((m) => m[1] ?? m[2] ?? m[3]);
      check(`${t.id}: reads URL keys only under its prefix "${t.prefix}_"`, keys.length > 0 && keys.every((k) => k === t.prefix), true);
      const boolKeys = [...src.matchAll(/getBool\(st, '([a-z]+_[a-z0-9]+)'/g)].map((m) => m[1]);
      check(`${t.id}: every on/off setting goes back into the URL as 1 or 0`, boolKeys.every((k) => new RegExp(`${k}: [^,}]*\\? '1' : '0'`).test(src)), true);
    }
    const prefixes = TABS.map((t) => (read(`app/tabs/${t.id}.js`).match(/get(?:Num|Str|Bool)\(st, '([a-z]+)_/) ?? [])[1]);
    check('URL prefixes differ between tabs', new Set(prefixes).size === TABS.length, true);
  }

  mark('app: About-page equations');
  {
    const src = read('vendor/katex/katex.min.js');
    const mod = { exports: {} };
    new Function('module', 'exports', 'self', src)(mod, mod.exports, undefined); // UMD build -> module.exports
    const katex = mod.exports.default ?? mod.exports;
    let n = 0, bad = 0;
    for (const [tab, info] of Object.entries(INFO)) for (const [title, tex] of info.eqs) {
      n++;
      try { katex.renderToString(tex, { throwOnError: true }); } catch (e) { bad++; console.log(`  ${tab} / ${title}: ${e.message.slice(0, 120)}`); }
    }
    check(`every About-page equation renders in KaTeX (${n})`, bad, 0, 0);
    check('every equation has a caption', Object.values(INFO).every((i) => i.eqs.every(([t]) => t && t.length > 3)), true);
    check('KaTeX licence is shipped with it', read('vendor/katex/LICENSE').includes('MIT'), true);
  }

  mark('app: page skeleton');
  {
    const html = read('index.html'), shell = read('app/shell.js');
    const needed = [...shell.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
    const missing = needed.filter((id) => !html.includes(`id="${id}"`));
    check(`index.html has every element the shell looks up (${needed.length})`, missing.length, 0, 0);
    check('page loads one module entry point', (html.match(/type="module"/g) ?? []).length, 1, 0);
    check('Source link points to this repo', html.includes(`href="${REPO}"`), true);
    check('package name matches the repo', JSON.parse(read('package.json')).name === REPO.split('/').pop(), true);
  }
}
