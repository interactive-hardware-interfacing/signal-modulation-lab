// Browser smoke test: serve the repo, open every tab, drag every slider to both ends, click
// every button, round-trip the URL, check accessible names and a narrow layout, and fail on
// any page error, console error or NaN in a readout.
// Run locally:  npm install --no-save playwright && npx playwright install chromium && node bench/smoke.mjs
// (or point CHROME_PATH at an installed Chrome)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/plain' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  try {
    const file = path === '/' ? 'index.html' : path;
    const data = await readFile(join(ROOT, file));
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const { chromium } = await import('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const fail = (msg) => { errors.push(msg); console.log(`FAIL ${msg}`); };

await page.goto(base, { waitUntil: 'networkidle' });
const tabs = await page.$$eval('#tabs .tab', (els) => els.map((e) => e.dataset.id));
const settle = () => page.waitForTimeout(120);
const readoutsOk = async (where) => {
  const txt = await page.textContent('#readouts');
  if (/NaN|undefined|Infinity(?! dB)/.test(txt)) fail(`${where}: bad readout: ${txt.replace(/\s+/g, ' ').slice(0, 200)}`);
};

for (const id of tabs) {
  await page.goto(`${base}?tab=${id}`, { waitUntil: 'networkidle' });
  if (id === 'about') { console.log('ok  about'); continue; }
  // a tab with modes (spread: DSSS / LoRa) hides the other mode's controls: sweep once per mode
  const hasHidden = await page.$$eval('#controls *', (els) => els.some((e) => e.hidden));
  const modes = hasHidden ? await page.$$eval('#controls .seg', (g) => g.length ? [...g[0].querySelectorAll('.seg-btn')].map((_, i) => i) : [null]) : [null];
  let nSliders = 0, nToggles = 0;
  for (const mode of modes) {
  if (mode !== null) { await (await page.$$('#controls .seg'))[0].$$('.seg-btn').then((bs) => bs[mode].click()); await settle(); }
  const ranges = await page.$$('#controls input[type=range]');
  for (const r of ranges) {
    if (await r.isDisabled() || !(await r.isVisible())) continue;
    for (const end of ['min', 'max']) {
      await r.evaluate((el, end) => { el.value = el[end]; el.dispatchEvent(new Event('input', { bubbles: true })); }, end);
      await settle();
      await readoutsOk(`${id} slider ${end}`);
    }
  }
  const groups = await page.$$('#controls .seg');
  const segs = [];
  for (const g of mode === null ? groups : groups.slice(1)) segs.push(...await g.$$('.seg-btn'));
  nSliders += ranges.length; nToggles += segs.length;
  for (const b of segs) { if (!(await b.isVisible())) continue; await b.click(); await settle(); await readoutsOk(`${id} segment`); }
  for (const s of await page.$$('#controls select')) {
    if (!(await s.isVisible())) continue;
    for (const v of await s.$$eval('option', (os) => os.map((o) => o.value))) { await s.selectOption(v); await settle(); await readoutsOk(`${id} select ${v}`); }
  }
  for (const c of await page.$$('#controls input[type=checkbox]')) { if (await c.isVisible()) { await c.click(); await settle(); } }
  for (const b of await page.$$('#controls button.btn')) { if (!(await b.isVisible())) continue; await b.click(); await page.waitForTimeout(400); await readoutsOk(`${id} button`); }
  }
  for (const b of await page.$$('#listen .btn-listen')) { await b.click(); await page.waitForTimeout(150); }
  if (id === 'digital') { await page.fill('#stage input[type=text]', 'Zz~ é'); await settle(); await readoutsOk('digital message'); }
  // every control has an accessible name
  const unnamed = await page.$$eval('#controls input, #controls select, #controls button, #stage input', (els) => els.filter((e) => {
    if (e.getAttribute('aria-label') || e.textContent.trim()) return false;
    if (e.id && document.querySelector(`label[for="${e.id}"]`)) return false;
    return !e.closest('label');
  }).map((e) => e.outerHTML.slice(0, 80)));
  if (unnamed.length) fail(`${id}: controls without a name: ${unnamed.join(' | ')}`);
  // URL round trip: the share link must reproduce the state
  const u1 = await page.evaluate(() => window.lab.syncUrl());
  await page.goto(u1, { waitUntil: 'networkidle' });
  const u2 = await page.evaluate(() => window.lab.syncUrl());
  if (u1 !== u2) fail(`${id}: URL round trip changed\n  ${u1}\n  ${u2}`);
  console.log(`ok  ${id} (${nSliders} sliders, ${nToggles} toggles${modes.length > 1 ? `, ${modes.length} modes` : ''})`);
}

// ---- exports: both buttons download a file whose name carries the semester tag
{
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 900 } });
  const p2 = await ctx.newPage();
  p2.on('pageerror', (e) => fail(`exports pageerror: ${e.message}`));
  for (const id of tabs.filter((t) => t !== 'about')) {
    await p2.goto(`${base}?tab=${id}`, { waitUntil: 'networkidle' });
    for (const [btn, ext] of [['#export-csv', 'csv'], ['#export-png', 'png']]) {
      const [dl] = await Promise.all([p2.waitForEvent('download', { timeout: 10000 }), p2.click(btn)]);
      const name = dl.suggestedFilename();
      if (!new RegExp(`^${id}-(traces|plots)\\.[a-z]+-\\d{4}\\.${ext}$`).test(name)) fail(`${id}: download named ${name}`);
      const path = await dl.path();
      const { readFile: rf } = await import('node:fs/promises');
      const buf = await rf(path);
      if (ext === 'csv') {
        const text = buf.toString('utf8');
        if (/NaN|undefined|Infinity/.test(text)) fail(`${id}: CSV contains NaN/undefined`);
        if (text.trim().split('\n').length < 3) fail(`${id}: CSV has almost no rows`);
      } else if (buf.length < 2000 || buf[1] !== 0x50) fail(`${id}: PNG looks empty (${buf.length} bytes)`);
    }
  }
  await ctx.close();
  console.log('ok  CSV and PNG exports');
}

