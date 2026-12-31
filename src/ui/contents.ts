// The contents: the book's chapters, sections and topics, each with its tick and its page.
//
// It slides over the book from the left, like a book's contents opened under your thumb.
// Only what is expanded is drawn: a chapter's notes when that chapter is open, a note's
// headings when that note is, so a vault of hundreds of notes is a dozen rows until you
// ask for more.
//
// Its second tab is everything kept on the book: the bookmarks, then every highlight and
// sticky note, in reading order. Its third is the job market, read against the book.
// A topic the market wants carries a star in the list, the more stars the more wanted.
//
// In a wide pane it is docked: a fixed sidebar beside the book, always there, and the book
// moves over for it. In full screen or a narrow pane it slides over the book instead and
// goes away when it has been used.

import { isTwice } from '../core/revise.ts';
import { Menu, setIcon } from 'obsidian';
import { moveInOrder, resetOrder, type BookNode } from '../core/book.ts';
import { ancestors, headingState, titleEcho, type KeyedHeading } from '../core/headings.ts';
import { isDone } from '../core/progress.ts';
import { sortBookmarks } from '../core/bookmarks.ts';
import type { ReaderView } from './reader.ts';
import { JobPanel } from './jobpanel.ts';
import { gapsIn, topicKey, whyOf, type SkillStat } from '../core/market/insight.ts';
import { drawSkillCard } from './skillcard.ts';

type Tab = 'contents' | 'notes' | 'job';

/** Below this width the contents slide over the book rather than sitting beside it. */
const DOCK_FROM = 980;

export class Contents {
  isOpen = false;
  docked = false;
  private tab: Tab = 'contents';
  private tabsEl: HTMLElement;
  private el: HTMLElement;
  private listEl: HTMLElement;
  private headEl: HTMLElement;
  private search: HTMLInputElement;
  private expanded = new Set<string>();
  /** Headings opened out in this list, by `path#key`. A heading that has headings under
   *  it starts folded: a note opens as its own short list of chapters, and the reader
   *  opens the ones they want. */
  private unfolded = new Set<string>();
  /** The note or folder being dragged to a new place in the book. */
  private dragging: BookNode | null = null;
  private timer = 0;
  /** Which text search is the current one. */
  private finding = 0;
  /** The note the reader was on when the list last marked it. */
  private lastId: string | undefined;
  private job: JobPanel;
  /** The topic whose star is opened out into what the market says, by its key, or a
   *  skill missing from the book, as `gap:<skill>`. */
  private openStar: string | null = null;
  private allGaps = false;

