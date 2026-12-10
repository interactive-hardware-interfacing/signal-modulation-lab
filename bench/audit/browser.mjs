// Browser audit (needs Playwright, as the smoke test does): node bench/audit/browser.mjs
// Per tab, random-state round trips through the URL, readout scan, update timing,
// console errors; screenshots in light, dark and phone width for a visual pass.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright');

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');
const SHOTS = process.env.SHOTS || '';  // set to a folder to also save light/dark/phone screenshots
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--no-proxy-server'] });
const TABS = ['overview', 'analog', 'demod', 'superhet', 'digital', 'gfsk', 'ofdm', 'spread', 'sampling', 'timefreq', 'fft'];
const BAD = /NaN|Infinity|undefined|\[object|null(?![a-z])|(^|[^\d.\w])[-−]0(\.0+)?(?![\d.])/;
const findings = [];
const note = (tab, what) => { findings.push(`${tab}: ${what}`); };

async function newPage(viewport = { width: 1440, height: 1000 }) {
  const page = await browser.newPage({ viewport });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR/.test(m.text())) page.errors.push(m.text()); });
  return page;
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));

/** Everything a student can set, plus every number the page shows. */
const snapshot = (page) => page.evaluate(() => {
  const ctl = [...document.querySelectorAll('#controls input:not(:disabled), #controls select, #controls .seg-btn')]
    .map((e) => e.matches('.seg-btn') ? `seg:${e.dataset.value}=${e.getAttribute('aria-pressed')}` : e.type === 'checkbox' ? `cb=${e.checked}` : `${e.tagName}=${e.value}`);
  return { ctl, readouts: document.getElementById('readouts').innerText, status: document.getElementById('status').innerText };
});

for (const tab of (process.env.ONLY ? TABS.filter((t) => process.env.ONLY.split(',').includes(t)) : TABS)) {
  const page = await newPage();
  await page.goto(`${base}?tab=${tab}`, { waitUntil: 'networkidle' });
  await settle(page);
  // ---- update timing for every slider (median of 5 moves)
  const timing = await page.evaluate(async () => {
    const res = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const s of document.querySelectorAll('#controls input[type=range]')) {
      if (s.disabled || !s.offsetParent) continue;
      const lab = s.closest('.ctl, label, .field')?.querySelector('.ctl-label, label, span')?.textContent?.trim()?.slice(0, 40) ?? s.name;
      const ts = [];
      const min = +s.min, max = +s.max, v0 = s.value;
      for (let i = 0; i < 5; i++) {
        s.value = String(min + (max - min) * (0.2 + 0.15 * i));
        const t0 = performance.now();
        s.dispatchEvent(new Event('input', { bubbles: true }));
        await frame();
        ts.push(performance.now() - t0);
      }
      s.value = v0; s.dispatchEvent(new Event('input', { bubbles: true })); await frame();
      ts.sort((a, b) => a - b);
      res.push([lab, Math.round(ts[2])]);
    }
    return res;
  });
  const slow = timing.filter(([, t]) => t > 120);
  for (const [lab, t] of slow) note(tab, `slider "${lab}" takes ${t} ms per update`);
  // ---- random states: set everything at random, reload the URL elsewhere, compare
  let mismatches = 0, badText = 0;
  for (let trial = 0; trial < 20; trial++) {
    await page.evaluate((seed) => {
      let x = seed * 9301 + 49297; const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
      // modes first (they reveal controls), then the rest
      const segs = [...document.querySelectorAll('#controls .seg')];
      for (const g of segs) { const bs = [...g.querySelectorAll('.seg-btn')]; if (g.offsetParent && bs.length) bs[Math.floor(rnd() * bs.length)].click(); }
      for (const s of document.querySelectorAll('#controls select')) { if (!s.offsetParent || s.disabled) continue; const o = [...s.options].filter((q) => !q.disabled); s.value = o[Math.floor(rnd() * o.length)].value; s.dispatchEvent(new Event('change', { bubbles: true })); }
      for (const c of document.querySelectorAll('#controls input[type=checkbox]')) { if (c.offsetParent && !c.disabled && rnd() < 0.5) c.click(); }
      for (const s of document.querySelectorAll('#controls input[type=range]')) {
        if (!s.offsetParent || s.disabled) continue;
        const min = +s.min, max = +s.max, st = +s.step || (max - min) / 100;
        s.value = String(min + Math.round((rnd() * (max - min)) / st) * st);
        s.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, trial + 1);
    await page.waitForTimeout(150); await settle(page);
    const a = await snapshot(page);
    if (BAD.test(a.readouts) || BAD.test(a.status)) { badText++; if (badText <= 2) note(tab, `bad readout text at ${page.url().split('?')[1]}: ${(a.readouts.match(/.{0,40}(NaN|Infinity|undefined|\[object|null|[-−]0(\.0+)?(?![\d.])).{0,20}/) || [a.status])[0]}`); }
    const url = page.url();
    const p2 = await newPage();
    await p2.goto(url, { waitUntil: 'networkidle' }); await settle(p2); await p2.waitForTimeout(100);
    const b = await snapshot(p2);
    const dc = a.ctl.map((v, i) => (v !== b.ctl[i] ? `${i}: ${v} → ${b.ctl[i]}` : null)).filter(Boolean);
    if (dc.length || a.readouts !== b.readouts) {
      mismatches++;
      if (mismatches <= 2) {
        let rd = '';
        if (a.readouts !== b.readouts) { const la = a.readouts.split('\n'), lb = b.readouts.split('\n'); const i = la.findIndex((l, j) => l !== lb[j]); rd = ` readout "${la[i]}" → "${lb[i]}"`; }
        note(tab, `URL round trip differs (${url.split('?')[1]}): ${dc.slice(0, 3).join('; ')}${rd}`);
      }
    }
    if (p2.errors.length) note(tab, `errors on reload: ${p2.errors.slice(0, 2).join(' | ')}`);
    await p2.close();
  }
  if (page.errors.length) note(tab, `console errors: ${[...new Set(page.errors)].slice(0, 3).join(' | ')}`);
  console.log(`${tab.padEnd(9)} sliders ${timing.length}, slowest ${Math.max(0, ...timing.map((t) => t[1]))} ms; 20 random states: ${mismatches} round-trip mismatches, ${badText} bad readouts; errors ${page.errors.length}`);
  // ---- screenshots for the visual pass
  await page.goto(`${base}?tab=${tab}`, { waitUntil: 'networkidle' }); await settle(page);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${tab}-light.png`), fullPage: true });
  await page.click('#theme-btn'); await settle(page);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${tab}-dark.png`), fullPage: true });
  await page.click('#theme-btn');
  await page.close();
  const ph = await newPage({ width: 390, height: 844 });
  await ph.goto(`${base}?tab=${tab}`, { waitUntil: 'networkidle' }); await settle(ph);
  const wide = await ph.evaluate(() => document.documentElement.scrollWidth);
  if (wide > 392) note(tab, `phone layout scrolls sideways (${wide}px wide at 390)`);
  if (SHOTS) await ph.screenshot({ path: join(SHOTS, `${tab}-phone.png`), fullPage: true });
  if (ph.errors.length) note(tab, `phone errors: ${ph.errors.slice(0, 2).join(' | ')}`);
  await ph.close();
}