// ---- report link: opens the bug form with this view's share link and the build filled in
await page.goto(`${base}?tab=digital&dg_s=16-QAM&dg_eb=7`, { waitUntil: 'networkidle' });
await page.dispatchEvent('#report-btn', 'pointerdown');
{
  const href = new URL(await page.getAttribute('#report-btn', 'href'));
  const share = href.searchParams.get('share_link') ?? '';
  if (href.searchParams.get('template') !== 'bug_report.yml') fail('report link: wrong template');
  if (!share.includes('dg_s=16-QAM') || !share.includes('dg_eb=7')) fail(`report link: share link missing state: ${share}`);
  if (!href.searchParams.get('build')) fail('report link: no build tag');
  console.log('ok  report link');
}

// ---- About page links open their tab; switching tabs starts the new tab from defaults
await page.goto(`${base}?tab=about`, { waitUntil: 'networkidle' });
for (const id of tabs.filter((t) => t !== 'about')) {
  await page.goto(`${base}?tab=about`, { waitUntil: 'networkidle' });
  await page.click(`.about-page a[href="?tab=${id}"]`);
  await settle();
  const sel = await page.$eval('#tabs .tab[aria-selected=true]', (e) => e.dataset.id);
  if (sel !== id) fail(`About link for ${id} opened ${sel}`);
}
await page.goto(`${base}?tab=digital&dg_s=16-QAM`, { waitUntil: 'networkidle' });
await page.click('#tabs .tab[data-id=analog]'); await settle();
await page.click('#tabs .tab[data-id=digital]'); await settle();
if (!(await page.url()).includes('dg_s=QPSK')) fail('switching tabs did not start the tab from its defaults');
await page.goto(`${base}?tab=digital&dg_s=16-QAM`, { waitUntil: 'networkidle' });
await page.click('#reset-btn'); await settle();
if (!(await page.url()).includes('dg_s=QPSK')) fail('Reset tab did not restore defaults');
console.log('ok  About links, tab switch, reset');

// ---- keyboard: a scheme button and a slider work without a mouse
await page.goto(`${base}?tab=analog`, { waitUntil: 'networkidle' });
await page.focus('#controls .seg-btn[data-value=FM]');
await page.keyboard.press('Space'); await settle();
if (!(await page.url()).includes('am_s=FM')) fail('keyboard: Space on the FM button did not select FM');
const sl = await page.$('#controls input[type=range]:not([disabled])');
const before = await sl.evaluate((e) => e.value);
await sl.focus(); await page.keyboard.press('ArrowRight'); await settle();
if ((await sl.evaluate((e) => e.value)) === before) fail('keyboard: ArrowRight did not move the slider');
console.log('ok  keyboard');

// ---- the message box keeps focus while typing (the card redraws on every key)
await page.goto(`${base}?tab=digital`, { waitUntil: 'networkidle' });
await page.fill('#stage input[type=text]', '');
await page.focus('#stage input[type=text]');
await page.keyboard.type('Lab 3', { delay: 30 });
const focused = await page.evaluate(() => document.activeElement?.type === 'text' && document.activeElement.value);
if (focused !== 'Lab 3') fail(`message box lost focus or text while typing: ${focused}`);
const rxText = await page.$$eval('.rx-char', (els) => els.length);
if (rxText !== 5) fail(`received text shows ${rxText} characters for a 5-character message`);
console.log('ok  message box typing');

