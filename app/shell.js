// The shell: tab bar, the control panel on the left, the plot cards in the middle, and the
// readouts / listen / try-this / export panel on the right. Tabs plug in through the contract
// described in docs/architecture.md; the shell owns redraws, URL state and exports.

import { Plot } from './plot.js';
import { el } from './ui.js';
import { readState, writeState, buildUrl, copyToClipboard, download } from './state.js';
import { cleanState, parseAssignment, assignmentParams, sanitizeNote, NOTE_MAX } from './sanitize.js';
import { stop as stopAudio, play } from './audio.js';
import { renderAbout } from './about.js';
import { SEMESTER } from './version.js';
import { initTheme } from './theme.js';

export const REPO = 'https://github.com/interactive-hardware-interfacing/signal-modulation-lab';

/** New-issue URL for the bug form with the share link and build prefilled (GitHub issue-form query params). */
export function reportUrl(shareLink, template = 'bug_report.yml') {
  const q = new URLSearchParams({ template, share_link: shareLink, build: SEMESTER });
  return `${REPO}/issues/new?${q.toString()}`;
}

export class Shell {
  constructor(tabs) {
    this.tabs = tabs;
    // Everything from the URL goes through the sanitizer first (app/sanitize.js).
    this.state = cleanState(readState(), tabs.map((t) => t.prefix));
    this.assignment = parseAssignment(this.state);
    this.startState = { ...this.state }; // "Back to the starting point" returns here
    this.tabsEl = document.getElementById('tabs');
    this.controlsEl = document.getElementById('controls');
    this.stageEl = document.getElementById('stage');
    this.readoutsEl = document.getElementById('readouts');
    this.listenEl = document.getElementById('listen');
    this.tryEl = document.getElementById('try');
    this.statusEl = document.getElementById('status');
    this.plots = new Map();
    this.pending = false;

    // tabs in topic groups, each with a small label (as in intro-emf-lab)
    const groups = new Map();
    for (const t of [...tabs, { id: 'about', title: 'About', group: 'Tools' }]) {
      const g = t.group ?? 'Other';
      if (!groups.has(g)) {
        const row = el('div', { class: 'tab-row' });
        const box = el('div', { class: 'tab-group', 'data-group': g, role: 'group', 'aria-label': g }, el('span', { class: 'tab-group-label', text: g }), row);
        this.tabsEl.append(box);
        groups.set(g, row);
      }
      const b = el('button', { type: 'button', class: 'tab', role: 'tab', 'data-id': t.id, 'aria-selected': 'false', text: t.short ?? t.title, title: t.title });
      b.addEventListener('click', () => this.select(t.id));
      groups.get(g).append(b);
    }
    this.tabButtons = [...this.tabsEl.querySelectorAll('.tab')];
    document.getElementById('share-btn').addEventListener('click', () => this.share());
    document.getElementById('reset-btn').addEventListener('click', () => this.reset());
    // "Report" opens the bug form with this view's share link and the build tag filled in
    const report = document.getElementById('report-btn');
    const fillReport = () => { report.href = reportUrl(this.tab ? this.syncUrl() : location.href); };
    report.addEventListener('pointerdown', fillReport);
    report.addEventListener('focus', fillReport);
    document.getElementById('export-csv').addEventListener('click', () => this.exportCsv());
    document.getElementById('export-png').addEventListener('click', () => this.exportPng());
    document.getElementById('foot-version').textContent = SEMESTER;
    initTheme(document.getElementById('theme-btn'), () => this.redraw());
    this.initAssignment();
    new ResizeObserver(() => this.redraw()).observe(this.stageEl);

    const first = this.state.tab && [...tabs.map((t) => t.id), 'about'].includes(this.state.tab) ? this.state.tab : tabs[0].id;
    this.select(first);
  }

