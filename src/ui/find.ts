// Find: one box in the middle of the desk, and everywhere in the book those words are.
//
// It is the thing a reader reaches for mid-sentence, so it opens over the book without
// moving it, lists the topic and the line together (the topic alone is never enough to
// know whether this is the hit you meant), and on being chosen turns the pages to it and
// pulses the line it found. Cmd+F opens it, because that is the key the hand already knows.
//
// The book's notes are read once and kept, each until its note changes, so typing is
// instant from the second keystroke on.

import { setIcon, type TFile } from 'obsidian';
import { search, terms, type FindDoc, type Hit } from '../core/find.ts';
import type { ReaderView } from './reader.ts';

/** Nothing is searched until this much has been typed: one letter is the whole book. */
const MIN = 2;

export class Find {
  isOpen = false;
  private wrap: HTMLElement;
  private panel: HTMLElement;
  private input: HTMLInputElement;
  private listEl: HTMLElement;
  private noteEl: HTMLElement;
  private docs = new Map<string, { mtime: number; doc: FindDoc }>();
  private hits: Hit[] = [];
  private cursor = 0;
  private timer = 0;
  private indexing = false;

  constructor(private view: ReaderView, host: HTMLElement) {
    this.wrap = host.createDiv({ cls: 'sb-find-wrap' });
    this.wrap.onclick = e => { if (e.target === this.wrap) this.close(); };
    this.panel = this.wrap.createDiv({ cls: 'sb-find', attr: { role: 'dialog', 'aria-label': 'Search this book' } });

    const top = this.panel.createDiv({ cls: 'sb-find-top' });
    setIcon(top.createDiv({ cls: 'sb-find-icon' }), 'search');
    this.input = top.createEl('input', {
      cls: 'sb-find-input',
      attr: { type: 'text', placeholder: 'Search this book', spellcheck: 'false', 'aria-label': 'Search this book' },
    });
    const clear = top.createEl('button', { cls: 'sb-find-clear', attr: { type: 'button', 'aria-label': 'Clear' } });
    setIcon(clear, 'x');
    clear.onclick = () => { this.input.value = ''; this.input.focus(); this.run(); };

    this.listEl = this.panel.createDiv({ cls: 'sb-find-list', attr: { role: 'listbox' } });
    this.noteEl = this.panel.createDiv({ cls: 'sb-find-hint' });

    this.input.addEventListener('input', () => { window.clearTimeout(this.timer); this.timer = window.setTimeout(() => this.run(), 90); });
    this.input.addEventListener('keydown', e => this.onKey(e));
    // Typing is what this is for, so the box keeps the keyboard whatever is clicked in it.
    this.panel.addEventListener('mousedown', e => { if (e.target !== this.input) e.preventDefault(); });
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open(query?: string) {
    this.isOpen = true;
    this.wrap.addClass('is-shown');
    if (query !== undefined) this.input.value = query;
    this.input.focus();
    this.input.select();
    void this.index();
    this.run();
  }

  /** Returns whether it was open, so Escape can be passed on when it was not. */
  close(): boolean {
    if (!this.isOpen) return false;
    this.isOpen = false;
    this.wrap.removeClass('is-shown');
    window.clearTimeout(this.timer);
    this.view.contentEl.focus();
    return true;
  }

  /** The book's notes changed: forget what was read, so the next search is of the new text. */
  invalidate(path?: string) {
    if (path) this.docs.delete(path); else this.docs.clear();
  }

  // ── reading the book ────────────────────────────────────────────────────

  /** The places in the book's own words that match, for whoever is asking: the sidebar
   *  searches with the same index this bar does, so one search answers both. */
  async places(q: string, limit = 40): Promise<Hit[]> {
    await this.index();
    const docs = [...this.docs.values()].map(d => d.doc);
    return q.trim().length >= MIN ? search(docs, q.trim(), limit, 3) : [];
  }

  private async index() {
    if (this.indexing || !this.view.book) return;
    this.indexing = true;
    try {
      const files = this.view.book.files;
      let read = 0;
      for (const node of files) {
        const file = this.view.app.vault.getFileByPath(node.path);
        if (!file) { this.docs.delete(node.path); continue; }
        const have = this.docs.get(node.path);
        if (have && have.mtime === file.stat.mtime) continue;
        this.docs.set(node.path, { mtime: file.stat.mtime, doc: await this.read(file, node.title) });
        // A long book is read in bites, and what has been read already is searchable.
        if (++read % 12 === 0) { if (this.isOpen) this.run(); await new Promise(r => window.setTimeout(r, 0)); }
      }
      const live = new Set(files.map(f => f.path));
      for (const p of [...this.docs.keys()]) if (!live.has(p)) this.docs.delete(p);
    } finally {
      this.indexing = false;
      if (this.isOpen) this.run();
    }
  }

  private async read(file: TFile, title: string): Promise<FindDoc> {
    const text = await this.view.plugin.knowledge.text(file);
    const headings = (await this.view.plugin.index.get(file)).map(h => ({ text: h.text, line: h.line }));
    return { path: file.path, title, headings, lines: text.split(/\r?\n/) };
  }

  // ── searching ───────────────────────────────────────────────────────────

  private run() {
    const q = this.input.value.trim();
    const docs = [...this.docs.values()].map(d => d.doc);
    this.hits = q.length >= MIN ? search(docs, q) : [];
    this.cursor = 0;
    this.draw(q);
  }

  private draw(q: string) {
    this.listEl.empty();
    const words = terms(q);
    if (q.length < MIN) {
      this.listEl.createDiv({ cls: 'sb-find-empty', text: this.indexing ? 'Reading the book…' : 'Type to search every page of this book.' });
      this.hint('');
      return;
    }
    if (this.hits.length === 0) {
      this.listEl.createDiv({ cls: 'sb-find-empty', text: this.indexing ? 'Reading the book…' : `Nothing in this book says “${q}”.` });
      this.hint('');
      return;
    }
    this.hits.forEach((hit, i) => {
      const row = this.listEl.createDiv({ cls: 'sb-find-row', attr: { role: 'option' } });
      row.dataset.i = String(i);
      if (i === this.cursor) row.addClass('is-current');
      const kind = row.createDiv({ cls: `sb-find-kind is-${hit.kind}` });
      setIcon(kind, hit.kind === 'title' ? 'book-open' : hit.kind === 'heading' ? 'hash' : hit.kind === 'code' ? 'code' : 'align-left');
      const body = row.createDiv({ cls: 'sb-find-body' });
      const line = body.createDiv({ cls: 'sb-find-text' + (hit.kind === 'code' ? ' is-code' : '') });
      mark(line, hit.text, words);
      const where = body.createDiv({ cls: 'sb-find-where' });
      where.createSpan({ cls: 'sb-find-note', text: hit.title });
      if (hit.heading) {
        where.createSpan({ cls: 'sb-find-arrow', text: '›' });
        where.createSpan({ text: hit.heading });
      }
      row.onmouseenter = () => this.point(i, false);
      row.onclick = () => void this.choose(i);
    });
    this.hint(`${this.hits.length} ${this.hits.length === 1 ? 'place' : 'places'}${this.indexing ? ', still reading the book' : ''}`);
    this.point(this.cursor, true);
  }

  private hint(text: string) {
    this.noteEl.empty();
    if (text) this.noteEl.createSpan({ text });
    const keys = this.noteEl.createSpan({ cls: 'sb-find-keys' });
    keys.createSpan({ text: '↑↓ move' });
    keys.createSpan({ text: '⏎ go' });
    keys.createSpan({ text: 'esc close' });
  }

  private point(i: number, scroll: boolean) {
    this.cursor = Math.max(0, Math.min(this.hits.length - 1, i));
    const rows = Array.from(this.listEl.children) as HTMLElement[];
    rows.forEach(r => r.toggleClass('is-current', r.dataset.i === String(this.cursor)));
    if (scroll) rows.find(r => r.dataset.i === String(this.cursor))?.scrollIntoView({ block: 'nearest' });
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) { e.preventDefault(); this.point(this.cursor + 1, true); return; }
    if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) { e.preventDefault(); this.point(this.cursor - 1, true); return; }
    if (e.key === 'Enter') { e.preventDefault(); void this.choose(this.cursor); return; }
    // Everything else is typing: the book's own keys must not turn the page under it.
    e.stopPropagation();
  }

  private async choose(i: number) {
    const hit = this.hits[i];
    if (!hit) return;
    this.point(i, false);
    this.close();
    await this.view.goToHit(hit);
  }
}

/** The line, with the words that were searched for picked out of it. */
function mark(el: HTMLElement, text: string, words: string[]) {
  const low = text.toLowerCase();
  const spans: Array<[number, number]> = [];
  for (const w of words) {
    for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) spans.push([i, i + w.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let at = 0;
  for (const [s, e] of spans) {
    if (s < at) continue;
    if (s > at) el.createSpan({ text: text.slice(at, s) });
    el.createEl('strong', { text: text.slice(s, e) });
    at = e;
  }
  if (at < text.length) el.createSpan({ text: text.slice(at) });
}
