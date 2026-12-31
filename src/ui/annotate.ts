// Highlights and sticky notes on the page.
//
// Select any text in a note and a small bar appears above it: five colours to highlight
// with, and Note. A note is a sticky card pinned to its words, marked in the text by a
// small numbered dot where the highlight ends, the way a course book marks its callouts.
// Click a highlight or its dot to open the card again, change its colour, or remove it.
// Double-click it for a handle at each end, and drag them to lay it over other words.
//
// The highlighter (H, or the marker in the header) is the same thing without the bar:
// while it is on, whatever is selected is highlighted in its colour the moment the mouse
// lets go, so a page can be marked up in one pass, the way a pen goes over a book.
//
// What is stored is the words and a little context (core/anchors.ts), in the plugin's
// data. The note's file is never touched.

import { MarkdownRenderer, Notice, setIcon } from 'obsidian';
import { COLORS, describe, locate, newId, snapToWords, type Annotation, type Color } from '../core/anchors.ts';
import { keyPart } from '../core/bookmarks.ts';
import { drawingsOf, isDrawing } from './flow.ts';
import { docOf } from './win.ts';
import { clock, peaks, pickFormat, tooShort, voiceName, voicesOf, withVoice, withoutVoice, type Spoken } from '../core/audio.ts';
import type { ReaderView } from './reader.ts';
import { AskBar, sparkIcon } from './ask.ts';

const SKIP = 'svg, .mermaid, button, .sb-check, .copy-code-button, .sb-note-dot, .sb-ph, .math, .sb-ink';

