// The bookmarks, from the toolbar.
//
// The button opens the list of what is kept in this book, each row with a small picture of
// the thing itself, so it is recognised before it is read. Picking one does not turn the
// book to it: the piece that was kept — a line, a picture, a whole page — is shown large
// over the desk, taken from the note as it is laid out now, and a cross puts it away. So a
// bookmark can be looked at from wherever you are reading, and the page in front of you is
// still the page in front of you when you are done.

import { setIcon } from 'obsidian';
import { sortBookmarks, thumbAt, type Bookmark } from '../core/bookmarks.ts';
import { pageOf } from './flow.ts';
import { askForName } from './name.ts';
import type { ReaderView } from './reader.ts';

/** How far past its own size a kept piece may be enlarged. A page is only ever fitted. */
const GROW = 2.1;
/** The room the card itself takes: its own margin, its head, the padding round the piece. */
const CARD_MARGIN = 96, HEAD = 54, PAD = 26;
/** The picture in a row, as the stylesheet draws it. */
const THUMB_W = 60, THUMB_H = 46;

/** The piece a bookmark was put on, cut out of its note and ready to be sized. */
interface Piece {
  el: HTMLElement;
  w: number;
  h: number;
  /** A photograph goes soft long before a drawing does. */
  photo: boolean;
  /** What the row's small picture is of: a page, a drawing, or a line of writing. Each
   *  is cropped rather than shrunk to fit — a page or a drawing taken down to sixty
   *  pixels is hairlines and grey dust, which draws as a blank white box. */
  kind: 'page' | 'image' | 'line';
}

export class Marks {
  /** The list is showing. */
  open = false;
  /** One bookmark is showing large. */
  peeking = false;

  private el: HTMLElement;
  private listEl: HTMLElement;
  private measureEl: HTMLElement;
  private peekEl: HTMLElement;
  private cardEl: HTMLElement;
  private titleEl: HTMLElement;
  private whereEl: HTMLElement;
  private iconEl: HTMLElement;
  private stageEl: HTMLElement;
  private shown: Bookmark | null = null;
  private note = '';
  private from: DOMRect | null = null;
  private leaveTimer = 0;
  private anchor: HTMLElement | null = null;
  /** The piece of an opened bookmark is being cut out: until it is in, the card holds
   *  nothing, and a change of shape under it is not a reason to shut it. */
  private cutting = false;
  /** The list was up when a bookmark was opened, so it comes back when that is put away:
   *  nobody closed it, and going back to the list is what you want next. */
  private listWaiting = false;
  /** Row pictures still to be drawn, and whether one is being drawn now. */
  private queue: Array<[HTMLElement, Bookmark]> = [];
  private drawing = false;
  private watcher: IntersectionObserver | null = null;

  constructor(private view: ReaderView, host: HTMLElement) {
    this.el = host.createDiv({ cls: 'sb-marks', attr: { role: 'menu', 'aria-label': 'Bookmarks' } });
    this.listEl = this.el.createDiv({ cls: 'sb-marks-list' });
    // Where a piece is laid out to be measured, at the width it has on the page.
    this.measureEl = host.createDiv({ cls: 'sb-marks-measure', attr: { 'aria-hidden': 'true' } });

    this.peekEl = host.createDiv({ cls: 'sb-peek' });
    this.peekEl.createDiv({ cls: 'sb-peek-veil' }).onclick = () => this.closePeek();
    this.cardEl = this.peekEl.createDiv({ cls: 'sb-peek-pos' }).createDiv({ cls: 'sb-peek-card' });
    const head = this.cardEl.createDiv({ cls: 'sb-peek-head' });
    this.iconEl = head.createDiv({ cls: 'sb-peek-icon' });
    const words = head.createDiv({ cls: 'sb-peek-words' });
    this.titleEl = words.createDiv({ cls: 'sb-peek-title' });
    this.whereEl = words.createDiv({ cls: 'sb-peek-where' });
    const go = head.createEl('button', { cls: 'sb-peek-btn', attr: { type: 'button', 'aria-label': 'Turn the book to this' } });
    setIcon(go, 'corner-up-right');
    go.onclick = () => {
      const b = this.shown;
      this.listWaiting = false;
      this.closePeek();
      if (b) void this.view.goToBookmark(b.id);
    };
    const x = head.createEl('button', { cls: 'sb-peek-btn sb-peek-x', attr: { type: 'button', 'aria-label': 'Close' } });
    setIcon(x, 'x');
    x.onclick = () => this.closePeek();
    this.stageEl = this.cardEl.createDiv({ cls: 'sb-peek-stage' });

    // A press anywhere else puts the list away; the piece showing large has its own veil.
    this.view.registerDomEvent(activeDocument, 'pointerdown', e => {
      const t = e.target as HTMLElement;
      if (!this.open || this.el.contains(t) || t.closest('.sb-marks-btn')) return;
      this.close();
    });
  }

