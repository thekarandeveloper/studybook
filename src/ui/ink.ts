// Annotate: draw on the page with a pen, draw arrows, write words anywhere.
//
// While a tool is picked, a clear sheet lies over the book and takes the pointer. A stroke
// is drawn live on that sheet; when the pointer lifts it is pinned to the paragraph it
// started on (core/ink.ts) and drawn into the page itself, so it turns with the page and
// moves with its paragraph when the text reflows. The eraser removes whatever it touches;
// ⌘Z takes back the last thing drawn. Double-click anything drawn to pick it up and drag
// it somewhere else.
//
// An arrow can be dragged from where it starts to where it points, or made with two
// clicks: one where it starts, one where it points. Between them it follows the pointer.
// Once it is down, a text box opens at its tip for the label; leave it empty for none.

import { setIcon } from 'obsidian';
import { arrowPaths, findBlock, newInkId, penPath, sample, thin, type Ink, type InkColor } from '../core/ink.ts';
import type { Annotation } from '../core/anchors.ts';
import type { ReaderView } from './reader.ts';

export type InkTool = 'pen' | 'arrow' | 'text' | 'eraser';
const SVG = 'http://www.w3.org/2000/svg';

// The blocks a drawing can be pinned to: the note's paragraphs, lists, headings, quotes.
// Not a divider (an <hr> shows nothing put inside it), nor a picture, a code block, a table
// or a diagram (each clips what sticks out of it), so a drawing pinned to one of those
// would vanish.
const UNPINNABLE = 'hr, img, br, pre, table, svg, .mermaid, .math-block, .sb-ph, iframe, video';
export function blocksOf(flowEl: HTMLElement): HTMLElement[] {
  const body = flowEl.querySelector('.sb-body');
  const head = Array.from(flowEl.children).filter(c => !c.classList.contains('sb-body') && !c.classList.contains('sb-end')) as HTMLElement[];
  const all = body ? [...head, ...(Array.from(body.children) as HTMLElement[])] : head;
  return all.filter(b => !b.matches(UNPINNABLE) && !(b.children.length === 1 && b.firstElementChild!.matches(UNPINNABLE) && !b.textContent?.trim()));
}