// The note's readable text, as the list of text nodes it is made of. Diagrams, buttons and
// StudyBook's own marks are not part of it.
function textNodes(body: HTMLElement): Text[] {
  const out: Text[] = [];
  if (body.closest(SKIP)) return out;
  // Elements are walked too, so a diagram is stepped over whole: asking every word for its
  // ancestors instead was most of the work of opening a note with highlights in it.
  const walker = docOf(body).createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => (n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT
      : (n as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

export function bodyText(body: HTMLElement): string {
  return textNodes(body).map(n => n.data).join('');
}

const BLOCK = 'p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, dt, dd, figcaption, .callout-title';

/** The block (paragraph, list item, cell…) the letter at this place in the text sits in. */
function blockAt(body: HTMLElement, offset: number): Element | null {
  let pos = 0;
  for (const n of textNodes(body)) {
    if (offset < pos + n.length) return n.parentElement?.closest(BLOCK) ?? null;
    pos += n.length;
  }
  return null;
}

/** Where a range falls in this text, counted the way highlights count it. */
export function rangeOffsets(body: HTMLElement, range: Range): { start: number; end: number } | null {
  let pos = 0, start = -1, end = -1;
  for (const n of textNodes(body)) {
    if (range.intersectsNode(n)) {
      const a = n === range.startContainer ? range.startOffset : 0;
      const b = n === range.endContainer ? range.endOffset : n.length;
      if (start < 0) start = pos + a;
      end = pos + b;
    }
    pos += n.length;
  }
  return start >= 0 && end > start ? { start, end } : null;
}

export function wrap(body: HTMLElement, start: number, end: number, make: () => HTMLElement): HTMLElement[] {
  const segs: Array<[Text, number, number]> = [];
  let pos = 0;
  for (const n of textNodes(body)) {
    const s = pos, e = pos + n.length;
    if (e > start && s < end) segs.push([n, Math.max(0, start - s), Math.min(n.length, end - s)]);
    pos = e;
  }
  const marks: HTMLElement[] = [];
  for (const [node, a, b] of segs) {
    if (b <= a || !node.data.slice(a, b).trim() && segs.length > 1) continue;
    let t = node;
    if (b < t.length) t.splitText(b);
    if (a > 0) t = t.splitText(a);
    const m = make();
    t.parentNode!.insertBefore(m, t);
    m.appendChild(t);
    marks.push(m);
  }
  return marks;
}

export class Annotator {
  /** The highlighter's colour while it is on. */
  mode: Color | null = null;
  private fresh = new Set<string>();
  private bar: HTMLElement;
  private card: HTMLElement;
  private pending: { path: string; start: number; end: number; body: HTMLElement } | null = null;
  /** The drawing the bar is up for, when it is up for a drawing rather than for words. */
  private onDia: { path: string; key: string; label: string; el: HTMLElement } | null = null;
  private hoverTimer = 0;
  private hovered: HTMLElement | null = null;
  private open: { path: string; id: string } | null = null;
  private saveTimer = 0;
  /** A recording in progress, which belongs to one note and outlives a redraw of its card. */
  private rec: {
    id: string;
    path: string;
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: BlobPart[];
    ext: string;
    from: number;
    tick: number;
  } | null = null;
  private handles: HTMLElement[] = [];
  private adjusting: { path: string; id: string; body: HTMLElement; start: number; end: number } | null = null;

  constructor(private view: ReaderView, host: HTMLElement, spread: HTMLElement) {
    this.bar = host.createDiv({ cls: 'sb-selbar' });
    for (const c of COLORS) {
      const dot = this.bar.createEl('button', { cls: `sb-selbar-color sb-c-${c}`, attr: { type: 'button', 'aria-label': `Highlight ${c}` } });
      dot.onmousedown = e => e.preventDefault();
      dot.onclick = () => { if (this.onDia) this.colorDrawing(c); else this.create(c, false); };
    }
    this.bar.createDiv({ cls: 'sb-selbar-sep' });
    const note = this.bar.createEl('button', { cls: 'sb-selbar-note', attr: { type: 'button' } });
    setIcon(note.createSpan(), 'sticky-note');
    note.createSpan({ text: 'Note' });
    note.onmousedown = e => e.preventDefault();
    note.onclick = () => {
      const d = this.onDia;
      if (!d) { this.create('yellow', true); return; }
      this.hideBar();
      this.noteOnDrawing(d.path, d.key, d.label, d.el);
    };
    // A voice note is recorded from inside the note's card, with its mic: the bar only
    // highlights, writes a note, or asks.
    // Ask: the same selection, put to Claude instead of to the page. Only where a CLI can
    // be run at all, so the bar on a phone stays the bar it always was.
    if (AskBar.possible()) {
      const ask = this.bar.createEl('button', { cls: 'sb-selbar-note sb-selbar-ask', attr: { type: 'button' } });
      sparkIcon(ask.createSpan());
      ask.createSpan({ text: 'Ask' });
      ask.onmousedown = e => e.preventDefault();
      ask.onclick = () => {
        const d = this.onDia;
        if (d) { this.hideBar(); this.view.askbar.askBlock(d.el, d.path); return; }
        const p = this.pending;
        if (!p) return;
        // Where the words are on the glass, caught before the selection is let go: the
        // bar grows out of exactly that.
        const sel = this.view.doc.getSelection();
        const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
        const rect = range ? range.getBoundingClientRect() : null;
        // The line it was selected in: the list item, the paragraph, the table cell.
        const at = range?.startContainer;
        const node = (at && at.nodeType === 1 ? at : at?.parentElement) as HTMLElement | null;
        const line = node?.closest<HTMLElement>('li, p, td, th, h1, h2, h3, h4, h5, h6, pre, dd, dt, figcaption, blockquote') ?? null;
        this.hideBar();
        sel?.removeAllRanges();
        this.view.askbar.askSelection(p.path, p.body, p.start, p.end, rect, line);
      };
    }

    this.card = host.createDiv({ cls: 'sb-sticky' });


    spread.addEventListener('dblclick', e => {
      const mark = (e.target as HTMLElement).closest<HTMLElement>('mark.sb-hl');
      const flowEl = mark?.closest<HTMLElement>('.sb-flow');
      if (!mark?.dataset.ann || !flowEl?.dataset.path) return;
      e.preventDefault();
      this.view.win.setTimeout(() => this.adjust(flowEl.dataset.path!, mark.dataset.ann!, flowEl), 0);
    });
    for (const side of [0, 1]) {
      const h = host.createDiv({ cls: `sb-hl-handle ${side ? 'is-end' : 'is-start'}` });
      h.addEventListener('pointerdown', e => this.dragHandle(e, side));
      this.handles.push(h);
    }
    view.registerDomEvent(view.doc, 'pointerdown', e => {
      if (this.adjusting && !(e.target as HTMLElement).closest('.sb-hl-handle')) this.stopAdjusting();
    });

    // A picture cannot be selected, so the bar comes up when the pointer rests on it: the
    // same five colours, the same Note, the same Ask, about the whole drawing.
    this.bar.addEventListener('pointerenter', () => this.view.win.clearTimeout(this.hoverTimer));
    this.bar.addEventListener('pointerleave', () => { if (this.onDia) this.leaveDrawing(); });
    spread.addEventListener('pointerover', e => {
      // Cheap first: the pointer is over a block of the note, and that block has no words
      // of its own — a diagram, or a picture.
      const block = (e.target as HTMLElement).closest<HTMLElement>('.sb-flow .sb-body > *');
      const d = block && (isDrawing(block) || !(block.textContent || '').trim())
        ? this.view.noteAnchorAt(block) : null;
      if (!d) { if (this.hovered) this.leaveDrawing(); return; }
      this.view.win.clearTimeout(this.hoverTimer);
      if (d.el === this.hovered) return;
      this.hovered = d.el;
      this.hoverTimer = this.view.win.setTimeout(() => this.showForDrawing(d), 320);
    });
    spread.addEventListener('pointerleave', () => { if (this.hovered) this.leaveDrawing(); });

    const check = () => this.view.win.setTimeout(() => this.selectionChanged(), 10);
    spread.addEventListener('mouseup', check);
    spread.addEventListener('touchend', check);
    spread.addEventListener('keyup', check);
    view.registerDomEvent(view.doc, 'selectionchange', () => {
      if (this.bar.hasClass('is-shown') && (this.view.doc.getSelection()?.isCollapsed ?? true)) this.hideBar();
    });
    view.registerDomEvent(view.doc, 'mousedown', e => {
      const t = e.target as HTMLElement;
      if (this.card.hasClass('is-shown') && !this.card.contains(t) && !t.closest('.sb-hl, .sb-note-dot')) this.closeCard();
    });
  }

  // ── the highlighter ─────────────────────────────────────────────────────

  // The highlighter always comes up yellow; another colour is a click away in its menu.
  // Pressed over words that are already selected, it marks those words instead: the key
  // and the button on the bar do the same thing, as they should.
  toggleMode() {
    if (this.highlightNow(this.mode ?? this.view.plugin.data.settings.highlighter ?? 'yellow')) return;
    this.setMode(this.mode ? null : 'yellow');
  }

  /** Returns whether it was on. */
  setMode(color: Color | null): boolean {
    const was = !!this.mode;
    this.mode = color;
    this.view.contentEl.toggleClass('sb-hl-mode', !!color);
    for (const c of COLORS) this.view.contentEl.toggleClass(`sb-hl-mode-${c}`, c === color);
    if (color) this.view.inker?.setTool(null);
    this.view.modeChanged();
    if (color) {
      if (this.view.plugin.data.settings.highlighter !== color) {
        this.view.plugin.data.settings.highlighter = color;
        this.view.plugin.save();
      }
      this.hideBar();
    }
    return was;
  }

  // ── on the page ─────────────────────────────────────────────────────────

  apply(flowEl: HTMLElement, path: string) {
    const body = flowEl.querySelector<HTMLElement>('.sb-body');
    if (!body) return;
    for (const d of Array.from(body.querySelectorAll('.sb-note-dot'))) d.remove();
    for (const m of Array.from(body.querySelectorAll('mark.sb-hl'))) m.replaceWith(...Array.from(m.childNodes));
    body.normalize();

    const all = this.view.plugin.data.annotations[path] || [];
    if (all.length === 0) return;
    // A note on a drawing has no words in the note to sit on: it is placed by the drawing
    // it names, after the words are done.
    const list = all.filter(a => !a.on);
    const text = bodyText(body);
    const placed = list
      .map(a => ({ a, at: locate(text, a) }))
      .filter((x): x is { a: Annotation; at: { start: number; end: number } } => !!x.at)
      .sort((x, y) => x.at.start - y.at.start);
    // Older data may still overlap: each highlight keeps only the letters no earlier one has.
    let reach = 0;
    for (const x of placed) {
      if (x.at.start < reach) x.at = { start: reach, end: x.at.end };
      reach = Math.max(reach, x.at.end);
    }
    const shown = placed.filter(x => x.at.end > x.at.start);
    placed.length = 0;
    placed.push(...shown);
    let noteNo = 0;
    // From the end backwards, so wrapping one never moves the text of the next.
    const numbers = new Map<string, number>();
    for (const p of placed) if (p.a.note.trim()) numbers.set(p.a.id, ++noteNo);
    for (const { a, at } of placed.reverse()) {
      const isNew = this.fresh.has(a.id);
      const marks = wrap(body, at.start, at.end, () => {
        const m = createEl('mark', { cls: `sb-hl sb-c-${a.color}${isNew ? ' sb-hl-in' : ''}` });
        m.dataset.ann = a.id;
        return m;
      });
      const last = marks[marks.length - 1];
      const n = numbers.get(a.id);
      if (last && n) {
        // A dot, not a number: the highlight is what is read, and a count beside it is noise.
        const dot = createSpan({ cls: `sb-note-dot sb-c-${a.color}`, attr: { 'aria-label': 'Sticky note' } });
        dot.dataset.ann = a.id;
        last.after(dot);
      }
      if (isNew) {
        this.fresh.delete(a.id);
        // The sweep plays once, as the pen goes over; a page turned back to stays still.
        this.view.win.setTimeout(() => marks.forEach(m => m.removeClass('sb-hl-in')), 600);
      }
    }
    this.applyOn(flowEl, body, all.filter(a => a.on));
  }

  /** The notes pinned to drawings: a dot on the corner of each, and the drawing marked so
   *  it is clear at a glance that something is written about it. */
  private applyOn(flowEl: HTMLElement, body: HTMLElement, list: Annotation[]) {
    const part = Number(flowEl.dataset.part) || 0;
    let drawings: HTMLElement[] | null = null;
    for (const a of list) {
      const { key, part: its } = keyPart(a.on || '');
      if (its !== part) continue;
      // A drawing is known by its place among the note's drawings; a picture by the key
      // its own block carries, the same one its bookmark and its tick use.
      const el = key.startsWith('dia:')
        ? (drawings ||= drawingsOf(body))[Number(key.slice(4))]
        : body.querySelector<HTMLElement>(`:scope > [data-sb-blk="${CSS.escape(key)}"]`);
      if (!el) continue;
      el.addClass('sb-has-note', `sb-c-${a.color}`);
      // A colour on its own marks the drawing and nothing more; the dot is for a drawing
      // something is written or said about, as with words.
      if (!a.note.trim() && !(a.voices || []).length) continue;
      const dot = el.createSpan({ cls: `sb-note-dot sb-on-dot sb-c-${a.color}`, attr: { 'aria-label': 'Sticky note' } });
      dot.dataset.ann = a.id;
    }
  }

  /** The note on a drawing: opened if it has one, started if it has not. */
  noteOnDrawing(path: string, on: string, label: string, el: HTMLElement) {
    const have = (this.view.plugin.data.annotations[path] || []).find(a => a.on === on);
    if (have) { this.openCard(path, have.id, el, true); return; }
    const now = Date.now();
    const a: Annotation = {
      id: newId(now), quote: label, prefix: '', suffix: '', on,
      color: this.view.plugin.data.settings.highlighter || 'yellow', note: '', created: now, updated: now,
    };
    this.view.plugin.addAnnotation(path, a);
    // The dot is drawn when the page is, a moment from now; the card opens on it.
    this.view.win.setTimeout(() => {
      const dot = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport .sb-note-dot[data-ann="${CSS.escape(a.id)}"]`);
      this.openCard(path, a.id, dot || el, true);
    }, 30);
  }

  /** Whether the annotation's words were found in the note as it is now. */
  found(flowEl: HTMLElement, id: string): boolean {
    return !!flowEl.querySelector(`[data-ann="${CSS.escape(id)}"]`);
  }

  // A click on a highlight or its dot opens its card. Returns true when it was one.
  click(target: HTMLElement): boolean {
    const hit = target.closest<HTMLElement>('mark.sb-hl, .sb-note-dot');
    if (!hit || !hit.dataset.ann) return false;
    if (!(this.view.doc.getSelection()?.isCollapsed ?? true)) return false;
    const path = hit.closest<HTMLElement>('.sb-flow')?.dataset.path;
    if (!path) return false;
    this.openCard(path, hit.dataset.ann, hit);
    return true;
  }

  // ── selecting ───────────────────────────────────────────────────────────

  // ── adjusting a highlight ───────────────────────────────────────────────

  private adjust(path: string, id: string, flowEl: HTMLElement) {
    const body = flowEl.querySelector<HTMLElement>('.sb-body');
    const a = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
    if (!body || !a) return;
    const at = locate(bodyText(body), a);
    if (!at) return;
    this.closeCard();
    this.view.doc.getSelection()?.removeAllRanges();
    this.adjusting = { path, id, body, ...at };
    this.placeHandles();
  }

  private stopAdjusting() {
    this.adjusting = null;
    this.handles.forEach(h => h.removeClass('is-shown'));
  }

  // A range over the note's text, from offsets in it.
  private rangeAt(body: HTMLElement, start: number, end: number): Range | null {
    let pos = 0;
    const range = this.view.doc.createRange();
    let set = 0;
    for (const n of textNodes(body)) {
      if (!(set & 1) && start <= pos + n.length) { range.setStart(n, Math.max(0, start - pos)); set |= 1; }
      if (!(set & 2) && end <= pos + n.length) { range.setEnd(n, Math.max(0, end - pos)); set |= 2; break; }
      pos += n.length;
    }
    return set === 3 ? range : null;
  }

  private placeHandles() {
    const a = this.adjusting;
    if (!a) return;
    const range = this.rangeAt(a.body, a.start, a.end);
    if (!range) { this.stopAdjusting(); return; }
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 0);
    if (!rects.length) return;
    const host = this.view.contentEl.getBoundingClientRect();
    const first = rects[0], last = rects[rects.length - 1];
    const color = (this.view.plugin.data.annotations[a.path] || []).find(x => x.id === a.id)?.color || 'yellow';
    this.handles.forEach((h, i) => {
      const r = i ? last : first;
      h.className = `sb-hl-handle ${i ? 'is-end' : 'is-start'} is-shown sb-c-${color}`;
      h.style.left = `${(i ? r.right : r.left) - host.left}px`;
      h.style.top = `${r.top - host.top}px`;
      h.style.height = `${r.height}px`;
    });
  }

  private dragHandle(e: PointerEvent, side: number) {
    const a = this.adjusting;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const text = bodyText(a.body);
    const offsetAt = (x: number, y: number): number | null => {
      const at = caretAt(x, y);
      if (!at || !a.body.contains(at.node)) return null;
      let pos = 0;
      for (const n of textNodes(a.body)) {
        if (n === at.node) return pos + at.offset;
        pos += n.length;
      }
      return null;
    };
    this.handles.forEach(h => h.addClass('sb-pass-through'));
    const move = (ev: PointerEvent) => {
      const o = offsetAt(ev.clientX, ev.clientY);
      if (o === null) return;
      if (side) a.end = Math.max(a.start + 1, o); else a.start = Math.min(a.end - 1, o);
      // The new extent shows as a selection while the handle is held.
      const range = this.rangeAt(a.body, a.start, a.end);
      const sel = this.view.win.getSelection();
      if (range && sel) { sel.removeAllRanges(); sel.addRange(range); }
      this.placeHandles();
    };
    const up = () => {
      this.view.win.removeEventListener('pointermove', move);
      this.view.win.removeEventListener('pointerup', up);
      this.handles.forEach(h => h.removeClass('sb-pass-through'));
      this.view.win.getSelection()?.removeAllRanges();
      if (!text.slice(a.start, a.end).trim()) return;
      const w = snapToWords(text, a.start, a.end);
      const d = describe(text, w.start, w.end);
      this.view.plugin.updateAnnotation(a.path, a.id, d);
      this.view.win.setTimeout(() => this.placeHandles(), 30);
    };
    this.view.win.addEventListener('pointermove', move);
    this.view.win.addEventListener('pointerup', up);
  }

  /** The words selected now, as a place in one note, or null when there are none worth
   *  marking: nothing selected, or a selection running out of the page it started on. */
  selected(): { path: string; start: number; end: number; body: HTMLElement } | null {
    const sel = this.view.doc.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const startEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) as HTMLElement | null;
    const endEl = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement) as HTMLElement | null;
    const body = startEl?.closest<HTMLElement>('.sb-flow .sb-body');
    if (!body || !endEl || body !== endEl.closest('.sb-flow .sb-body')) return null;
    const path = body.closest<HTMLElement>('.sb-flow')!.dataset.path;
    const at = rangeOffsets(body, range);
    if (!path || !at || !bodyText(body).slice(at.start, at.end).trim()) return null;
    return { path, ...at, body };
  }

  /** A sticky on words: the ones selected, or the whole of a block. The highlight under it
   *  is made the way the bar makes one, so it joins anything it touches. */
  noteOnWords(where: { path: string; start: number; end: number; body: HTMLElement }) {
    this.pending = where;
    this.create(this.view.plugin.data.settings.highlighter || 'yellow', true);
  }

  /** Words highlighted in a colour, from somewhere other than the bar: the full-screen view
   *  of a snippet, which has a bar of its own over a copy of these words. */
  highlightAt(where: { path: string; start: number; end: number; body: HTMLElement }, color: Color) {
    this.pending = where;
    this.create(color, false);
  }

  /** A sticky on a whole block: the paragraph, the list, the table under the pointer. */
  noteOnBlock(path: string, block: HTMLElement) {
    const body = block.closest<HTMLElement>('.sb-flow .sb-body');
    if (!body) return;
    const range = this.view.doc.createRange();
    range.selectNodeContents(block);
    const at = rangeOffsets(body, range);
    if (!at || !bodyText(body).slice(at.start, at.end).trim()) {
      new Notice('StudyBook: there are no words here to write a note on.');
      return;
    }
    this.noteOnWords({ path, ...at, body });
  }

  private selectionChanged() {
    if (this.adjusting) return;
    const where = this.selected();
    if (!where) { this.hideBar(); return; }
    this.pending = where;
    if (this.mode) { this.create(this.mode, false); return; }
    const range = this.view.doc.getSelection()!.getRangeAt(0);

    const rects = Array.from(range.getClientRects()).filter(r => r.width > 0);
    const first = rects[0] || range.getBoundingClientRect();
    const host = this.view.contentEl.getBoundingClientRect();
    this.bar.addClass('is-shown');
    const bw = this.bar.offsetWidth, bh = this.bar.offsetHeight;
    let top = first.top - host.top - bh - 10;
    if (top < 6) top = (rects[rects.length - 1] || first).bottom - host.top + 10;
    const left = Math.max(8, Math.min(host.width - bw - 8, first.left - host.left + first.width / 2 - bw / 2));
    this.bar.style.top = `${top}px`;
    this.bar.style.left = `${left}px`;
  }

  /** The bar above a drawing, for a note about the picture as a whole. */
  private showForDrawing(d: { path: string; key: string; label: string; el: HTMLElement }) {
    if (this.adjusting || this.view.inker?.tool) return;
    if (!(this.view.doc.getSelection()?.isCollapsed ?? true)) return;
    this.pending = null;
    this.onDia = d;
    this.bar.addClass('is-shown', 'is-on-dia');
    const r = d.el.getBoundingClientRect();
    const host = this.view.contentEl.getBoundingClientRect();
    const bw = this.bar.offsetWidth, bh = this.bar.offsetHeight;
    let top = r.top - host.top - bh - 8;
    if (top < 6) top = r.bottom - host.top + 8;
    this.bar.style.top = `${top}px`;
    this.bar.style.left = `${Math.max(8, Math.min(host.width - bw - 8, r.left - host.left + r.width / 2 - bw / 2))}px`;
  }

  /** A moment's grace, so the pointer can travel from the drawing to the bar. */
  private leaveDrawing() {
    this.hovered = null;
    this.view.win.clearTimeout(this.hoverTimer);
    this.hoverTimer = this.view.win.setTimeout(() => { if (this.onDia) this.hideBar(); }, 260);
  }

  /** A colour on a drawing marks it, the way a highlight marks words. */
  private colorDrawing(color: Color) {
    const d = this.onDia;
    if (!d) return;
    this.hideBar();
    const have = (this.view.plugin.data.annotations[d.path] || []).find(a => a.on === d.key);
    if (have) {
      this.view.plugin.updateAnnotation(d.path, have.id, { color });
      return;
    }
    const now = Date.now();
    this.view.plugin.addAnnotation(d.path, {
      id: newId(now), quote: d.label, prefix: '', suffix: '', on: d.key,
      color, note: '', created: now, updated: now,
    });
  }

  private hideBar() {
    this.bar.removeClass('is-shown', 'is-on-dia');
    this.pending = null;
    this.onDia = null;
    this.hovered = null;
    this.view.win.clearTimeout(this.hoverTimer);
  }

  /**
   * Words are selected and the highlighter on the toolbar was pressed: those words are
   * marked there and then, in the colour in hand. Reaching for the highlighter with words
   * already chosen means those words, not the next ones.
   */
  highlightNow(color: Color): boolean {
    const where = this.pending ?? this.selected();
    if (!where) return false;
    this.pending = where;
    this.create(color, false);
    return true;
  }

  private create(color: Color, withNote: boolean) {
    const p = this.pending;
    if (!p) return;
    const text = bodyText(p.body);
    const now = Date.now();
    // A highlight laid over or against others joins them: one clean highlight, in the new
    // colour, carrying whatever notes they had.
    let { start, end } = snapToWords(text, p.start, p.end);
    const touched: Annotation[] = [];
    for (const other of this.view.plugin.data.annotations[p.path] || []) {
      const at = locate(text, other);
      if (!at) continue;
      const gap = at.start > end ? text.slice(end, at.start) : at.end < start ? text.slice(at.end, start) : '';
      // Only a real overlap, or words beside each other in the same block, join: the next
      // point of a list, or the next paragraph, is a highlight of its own.
      const overlaps = at.start < end && at.end > start;
      const beside = gap.length <= 2 && !gap.trim() && !gap.includes('\n')
        && blockAt(p.body, Math.min(at.start, start)) === blockAt(p.body, Math.max(at.end, end) - 1);
      if (overlaps || beside) {
        touched.push(other);
        start = Math.min(start, at.start);
        end = Math.max(end, at.end);
      }
    }
    const note = touched.map(t => t.note.trim()).filter(Boolean).join('\n\n');
    const a: Annotation = {
      id: newId(now), ...describe(text, start, end), color, note,
      created: touched.length ? Math.min(...touched.map(t => t.created)) : now, updated: now,
    };
    this.fresh.add(a.id);
    this.view.plugin.replaceAnnotations(p.path, touched.map(t => t.id), a);
    this.view.doc.getSelection()?.removeAllRanges();
    this.hideBar();
    if (withNote) {
      this.view.win.setTimeout(() => {
        const mark = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport mark.sb-hl[data-ann="${CSS.escape(a.id)}"]`);
        if (!mark) return;
        this.openCard(p.path, a.id, mark, true);
      }, 30);
    }
  }

  // ── the sticky card ─────────────────────────────────────────────────────

  openCard(path: string, id: string, anchor: HTMLElement, focus = false) {
    const a = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
    if (!a) return;
    this.open = { path, id };
    const card = this.card;
    card.empty();
    card.className = `sb-sticky is-shown sb-c-${a.color}`;

    // The words it is about, small and faint, one line: a reference, not the note.
    const quote = card.createDiv({ cls: 'sb-sticky-quote' });
    quote.createSpan({ cls: 'sb-sticky-quote-text', text: a.quote.replace(/\s+/g, ' ').trim() });
    quote.setAttr('title', a.quote);
    // The note is read set as markdown (an answer kept from Ask is bullets and code), and
    // becomes the plain text it is the moment it is clicked to be changed.
    const body = card.createDiv({ cls: 'sb-sticky-body markdown-rendered' });
    const area = card.createEl('textarea', { cls: 'sb-sticky-text', attr: { placeholder: 'Write a note…', rows: '1' } });
    area.value = a.note;
    const grow = () => {
      // Measured from nothing: the height it was is taken off, and the height its own text
      // asks for is put on.
      area.style.removeProperty('height');
      area.setCssStyles({ height: `${Math.min(260, area.scrollHeight)}px` });
    };
    const save = () => {
      this.view.win.clearTimeout(this.saveTimer);
      this.view.plugin.updateAnnotation(path, id, { note: area.value });
    };
    const read = () => {
      if (!area.value.trim()) { edit(false); return; }
      body.empty();
      void MarkdownRenderer.render(this.view.app, area.value.trim(), body, path, this.view);
      card.removeClass('is-writing');
    };
    const edit = (focus = true) => {
      card.addClass('is-writing');
      grow();
      if (focus) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); }
    };
    body.addEventListener('click', e => {
      if ((e.target as HTMLElement).closest('a')) return;
      edit();
    });
    area.addEventListener('input', () => {
      grow();
      this.view.win.clearTimeout(this.saveTimer);
      this.saveTimer = this.view.win.setTimeout(() => this.view.plugin.updateAnnotation(path, id, { note: area.value }), 350);
    });
    area.addEventListener('blur', () => {
      save();
      // Not when this card's contents have already given way to another note's.
      if (body.isConnected && card.hasClass('is-shown') && area.value.trim()) read();
    });
    area.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); this.closeCard(); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); area.blur(); }
    });

    const voices = card.createDiv({ cls: 'sb-sticky-voices' });
    this.drawVoices(voices, path, id);

    const foot = card.createDiv({ cls: 'sb-sticky-foot' });
    const swatches = foot.createDiv({ cls: 'sb-sticky-colors' });
    for (const c of COLORS) {
      const dot = swatches.createEl('button', { cls: `sb-sticky-color sb-c-${c}${c === a.color ? ' is-current' : ''}`, attr: { type: 'button', 'aria-label': c } });
      dot.onclick = () => {
        this.view.plugin.updateAnnotation(path, id, { color: c, note: area.value });
        card.className = `sb-sticky is-shown sb-c-${c}`;
        foot.querySelectorAll('.sb-sticky-color').forEach(d => d.toggleClass('is-current', d === dot));
      };
    }
    foot.createDiv({ cls: 'sb-sticky-date', text: new Date(a.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) });
    // Always there while nothing is being recorded: a note can hold as many recordings as
    // are said into it, and letting one go never takes the way to make another with it.
    if (!this.recording(id) && this.canRecord()) {
      const mic = foot.createEl('button', { cls: 'sb-sticky-mic', attr: { type: 'button', 'aria-label': voicesOf(a).length ? 'Record another' : 'Record a voice note' } });
      setIcon(mic, 'mic');
      mic.onclick = () => void this.startRec(path, id);
    }
    const del = foot.createEl('button', { cls: 'sb-sticky-delete', attr: { type: 'button', 'aria-label': 'Remove highlight and note' } });
    setIcon(del, 'trash-2');
    del.onclick = () => { this.open = null; card.removeClass('is-shown'); this.view.plugin.deleteAnnotation(path, id); };

    const host = this.view.contentEl.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const w = Math.min(340, host.width - 24);
    card.style.width = `${w}px`;
    // Inside the book's own area: not over a docked contents sidebar.
    const min = this.view.contents.docked ? (this.view.contents as unknown as { el: HTMLElement }).el.getBoundingClientRect().width + 12 : 12;
    const left = Math.max(min, Math.min(host.width - w - 12, r.left - host.left + r.width / 2 - w / 2));
    card.style.left = `${left}px`;
    const below = r.bottom - host.top + 10;
    card.style.top = `${below}px`;
    // A new or empty note opens ready to write; one with words in it opens to be read.
    if (focus || !a.note.trim()) edit(false); else read();
    if (below + card.offsetHeight > host.height - 12) card.style.top = `${Math.max(12, r.top - host.top - card.offsetHeight - 10)}px`;
    if (focus || !a.note.trim()) this.view.win.setTimeout(() => area.focus(), 20);
  }

  // ── saying it instead of writing it ─────────────────────────────────────

  /** Whether this machine can record at all. */
  private canRecord(): boolean {
    return typeof MediaRecorder !== 'undefined'
      && !!navigator.mediaDevices?.getUserMedia
      && !!pickFormat(m => MediaRecorder.isTypeSupported(m));
  }

  private recording(id: string): boolean {
    return this.rec?.id === id;
  }

  /** What plays on this card, so only one does at a time and none outlives the card. */
  private sounds: HTMLAudioElement[] = [];

  private hush() {
    for (const sound of this.sounds) sound.pause();
    this.sounds = [];
  }

  /** The rows under the words: every recording on the note, oldest first, and the one
   *  being made, if one is. */
  private drawVoices(el: HTMLElement, path: string, id: string) {
    this.hush();
    el.empty();
    const a = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
    const list = a ? voicesOf(a) : [];
    for (const spoken of list) this.drawSpoken(el.createDiv({ cls: 'sb-voice' }), el, path, id, spoken);
    if (this.recording(id)) this.drawLive(el.createDiv({ cls: 'sb-voice is-live' }));
    el.toggle(list.length > 0 || this.recording(id));
  }

  /** The recording being made: the microphone's level as it is heard, its clock, and the
   *  way to stop it and keep it. */
  private drawLive(row: HTMLElement) {
    row.createDiv({ cls: 'sb-voice-dot' });
    const wave = row.createDiv({ cls: 'sb-voice-wave is-live' });
    const bars = Array.from({ length: LIVE_BARS }, () => wave.createDiv({ cls: 'sb-voice-bar' }));
    const time = row.createDiv({ cls: 'sb-voice-time', text: '0:00' });
    const stop = row.createEl('button', { cls: 'sb-voice-stop', attr: { type: 'button', 'aria-label': 'Stop and keep' } });
    stop.createDiv({ cls: 'sb-voice-stop-i' });
    stop.onclick = () => void this.stopRec();
    const rec = this.rec;
    if (!rec) return;
    this.view.win.clearInterval(rec.tick);
    rec.tick = this.view.win.setInterval(() => {
      if (!time.isConnected) { this.view.win.clearInterval(rec.tick); return; }
      time.setText(clock((Date.now() - rec.from) / 1000));
    }, 200);
    listen(rec.stream, () => this.rec === rec && wave.isConnected, levels => {
      levels.forEach((v, i) => bars[i]?.style.setProperty('--h', v.toFixed(3)));
    }, this.view.win);
  }

  /** One recording: its shape, played through, and the way to let it go. */
  private drawSpoken(row: HTMLElement, list: HTMLElement, path: string, id: string, spoken: Spoken) {
    let sound: HTMLAudioElement | null = null;
    const drop = createEl('button', { cls: 'sb-voice-x', attr: { type: 'button', 'aria-label': 'Delete this recording' } });
    setIcon(drop, 'x');
    drop.onclick = () => {
      sound?.pause();
      void this.view.plugin.dropSpoken(spoken.file);
      const now = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
      if (now) this.view.plugin.updateAnnotation(path, id, withoutVoice(now, spoken.file));
      // Only the recordings are drawn again: the words being written stay as they are.
      this.drawVoices(list, path, id);
    };
    const missing = () => {
      row.empty();
      row.addClass('is-missing');
      row.createDiv({ cls: 'sb-voice-gone', text: 'This recording is no longer there' });
      row.appendChild(drop);
    };

    const src = this.view.plugin.spokenSrc(spoken.file);
    if (!src) { missing(); return; }
    const audio = new Audio(src);
    sound = audio;
    audio.preload = 'metadata';
    this.sounds.push(audio);

    const play = row.createEl('button', { cls: 'sb-voice-play', attr: { type: 'button', 'aria-label': 'Play' } });
    setIcon(play, 'play');
    // The shape is drawn twice, once as the paper's ink and once in the note's colour over
    // it, and the coloured one is uncovered as far as it has played.
    const wave = row.createDiv({ cls: 'sb-voice-wave' });
    const under = wave.createDiv({ cls: 'sb-voice-bars' });
    const over = wave.createDiv({ cls: 'sb-voice-bars is-played' });
    const bars = [under, over].map(layer => Array.from({ length: WAVE_BARS }, () => layer.createDiv({ cls: 'sb-voice-bar' })));
    const shape = (hs: number[]) => bars.forEach(layer => layer.forEach((b, i) => b.style.setProperty('--h', (hs[i] ?? 0.12).toFixed(3))));
    void shapeOf(this.view.plugin, spoken.file).then(hs => { if (hs) shape(hs); });
    const time = row.createDiv({ cls: 'sb-voice-time', text: clock(spoken.seconds) });
    row.appendChild(drop);

    const length = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : spoken.seconds || 1);
    const mark = () => {
      const len = length();
      wave.style.setProperty('--p', String(Math.min(1, audio.currentTime / len)));
      time.setText(clock(audio.currentTime ? len - audio.currentTime : len));
    };
    audio.addEventListener('timeupdate', mark);
    audio.addEventListener('play', () => { setIcon(play, 'pause'); play.setAttr('aria-label', 'Pause'); row.addClass('is-playing'); });
    audio.addEventListener('pause', () => { setIcon(play, 'play'); play.setAttr('aria-label', 'Play'); row.removeClass('is-playing'); });
    audio.addEventListener('ended', () => {
      wave.style.removeProperty('--p');
      time.setText(clock(spoken.seconds));
    });
    // Only a file that is really missing says so, and only once it has failed to load.
    audio.addEventListener('error', () => {
      if (row.isConnected && audio.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) missing();
    });
    const start = () => {
      // One voice at a time: starting this one stops any other on the card.
      for (const other of this.sounds) if (other !== audio) other.pause();
      void audio.play();
    };
    play.onclick = () => { if (audio.paused) start(); else audio.pause(); };
    // A press on the shape plays from there.
    wave.onclick = e => {
      const r = wave.getBoundingClientRect();
      if (!r.width) return;
      audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length();
      mark();
      if (audio.paused) start();
    };
  }

  private async startRec(path: string, id: string) {
    if (this.rec) return;
    const format = pickFormat(m => MediaRecorder.isTypeSupported(m));
    if (!format) { new Notice('StudyBook: this machine cannot record audio'); return; }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      new Notice('StudyBook: the microphone was not allowed. Let Obsidian use it in your system settings.');
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: format.mime });
    } catch {
      stream.getTracks().forEach(t => t.stop());
      new Notice('StudyBook: this machine cannot record audio');
      return;
    }
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    this.rec = { id, path, recorder, stream, chunks, ext: format.ext, from: Date.now(), tick: 0 };
    recorder.start();
    this.refreshVoice(path, id);
  }

  /** Stops, saves what was said, and pins it to the note. */
  private async stopRec(): Promise<void> {
    const rec = this.rec;
    if (!rec) return;
    this.view.win.clearInterval(rec.tick);
    const seconds = (Date.now() - rec.from) / 1000;
    const done = new Promise<void>(resolve => { rec.recorder.onstop = () => resolve(); });
    try {
      rec.recorder.stop();
      await done;
    } finally {
      rec.stream.getTracks().forEach(t => t.stop());
      this.rec = null;
    }
    if (tooShort(seconds) || !rec.chunks.length) {
      this.refreshVoice(rec.path, rec.id);
      new Notice('StudyBook: that was too short to keep');
      return;
    }
    try {
      const data = await new Blob(rec.chunks, { type: rec.recorder.mimeType }).arrayBuffer();
      const made = Date.now();
      const file = await this.view.plugin.saveSpoken(voiceName(rec.id, made), data, rec.ext);
      const a = (this.view.plugin.data.annotations[rec.path] || []).find(x => x.id === rec.id);
      if (a) this.view.plugin.updateAnnotation(rec.path, rec.id, withVoice(a, { file, seconds: Math.round(seconds * 10) / 10, made }));
      else void this.view.plugin.dropSpoken(file);
    } catch (e) {
      new Notice(`StudyBook: the recording could not be saved: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.refreshVoice(rec.path, rec.id);
  }

  /** The card again, with whatever the recording left on it. */
  private refreshVoice(path: string, id: string) {
    if (this.open?.path !== path || this.open?.id !== id) return;
    // The card is drawn again from what is saved, so whatever is being typed is saved first.
    const area = this.card.querySelector('textarea');
    const a = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
    if (area && a && a.note !== area.value) {
      this.view.win.clearTimeout(this.saveTimer);
      this.view.plugin.updateAnnotation(path, id, { note: area.value });
    }
    const anchor = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport mark.sb-hl[data-ann="${CSS.escape(id)}"]`);
    if (anchor) this.openCard(path, id, anchor);
  }

  /** Returns whether a card was open. */
  closeCard(): boolean {
    if (this.rec) void this.stopRec();
    this.hush();
    if (!this.open) { const was = this.card.hasClass('is-shown'); this.card.removeClass('is-shown'); return was; }
    const area = this.card.querySelector('textarea');
    const { path, id } = this.open;
    this.open = null;
    this.view.win.clearTimeout(this.saveTimer);
    if (area) {
      const a = (this.view.plugin.data.annotations[path] || []).find(x => x.id === id);
      if (a && a.note !== area.value) this.view.plugin.updateAnnotation(path, id, { note: area.value });
    }
    this.card.removeClass('is-shown');
    return true;
  }
}

