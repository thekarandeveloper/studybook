// A diagram, image or chapter map, full screen, to explore.
//
// Drag to move it, scroll or pinch to zoom around the pointer, double-click to fit. The
// page shows a picture that fits the page; this is where its small print gets read.

import { Modal, setIcon, type App } from 'obsidian';

export class Viewer extends Modal {
  private scale = 1;
  private x = 0;
  private y = 0;
  private stage!: HTMLElement;
  private inner!: HTMLElement;
  private zoomLabel!: HTMLElement;

  constructor(app: App, private content: HTMLElement, private natural: { w: number; h: number }, private title: string) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-viewer');
    this.contentEl.empty();
    this.stage = this.contentEl.createDiv({ cls: 'sb-viewer-stage' });
    this.inner = this.stage.createDiv({ cls: 'sb-viewer-inner' });
    this.inner.style.width = `${this.natural.w}px`;
    this.inner.style.height = `${this.natural.h}px`;
    this.inner.appendChild(this.content);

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
    tool('scan', 'Fit (0)', () => this.fit());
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
    this.stage.addEventListener('dblclick', () => this.fit());
    // A click on a card that was really the end of a drag is not a click.
    this.stage.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);

    window.requestAnimationFrame(() => this.fit());
  }

  onClose() {
    this.contentEl.empty();
  }

  private fit() {
    const r = this.stage.getBoundingClientRect();
    // Room is left at the bottom for the bar.
    const s = Math.min((r.width - 64) / this.natural.w, (r.height - 120) / this.natural.h, 2);
    this.scale = Math.max(0.02, s);
    // A very tall map fits its width and starts at the top, rather than becoming a sliver.
    if (this.natural.h * this.scale < r.height * 0.25 || this.natural.h / this.natural.w > 3) {
      this.scale = Math.min(2, (r.width - 64) / this.natural.w);
      this.x = (r.width - this.natural.w * this.scale) / 2;
      this.y = 24;
    } else {
      this.x = (r.width - this.natural.w * this.scale) / 2;
      this.y = Math.max(24, (r.height - 70 - this.natural.h * this.scale) / 2);
    }
    this.apply();
  }

  private zoomTo(scale: number) {
    this.zoomBy(scale / this.scale);
  }

  private zoomBy(f: number) {
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(f, r.left + r.width / 2, r.top + r.height / 2);
  }

  private zoomAt(f: number, cx: number, cy: number) {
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
