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

import { Notice, setIcon } from 'obsidian';
import { COLORS, describe, locate, newId, snapToWords, type Annotation, type Color } from '../core/anchors.ts';
import { clock, pickFormat, tooShort } from '../core/audio.ts';
import type { ReaderView } from './reader.ts';
import { AskBar, sparkIcon } from './ask.ts';

const SKIP = 'svg, .mermaid, button, .sb-check, .copy-code-button, .sb-note-dot, .sb-ph, .math, .sb-ink';

// The note's readable text, as the list of text nodes it is made of. Diagrams, buttons and
// StudyBook's own marks are not part of it.
function textNodes(body: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = activeDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode: n => ((n.parentElement?.closest(SKIP)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

export function bodyText(body: HTMLElement): string {
  return textNodes(body).map(n => n.data).join('');
}

function rangeOffsets(body: HTMLElement, range: Range): { start: number; end: number } | null {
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
      dot.onclick = () => this.create(c, false);
    }
    this.bar.createDiv({ cls: 'sb-selbar-sep' });
    const note = this.bar.createEl('button', { cls: 'sb-selbar-note', attr: { type: 'button' } });
    setIcon(note.createSpan(), 'sticky-note');
    note.createSpan({ text: 'Note' });
    note.onmousedown = e => e.preventDefault();
    note.onclick = () => this.create('yellow', true);
    // The same note, said instead of written: it highlights, opens the card, and starts
    // recording in one go.
    if (this.canRecord()) {
      const say = this.bar.createEl('button', { cls: 'sb-selbar-note sb-selbar-say', attr: { type: 'button', 'aria-label': 'Record a note about this' } });
      setIcon(say.createSpan(), 'mic');
      say.createSpan({ text: 'Say' });
      say.onmousedown = e => e.preventDefault();
      say.onclick = () => this.create('yellow', true, true);
    }
    // Ask: the same selection, put to Claude instead of to the page. Only where a CLI can
    // be run at all, so the bar on a phone stays the bar it always was.
    if (AskBar.possible()) {
      const ask = this.bar.createEl('button', { cls: 'sb-selbar-note sb-selbar-ask', attr: { type: 'button' } });
      sparkIcon(ask.createSpan());
      ask.createSpan({ text: 'Ask' });
      ask.onmousedown = e => e.preventDefault();
      ask.onclick = () => {
        const p = this.pending;
        if (!p) return;
        // Where the words are on the glass, caught before the selection is let go: the
        // bar grows out of exactly that.
        const sel = activeDocument.getSelection();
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
      window.setTimeout(() => this.adjust(flowEl.dataset.path!, mark.dataset.ann!, flowEl), 0);
    });
    for (const side of [0, 1]) {
      const h = host.createDiv({ cls: `sb-hl-handle ${side ? 'is-end' : 'is-start'}` });
      h.addEventListener('pointerdown', e => this.dragHandle(e, side));
      this.handles.push(h);
    }
    view.registerDomEvent(activeDocument, 'pointerdown', e => {
      if (this.adjusting && !(e.target as HTMLElement).closest('.sb-hl-handle')) this.stopAdjusting();
    });

    const check = () => window.setTimeout(() => this.selectionChanged(), 10);
    spread.addEventListener('mouseup', check);
    spread.addEventListener('touchend', check);
    spread.addEventListener('keyup', check);
    view.registerDomEvent(activeDocument, 'selectionchange', () => {
      if (this.bar.hasClass('is-shown') && (activeDocument.getSelection()?.isCollapsed ?? true)) this.hideBar();
    });
    view.registerDomEvent(activeDocument, 'mousedown', e => {
      const t = e.target as HTMLElement;
      if (this.card.hasClass('is-shown') && !this.card.contains(t) && !t.closest('.sb-hl, .sb-note-dot')) this.closeCard();
    });
  }

  // ── the highlighter ─────────────────────────────────────────────────────

  // The highlighter always comes up yellow; another colour is a click away in its menu.
  toggleMode() {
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

    const list = this.view.plugin.data.annotations[path] || [];
    if (list.length === 0) return;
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
        const dot = createSpan({ cls: `sb-note-dot sb-c-${a.color}`, text: String(n), attr: { 'aria-label': 'Sticky note' } });
        dot.dataset.ann = a.id;
        last.after(dot);
      }
      if (isNew) {
        this.fresh.delete(a.id);
        // The sweep plays once, as the pen goes over; a page turned back to stays still.
        window.setTimeout(() => marks.forEach(m => m.removeClass('sb-hl-in')), 600);
      }
    }
  }

  /** Whether the annotation's words were found in the note as it is now. */
  found(flowEl: HTMLElement, id: string): boolean {
    return !!flowEl.querySelector(`[data-ann="${CSS.escape(id)}"]`);
  }

  // A click on a highlight or its dot opens its card. Returns true when it was one.
  click(target: HTMLElement): boolean {
    const hit = target.closest<HTMLElement>('mark.sb-hl, .sb-note-dot');
    if (!hit || !hit.dataset.ann) return false;
    if (!(activeDocument.getSelection()?.isCollapsed ?? true)) return false;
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
    activeDocument.getSelection()?.removeAllRanges();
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
    const range = activeDocument.createRange();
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
      const sel = document.getSelection();
      if (range && sel) { sel.removeAllRanges(); sel.addRange(range); }
      this.placeHandles();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.handles.forEach(h => h.removeClass('sb-pass-through'));
      document.getSelection()?.removeAllRanges();
      if (!text.slice(a.start, a.end).trim()) return;
      const w = snapToWords(text, a.start, a.end);
      const d = describe(text, w.start, w.end);
      this.view.plugin.updateAnnotation(a.path, a.id, d);
      window.setTimeout(() => this.placeHandles(), 30);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  private selectionChanged() {
    if (this.adjusting) return;
    const sel = activeDocument.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) { this.hideBar(); return; }
    const range = sel.getRangeAt(0);
    const startEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) as HTMLElement | null;
    const endEl = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement) as HTMLElement | null;
    const body = startEl?.closest<HTMLElement>('.sb-flow .sb-body');
    if (!body || !endEl || body !== endEl.closest('.sb-flow .sb-body')) { this.hideBar(); return; }
    const path = body.closest<HTMLElement>('.sb-flow')!.dataset.path;
    const at = rangeOffsets(body, range);
    if (!path || !at || !bodyText(body).slice(at.start, at.end).trim()) { this.hideBar(); return; }
    this.pending = { path, ...at, body };
    if (this.mode) { this.create(this.mode, false); return; }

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

  private hideBar() {
    this.bar.removeClass('is-shown');
    this.pending = null;
  }

  private create(color: Color, withNote: boolean, speak = false) {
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
      if (at.start <= end && at.end >= start || (gap.length <= 2 && !gap.trim())) {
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
    activeDocument.getSelection()?.removeAllRanges();
    this.hideBar();
    if (withNote) {
      window.setTimeout(() => {
        const mark = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport mark.sb-hl[data-ann="${CSS.escape(a.id)}"]`);
        if (!mark) return;
        this.openCard(p.path, a.id, mark, !speak);
        // Said rather than written: the card opens already listening, so the thought can
        // go straight in without a second click.
        if (speak) void this.startRec(p.path, a.id);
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

    const quote = card.createDiv({ cls: 'sb-sticky-quote', text: a.quote.replace(/\s+/g, ' ').trim() });
    quote.setAttr('title', a.quote);
    const area = card.createEl('textarea', { cls: 'sb-sticky-text', attr: { placeholder: 'Write a note…', rows: '3' } });
    area.value = a.note;
    const grow = () => {
      // Measured from nothing: the height it was is taken off, and the height its own text
      // asks for is put on.
      area.style.removeProperty('height');
      area.setCssStyles({ height: `${Math.min(260, area.scrollHeight)}px` });
    };
    area.addEventListener('input', () => {
      grow();
      window.clearTimeout(this.saveTimer);
      this.saveTimer = window.setTimeout(() => this.view.plugin.updateAnnotation(path, id, { note: area.value }), 350);
    });
    area.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); this.closeCard(); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.closeCard(); }
    });

    const voice = card.createDiv({ cls: 'sb-sticky-voice' });
    this.drawVoice(voice, path, a);

    const foot = card.createDiv({ cls: 'sb-sticky-foot' });
    for (const c of COLORS) {
      const dot = foot.createEl('button', { cls: `sb-sticky-color sb-c-${c}${c === a.color ? ' is-current' : ''}`, attr: { type: 'button', 'aria-label': c } });
      dot.onclick = () => {
        this.view.plugin.updateAnnotation(path, id, { color: c, note: area.value });
        card.className = `sb-sticky is-shown sb-c-${c}`;
        foot.querySelectorAll('.sb-sticky-color').forEach(d => d.toggleClass('is-current', d === dot));
      };
    }
    foot.createDiv({ cls: 'sb-sticky-date', text: new Date(a.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) });
    if (!a.audio && !this.recording(id) && this.canRecord()) {
      const mic = foot.createEl('button', { cls: 'sb-sticky-mic clickable-icon', attr: { type: 'button', 'aria-label': 'Say it instead' } });
      setIcon(mic, 'mic');
      mic.onclick = () => void this.startRec(path, id);
    }
    const del = foot.createEl('button', { cls: 'sb-sticky-delete clickable-icon', attr: { type: 'button', 'aria-label': 'Remove highlight and note' } });
    setIcon(del, 'trash-2');
    del.onclick = () => { this.open = null; card.removeClass('is-shown'); this.view.plugin.deleteAnnotation(path, id); };

    const host = this.view.contentEl.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const w = Math.min(320, host.width - 24);
    card.style.width = `${w}px`;
    // Inside the book's own area: not over a docked contents sidebar.
    const min = this.view.contents.docked ? (this.view.contents as unknown as { el: HTMLElement }).el.getBoundingClientRect().width + 12 : 12;
    const left = Math.max(min, Math.min(host.width - w - 12, r.left - host.left + r.width / 2 - w / 2));
    card.style.left = `${left}px`;
    const below = r.bottom - host.top + 10;
    card.style.top = `${below}px`;
    grow();
    if (below + card.offsetHeight > host.height - 12) card.style.top = `${Math.max(12, r.top - host.top - card.offsetHeight - 10)}px`;
    if (focus || !a.note) window.setTimeout(() => area.focus(), 20);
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

  /** The row under the words: what is being recorded, or what was. */
  private drawVoice(el: HTMLElement, path: string, a: Annotation) {
    el.empty();
    const live = this.recording(a.id);
    if (live) {
      el.addClass('is-live');
      el.createDiv({ cls: 'sb-sticky-dot' });
      const time = el.createDiv({ cls: 'sb-sticky-time', text: '0:00' });
      const stop = el.createEl('button', { cls: 'sb-sticky-stop', attr: { type: 'button' } });
      setIcon(stop.createSpan({ cls: 'sb-sticky-stop-i' }), 'square');
      stop.createSpan({ text: 'Stop' });
      stop.onclick = () => void this.stopRec();
      const rec = this.rec;
      if (rec) {
        window.clearInterval(rec.tick);
        rec.tick = window.setInterval(() => {
          if (!time.isConnected) { window.clearInterval(rec.tick); return; }
          time.setText(clock((Date.now() - rec.from) / 1000));
        }, 200);
      }
      return;
    }
    el.removeClass('is-live');
    const spoken = a.audio;
    if (!spoken) { el.hide(); return; }

    const src = this.view.plugin.spokenSrc(spoken.file);
    if (!src) {
      el.createDiv({ cls: 'sb-sticky-time', text: 'That recording is no longer in the vault.' });
      return;
    }
    const sound = new Audio(src);
    const play = el.createEl('button', { cls: 'sb-sticky-play', attr: { type: 'button', 'aria-label': 'Play' } });
    setIcon(play, 'play');
    const line = el.createDiv({ cls: 'sb-sticky-line' });
    const run = line.createDiv({ cls: 'sb-sticky-run' });
    const time = el.createDiv({ cls: 'sb-sticky-time', text: clock(spoken.seconds) });
    const mark = () => {
      const len = sound.duration || spoken.seconds || 1;
      run.style.width = `${Math.min(100, (sound.currentTime / len) * 100)}%`;
      time.setText(clock(sound.currentTime ? len - sound.currentTime : len));
    };
    sound.addEventListener('timeupdate', mark);
    sound.addEventListener('ended', () => {
      setIcon(play, 'play');
      run.style.removeProperty('width');
      time.setText(clock(spoken.seconds));
    });
    play.onclick = () => {
      if (sound.paused) { void sound.play(); setIcon(play, 'pause'); }
      else { sound.pause(); setIcon(play, 'play'); }
    };
    const drop = el.createEl('button', { cls: 'sb-sticky-undo clickable-icon', attr: { type: 'button', 'aria-label': 'Delete the recording' } });
    setIcon(drop, 'trash-2');
    drop.onclick = () => {
      sound.pause();
      void this.view.plugin.dropSpoken(spoken.file);
      this.view.plugin.updateAnnotation(path, a.id, { audio: undefined });
      const now = (this.view.plugin.data.annotations[path] || []).find(x => x.id === a.id);
      if (now) this.drawVoice(el, path, now);
    };
    // The card was laid out without this row, and the row has height.
    el.show();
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
    window.clearInterval(rec.tick);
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
      const file = await this.view.plugin.saveSpoken(rec.id, data, rec.ext);
      this.view.plugin.updateAnnotation(rec.path, rec.id, {
        audio: { file, seconds: Math.round(seconds * 10) / 10, made: Date.now() },
      });
    } catch (e) {
      new Notice(`StudyBook: the recording could not be saved: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.refreshVoice(rec.path, rec.id);
  }

  /** The card again, with whatever the recording left on it. */
  private refreshVoice(path: string, id: string) {
    if (this.open?.path !== path || this.open?.id !== id) return;
    const anchor = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport mark.sb-hl[data-ann="${CSS.escape(id)}"]`);
    if (anchor) this.openCard(path, id, anchor);
  }

  /** Returns whether a card was open. */
  closeCard(): boolean {
    if (this.rec) void this.stopRec();
    if (!this.open) { const was = this.card.hasClass('is-shown'); this.card.removeClass('is-shown'); return was; }
    const area = this.card.querySelector('textarea');
    const { path, id } = this.open;
    this.open = null;
    window.clearTimeout(this.saveTimer);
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