/**
 * The text position under a point. The standard call where the platform has it; older
 * WebKit, which is what an iPad running an older Obsidian has, only knows the old one.
 */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = activeDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (typeof doc.caretPositionFromPoint === 'function') {
    const p = doc.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = doc.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

// ── the shape of a voice ─────────────────────────────────────────────────

const WAVE_BARS = 34;
const LIVE_BARS = 22;

let sharedAudio: AudioContext | null = null;
/** One audio context for the whole reader: browsers allow only a few. */
function audioContext(): AudioContext | null {
  if (sharedAudio) return sharedAudio;
  try {
    sharedAudio = new AudioContext();
  } catch {
    sharedAudio = null;
  }
  return sharedAudio;
}

const shapes = new Map<string, Promise<number[] | null>>();
/** A recording's shape, read from the file once and remembered. */
function shapeOf(plugin: { spokenData(file: string): Promise<ArrayBuffer | null> }, file: string): Promise<number[] | null> {
  const have = shapes.get(file);
  if (have) return have;
  const made = (async () => {
    const ctx = audioContext();
    const data = ctx ? await plugin.spokenData(file) : null;
    if (!ctx || !data) return null;
    try {
      const buf = await ctx.decodeAudioData(data);
      return peaks(buf.getChannelData(0), WAVE_BARS);
    } catch {
      return null;
    }
  })();
  shapes.set(file, made);
  return made;
}

/** The microphone's level while it records, a bar at a time, as long as `alive` holds. */
function listen(stream: MediaStream, alive: () => boolean, draw: (levels: number[]) => void, win: Window = window) {
  const ctx = audioContext();
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  let source: MediaStreamAudioSourceNode;
  try {
    source = ctx.createMediaStreamSource(stream);
  } catch {
    return;
  }
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const levels = new Array<number>(LIVE_BARS).fill(0.08);
  let last = 0;
  const frame = (now: number) => {
    if (!alive()) { source.disconnect(); return; }
    // Seventeen times a second is enough for a level to read as moving with the voice.
    if (now - last > 60) {
      last = now;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const rms = Math.sqrt(sum / samples.length);
      levels.shift();
      levels.push(Math.max(0.08, Math.min(1, rms * 5)));
      draw(levels);
    }
    win.requestAnimationFrame(frame);
  };
  win.requestAnimationFrame(frame);
}
