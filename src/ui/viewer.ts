// A diagram, image or chapter map, full screen, to explore.
//
// Drag to move it, scroll or pinch to zoom around the pointer, double-click to fit. The
// page shows a picture that fits the page; this is where its small print gets read.

import { Modal, setIcon, type App } from 'obsidian';
import { sparkIcon } from './ask.ts';
import { fitPicture } from '../core/fit.ts';
import { stillness } from './win.ts';

/** A sticky note pinned to the drawing, shown beside it while it is open. */
export interface ViewerNote {
  color: string;
  text: string;
  voices: number;
  when: number;
}

export interface ViewerOptions {
  /** Where the picture sits on the page, so it grows out of there. */
  from?: DOMRect | null;
  /** Where it is on the page *now*, asked again when it closes: the page may have been
   *  turned, and a drawing cut across two pages shows only the piece that is still up. */
  back?: () => DOMRect | null;
  /** The same picture drawn another way (Obsidian's own look), offered beside the book's. */
  plain?: HTMLElement | null;
  /** How far past its own size fitting may enlarge it; a photo goes soft long before a drawing. */
  maxFit?: number;
  /** Asking about one part of the drawing: given what that part says. */
  onAsk?: (text: string) => void;
  /** What is written about this drawing, newest last, to stand beside it. */
  notes?: ViewerNote[];
}

const NS = 'http://www.w3.org/2000/svg';

/** The box a click landed in: a drawing is made of groups, and one of them is a node. */
function pickable(target: Element | null): SVGGElement | null {
  const named = target?.closest?.('g.node, g.cluster, g.statediagram-state, g.label-container, g[id^="flowchart-"]');
  if (named) return named as SVGGElement;
  for (let n: Element | null = target; n && n.localName !== 'svg'; n = n.parentElement) {
    if (n.localName === 'g' && n.querySelector('rect, polygon, circle, ellipse') && (n.textContent || '').trim()) {
      return n as SVGGElement;
    }
  }
  return null;
}

const FLY_MS = 420;
const OUT_MS = 240;

export class Viewer extends Modal {
  private scale = 1;
  private x = 0;
  private y = 0;
  private stage!: HTMLElement;
  private inner!: HTMLElement;
  private zoomLabel!: HTMLElement;
  private leaving = false;
  private picked: SVGGElement | null = null;
  private askBtn: HTMLElement | null = null;
  private notesBtn: HTMLElement | null = null;

  constructor(app: App, private content: HTMLElement, private natural: { w: number; h: number }, private title: string,
    private opts: ViewerOptions = {}) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-viewer');
    this.containerEl.addClass('sb-viewer-shell');
    this.contentEl.empty();
    this.stage = this.contentEl.createDiv({ cls: 'sb-viewer-stage' });
    this.inner = this.stage.createDiv({ cls: 'sb-viewer-inner' });
    this.inner.style.width = `${this.natural.w}px`;
    this.inner.style.height = `${this.natural.h}px`;
    this.inner.appendChild(this.content);
    this.drawNotes();

    // One floating bar, like the book's own: what this is, the zoom, fit, close.
    const bar = this.contentEl.createDiv({ cls: 'sb-viewer-bar' });
    bar.createDiv({ cls: 'sb-viewer-title', text: this.title });
    bar.createDiv({ cls: 'sb-viewer-sep' });
    const tool = (icon: string, label: string, fn: () => void) => {
      const b = bar.createEl('button', { cls: 'sb-viewer-btn', attr: { type: 'button', 'aria-label': label } });
      setIcon(b, icon);
      b.onclick = fn;
      return b;
    };
    tool('minus', 'Zoom out (−)', () => this.zoomBy(1 / 1.25));
    this.zoomLabel = bar.createEl('button', { cls: 'sb-viewer-zoom', attr: { type: 'button', 'aria-label': 'Actual size' } });
    this.zoomLabel.onclick = () => this.zoomTo(1);
    tool('plus', 'Zoom in (+)', () => this.zoomBy(1.25));
    bar.createDiv({ cls: 'sb-viewer-sep' });
    tool('scan', 'Fit (0)', () => this.fit(true));
    const plain = this.opts.plain;
    if (plain) {
      // The book's drawing, or the one Obsidian makes everywhere else.
      bar.createDiv({ cls: 'sb-viewer-sep' });
      const seg = bar.createDiv({ cls: 'sb-viewer-seg', attr: { role: 'group', 'aria-label': 'Look' } });
      const looks: Array<[string, HTMLElement]> = [['Book', this.content], ['Default', plain]];
      const buttons = looks.map(([label, el]) => {
        const b = seg.createEl('button', { cls: 'sb-viewer-segbtn', text: label, attr: { type: 'button' } });
        b.onclick = () => {
          if (this.inner.firstElementChild === el) return;
          buttons.forEach(x => x.toggleClass('is-on', x === b));
          this.inner.addClass('is-swapping');
          window.setTimeout(() => {
            this.inner.empty();
            this.inner.appendChild(el);
            this.inner.removeClass('is-swapping');
          }, 120);
        };
        return b;
      });
      buttons[0].addClass('is-on');
    }
    if (this.opts.notes?.length) {
      bar.createDiv({ cls: 'sb-viewer-sep' });
      const n = this.opts.notes.length;
      this.notesBtn = tool('sticky-note', `${n === 1 ? 'The note' : `The ${n} notes`} on this drawing`, () => this.showNotes(!this.contentEl.hasClass('has-notes')));
      this.notesBtn.addClass('is-on');
    }
    if (this.opts.onAsk) {
      bar.createDiv({ cls: 'sb-viewer-sep sb-viewer-asksep' });
      const ask = bar.createEl('button', { cls: 'sb-viewer-ask', attr: { type: 'button' } });
      sparkIcon(ask.createSpan({ cls: 'sb-viewer-ask-i' }));
      ask.createSpan({ cls: 'sb-viewer-ask-t', text: 'Ask about this' });
      ask.onclick = () => {
        const text = (this.picked?.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text) return;
        this.opts.onAsk?.(text);
        this.close();
      };
      this.askBtn = ask;
    }
    bar.createDiv({ cls: 'sb-viewer-sep' });
    tool('x', 'Close (Esc)', () => this.close());