  // ── the list ──────────────────────────────────────────────────────────────

  toggle(anchor: HTMLElement) {
    if (this.open) { this.close(); return; }
    this.anchor = anchor;
    this.fill();
    this.el.addClass('is-shown');
    this.open = true;
    anchor.addClass('is-active');
    const host = this.view.contentEl.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const w = this.el.offsetWidth;
    this.el.style.left = `${Math.max(8, Math.min(host.width - w - 8, a.left - host.left + a.width / 2 - w / 2))}px`;
    this.el.style.bottom = `${Math.round(host.bottom - a.top + 10)}px`;
  }

  /** The list again, where it was, without the button having been pressed. */
  private reopen() {
    const anchor = this.anchor;
    if (!anchor) return;
    this.open = false;
    this.toggle(anchor);
  }

  close(): boolean {
    if (!this.open) return false;
    this.el.removeClass('is-shown');
    this.open = false;
    this.anchor?.removeClass('is-active');
    this.watcher?.disconnect();
    this.watcher = null;
    this.queue = [];
    return true;
  }

  /** Something was kept or let go: the list says so, and a piece on show that has been
   *  let go goes away with it. */
  refresh() {
    if (this.open) this.fill();
    if (this.shown && !this.view.plugin.data.bookmarks.some(b => b.id === this.shown!.id)) this.closePeek();
  }

  /** Escape: the piece first, then the list. */
  escape(): boolean {
    if (this.peeking) { this.closePeek(); return true; }
    return this.close();
  }

  private list(): Bookmark[] {
    const files = this.view.book?.files || [];
    return sortBookmarks(this.view.plugin.data.bookmarks, new Map(files.map((f, i) => [f.path, i])));
  }