// ---- assignment links: the instructor's link starts students at that view, shows the note,
// survives hostile input, and "Back to the starting point" restores it
{
  await page.goto(`${base}?tab=analog&am_s=FM&am_kFM=2.4`, { waitUntil: 'networkidle' });
  await page.click('#assign-box summary');
  await page.fill('#assign-note-input', 'Find β where the carrier vanishes.');
  await page.check('#assign-lock');
  await page.click('#assign-copy'); await settle();
  const link = await page.inputValue('#assign-url');
  const q = new URL(link).searchParams;
  if (q.get('start') !== '1' || q.get('lock') !== '1' || q.get('am_s') !== 'FM' || !q.get('note')?.startsWith('Find β')) fail(`assignment link incomplete: ${link}`);
  await page.goto(link, { waitUntil: 'networkidle' });
  if (await page.isHidden('#assign-banner')) fail('assignment banner not shown');
  if ((await page.textContent('#assign-note')) !== 'Find β where the carrier vanishes.') fail('assignment note text wrong');
  if (await page.isVisible('#controls')) fail('locked assignment still shows the controls');
  if (await page.isVisible('#tabs')) fail('locked assignment still shows the tab bar');
  await page.click('#assign-open'); await settle();
  if (!(await page.isVisible('#controls'))) fail('"Open full controls" did not show the controls');
  await page.click('#controls .seg-btn[data-value=AM]'); await settle();
  await page.click('#assign-restart'); await settle();
  if (!(await page.url()).includes('am_s=FM')) fail('"Back to the starting point" did not restore FM');

  // hostile links: HTML in the note, bidi tricks, junk keys, out-of-range values, a bad tab
  const evil = new URLSearchParams({ tab: 'javascript:alert(1)', start: '1', note: '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>\u202Etxt.exe', am_fm: '1e9', am_s: 'QAM-4096', __proto__: 'x', zz: '<b>x</b>' });
  await page.goto(`${base}?${evil}`, { waitUntil: 'networkidle' });
  const pwned = await page.evaluate(() => window.__pwned);
  const injected = await page.$$eval('#assign-banner img, #assign-banner script', (e) => e.length);
  const noteText = await page.textContent('#assign-note');
  if (pwned !== undefined || injected) fail('assignment note injected markup');
  if (!noteText.includes('<img') || /[\u202A-\u202E]/.test(noteText)) fail(`note not shown as clean plain text: ${noteText}`);
  const sel = await page.$eval('#tabs .tab[aria-selected=true]', (e) => e.dataset.id);
  if (sel !== tabs[0]) fail(`bad tab parameter not ignored (${sel}, expected the first tab ${tabs[0]})`);
  // out-of-range and unknown values on a real tab: clamped to the slider, replaced by the default, or dropped
  const evil2 = new URLSearchParams({ tab: 'analog', am_fm: '1e9', am_s: 'QAM-4096', am_fc: '-5', zz: '<b>x</b>' });
  await page.goto(`${base}?${evil2}`, { waitUntil: 'networkidle' });
  const u = new URL(page.url()).searchParams;
  if (u.get('am_fm') !== '5' || u.get('am_s') !== 'AM' || u.get('am_fc') !== '4' || u.has('zz')) fail(`hostile values not clamped/dropped: ${page.url()}`);
  console.log('ok  assignment links (incl. hostile input)');
}

// ---- dark mode: toggles, repaints the plots, and is remembered
{
  await page.goto(`${base}?tab=analog`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('signal-modulation-lab.theme'));
  await page.goto(`${base}?tab=analog`, { waitUntil: 'networkidle' });
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.click('#theme-btn'); await page.waitForTimeout(200);
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  if (before === after) fail('theme button did not switch the theme');
  const px = await page.$eval('#stage canvas', (c) => Array.from(c.getContext('2d').getImageData(4, 4, 1, 1).data.slice(0, 3)));
  const dark = px.reduce((a, b) => a + b, 0) < 200;
  if (dark !== (after === 'dark')) fail(`plot background did not follow the theme (${px})`);
  await page.reload({ waitUntil: 'networkidle' });
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== after) fail('theme not remembered after reload');
  if ((await page.evaluate(() => new URL(location.href).searchParams.has('theme')))) fail('theme leaked into the share link');
  await page.evaluate(() => localStorage.removeItem('signal-modulation-lab.theme'));
  console.log('ok  dark mode');
}