  select(id) {
    stopAudio();
    this.tab?.destroy?.();
    if (this.tab && this.tab.id !== id) this.state = Object.create(null); // a tab switch starts that tab from its defaults
    for (const b of this.tabButtons) b.setAttribute('aria-selected', String(b.dataset.id === id));
    document.body.classList.toggle('about-mode', id === 'about');
    this.controlsEl.replaceChildren();
    this.stageEl.replaceChildren();
    this.plots.clear();
    if (id === 'about') {
      this.tab = null;
      this.stageEl.append(renderAbout(this.tabs, (tid) => this.select(tid)));
      writeState({ tab: 'about', ...assignmentParams(this.assignment) });
      return;
    }
    const tab = this.tabs.find((t) => t.id === id);
    this.tab = tab;
    this.controlsEl.append(
      el('h1', { text: tab.title }),
      el('p', { class: 'lead', text: tab.lead }),
    );
    this.stageEl.dataset.cols = String(tab.columns ?? 2);
    tab.init(this, this.state);
    for (const card of tab.cards) {
      const fig = el('figure', { class: `card span-${card.span ?? 1}${card.rows ? ` rows-${card.rows}` : ''}`, 'data-card': card.id });
      fig.append(el('figcaption', { text: card.title }));
      if (card.kind === 'html') {
        const body = el('div', { class: 'card-html' });
        fig.append(body);
        this.plots.set(card.id, { html: body, fig });
      } else {
        const box = el('div', { class: 'plot-box' });
        // wide cards (aspect up to 4.8) would be thin strips on a phone: below 700 px the CSS
        // switches to --aspect-narrow, capped at 1.8
        const aspect = card.aspect ?? 2.1;
        box.style.setProperty('--aspect', String(aspect));
        box.style.setProperty('--aspect-narrow', String(Math.min(aspect, 1.8)));
        const canvas = el('canvas', { role: 'img', 'aria-label': card.title });
        box.append(canvas);
        fig.append(box);
        this.plots.set(card.id, { plot: new Plot(canvas), canvas, title: card.title, fig });
      }
      this.stageEl.append(fig);
    }
    this.listenKey = null;
    this.renderTry();
    this.update(true);
  }