    this.scope.register([], '=', () => { this.zoomBy(1.25); return false; });
    this.scope.register([], '+', () => { this.zoomBy(1.25); return false; });
    this.scope.register([], '-', () => { this.zoomBy(1 / 1.25); return false; });
    this.scope.register([], '0', () => { this.fit(); return false; });

    this.stage.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      else { this.x -= e.deltaX; this.y -= e.deltaY; this.apply(); }
    }, { passive: false });

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let moved = false;
    this.stage.addEventListener('pointerdown', e => {
      if ((e.target as HTMLElement).closest('[data-sb-go], a, button, .sb-viewer-bar')) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.stage.setPointerCapture(e.pointerId);
      moved = false;
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    this.stage.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 2) {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = d;
        return;
      }
      this.x += e.clientX - p.x;
      this.y += e.clientY - p.y;
      if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 2) moved = true;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.apply();
    });
    const up = (e: PointerEvent) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = 0; };
    this.stage.addEventListener('pointerup', up);
    this.stage.addEventListener('pointercancel', up);
    this.stage.addEventListener('dblclick', () => this.fit(true));
    // A click on a card that was really the end of a drag is not a click.
    this.stage.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
    this.stage.addEventListener('click', e => {
      if (moved) return;
      const t = e.target as HTMLElement;
      if (t.closest('.sb-viewer-bar')) return;
      // Outside the picture itself: that is a click away from it, and it goes.
      if (!this.inner.contains(t)) { this.close(); return; }
      this.pick(pickable(t));
    });

    // It grows out of the page: drawn first exactly over the picture on the page, then
    // eased to fit while the room darkens behind it.
    const from = this.opts.from;
    const motion = !stillness(this.containerEl);
    if (from && from.width > 0 && motion) {
      // The stage has no size until the modal has been laid out: measured any earlier,
      // the picture is placed against nothing and the first frame throws it across the
      // screen. So it is held invisible for one frame, placed over the page's own copy
      // once there is something to measure, and only then let go.
      this.containerEl.addClass('is-flying');
      this.inner.addClass('sb-clear');
      window.requestAnimationFrame(() => {
        this.placeOver(from);
        this.inner.removeClass('sb-clear');
        window.requestAnimationFrame(() => {
          this.containerEl.addClass('is-open');
          this.fit(true);
          window.setTimeout(() => this.containerEl.removeClass('is-flying'), FLY_MS + 40);
        });
      });
    } else {
      this.containerEl.addClass('is-open');
      window.requestAnimationFrame(() => this.fit());
    }
  }

  /** What is written about this drawing, beside it rather than under it: the drawing is
   *  open to be read closely, and that is exactly when the note about it is wanted. It is
   *  read here, not written: the card on the page is where it is edited. */
  private drawNotes() {
    const notes = this.opts.notes || [];
    if (!notes.length) return;
    const side = this.contentEl.createDiv({ cls: 'sb-viewer-notes' });
    const head = side.createDiv({ cls: 'sb-viewer-notes-head' });
    head.createSpan({ cls: 'sb-viewer-notes-t', text: notes.length === 1 ? 'Note' : `Notes · ${notes.length}` });
    for (const n of notes) {
      const card = side.createDiv({ cls: `sb-viewer-note sb-c-${n.color}` });
      if (n.text) card.createDiv({ cls: 'sb-viewer-note-text', text: n.text });
      const foot = card.createDiv({ cls: 'sb-viewer-note-foot' });
      foot.createSpan({ text: new Date(n.when).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) });
      if (n.voices) {
        const said = foot.createSpan({ cls: 'sb-viewer-note-said' });
        setIcon(said.createSpan({ cls: 'sb-viewer-note-said-i' }), 'mic');
        said.createSpan({ text: `${n.voices} recorded · on the page` });
      }
    }
    this.contentEl.addClass('has-notes');
  }

  /** The panel in or out. The picture is fitted again, because the room it has changed. */
  private showNotes(on: boolean) {
    this.contentEl.toggleClass('has-notes', on);
    this.notesBtn?.toggleClass('is-on', on);
    window.requestAnimationFrame(() => this.fit(true));
  }

  /** One box of the drawing, ringed, and the bar offering to ask about it. */
  private pick(g: SVGGElement | null) {
    if (this.picked === g) g = null;
    this.picked?.querySelector('.sb-pick-ring')?.remove();
    this.picked = null;
    if (g) {
      let box: DOMRect | null = null;
      try {
        box = (g).getBBox();
      } catch {
        box = null;
      }
      if (box && box.width > 1) {
        const ring = activeDocument.createElementNS(NS, 'rect');
        ring.setAttribute('class', 'sb-pick-ring');
        ring.setAttribute('x', String(box.x - 5));
        ring.setAttribute('y', String(box.y - 5));
        ring.setAttribute('width', String(box.width + 10));
        ring.setAttribute('height', String(box.height + 10));
        ring.setAttribute('rx', '9');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', 'currentColor');
        ring.setAttribute('stroke-width', '2.5');
        g.appendChild(ring);
        this.picked = g;
      }
    }
    const text = (this.picked?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    this.askBtn?.toggleClass('is-shown', !!this.picked);
    this.askBtn?.querySelector('.sb-viewer-ask-t')?.setText(text ? `Ask about “${text}”` : 'Ask about this');
    this.contentEl.toggleClass('has-pick', !!this.picked);
  }

  // It goes back into the drawing it came out of. The page is asked where that drawing is
  // now, not where it was: turned to another page, or cut so that only a piece of it is
  // up, there may be nothing to go back into, and then it simply fades.
  close() {
    if (this.leaving) return;
    if (!this.stage || stillness(this.containerEl)) {
      super.close();
      return;
    }
    this.leaving = true;
    const to = this.opts.back?.() || null;
    if (!to || to.width < 4) {
      this.containerEl.addClass('is-leaving');
      window.setTimeout(() => super.close(), OUT_MS);
      return;
    }
    this.containerEl.addClass('is-flying');
    this.containerEl.removeClass('is-open');
    this.placeOver(to, true);
    window.setTimeout(() => super.close(), FLY_MS);
  }

  onClose() {
    this.contentEl.empty();
  }

  /** Puts the picture exactly where it is on the page. */
  private placeOver(from: DOMRect, animate = false) {
    const r = this.stage.getBoundingClientRect();
    this.inner.toggleClass('is-easing', animate);
    this.scale = from.width / this.natural.w;
    this.x = from.left - r.left;
    this.y = from.top - r.top;
    this.apply();
  }

  private fit(animate = false) {
    const r = this.stage.getBoundingClientRect();
    this.inner.toggleClass('is-easing', animate);
    if (animate) window.setTimeout(() => this.inner.removeClass('is-easing'), FLY_MS + 20);
    const at = fitPicture(this.natural, { w: r.width, h: r.height }, this.opts.maxFit ?? 2);
    this.scale = at.scale;
    this.x = at.x;
    this.y = at.y;
    this.apply();
  }

  private zoomTo(scale: number) {
    this.zoomBy(scale / this.scale);
  }

  private zoomBy(f: number) {
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(f, r.left + r.width / 2, r.top + r.height / 2, true);
  }

  private zoomAt(f: number, cx: number, cy: number, ease = false) {
    this.inner.toggleClass('is-easing', ease);
    const r = this.stage.getBoundingClientRect();
    const next = Math.max(0.02, Math.min(6, this.scale * f));
    const k = next / this.scale;
    this.x = cx - r.left - (cx - r.left - this.x) * k;
    this.y = cy - r.top - (cy - r.top - this.y) * k;
    this.scale = next;
    this.apply();
  }

  private apply() {
    this.inner.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
    this.zoomLabel.setText(`${Math.round(this.scale * 100)}%`);
  }
}

// The natural size of a diagram Obsidian drew, from its viewBox or its own box.
export function svgSize(svg: SVGSVGElement): { w: number; h: number } {
  const vb = svg.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) return { w: vb.width, h: vb.height };
  const r = svg.getBoundingClientRect();
  return { w: r.width || 600, h: r.height || 400 };
}