// ---- About page equations are typeset
await page.goto(`${base}?tab=about`, { waitUntil: 'networkidle' });
{
  const typeset = await page.$$eval('.about-page .katex-display', (e) => e.length);
  const fallback = await page.$$eval('.about-page .eq-fallback', (e) => e.length);
  const expected = await page.evaluate(async () => { const { INFO } = await import('./app/about.js'); return Object.values(INFO).reduce((a, i) => a + i.eqs.length, 0); });
  if (typeset !== expected || fallback) fail(`About equations: ${typeset} typeset of ${expected}, ${fallback} fell back to text`);
  const errs = await page.$$eval('.about-page .katex-error', (e) => e.length);
  if (errs) fail(`About equations: ${errs} rendered as a KaTeX error`);
  console.log(`ok  About equations (${typeset} typeset)`);
  // the contents list: every link lands on a heading, and the page has no horizontal scroll
  const dead = await page.$$eval('.about-nav a[href^="#"]', (as) => as.filter((a) => !document.getElementById(a.getAttribute('href').slice(1))).map((a) => a.textContent));
  if (dead.length) fail(`About contents: links with no target: ${dead.join(', ')}`);
  await page.click('.about-nav a[href="#about-simplifications"]');
  const y = await page.evaluate(() => window.scrollY);
  if (y < 200) fail(`About contents link did not scroll (scrollY ${y})`);
  console.log('ok  About contents links');
}

// ---- marked audio and the matched-filter toggle
await page.goto(`${base}?tab=analog&am_s=FM`, { waitUntil: 'networkidle' });
if (!(await page.textContent('#listen')).includes('×10')) fail('exaggerated FM audio is not marked');
await page.goto(`${base}?tab=analog&am_s=AM`, { waitUntil: 'networkidle' });
if ((await page.$$('#listen .listen-warn')).length) fail('AM audio wrongly marked as exaggerated');
for (const mf of ['0', '1']) {
  await page.goto(`${base}?tab=digital&dg_mf=${mf}`, { waitUntil: 'networkidle' });
  const on = await page.$eval('#controls input[type=checkbox]:nth-of-type(1)', () => true);
  if (!on || !(await page.url()).includes(`dg_mf=${mf}`)) fail(`matched-filter setting ${mf} not kept in the URL`);
}
console.log('ok  audio marking, matched-filter toggle');

// ---- GFSK: the sample-point slider changes the decisions the way the waveform says it should
{
  const errs = async (off) => {
    await page.goto(`${base}?tab=gfsk&gf_bt=0.3&gf_eb=12&gf_off=${off}`, { waitUntil: 'networkidle' });
    const txt = await page.textContent('#readouts');
    return Number((txt.match(/Bit errors(\d+)/) ?? [])[1]);
  };
  const centre = await errs(50), edge = await errs(5);
  if (!(Number.isFinite(centre) && Number.isFinite(edge) && edge > centre)) fail(`GFSK: edge sampling (${edge} errors) should be worse than centre (${centre})`);
  await page.goto(`${base}?tab=gfsk`, { waitUntil: 'networkidle' });
  await page.fill('#controls input[type=text]', '');
  await settle();
  await page.fill('#controls input[type=text]', 'OK');
  await settle();
  if ((await page.$$eval('#stage .rx-char', (e) => e.length)) !== 2) fail('GFSK: received text does not follow the message box');
  const h = await page.$eval('.topbar', (e) => e.getBoundingClientRect().height);
  if (h > 72) fail(`top bar wraps onto two lines at 1400 px (${h}px tall)`);
  // the same with a wide fallback font (Ubuntu CI runners draw system-ui in DejaVu Sans, about 15%
  // wider than Segoe UI, San Francisco or Inter), so a local pass means a CI pass
  if (await page.evaluate(() => document.fonts.check('13px "DejaVu Sans"'))) {
    const tag = await page.addStyleTag({ content: ':root { --sans: "DejaVu Sans", sans-serif; } body { font-family: "DejaVu Sans", sans-serif; }' });
    await page.waitForTimeout(100);
    const hw = await page.$eval('.topbar', (e) => e.getBoundingClientRect().height);
    if (hw > 72) fail(`top bar wraps at 1400 px in DejaVu Sans, the CI runner's font (${hw}px tall)`);
    await tag.evaluate((n) => n.remove());
  }
  console.log(`ok  GFSK sample point (centre ${centre} errors, edge ${edge}), message box, top bar`);
}

// narrow layout: nothing wider than the viewport
await page.setViewportSize({ width: 390, height: 844 });
for (const id of tabs) {
  await page.goto(`${base}?tab=${id}`, { waitUntil: 'networkidle' });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 2) fail(`${id}: ${over}px wider than a 390px screen`);
}
console.log('ok  narrow layout');

await browser.close();
server.close();
if (errors.length) { console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`); process.exit(1); }
console.log('\nsmoke test passed');