  /** Recompute and redraw on the next frame (slider drags call this many times per frame). */
  update(now = false) {
    if (now) return this.flush();
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => this.flush());
  }

  flush() {
    this.pending = false;
    if (!this.tab) return;
    const t0 = performance.now();
    this.tab.compute();
    this.redraw();
    this.renderReadouts();
    this.renderListen();
    this.syncUrl();
    this.statusEl.textContent = `${this.tab.status?.() ?? ''}${this.tab.status ? ' · ' : ''}computed in ${Math.round(performance.now() - t0)} ms`;
  }

  redraw() {
    if (!this.tab) return;
    for (const [id, p] of this.plots) {
      // tabs with modes can hide cards that do not apply (tab.cardVisible)
      const vis = this.tab.cardVisible ? this.tab.cardVisible(id) : true;
      if (p.fig.hidden === vis) p.fig.hidden = !vis;
      if (!vis) continue;
      if (p.html) this.tab.draw(id, p.html);
      else { this.tab.draw(id, p.plot); p.plot.end(); }
    }
  }

  renderReadouts() {
    const rows = this.tab.readouts();
    const body = el('tbody');
    for (const r of rows) {
      if (r.warn) { body.append(el('tr', { class: 'warn-row' }, el('td', { colspan: 2 }, el('span', { class: 'badge badge-warn', text: r.warn })))); continue; }
      body.append(el('tr', {}, el('td', { text: r.label }), el('td', { text: r.value, title: r.note ?? '' })));
    }
    this.readoutsEl.replaceChildren(el('table', { class: 'readout-table' }, body));
  }

  renderListen() {
    const sec = this.listenEl.closest('section');
    const items = this.tab.listen ?? [];
    const key = items.map((i) => i.label).join('|');
    if (key === this.listenKey) { this.listenItems = items; return; } // labels unchanged: keep the buttons (and any playing state)
    this.listenKey = key;
    this.listenItems = items;
    sec.hidden = items.length === 0;
    this.listenEl.replaceChildren();
    items.forEach((it, i) => {
      const b = el('button', { type: 'button', class: 'btn btn-listen', text: `▶ ${it.label}` });
      b.addEventListener('click', () => {
        const data = this.listenItems[i].make(); // the latest closure, so the clip matches the current settings
        for (const x of this.listenEl.querySelectorAll('.btn-listen')) x.classList.remove('playing');
        b.classList.add('playing');
        play(data, () => b.classList.remove('playing'));
      });
      this.listenEl.append(b);
    });
    if (this.tab.listenWarn) this.listenEl.append(el('span', { class: 'badge badge-warn listen-warn', text: this.tab.listenWarn }));
    if (this.tab.listenNote) this.listenEl.append(el('p', { class: 'hint', text: this.tab.listenNote }));
  }

  renderTry() {
    const ol = el('ol', { class: 'try-list' });
    for (const s of this.tab.tryThis ?? []) ol.append(el('li', { text: s }));
    this.tryEl.replaceChildren(ol);
  }

  syncUrl() {
    return writeState({ tab: this.tab.id, ...this.tab.getState(), ...assignmentParams(this.assignment) });
  }

  // ---- assignment links -------------------------------------------------------------------
  // An instructor sets the controls, types a note, and copies a link. A student opening it sees
  // the note in a banner and starts from exactly that view; "Back to the starting point" restores
  // it. "Lock" also hides the tab bar and the controls (the student can still read, listen and
  // export), with a way to open the full controls.

  initAssignment() {
    const input = document.getElementById('assign-note-input');
    input.maxLength = NOTE_MAX;
    const counter = document.getElementById('assign-count');
    const preview = document.getElementById('assign-preview');
    const upd = () => { const n = sanitizeNote(input.value); counter.textContent = `${Array.from(n).length} / ${NOTE_MAX}`; preview.textContent = n || '(no note)'; };
    input.addEventListener('input', upd); upd();
    document.getElementById('assign-copy').addEventListener('click', async () => {
      const a = { note: sanitizeNote(input.value), lock: document.getElementById('assign-lock').checked };
      const base = this.tab ? { tab: this.tab.id, ...this.tab.getState() } : { tab: 'about' };
      const url = buildUrl({ ...base, ...assignmentParams(a) });
      const out = document.getElementById('assign-url');
      out.value = url; out.hidden = false;
      const ok = await copyToClipboard(url);
      this.flash(ok ? 'Assignment link copied' : 'Copy the link from the box below the button');
    });
    document.getElementById('assign-restart').addEventListener('click', () => this.restart());
    document.getElementById('assign-open').addEventListener('click', () => {
      if (!this.assignment) return;
      this.assignment.lock = false; this.applyAssignmentView();
      if (this.tab) this.syncUrl();
    });
    this.applyAssignmentView();
  }

  applyAssignmentView() {
    const a = this.assignment, banner = document.getElementById('assign-banner');
    banner.hidden = !a;
    document.body.classList.toggle('locked', Boolean(a?.lock));
    if (!a) return;
    document.getElementById('assign-note').textContent = a.note || 'Start from the settings below.'; // textContent only, never HTML
    document.getElementById('assign-open').hidden = !a.lock;
  }

  restart() {
    this.state = { ...this.startState };
    const id = this.state.tab && this.tabs.some((t) => t.id === this.state.tab) ? this.state.tab : this.tabs[0].id;
    this.tab = null;
    this.select(id);
    this.flash('Back to the starting point');
  }

  async share() {
    const url = this.tab ? this.syncUrl() : writeState({ tab: 'about' });
    const ok = await copyToClipboard(url);
    this.flash(ok ? 'Link copied' : 'Copy failed: use the address bar');
  }

  /** Rebuild the current tab from its own getState() (after a tab changes several values at once). */
  reload() {
    if (!this.tab) return;
    const st = this.tab.getState(), out = { tab: this.tab.id };
    for (const [k, v] of Object.entries(st)) out[k] = String(v);
    this.state = out;
    this.select(this.tab.id);
  }

  reset() {
    if (!this.tab) return;
    this.state = Object.create(null);
    const id = this.tab.id;
    this.tab = null;
    this.select(id);
  }

  exportCsv() {
    if (!this.tab?.csv) return;
    download(`${this.tab.id}-traces.csv`, this.tab.csv());
  }

  exportPng() {
    if (!this.tab) return;
    const items = [...this.plots.values()].filter((p) => p.canvas && !p.fig.hidden);
    const dpr = window.devicePixelRatio || 1, pad = 12 * dpr, head = 22 * dpr;
    const W = Math.max(...items.map((p) => p.canvas.width));
    const H = items.reduce((s, p) => s + p.canvas.height + head + pad, pad);
    const out = document.createElement('canvas'); out.width = W + 2 * pad; out.height = H;
    const c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    let y = pad;
    c.font = `${13 * dpr}px system-ui, sans-serif`; c.fillStyle = '#1c1c1a'; c.textBaseline = 'top';
    for (const p of items) {
      c.fillText(p.title, pad, y); y += head;
      c.drawImage(p.canvas, pad, y); y += p.canvas.height + pad;
    }
    out.toBlob((b) => download(`${this.tab.id}-plots.png`, b, 'image/png'));
  }

  flash(text) {
    const n = document.getElementById('flash');
    n.textContent = text; n.hidden = false;
    clearTimeout(this.flashT); this.flashT = setTimeout(() => { n.hidden = true; }, 1800);
  }
}