function textOf(el: HTMLElement): string {
  let out = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest('.sb-ink, .sb-check, .sb-note-dot, svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out += (n as Text).data;
  return out;
}

function path(d: string, cls: string): SVGPathElement {
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', cls);
  return p;
}

export class Inker {
  tool: InkTool | null = null;
  color: InkColor;
  private pad: HTMLElement;
  private live: SVGSVGElement;
  private stroke: { flowEl: HTMLElement; path: string; block: number; origin: DOMRect; font: number; pts: number[] } | null = null;
  private erasing = false;
  private lastErase: { x: number; y: number } | null = null;
  /** The first click of a two-click arrow, waiting for the second. */
  private pending: { flowEl: HTMLElement; path: string; block: number; origin: DOMRect; font: number; pts: number[] } | null = null;
  /** What ⌘Z takes back: something drawn, or something the eraser took away. */
  private history: Array<{ path: string; id: string } | { path: string; ink: Ink } | { path: string; ann: Annotation }> = [];
  /** What has been picked up by a double-click, to be dragged. */
  private picked: { path: string; id: string; el: HTMLElement } | null = null;

  constructor(private view: ReaderView, desk: HTMLElement, spread?: HTMLElement) {
    this.color = 'blue';
    this.pad = desk.createDiv({ cls: 'sb-ink-pad' });
    this.live = document.createElementNS(SVG, 'svg');
    this.live.setAttribute('class', 'sb-ink-live');
    this.pad.appendChild(this.live);
    this.pad.addEventListener('pointerdown', e => this.down(e));
    this.pad.addEventListener('pointermove', e => this.move(e));
    this.pad.addEventListener('pointerup', e => this.up(e));
    this.pad.addEventListener('pointercancel', () => this.cancel());

    if (spread) {
      spread.addEventListener('dblclick', e => {
        const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-ink]');
        const flowEl = hit?.closest<HTMLElement>('.sb-flow');
        if (!hit || !flowEl?.dataset.path) return;
        e.preventDefault();
        document.getSelection()?.removeAllRanges();
        this.pick(flowEl.dataset.path, hit.dataset.ink!, flowEl);
      });
      spread.addEventListener('pointerdown', e => {
        const p = this.picked;
        if (!p) return;
        const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-ink]');
        if (hit?.dataset.ink === p.id) { this.drag(e); return; }
        this.drop();
      });
    }
    view.registerDomEvent(document, 'keydown', e => { if (e.key === 'Escape' && this.picked) { this.drop(); e.stopPropagation(); } });
  }

  // ── moving what is drawn ────────────────────────────────────────────────

  private pick(path: string, id: string, flowEl: HTMLElement) {
    this.drop();
    const el = flowEl.querySelector<HTMLElement>(`.sb-ink[data-ink="${CSS.escape(id)}"]`);
    if (!el) return;
    el.addClass('is-picked');
    this.picked = { path, id, el };
  }

  drop() {
    this.picked?.el.removeClass('is-picked');
    this.picked = null;
  }

  private drag(e: PointerEvent) {
    const p = this.picked;
    if (!p) return;
    e.preventDefault();
    e.stopPropagation();
    const flowEl = p.el.closest<HTMLElement>('.sb-flow');
    const k = flowEl?.offsetWidth ? flowEl.getBoundingClientRect().width / flowEl.offsetWidth : 1;
    const font = (this.view.geo?.font ?? 18) * k;
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      // The page is shown scaled; the drawing moves in the page's own pixels.
      p.el.style.transform = `translate(${(ev.clientX - x0) / k}px, ${(ev.clientY - y0) / k}px)`;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const dx = (ev.clientX - x0) / font, dy = (ev.clientY - y0) / font;
      p.el.style.transform = '';
      if (Math.hypot(dx, dy) < 0.05) return;
      const ink = this.view.plugin.data.ink[p.path]?.find(i => i.id === p.id);
      if (!ink) return;
      const pts = ink.pts.map((v, i) => Math.round((v + (i % 2 === 0 ? dx : dy)) * 100) / 100);
      this.view.plugin.updateInk(p.path, p.id, { pts });
      // Still picked up after the move, on the drawing that was just redrawn.
      window.setTimeout(() => { if (flowEl) this.pick(p.path, p.id, flowEl); }, 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  setTool(tool: InkTool | null) {
    this.tool = tool;
    this.pending = null;
    this.live.replaceChildren();
    const c = this.view.contentEl;
    c.toggleClass('sb-ink-mode', !!tool);
    for (const t of ['pen', 'arrow', 'text', 'eraser']) c.toggleClass(`sb-tool-${t}`, tool === t);
    if (tool) this.view.annotator.setMode(null);
    this.view.modeChanged();
  }

  setColor(color: InkColor) {
    this.color = color;
    this.view.modeChanged();
  }

  undo() {
    const last = this.history.pop();
    if (!last) return;
    if ('ink' in last) this.view.plugin.addInk(last.path, last.ink);
    else if ('ann' in last) this.view.plugin.addAnnotation(last.path, last.ann);
    else this.view.plugin.deleteInk(last.path, last.id);
  }

  // ── drawing into the page ───────────────────────────────────────────────

  apply(flowEl: HTMLElement, notePath: string) {
    for (const old of Array.from(flowEl.querySelectorAll('.sb-ink'))) old.remove();
    const list = this.view.plugin.data.ink[notePath];
    if (!list?.length) return;
    const blocks = blocksOf(flowEl);
    const samples = blocks.map(b => sample(textOf(b)));
    for (const ink of list) {
      const i = findBlock(samples, ink.block);
      const host = blocks[i];
      if (!host) continue;
      host.addClass('sb-ink-host');
      const layer = host.createDiv({ cls: `sb-ink sb-ink-${ink.color}` });
      layer.dataset.ink = ink.id;
      if (ink.kind === 'text') {
        const t = layer.createDiv({ cls: 'sb-ink-text', text: ink.text || '' });
        t.dataset.ink = ink.id;
        // In the page's ems, not the label's own (it is set a little smaller).
        t.style.left = `calc(${ink.pts[0]} * var(--sb-font))`;
        t.style.top = `calc(${ink.pts[1]} * var(--sb-font))`;
        continue;
      }
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', 'sb-ink-svg');
      svg.setAttribute('viewBox', '0 0 1 1');
      const d = ink.kind === 'arrow' ? arrowPaths(ink.pts[0], ink.pts[1], ink.pts[2], ink.pts[3]) : null;
      const shapes = d ? [d.shaft, d.head] : [penPath(ink.pts)];
      for (const s of shapes) {
        svg.appendChild(path(s, 'sb-ink-hit')).dataset.ink = ink.id;
        svg.appendChild(path(s, 'sb-ink-line'));
      }
      layer.appendChild(svg);
    }
  }

  // ── the pointer ─────────────────────────────────────────────────────────

  // What is under a point on the page: its note, the paragraph to pin to, and where that
  // paragraph starts.
  private locate(x: number, y: number) {
    this.pad.style.pointerEvents = 'none';
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    this.pad.style.pointerEvents = '';
    let flowEl = hit?.closest<HTMLElement>('.sb-flow[data-path]') || null;
    if (!flowEl) {
      // The margin of a page: the note shown in the viewport under the point.
      for (const vp of Array.from(this.view.contentEl.querySelectorAll<HTMLElement>('.sb-viewport'))) {
        const r = vp.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top - 80 && y <= r.bottom + 80) { flowEl = vp.querySelector('.sb-flow[data-path]'); break; }
      }
    }
    if (!flowEl?.dataset.path) return null;
    const blocks = blocksOf(flowEl);
    let best = -1, bestScore = Infinity;
    blocks.forEach((b, i) => {
      for (const r of Array.from(b.getClientRects())) {
        if (r.width === 0) continue;
        const dx = x < r.left - 40 ? r.left - x : x > r.right + 40 ? x - r.right : 0;
        const dy = y < r.top ? (r.top - y) * 1.5 : y > r.bottom ? y - r.bottom : 0;
        const score = dx * 4 + dy;
        if (score < bestScore) { best = i; bestScore = score; }
      }
    });
    if (best < 0) return null;
    const origin = blocks[best].getClientRects()[0] || blocks[best].getBoundingClientRect();
    // An em on screen: the reading font, times how much the page is scaled up or down.
    const k = flowEl.offsetWidth ? flowEl.getBoundingClientRect().width / flowEl.offsetWidth : 1;
    const font = (parseFloat(getComputedStyle(this.view.contentEl).getPropertyValue('--sb-font')) || 18) * k;
    return { flowEl, path: flowEl.dataset.path, block: best, origin, font, blocks };
  }

  private down(e: PointerEvent) {
    if (!this.tool || e.button > 0) return;
    e.preventDefault();
    if (this.tool === 'eraser') { this.erasing = true; this.lastErase = { x: e.clientX, y: e.clientY }; this.erase(e.clientX, e.clientY); this.pad.setPointerCapture(e.pointerId); return; }
    if (this.tool === 'text') { this.write(e.clientX, e.clientY); return; }
    if (this.tool === 'arrow' && this.pending) {
      // The second click: the arrow points here.
      const p = this.pending;
      this.pending = null;
      this.live.replaceChildren();
      this.saveArrow(p, e.clientX, e.clientY);
      return;
    }
    const at = this.locate(e.clientX, e.clientY);
    if (!at) return;
    this.pad.setPointerCapture(e.pointerId);
    this.stroke = { flowEl: at.flowEl, path: at.path, block: at.block, origin: at.origin, font: at.font, pts: [e.clientX, e.clientY] };
    this.drawLive();
  }

  private move(e: PointerEvent) {
    if (this.erasing) {
      // Every few pixels along the way, so a quick stroke of the eraser cannot jump over a
      // thin line.
      const from = this.lastErase || { x: e.clientX, y: e.clientY };
      const steps = Math.max(1, Math.ceil(Math.hypot(e.clientX - from.x, e.clientY - from.y) / 3));
      for (let i = 1; i <= steps; i++) this.erase(from.x + ((e.clientX - from.x) * i) / steps, from.y + ((e.clientY - from.y) * i) / steps);
      this.lastErase = { x: e.clientX, y: e.clientY };
      return;
    }
    if (this.pending && !this.stroke) {
      this.pending.pts = [this.pending.pts[0], this.pending.pts[1], e.clientX, e.clientY];
      this.drawLive(this.pending);
      return;
    }
    const s = this.stroke;
    if (!s) return;
    if (this.tool === 'arrow') s.pts = [s.pts[0], s.pts[1], e.clientX, e.clientY];
    else {
      const n = s.pts.length;
      if (Math.hypot(e.clientX - s.pts[n - 2], e.clientY - s.pts[n - 1]) >= 1.5) s.pts.push(e.clientX, e.clientY);
    }
    this.drawLive();
  }

  private up(e: PointerEvent) {
    if (this.erasing) { this.erasing = false; return; }
    const s = this.stroke;
    this.stroke = null;
    this.live.replaceChildren();
    if (!s) return;
    if (this.tool === 'arrow') {
      const [x0, y0] = s.pts;
      // Barely moved: that was a click, the first of two. Wait for the second.
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < 8) {
        this.pending = { ...s, pts: [x0, y0, e.clientX, e.clientY] };
        this.drawLive(this.pending);
        return;
      }
      this.saveArrow(s, e.clientX, e.clientY);
      return;
    }
    const em = s.pts.map((v, i) => (i % 2 === 0 ? (v - s.origin.left) : (v - s.origin.top)) / s.font);
    const blocks = blocksOf(s.flowEl);
    const ink: Ink = {
      id: newInkId(), kind: 'pen', color: this.color,
      block: { i: s.block, q: sample(textOf(blocks[s.block])) },
      pts: thin(em),
      created: Date.now(),
    };
    this.history.push({ path: s.path, id: ink.id });
    this.view.plugin.addInk(s.path, ink);
  }

  private saveArrow(s: { flowEl: HTMLElement; path: string; block: number; origin: DOMRect; font: number; pts: number[] }, x: number, y: number) {
    const em = [s.pts[0], s.pts[1], x, y].map((v, i) => Math.round(((i % 2 === 0 ? v - s.origin.left : v - s.origin.top) / s.font) * 100) / 100);
    if (Math.hypot(em[2] - em[0], em[3] - em[1]) < 0.5) return;
    const blocks = blocksOf(s.flowEl);
    const ink: Ink = {
      id: newInkId(), kind: 'arrow', color: this.color,
      block: { i: s.block, q: sample(textOf(blocks[s.block])) },
      pts: em, created: Date.now(),
    };
    this.history.push({ path: s.path, id: ink.id });
    this.view.plugin.addInk(s.path, ink);
    // The label goes where the arrow points.
    const dx = x - s.pts[0];
    window.setTimeout(() => this.write(x + (dx >= 0 ? 8 : -8), y, dx < 0), 0);
  }

  private cancel() {
    this.stroke = null;
    this.erasing = false;
    this.live.replaceChildren();
  }

  private drawLive(s = this.stroke) {
    if (!s) return;
    const r = this.pad.getBoundingClientRect();
    const local = s.pts.map((v, i) => v - (i % 2 === 0 ? r.left : r.top));
    this.live.replaceChildren();
    this.live.setAttribute('class', `sb-ink-live sb-ink-${this.color}`);
    const far = local.length >= 4 && Math.hypot(local[2] - local[0], local[3] - local[1]) >= 8;
    const shapes = this.tool === 'arrow' && far
      ? Object.values(arrowPaths(local[0], local[1], local[2], local[3]))
      : [penPath(this.tool === 'arrow' ? local.slice(0, 2) : local)];
    for (const d of shapes) this.live.appendChild(path(d, 'sb-ink-line'));
  }

  private erase(x: number, y: number) {
    this.pad.style.pointerEvents = 'none';
    const hits = document.elementsFromPoint(x, y);
    this.pad.style.pointerEvents = '';
    // The eraser takes whatever is on top where it touches: a drawing, or a highlight
    // (with its note). ⌘Z puts it back.
    for (const h of hits) {
      const notePath = (h.closest('.sb-flow') as HTMLElement | null)?.dataset.path;
      if (!notePath) continue;
      const id = (h as HTMLElement).dataset?.ink || h.getAttribute('data-ink');
      if (id) {
        const ink = this.view.plugin.data.ink[notePath]?.find(x => x.id === id);
        if (ink) this.history.push({ path: notePath, ink: structuredClone(ink) });
        this.view.plugin.deleteInk(notePath, id);
        return;
      }
      const mark = h.closest<HTMLElement>('mark.sb-hl[data-ann]');
      if (mark) {
        const annId = mark.dataset.ann!;
        const ann = this.view.plugin.data.annotations[notePath]?.find(a => a.id === annId);
        if (ann) this.history.push({ path: notePath, ann: structuredClone(ann) });
        this.view.plugin.deleteAnnotation(notePath, annId);
        return;
      }
    }
  }

  // Words on the page: a small box where the pointer went down, or the words already there.
  private write(x: number, y: number, leftOfPoint = false) {
    this.pad.style.pointerEvents = 'none';
    const hit = leftOfPoint ? null : (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('.sb-ink-text');
    this.pad.style.pointerEvents = '';
    const existing = hit?.dataset.ink;
    const notePath = hit?.closest<HTMLElement>('.sb-flow')?.dataset.path;
    const at = existing ? null : this.locate(x, y);
    if (!existing && !at) return;

    const r = this.pad.getBoundingClientRect();
    const box = this.pad.createDiv({ cls: `sb-ink-editor sb-ink-${this.color}`, attr: { contenteditable: 'true' } });
    // Written at the size it will have on the page, however large the page is shown.
    const scale = this.view.geo?.scale ?? 1;
    box.style.fontSize = `${(this.view.geo?.font ?? 18) * 0.86 * scale}px`;
    const start = hit ? hit.getBoundingClientRect() : null;
    box.style.left = `${(start ? start.left : x) - r.left}px`;
    // A label for an arrow pointing left grows leftwards from its tip.
    if (leftOfPoint) box.style.transform = 'translateX(-100%)';
    box.style.top = `${(start ? start.top : y - 10) - r.top}px`;
    box.textContent = hit?.textContent || '';
    if (hit) hit.style.visibility = 'hidden';
    window.setTimeout(() => {
      box.focus();
      const sel = window.getSelection();
      sel?.selectAllChildren(box);
      sel?.collapseToEnd();
    }, 10);

    let done = false;
    let boxWidth = 0;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      boxWidth = box.getBoundingClientRect().width;
      const text = (box.innerText || '').trim();
      box.remove();
      if (hit) hit.style.visibility = '';
      if (!keep) return;
      if (existing && notePath) {
        if (text) this.view.plugin.updateInk(notePath, existing, { text });
        else this.view.plugin.deleteInk(notePath, existing);
        return;
      }
      if (!text || !at) return;
      // Text that grew leftwards is stored by where its left edge ended up.
      const left = leftOfPoint ? x - boxWidth : x;
      const ink: Ink = {
        id: newInkId(), kind: 'text', color: this.color,
        block: { i: at.block, q: sample(textOf(at.blocks[at.block])) },
        pts: [Math.round(((left - at.origin.left) / at.font) * 100) / 100, Math.round(((y - 10 - at.origin.top) / at.font) * 100) / 100],
        text, created: Date.now(),
      };
      this.history.push({ path: at.path, id: ink.id });
      this.view.plugin.addInk(at.path, ink);
    };
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    });
    box.addEventListener('blur', () => finish(true));
    box.addEventListener('pointerdown', e => e.stopPropagation());
  }

}

export function inkIcon(el: HTMLElement, tool: InkTool) {
  setIcon(el, { pen: 'pencil', arrow: 'move-up-right', text: 'type', eraser: 'eraser' }[tool]);
}