  private fill() {
    this.listEl.empty();
    this.watcher?.disconnect();
    this.queue = [];
    const list = this.list();
    if (!list.length) {
      const empty = this.listEl.createDiv({ cls: 'sb-marks-empty' });
      empty.createDiv({ cls: 'sb-marks-empty-t', text: 'No bookmarks yet' });
      empty.createDiv({ text: 'Point at a line or a picture and press the bookmark on its right, or right-click a page to keep it.' });
      return;
    }
    // A row's picture is drawn only once the row is in view: laying out every note that
    // has a bookmark in it, for a list that shows six rows at a time, is work for nothing.
    // Made by the window the book is in: one from the main window sees nothing in a floating one.
    const IO = (this.view.win as Window & typeof globalThis).IntersectionObserver ?? IntersectionObserver;
    this.watcher = new IO(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const row = e.target as HTMLElement;
        this.watcher?.unobserve(row);
        const b = list.find(x => x.id === row.dataset.id);
        const box = row.querySelector<HTMLElement>('.sb-marks-thumb');
        if (b && box) { this.queue.push([box, b]); void this.work(); }
      }
    }, { root: this.listEl, rootMargin: '120px' });

    const files = this.view.book?.files || [];
    let lastPath = '';
    for (const b of list) {
      if (b.path !== lastPath) {
        lastPath = b.path;
        const f = files.find(x => x.path === b.path);
        this.listEl.createDiv({ cls: 'sb-marks-head', text: f?.title || b.path.split('/').pop()?.replace(/\.md$/, '') || b.path });
      }
      const row = this.listEl.createDiv({ cls: `sb-marks-row is-${b.kind}`, attr: { role: 'menuitem', tabindex: '0' } });
      row.dataset.id = b.id;
      const box = row.createDiv({ cls: 'sb-marks-thumb' });
      setIcon(box.createDiv({ cls: 'sb-marks-thumb-i' }), b.kind === 'page' ? 'file-text' : b.kind === 'image' ? 'image' : 'align-left');
      const words = row.createDiv({ cls: 'sb-marks-words' });
      words.createDiv({ cls: 'sb-marks-t', text: b.label });
      const start = this.view.bookmarkStart(b);
      const kind = b.kind === 'page' ? 'Page' : b.kind === 'image' ? 'Picture' : 'Line';
      words.createDiv({ cls: 'sb-marks-sub', text: [kind, start === null ? '' : `page ${start + (b.local ?? 0)}`].filter(Boolean).join('  ·  ') });
      const pen = row.createEl('button', { cls: 'sb-marks-x', attr: { type: 'button', 'aria-label': 'Rename this bookmark' } });
      setIcon(pen, 'pencil');
      pen.onclick = e => {
        e.stopPropagation();
        askForName(this.view.contentEl, {
          title: 'Call this bookmark',
          value: b.label,
          at: row.getBoundingClientRect(),
          onName: name => this.view.plugin.renameBookmark(b.id, name),
        });
      };
      const x = row.createEl('button', { cls: 'sb-marks-x', attr: { type: 'button', 'aria-label': 'Remove bookmark' } });
      setIcon(x, 'x');
      x.onclick = e => { e.stopPropagation(); this.view.plugin.dropBookmark(b.id); };
      row.onclick = () => void this.peek(b, row.getBoundingClientRect());
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void this.peek(b, row.getBoundingClientRect()); } };
      this.watcher.observe(row);
    }
  }

  /** The row pictures, one at a time: each one lays its note out, and two at once would
   *  hold up the book. */
  private async work() {
    if (this.drawing) return;
    this.drawing = true;
    try {
      for (let next = this.queue.shift(); next; next = this.queue.shift()) {
        const [box, b] = next;
        if (!box.isConnected) continue;
        const piece = await this.cut(b);
        if (!piece || !box.isConnected) continue;
        const { k, x, y } = thumbAt(piece, THUMB_W, THUMB_H);
        piece.el.style.transform = `scale(${k.toFixed(4)})`;
        piece.el.style.left = `${Math.round(x)}px`;
        piece.el.style.top = `${Math.round(y)}px`;
        box.empty();
        box.addClass('is-drawn');
        box.appendChild(piece.el);
      }
    } finally {
      this.drawing = false;
    }
  }

  // ── one bookmark, large ───────────────────────────────────────────────────

  async peek(b: Bookmark, from: DOMRect | null) {
    this.listWaiting = this.close();
    this.shown = b;
    this.from = from;
    const files = this.view.book?.files || [];
    this.note = files.find(f => f.path === b.path)?.title || b.path.split('/').pop()?.replace(/\.md$/, '') || b.path;
    const start = this.view.bookmarkStart(b);
    this.titleEl.setText(b.label);
    this.where(start === null ? null : start + (b.local ?? 0));
    this.iconEl.empty();
    setIcon(this.iconEl, b.kind === 'page' ? 'file-text' : b.kind === 'image' ? 'image' : 'bookmark');
    this.stageEl.empty();
    this.stageEl.createDiv({ cls: 'sb-peek-wait' });
    this.view.win.clearTimeout(this.leaveTimer);
    this.peekEl.addClass('is-shown');
    this.peeking = true;
    this.cardEl.addClass('sb-still', 'sb-clear');
    this.cardEl.style.transform = this.flyFrom();

    // The card comes up at once, with its name and a wait, and the piece is put in when it
    // is ready. Cutting a piece out can take a moment — a note read in parts may have to
    // lay one out first — and waiting for it before showing anything left the reader
    // looking at a blurred page with nothing on it, whether the piece came or not.
    const fly = () => this.view.win.requestAnimationFrame(() => {
      if (this.shown !== b) return;
      this.cardEl.removeClass('sb-still');
      this.cardEl.removeClass('sb-clear');
      this.cardEl.style.removeProperty('transform');
    });
    fly();

    let piece: Piece | null = null;
    this.cutting = true;
    try {
      piece = await this.cut(b);
    } catch (e) {
      this.view.plugin.noteTrouble('bookmark', `${b.label}: ${(e as Error)?.message || String(e)}`, false);
    } finally {
      this.cutting = false;
    }
    if (this.shown !== b) return;
    this.stageEl.empty();
    if (!piece) {
      this.stageEl.createDiv({ cls: 'sb-peek-gone', text: 'That piece is not in the note any more.' });
    } else {
      const host = this.view.contentEl.getBoundingClientRect();
      const roomW = Math.min(1040, host.width - 64) - PAD * 2;
      const roomH = host.height - CARD_MARGIN - HEAD - PAD * 2;
      const cap = b.kind === 'page' ? Infinity : piece.photo ? 1.5 : GROW;
      // The whole thing, always: height counted as well as width. Fitting on width alone
      // opened a tall diagram at a size where its foot was below the card, which is the
      // one thing a "show me this bookmark" card must not do.
      const k = Math.min(cap, roomW / piece.w, roomH / piece.h);
      const fit = this.stageEl.createDiv({ cls: 'sb-peek-fit' });
      fit.style.width = `${Math.round(piece.w * k)}px`;
      fit.style.height = `${Math.round(piece.h * k)}px`;
      piece.el.style.transform = `scale(${k.toFixed(3)})`;
      fit.appendChild(piece.el);
    }
    // Up already, but say it again: a card that was let go and taken back while the piece
    // was being cut is still on its way out otherwise.
    fly();
  }

  /** The book is a different shape now. A piece on show was cut to the old one, so it
   *  goes; a piece still being cut will be cut to the shape the book has now, so it stays. */
  geoChanged() {
    if (this.peeking && !this.cutting) this.closePeek();
  }

  closePeek(): boolean {
    if (!this.peeking) return false;
    this.peeking = false;
    if (this.listWaiting && this.anchor?.isConnected) {
      this.listWaiting = false;
      this.reopen();
    }
    this.cardEl.addClass('sb-clear');
    this.cardEl.style.transform = this.flyFrom();
    this.shown = null;
    this.view.win.clearTimeout(this.leaveTimer);
    this.leaveTimer = this.view.win.setTimeout(() => {
      this.peekEl.removeClass('is-shown');
      this.stageEl.empty();
      this.cardEl.style.removeProperty('transform');
    }, 260);
    return true;
  }

  /** The note it is in, and the page of the book it is on. */
  private where(page: number | null) {
    this.whereEl.setText([this.note, page === null ? '' : `Page ${page}`].filter(Boolean).join('  ·  '));
  }

  /** Out of the row it was picked from, and back into it when it closes. */
  private flyFrom(): string {
    const card = this.cardEl.getBoundingClientRect();
    const r = this.from;
    if (!r || !card.width || !r.width) return 'scale(0.94)';
    const dx = r.left + r.width / 2 - (card.left + card.width / 2);
    const dy = r.top + r.height / 2 - (card.top + card.height / 2);
    const k = Math.max(0.12, Math.min(0.6, r.width / card.width));
    return `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(${k.toFixed(3)})`;
  }

  /** The piece itself, cut out of the note as the book has it laid out now, at its own
   *  size: a copy, because the book keeps the one it is showing. */
  private async cut(b: Bookmark): Promise<Piece | null> {
    const g = this.view.geo;
    const at = await this.view.findBookmark(b);
    const flow = at?.flow;
    if (!g || !flow?.rendered) {
      this.view.plugin.noteTrouble('bookmark', `${b.label}: ${!g ? 'the book has no shape yet' : !at ? 'that note is not in this book' : 'that part of the note is not laid out'}`, false);
      return null;
    }
    const el = createDiv({ cls: `sb-peek-inner ${flow.el.className}` });
    el.removeClass('sb-flow');

    if (b.kind === 'page') {
      // One page of the note: the column as the book pours it, shifted to that page and
      // clipped to it, which is what a viewport on the desk is.
      const page = el.createDiv({ cls: 'sb-peek-page' });
      page.style.width = `${g.pageW}px`;
      page.style.height = `${g.colH}px`;
      const copy = flow.el.cloneNode(true) as HTMLElement;
      copy.style.transform = `translateX(${-(b.local ?? 0) * g.pageW}px)`;
      page.appendChild(copy);
      return { el, w: g.pageW, h: g.colH, photo: false, kind: 'page' };
    }

    const found = at?.host;
    if (!found) {
      this.view.plugin.noteTrouble('bookmark', `${b.label}: "${b.key}" is not in ${b.path.split('/').pop()} any more`, false);
      return null;
    }
    // Which page it is actually on: the list can only say where its note starts, because
    // only a note that is laid out knows where its own lines fell.
    const start = this.view.bookmarkStart(b);
    if (this.shown === b && start !== null) this.where(start + pageOf(found, flow.el, g.pageW));

    const block = el.createDiv({ cls: 'sb-flow sb-peek-block' });
    block.style.width = `${g.colW}px`;
    const copy = found.cloneNode(true) as HTMLElement;
    // The margin's own furniture belongs to the page, not to the piece.
    for (const junk of Array.from(copy.querySelectorAll('.sb-mark, .sb-blk-check, .sb-ask-dot'))) junk.remove();
    block.appendChild(copy);
    // Laid out at the width it has on the page, out of sight, to find its height.
    this.measureEl.empty();
    this.measureEl.appendChild(el);
    const h = Math.max(24, block.scrollHeight);
    el.remove();
    const photo = !!copy.querySelector('img') && !copy.querySelector('svg');
    return { el, w: g.colW, h, photo, kind: b.kind === 'image' ? 'image' : 'line' };
  }
}