// ---- assignment-link fuzzing beyond the smoke test
{
  const page = await newPage();
  const cases = [
    { tab: 'digital', dg_s: '"><svg onload=window.__p=1>', note: '<iframe src=javascript:window.__p=2>' },
    { tab: 'timefreq', tf_a: '-1e308', tf_fc: 'Infinity', tf_t0: 'NaN', tf_p: 'constructor' },
    { tab: 'spread', ss_mode: '__proto__', ss_sf: '99', ss_msg: 'A'.repeat(5000) },
    { tab: 'ofdm', of_n: '7', of_l: '-3', of_msg: '\u0000‮<b>x</b>' },
    { tab: 'gfsk', gf_bt: '0', gf_h: '1e-300', gf_msg: '😀'.repeat(300) },
    { tab: 'overview', ov_fc: '1e6', ov_bits: '<script>window.__p=3</script>' },
    { tab: 'demod', dm_b: '-1', dm_snr: '1e9', dm_phi: 'x' },
  ];
  for (const c of cases) {
    page.errors = [];
    await page.goto(`${base}?${new URLSearchParams({ start: '1', ...c })}`, { waitUntil: 'networkidle' }); await settle(page);
    const s = await snapshot(page);
    const pw = await page.evaluate(() => window.__p);
    const injected = await page.$$eval('body iframe, body svg[onload], #stage script, #controls script, #assign-banner b', (e) => e.length);
    if (pw) note('fuzz', `${c.tab}: injected script ran`);
    if (injected) note('fuzz', `${c.tab}: injected markup present (${injected})`);
    if (BAD.test(s.readouts) || BAD.test(s.status)) note('fuzz', `${c.tab}: bad readout after hostile link: ${s.readouts.slice(0, 80)}`);
    if (page.errors.length) note('fuzz', `${c.tab}: errors ${page.errors.slice(0, 2).join(' | ')}`);
    const qs = new URL(page.url()).searchParams;
    for (const [k, v] of qs) if (v.length > 64) note('fuzz', `${c.tab}: URL kept a ${v.length}-character value for ${k}`);
  }
  console.log(`fuzz: ${cases.length} hostile links checked`);
  await page.close();
}
console.log(`\nFINDINGS (${findings.length}):\n` + findings.map((f) => '  ' + f).join('\n'));
process.exitCode = findings.length ? 1 : 0;
await browser.close(); server.close();