  constructor(private view: ReaderView, host: HTMLElement) {
    const backdrop = host.createDiv({ cls: 'sb-contents-backdrop' });
    backdrop.onclick = () => this.close();
    this.el = host.createDiv({ cls: 'sb-contents', attr: { role: 'navigation', 'aria-label': 'Contents' } });
    const top = this.el.createDiv({ cls: 'sb-contents-top' });
    this.headEl = top.createDiv({ cls: 'sb-contents-head' });
    const close = top.createDiv({ cls: 'sb-contents-close clickable-icon', attr: { 'aria-label': 'Close' } });
    setIcon(close, 'x');
    close.onclick = () => (this.docked ? this.toggle() : this.close());
    this.tabsEl = this.el.createDiv({ cls: 'sb-contents-tabs' });
    this.job = new JobPanel(view, () => this.rebuild());
    // Three tabs of one width, so each label is one short word; the full name is its tooltip.
    for (const [t, label, full] of [['contents', 'Contents', 'Contents'], ['notes', 'Saved', 'Notes & Bookmarks'], ['job', 'Job', 'Job market']] as const) {
      const b = this.tabsEl.createEl('button', { cls: 'sb-contents-tab', attr: { type: 'button', title: full, 'aria-label': full } });
      b.dataset.tab = t;
      b.setText(label);
      b.onclick = () => { this.tab = t; this.rebuild(); };
    }
    this.search = this.el.createEl('input', { cls: 'sb-contents-search', attr: { type: 'search', placeholder: 'Find' } });
    this.search.addEventListener('input', () => this.rebuild());
    this.search.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      // Escape clears what was typed first, and only closes the drawer once it is empty.
      if (this.search.value) { this.search.value = ''; this.rebuild(); } else this.close();
      e.stopPropagation();
    });
    this.listEl = this.el.createDiv({ cls: 'sb-contents-list' });
  }

  /** Open over the book, as opposed to docked beside it. */
  get isOverlay(): boolean { return this.isOpen && !this.docked; }

  // Docked whenever there is room and it has not been put away. Returns whether that changed.
  updateDock(): boolean {
    const wide = this.view.contentEl.clientWidth >= DOCK_FROM;
    // A floating window is the book and nothing else: the contents open over it when asked
    // for, and never stand beside it.
    const floating = this.view.contentEl.hasClass('sb-float');
    const want = wide && !floating && !this.view.isFullscreen() && this.view.plugin.data.settings.contentsPinned !== false;
    if (want === this.docked) return false;
    this.docked = want;
    this.view.contentEl.toggleClass('sb-docked', want);
    if (want) this.open();
    else this.close(true);
    return true;
  }

  /** From the toolbar's one Find button: the panel, with the cursor in its field. The
   *  contents, the notes, the bookmarks and the book's own words are all searched from
   *  there, so there is one place to look things up rather than two. */
  openSearch() {
    if (this.isOpen && this.view.doc.activeElement === this.search) { this.close(); return; }
    if (!this.isOpen) this.open();
    this.tab = 'contents';
    this.rebuild();
    window.setTimeout(() => { this.search.focus(); this.search.select(); }, 60);
  }

  toggle() {
    const s = this.view.plugin.data.settings;
    const canDock = this.view.contentEl.clientWidth >= DOCK_FROM && !this.view.isFullscreen();
    if (canDock) {
      // In a wide pane the button puts the sidebar away, or brings it back for good.
      s.contentsPinned = !this.docked;
      this.view.plugin.save();
      this.view.relayout();
      return;
    }
    this.isOpen ? this.close() : this.open();
  }

  /** Escape: only a sliding drawer goes away; a docked sidebar stays. */
  dismiss(): boolean {
    if (!this.isOverlay) return false;
    this.close();
    return true;
  }

  open(tab?: Tab) {
    if (tab) this.tab = tab;
    this.isOpen = true;
    this.view.contentEl.addClass('sb-contents-open');
    this.expandCurrent();
    this.rebuild();
    window.setTimeout(() => (this.listEl.querySelector('.is-here') || this.listEl.querySelector('.is-current'))?.scrollIntoView({ block: 'center' }), 30);
  }

  /** Returns whether it was open. A docked sidebar only closes when it is undocked. */
  close(force = false): boolean {
    if (this.docked && !force) return false;
    const was = this.isOpen;
    this.isOpen = false;
    this.view.contentEl.removeClass('sb-contents-open');
    return was;
  }

  refreshSoon() {
    if (!this.isOpen) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.rebuild(), 250);
  }

  /**
   * Where the reader is, marked in the list: the note lit, and under it the heading the
   * page is on, lit more strongly with a bar of the book's colour. What is folded away is
   * stood in for by the nearest row over it that is drawn: the folder for a note, the
   * heading over it for a heading. A docked list opens out each new note as it is reached.
   */
  markCurrent() {
    if (!this.isOpen) return;
    const id = this.view.currentId();
    if (this.docked && id !== this.lastId && !this.search.value.trim() && this.tab === 'contents') {
      this.lastId = id;
      this.expandCurrent();
      this.rebuild();
      return;
    }
    this.lastId = id;
    this.listEl.querySelectorAll('.is-current, .is-here').forEach(e => { e.removeClass('is-current'); e.removeClass('is-here'); });
    if (!id) return;
    const find = (rid: string) => this.listEl.querySelector<HTMLElement>(`[data-id="${CSS.escape(rid)}"]`);
    let row = find(id);
    const parts = id.replace(/^folder:/, '').split('/');
    for (let k = parts.length - 1; !row && k > 0; k--) row = find(`folder:${parts.slice(0, k).join('/')}`);
    row?.addClass('is-current');
    let here: HTMLElement | null = null;
    const h = this.view.currentHeading();
    if (h) {
      for (const k of [h.index, ...ancestors(this.view.headingsOf(h.path), h.index)]) {
        here = find(`${h.path}#${k}`);
        if (here) break;
      }
    }
    here?.addClass('is-here');
    const target = here || row;
    if (target && this.docked) target.scrollIntoView({ block: 'nearest' });
  }

  /** The folders down to the note being read opened out, the note itself, and the headings
   *  over the one the page is on, so the place is in view the moment the list opens. */
  private expandCurrent() {
    const id = this.view.currentId();
    if (!id || id === 'cover' || id === 'back') return;
    const path = id.replace(/^folder:/, '');
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) this.expanded.add(parts.slice(0, i).join('/'));
    const h = this.view.currentHeading();
    if (!h) return;
    const hs = this.view.headingsOf(h.path);
    for (const k of ancestors(hs, h.index)) this.unfolded.add(`${h.path}#${hs[k].key}`);
  }

  rebuild() {
    const book = this.view.book;
    if (!book) return;
    const st = this.view.statsOfNodes(book.nodes);
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
    // The drawer's own colour is the book's.
    for (const c of Array.from(this.el.classList)) if (c.startsWith('sb-a')) this.el.removeClass(c);
    if (this.view.entries[0]) this.view.paintAccent(this.el, this.view.entries[0]);
    this.headEl.empty();
    this.headEl.createDiv({ cls: 'sb-contents-title', text: book.title });
    // How far through, in words only: the bar said the same thing again, right under the
    // book's name, where the panel wants to get on with the chapters.
    this.headEl.createDiv({ cls: 'sb-contents-meta', text: `${pct}% studied · ${st.done} of ${st.total} topics` });

    // The job is set and followed in Life: its tab is there, not here.
    const away = !!this.view.plugin.market.aim;
    if (away && this.tab === 'job') this.tab = 'contents';
    this.tabsEl.querySelectorAll<HTMLElement>('.sb-contents-tab').forEach(b => {
      b.toggleClass('is-active', b.dataset.tab === this.tab);
      b.toggle(b.dataset.tab !== 'job' || !away);
    });

    this.listEl.empty();
    this.job.detach();
    const q = this.search.value.trim().toLowerCase();
    this.search.placeholder = this.tab === 'job' ? 'Find a skill, job or question' : 'Find';
    if (this.tab === 'notes') this.drawSaved(book.files, q);
    else if (this.tab === 'job') this.job.draw(this.listEl, q);
    else if (q) { this.drawMatches(book.files, q); void this.drawPlaces(q); }
    else { this.drawNodes(book.nodes, 0); this.drawGaps(book.files); }
    this.markCurrent();
  }

  /** The book's own words, under the chapters and headings that matched: the same
   *  search the find bar does, in the panel, so looking something up is one place and
   *  not two. It arrives late, because a long book is read in bites; a token keeps a
   *  slow answer from landing under a later question. */
  private async drawPlaces(q: string) {
    const mine = ++this.finding;
    const hits = await this.view.find.places(q);
    if (mine !== this.finding || !this.isOpen) return;
    const body = hits.filter(h => h.kind === 'body' || h.kind === 'code');
    if (!body.length) return;
    this.listEl.createDiv({ cls: 'sb-notes-head', text: `In the text · ${body.length}` });
    for (const hit of body) {
      const row = this.listEl.createDiv({ cls: 'sb-place' });
      const top = row.createDiv({ cls: 'sb-place-top' });
      top.createSpan({ cls: 'sb-place-note', text: hit.title });
      const page = this.view.pageNumberOf(hit.path);
      if (page !== null) top.createSpan({ cls: 'sb-toc-page', text: String(page) });
      if (hit.heading) top.createSpan({ cls: 'sb-place-head', text: hit.heading });
      row.createDiv({ cls: 'sb-place-line', text: hit.text });
      row.onclick = () => {
        void this.view.goToHit(hit);
        if (this.isOverlay && this.view.geo && this.view.geo.colW < 420) this.close();
      };
    }
  }

  /** The Job tab: the jobs, the interviews and where they came from. */
  showJob() {
    this.search.value = '';
    this.open('job');
  }

  /** A topic of the contents with what the market says about it opened under it: a star
   *  on the page, or its heading's menu, lands here. */
  showTopic(key: string) {
    const [path, at] = key.split('#');
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) this.expanded.add(parts.slice(0, i).join('/'));
    if (at !== undefined) {
      const hs = this.view.headingsOf(path);
      for (const k of ancestors(hs, Number(at))) this.unfolded.add(`${path}#${hs[k].key}`);
    }
    this.openStar = key;
    this.search.value = '';
    this.open('contents');
    window.setTimeout(() => this.listEl.querySelector(`[data-id="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' }), 40);
  }

  /** The market changed: the Job tab and the stars are drawn again. */
  marketChanged() {
    if (this.isOpen) this.refreshSoon();
  }

  /**
   * What the market says about a topic, on its row: a star, the share of jobs that ask for
   * it, and "Today" when it is one of today's reads. The star opens the rest out under
   * the row: the lines from the jobs, the questions asked, the other notes that teach it.
   */
  private star(row: HTMLElement, key: string) {
    const m = this.view.plugin.market;
    const st = m.starOf(key);
    if (!st) return;
    const { market, plan } = m.read();
    const skills = st.skills.map(id => market.skills.find(k => k.id === id)).filter((k): k is SkillStat => !!k).sort((a, b) => b.score - a.score);
    if (!skills.length) return;
    // Before the page number, so the numbers stay in one column.
    const page = row.querySelector('.sb-toc-page');
    const put = (el: HTMLElement) => (page ? row.insertBefore(el, page) : row.appendChild(el));
    if (plan.some(p => topicKey(p.topic) === key)) put(createSpan({ cls: 'sb-toc-today', text: 'Today' }));
    const open = this.openStar === key;
    const s = createEl('button', { cls: `sb-toc-star is-t${st.tier}${open ? ' is-open' : ''}`, attr: { type: 'button', 'aria-expanded': String(open) } });
    s.createSpan({ cls: 'sb-toc-star-i', text: '★' });
    s.createSpan({ cls: 'sb-toc-star-n', text: `${Math.round(skills[0].share * 100)}%` });
    s.setAttr('aria-label', `${skills.map(k => k.label).join(', ')}: ${whyOf(skills[0])}`);
    s.onclick = e => { e.stopPropagation(); this.openStar = open ? null : key; this.rebuild(); };
    put(s);
    if (open) row.after(this.cards(row, skills.slice(0, 2), key));
  }

  /** What the market says about some skills, under a row, at the row's depth. */
  private cards(row: HTMLElement, skills: SkillStat[], here?: string): HTMLElement {
    const holder = createDiv({ cls: 'sb-toc-skill' });
    holder.style.setProperty('--depth', row.style.getPropertyValue('--depth') || '0');
    for (const k of skills) drawSkillCard(holder, this.view.plugin.market, k, here);
    return holder;
  }

  /**
   * At the foot of the contents: what the jobs want that no note of this book teaches,
   * most wanted first, with where else in the vault it is taught when it is.
   */
  private drawGaps(files: BookNode[]) {
    const m = this.view.plugin.market;
    if (!m.on || !m.last) return;
    const gaps = gapsIn(m.read().market, new Set(files.map(f => f.path)));
    if (!gaps.length) return;
    const sec = this.listEl.createDiv({ cls: 'sb-toc-gaps' });
    const head = sec.createDiv({ cls: 'sb-toc-gaps-h' });
    head.createSpan({ text: 'Not in this book' });
    head.createSpan({ cls: 'sb-toc-gaps-n', text: String(gaps.length) });
    sec.createDiv({ cls: 'sb-toc-gaps-d', text: 'Wanted by jobs for you, and no note here teaches it.' });
    const shown = this.allGaps ? gaps : gaps.slice(0, 8);
    for (const { skill: k, elsewhere } of shown) {
      const key = `gap:${k.id}`;
      const open = this.openStar === key;
      const row = this.listEl.createDiv({ cls: `sb-toc-gap${open ? ' is-open' : ''}` });
      row.createSpan({ cls: `sb-toc-gap-stars is-t${k.tier}`, text: '★'.repeat(k.tier) });
      const words = row.createDiv({ cls: 'sb-toc-gap-t' });
      words.createDiv({ cls: 'sb-toc-gap-name', text: k.label });
      const first = elsewhere[0];
      words.createDiv({
        cls: 'sb-toc-gap-in',
        text: first ? `In ${first.path.split('/').pop()!.replace(/\.md$/, '')}${elsewhere.length > 1 ? ` and ${elsewhere.length - 1} more` : ''}` : 'Not in any note yet',
      });
      row.createSpan({ cls: 'sb-toc-gap-n', text: `${Math.round(k.share * 100)}%` });
      row.onclick = () => { this.openStar = open ? null : key; this.rebuild(); };
      if (open) row.after(this.cards(row, [k]));
    }
    if (shown.length < gaps.length) {
      const more = this.listEl.createEl('button', { cls: 'sb-toc-gaps-more', attr: { type: 'button' } });
      more.setText(`Show all ${gaps.length}`);
      more.onclick = () => { this.allGaps = true; this.rebuild(); };
    }
  }

  /** Everything kept on the book: the bookmarks first, then the highlights and notes. */
  private drawSaved(files: BookNode[], q: string) {
    const marks = this.drawMarks(files, q);
    const notes = this.drawNotes(files, q, marks > 0);
    if (marks || notes) return;
    const empty = this.listEl.createDiv({ cls: 'sb-contents-empty' });
    empty.createDiv({ cls: 'sb-notes-empty-title', text: q ? 'Nothing kept matches.' : 'Nothing kept yet' });
    if (!q) {
      empty.createDiv({ text: 'Select any text to highlight it or pin a sticky note to it.' });
      empty.createDiv({ text: 'Point at a line or a picture and press the bookmark on its right, or right-click a page to keep it.' });
    }
  }

  // Every bookmark in the book, under its note, in reading order: a page, a line or a
  // picture, with the page it is on. A click goes there; the cross lets it go.
  private drawMarks(files: BookNode[], q: string): number {
    const order = new Map(files.map((f, i) => [f.path, i]));
    const list = sortBookmarks(this.view.plugin.data.bookmarks, order, q);
    if (!list.length) return 0;
    this.listEl.createDiv({ cls: 'sb-saved-head', text: `Bookmarks · ${list.length}` });
    let lastPath = '';
    for (const b of list) {
      if (b.path !== lastPath) {
        lastPath = b.path;
        const f = files.find(x => x.path === b.path);
        const head = this.listEl.createDiv({ cls: 'sb-notes-head' });
        if (f?.num) head.createSpan({ cls: 'sb-toc-num', text: f.num });
        head.createSpan({ text: f?.title || b.path });
      }
      const row = this.listEl.createDiv({ cls: `sb-mark-row is-${b.kind}` });
      setIcon(row.createSpan({ cls: 'sb-mark-row-i' }), b.kind === 'page' ? 'file' : b.kind === 'image' ? 'image' : 'bookmark');
      row.createSpan({ cls: 'sb-mark-row-t', text: b.label });
      const start = this.view.bookmarkStart(b);
      if (start !== null) row.createSpan({ cls: 'sb-toc-page', text: String(start + (b.local ?? 0)) });
      const x = row.createEl('button', { cls: 'sb-mark-row-x clickable-icon', attr: { type: 'button', 'aria-label': 'Remove bookmark' } });
      setIcon(x, 'x');
      x.onclick = e => { e.stopPropagation(); this.view.plugin.dropBookmark(b.id); };
      row.onclick = () => { void this.view.goToBookmark(b.id); if (this.isOverlay && this.view.geo && this.view.geo.colW < 420) this.close(); };
    }
    return list.length;
  }

  // Every highlight and note, grouped under its note, in the order the book reads.
  private drawNotes(files: BookNode[], q: string, headed = false): number {
    const all = this.view.plugin.data.annotations;
    let any = 0;
    const count = files.reduce((n, f) => n + (all[f.path] || []).filter(a => !q || a.quote.toLowerCase().includes(q) || a.note.toLowerCase().includes(q)).length, 0);
    if (count && headed) this.listEl.createDiv({ cls: 'sb-saved-head', text: `Highlights & notes · ${count}` });
    for (const f of files) {
      const list = (all[f.path] || []).filter(a => !q || a.quote.toLowerCase().includes(q) || a.note.toLowerCase().includes(q));
      if (list.length === 0) continue;
      any += list.length;
      const head = this.listEl.createDiv({ cls: 'sb-notes-head' });
      if (f.num) head.createSpan({ cls: 'sb-toc-num', text: f.num });
      head.createSpan({ text: f.title });
      for (const a of list) {
        const item = this.listEl.createDiv({ cls: `sb-notes-item sb-c-${a.color}` });
        item.createDiv({ cls: 'sb-notes-quote', text: a.quote.replace(/\s+/g, ' ').trim() });
        if (a.note.trim()) item.createDiv({ cls: 'sb-notes-text', text: a.note.trim() });
        const meta = item.createDiv({ cls: 'sb-notes-meta' });
        meta.createSpan({ text: new Date(a.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) });
        if (this.view.annotationFound(f.path, a.id) === false) meta.createSpan({ cls: 'sb-notes-lost', text: 'Text changed, highlight not found' });
        item.onclick = () => { void this.view.goToAnnotation(f.path, a.id); if (this.isOverlay && this.view.geo && this.view.geo.colW < 420) this.close(); };
      }
    }
    if (!any) return 0;
    const copy = this.listEl.createEl('button', { cls: 'sb-notes-copy', attr: { type: 'button' } });
    copy.setText('Copy all as Markdown');
    copy.onclick = () => this.view.copyAnnotations();
    return any;
  }

  private drawNodes(nodes: BookNode[], depth: number) {
    for (const n of nodes) {
      const id = n.kind === 'file' ? n.path : 'folder:' + n.path;
      const open = this.expanded.has(n.path);
      const headings = n.kind === 'file' ? this.view.headingsOf(n.path) : [];
      // A first heading that only repeats the note's own name is left out, so the list
      // does not say "Proton Clone" twice over.
      const echo = n.kind === 'file' ? titleEcho(headings, n.title) : null;
      const shown = headings.filter((_, i) => i !== echo);
      const expandable = n.kind === 'folder' ? n.children.length > 0 : shown.length > 0;
      const row = this.row(depth, id, n.num, n.title, n.kind === 'folder' ? 'folder' : 'file');
      this.view.paintAccent(row, n);
      if (n.kind === 'file') this.star(row, n.path);
      if (n.depth === 1 && n.kind === 'folder') row.addClass('is-chapter');

      const twist = row.querySelector<HTMLElement>('.sb-toc-twist')!;
      if (expandable) {
        setIcon(twist, 'chevron-right');
        twist.toggleClass('is-open', open);
        twist.onclick = e => { e.stopPropagation(); open ? this.expanded.delete(n.path) : this.expanded.add(n.path); this.rebuild(); };
      }
      const st = this.view.statsOf(n);
      this.setCheck(row, st.done, st.total, () => void this.view.toggleNode(n));
      const page = this.view.pageNumberOf(id);
      row.querySelector('.sb-toc-page')!.setText(page ? String(page) : '');
      row.onclick = () => { void this.view.goToId(id); if (this.isOverlay && this.view.geo && this.view.geo.colW < 420) this.close(); };
      row.oncontextmenu = e => this.menu(e, n);
      this.draggable(row, n);

      if (!open) continue;
      if (n.kind === 'folder') this.drawNodes(n.children, depth + 1);
      else {
        const top = Math.min(...shown.map(h => h.level));
        // A heading with headings under it folds them away, the way the note itself does.
        // Everything deeper than a folded one is passed over until the list comes back up
        // to its level, which is all the nesting this needs: the headings are in order.
        let hideBelow = Infinity;
        headings.forEach((h, i) => {
          if (i === echo) return;
          if (h.level > hideBelow) return;
          hideBelow = Infinity;
          const hr = this.row(depth + 1 + (h.level - top), `${n.path}#${i}`, '', h.text, 'heading');
          this.view.paintAccent(hr, n);
          this.star(hr, `${n.path}#${i}`);
          this.setState(hr, this.headingState(n.path, headings, i), () => this.view.toggleHeading(n.path, i));
          hr.toggleClass('is-twice', isTwice(this.view.plugin.data.progress[n.path]?.[headings[i].key]));
          const p = this.view.pageNumberOf(n.path, i);
          hr.querySelector('.sb-toc-page')!.setText(p ? String(p) : '');
          hr.onclick = () => void this.view.goToHeading(n.path, i);
          hr.oncontextmenu = e => this.topicMenu(e, n.path, i);

          const kids = !!headings[i + 1] && headings[i + 1].level > h.level;
          if (!kids) return;
          const key = `${n.path}#${h.key}`;
          const folded = !this.unfolded.has(key);
          const tw = hr.querySelector<HTMLElement>('.sb-toc-twist')!;
          setIcon(tw, 'chevron-right');
          tw.toggleClass('is-open', !folded);
          tw.onclick = e => {
            e.stopPropagation();
            folded ? this.unfolded.add(key) : this.unfolded.delete(key);
            this.rebuild();
          };
          if (folded) hideBelow = h.level;
        });
      }
    }
  }

  private drawMatches(files: BookNode[], q: string) {
    let shown = 0;
    for (const n of files) {
      if (shown > 300) break;
      const hit = `${n.num} ${n.title}`.toLowerCase().includes(q);
      const headings = this.view.headingsOf(n.path);
      const hits = headings.map((h, i) => [h, i] as const).filter(([h]) => h.text.toLowerCase().includes(q));
      if (!hit && hits.length === 0) continue;
      const row = this.row(0, n.path, n.num, n.title, 'file');
      this.view.paintAccent(row, n);
      const st = this.view.statsOf(n);
      this.setCheck(row, st.done, st.total, () => void this.view.toggleNode(n));
      row.onclick = () => void this.view.goToId(n.path);
      row.oncontextmenu = e => this.menu(e, n);
      shown++;
      for (const [h, i] of hits) {
        const hr = this.row(1, `${n.path}#${i}`, '', h.text, 'heading');
        this.view.paintAccent(hr, n);
        this.star(hr, `${n.path}#${i}`);
        this.setState(hr, this.headingState(n.path, headings, i), () => this.view.toggleHeading(n.path, i));
        hr.toggleClass('is-twice', isTwice(this.view.plugin.data.progress[n.path]?.[headings[i].key]));
        hr.onclick = () => void this.view.goToHeading(n.path, i);
        hr.oncontextmenu = e => this.topicMenu(e, n.path, i);
        shown++;
      }
    }
    if (shown === 0) this.listEl.createDiv({ cls: 'sb-contents-empty', text: 'Nothing in this book matches.' });
  }

  private row(depth: number, id: string, num: string, title: string, kind: string): HTMLElement {
    const row = this.listEl.createDiv({ cls: `sb-toc-row is-${kind}` });
    row.dataset.id = id;
    row.style.setProperty('--depth', String(depth));
    row.createSpan({ cls: 'sb-toc-twist' });
    row.createEl('button', { cls: 'sb-toc-check', attr: { type: 'button', 'aria-label': 'Done' } });
    if (num) row.createSpan({ cls: 'sb-toc-num', text: num });
    row.createSpan({ cls: 'sb-toc-title', text: title });
    row.createSpan({ cls: 'sb-toc-page' });
    return row;
  }

  private setCheck(row: HTMLElement, done: number, total: number, toggle: () => void) {
    this.setState(row, total > 0 && done >= total ? 'done' : done > 0 ? 'partial' : 'none', toggle);
  }

  /** A topic's tick: ticked, half done because some of the topics under it are, or not. */
  private setState(row: HTMLElement, state: 'done' | 'partial' | 'none', toggle: () => void) {
    const btn = row.querySelector<HTMLElement>('.sb-toc-check')!;
    btn.toggleClass('is-done', state === 'done');
    btn.toggleClass('is-partial', state === 'partial');
    btn.setAttr('aria-pressed', state === 'done' ? 'true' : state === 'partial' ? 'mixed' : 'false');
    btn.onclick = e => { e.stopPropagation(); toggle(); };
  }

  private headingState(path: string, headings: KeyedHeading[], i: number) {
    const progress = this.view.plugin.data.progress;
    return headingState(headings, i, k => isDone(progress, path, headings[k].key));
  }

  private copyLocation(path: string, heading?: number) { this.view.plugin.copyLocation(path, heading); }

  private topicMenu(e: MouseEvent, path: string, i: number) {
    e.preventDefault();
    const menu = new Menu();
    menu.addItem(it => it.setTitle('Copy location').setIcon('copy').onClick(() => this.copyLocation(path, i)));
    menu.addItem(it => it.setTitle('Go to').setIcon('book-open').onClick(() => void this.view.goToHeading(path, i)));
    menu.showAtMouseEvent(e);
  }

  // Order and membership, chosen from the contents: written to the plugin's data, never to
  // the notes.
  private menu(e: MouseEvent, n: BookNode) {
    e.preventDefault();
    const view = this.view;
    const plugin = view.plugin;
    const conf = plugin.book(view.root);
    const siblings = this.siblingsOf(n).map(s => s.path);
    const menu = new Menu();
    menu.addItem(i => i.setTitle('Copy location').setIcon('copy').onClick(() => this.copyLocation(n.path)));
    menu.addSeparator();
    if (n.kind === 'file') {
      menu.addItem(i => i.setTitle('Open note').setIcon('file-text').onClick(() => view.openNote(false, n.path)));
      menu.addItem(i => i.setTitle('Edit beside the book').setIcon('pencil').onClick(() => view.openNote(true, n.path)));
      menu.addSeparator();
    }
    const st = view.statsOf(n);
    menu.addItem(i => i.setTitle(st.done < st.total ? 'Mark all done' : 'Mark all not done').setIcon('check-check').onClick(() => void view.toggleNode(n)));
    menu.addSeparator();
    menu.addItem(i => i.setTitle('Move up').setIcon('arrow-up').onClick(() => {
      conf.order = moveInOrder(conf.order, siblings, n.path, -1); plugin.save(); view.structureChanged();
    }));
    menu.addItem(i => i.setTitle('Move down').setIcon('arrow-down').onClick(() => {
      conf.order = moveInOrder(conf.order, siblings, n.path, 1); plugin.save(); view.structureChanged();
    }));
    if (siblings.some(p => conf.order.includes(p))) {
      menu.addItem(i => i.setTitle('Back to name order here').setIcon('arrow-down-a-z').onClick(() => {
        conf.order = resetOrder(conf.order, siblings); plugin.save(); view.structureChanged();
      }));
    }
    menu.addSeparator();
    menu.addItem(i => i.setTitle('Leave out of this book').setIcon('eye-off').onClick(() => {
      conf.exclude.push(n.path); plugin.save(); view.structureChanged();
    }));
    menu.showAtMouseEvent(e);
  }

  // A note or folder dragged above or below another in the same folder takes that place in
  // the book; its pages move with it. The order is the plugin's, the files stay where they are.
  private draggable(row: HTMLElement, n: BookNode) {
    row.draggable = true;
    const clear = () => { row.removeClass('drop-above'); row.removeClass('drop-below'); };
    row.addEventListener('dragstart', e => {
      this.dragging = n;
      e.dataTransfer?.setData('text/sb-node', n.path);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      row.addClass('is-dragging');
    });
    row.addEventListener('dragend', () => { this.dragging = null; row.removeClass('is-dragging'); });
    row.addEventListener('dragover', e => {
      const from = this.dragging;
      if (!from || from === n || !this.siblingsOf(n).includes(from)) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const below = e.clientY > r.top + r.height / 2;
      row.toggleClass('drop-below', below);
      row.toggleClass('drop-above', !below);
    });
    row.addEventListener('dragleave', clear);
    row.addEventListener('drop', e => {
      const from = this.dragging;
      const below = row.hasClass('drop-below');
      clear();
      if (!from || from === n) return;
      const siblings = this.siblingsOf(n).map(s => s.path);
      if (!siblings.includes(from.path)) return;
      e.preventDefault();
      const others = siblings.filter(p => p !== from.path);
      const to = others.indexOf(n.path) + (below ? 1 : 0);
      const conf = this.view.plugin.book(this.view.root);
      conf.order = moveInOrder(conf.order, siblings, from.path, to - siblings.indexOf(from.path));
      this.view.plugin.save();
      this.view.structureChanged();
    });
  }

  private siblingsOf(n: BookNode): BookNode[] {
    const book = this.view.book!;
    const find = (nodes: BookNode[]): BookNode[] | null => {
      if (nodes.includes(n)) return nodes;
      for (const c of nodes) {
        if (c.kind !== 'folder') continue;
        const r = find(c.children);
        if (r) return r;
      }
      return null;
    };
    return find(book.nodes) || [];
  }
}

