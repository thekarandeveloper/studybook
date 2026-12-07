// Drawing an animated diagram, and playing it.
//
// The scene comes from core/anim.ts; this builds it on the page and runs it. Three rules
// keep it from looking like a toy: nothing moves more than a few pixels, a thing that is
// not yet part of the explanation is faint rather than absent (so the drawing never jumps
// about), and the controls stay out of sight until the pointer is on it.
//
// It starts itself when the page it is on is turned to, and stops when that page goes
// away, so a book left open is not animating six diagrams nobody is looking at.

import { setIcon } from 'obsidian';
import { blurbs, parseScene, stateAt, type AnimNode, type Scene } from '../core/anim.ts';
import { stillness, winOf } from './win.ts';

const ROW = 74;      // the height of a row of boxes
const GAP_Y = 30;
const PAD = 10;      // room round the drawing for the arrowheads

/** Builds every animated diagram in a note. `live` is false while pages are being counted. */
export function mountScenes(body: HTMLElement, live: boolean): Player[] {
  const out: Player[] = [];
  for (const code of Array.from(body.querySelectorAll<HTMLElement>('code.language-sb-anim'))) {
    const pre = code.closest('pre');
    if (!pre) continue;
    const { scene, error } = parseScene(code.textContent || '');
    if (!scene) {
      pre.replaceWith(problem(error));
      continue;
    }
    const player = new Player(scene, live);
    pre.replaceWith(player.el);
    player.layout();
    out.push(player);
  }
  return out;
}

function problem(why: string): HTMLElement {
  const box = createDiv({ cls: 'sb-anim-bad' });
  setIcon(box.createSpan({ cls: 'sb-anim-bad-i' }), 'alert-triangle');
  box.createSpan({ text: `This animated diagram will not draw: ${why}` });
  return box;
}

export class Player {
  readonly el: HTMLElement;
  private stage!: HTMLElement;
  private wires!: SVGSVGElement;
  private sayEl!: HTMLElement;
  private dots: HTMLElement[] = [];
  private playBtn!: HTMLElement;
  private els = new Map<string, HTMLElement>();
  private paths = new Map<string, SVGPathElement>();
  private bases = new Map<string, SVGPathElement>();
  private headOn = '';
  private tip!: HTMLElement;
  private says = new Map<string, string>();
  private labels = new Map<string, HTMLElement>();
  private at = -1;
  private timer = 0;
  private playing = false;
  private seen = false;
  private watcher: IntersectionObserver | null = null;
  private sizer: ResizeObserver | null = null;
  private head = '';

  constructor(private scene: Scene, private live: boolean) {
    this.el = createDiv({ cls: 'sb-anim' });
    this.build();
    this.show(0, false);
    if (live) this.watch();
  }

  private build() {
    const s = this.scene;
    if (s.title) this.el.createDiv({ cls: 'sb-anim-title', text: s.title });
    this.stage = this.el.createDiv({ cls: 'sb-anim-stage' });
    this.stage.style.setProperty('--sb-anim-cols', String(s.cols));
    this.stage.style.minHeight = `${s.rows * ROW + (s.rows - 1) * GAP_Y + PAD * 2}px`;
    this.wires = this.stage.appendChild(createSvg('svg'));
    // An svg is not an HTMLElement, so Obsidian's helpers are not on it: plain DOM here.
    this.wires.setAttribute('class', 'sb-anim-wires');
    // One arrowhead, shared: a marker cannot be given by a stylesheet, so it is made here.
    const ns = 'http://www.w3.org/2000/svg';
    const defs = this.wires.appendChild(activeDocument.createElementNS(ns, 'defs'));
    const marker = defs.appendChild(activeDocument.createElementNS(ns, 'marker'));
    this.head = `sb-arrow-${Math.random().toString(36).slice(2, 8)}`;
    marker.setAttribute('id', this.head);
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '9');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('orient', 'auto-start-reverse');
    marker.setAttribute('markerUnits', 'userSpaceOnUse');
    const tip = marker.appendChild(activeDocument.createElementNS(ns, 'path'));
    tip.setAttribute('d', 'M 1 1 L 9 5 L 1 9 z');
    tip.setAttribute('class', 'sb-anim-head');
    const lit = marker.cloneNode(true) as SVGMarkerElement;
    this.headOn = `${this.head}-on`;
    lit.setAttribute('id', this.headOn);
    (lit.firstElementChild as SVGElement).setAttribute('class', 'sb-anim-head is-lit');
    defs.appendChild(lit);

    this.says = blurbs(s);
    for (const n of s.nodes) {
      const box = this.stage.createDiv({ cls: `sb-anim-node is-${n.kind}` });
      box.dataset.el = n.id;
      box.style.gridColumn = String(n.col);
      box.style.gridRow = String(n.row);
      box.createSpan({ text: n.text });
      // What this box is, in one line, when the pointer rests on it. No icon, no corner
      // mark: the box itself is the thing to point at.
      const says = this.says.get(n.id);
      if (says) {
        box.addEventListener('mouseenter', () => this.showTip(box, says));
        box.addEventListener('mouseleave', () => this.tip.removeClass('is-shown'));
      }
      this.els.set(n.id, box);
    }
    this.tip = this.stage.createDiv({ cls: 'sb-anim-tip' });
    for (const l of s.links) {
      // Two lines, one over the other: the grey one is always on the page, so nothing ever
      // disappears, and the coloured one draws along it when the step reaches it.
      const base = createSvg('path');
      base.setAttribute('class', 'sb-anim-wire');
      base.setAttribute('marker-end', `url(#${this.head})`);
      this.wires.appendChild(base);
      this.bases.set(l.id, base);
      const path = createSvg('path');
      path.setAttribute('class', 'sb-anim-wire is-lit');
      path.setAttribute('marker-end', `url(#${this.headOn})`);
      this.wires.appendChild(path);
      this.paths.set(l.id, path);
      if (l.label) {
        const lab = this.stage.createDiv({ cls: 'sb-anim-wirelabel', text: l.label });
        lab.dataset.el = l.id;
        this.labels.set(l.id, lab);
      }
    }

    // Words over a wire need room the columns do not otherwise need.
    this.stage.toggleClass('has-labels', s.links.some(l => l.label));

    const foot = this.el.createDiv({ cls: 'sb-anim-foot' });
    this.sayEl = foot.createDiv({ cls: 'sb-anim-say' });
    this.buildControls(foot);
  }

  private buildControls(foot: HTMLElement) {
    const bar = foot.createDiv({ cls: 'sb-anim-ctrl' });
    this.playBtn = bar.createEl('button', { cls: 'sb-anim-btn', attr: { type: 'button', 'aria-label': 'Play' } });
    setIcon(this.playBtn, 'play');
    this.playBtn.onclick = e => { e.stopPropagation(); this.playing ? this.pause() : this.play(); };
    const again = bar.createEl('button', { cls: 'sb-anim-btn', attr: { type: 'button', 'aria-label': 'From the start' } });
    setIcon(again, 'rotate-ccw');
    again.onclick = e => { e.stopPropagation(); this.restart(); };
    const rail = bar.createDiv({ cls: 'sb-anim-rail' });
    this.scene.steps.forEach((_, i) => {
      const dot = rail.createEl('button', { cls: 'sb-anim-dot', attr: { type: 'button', 'aria-label': `Step ${i + 1}` } });
      dot.onclick = e => { e.stopPropagation(); this.pause(); this.show(i, true); };
      this.dots.push(dot);
    });
  }

  private showTip(on: HTMLElement, text: string) {
    const stage = this.stage.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    this.tip.setText(text);
    this.tip.addClass('is-shown');
    const w = this.tip.offsetWidth;
    const x = Math.max(4, Math.min(stage.width - w - 4, r.left - stage.left + r.width / 2 - w / 2));
    const above = r.top - stage.top - this.tip.offsetHeight - 8;
    this.tip.style.left = `${Math.round(x)}px`;
    this.tip.style.top = `${Math.round(above > 2 ? above : r.bottom - stage.top + 8)}px`;
  }

  // ── where the wires go ──────────────────────────────────────────────────

  /** Measures the boxes and draws the wires between them. Called again on every resize. */
  layout() {
    const stage = this.stage.getBoundingClientRect();
    if (!stage.width) return;
    this.wires.setAttribute('viewBox', `0 0 ${Math.round(stage.width)} ${Math.round(stage.height)}`);
    this.wires.setAttribute('width', String(Math.round(stage.width)));
    this.wires.setAttribute('height', String(Math.round(stage.height)));
    for (const l of this.scene.links) {
      const a = this.els.get(l.from), b = this.els.get(l.to);
      const path = this.paths.get(l.id), base = this.bases.get(l.id);
      if (!a || !b || !path || !base) continue;
      const ra = box(a, stage), rb = box(b, stage);
      const d = wire(ra, rb);
      path.setAttribute('d', d.d);
      base.setAttribute('d', d.d);
      const len = Math.ceil(path.getTotalLength());
      path.style.setProperty('--sb-wire-len', String(len));
      path.style.strokeDasharray = String(len);
      const lab = this.labels.get(l.id);
      if (!lab) continue;
      // The words go in the space the wire crosses, never over a box: if that space is
      // too narrow for them they are left out, because the line under the drawing says
      // the same thing in full.
      const room = d.vertical ? Math.max(0, stage.width - d.mid.x - 12) : d.room;
      lab.toggleClass('is-beside', d.vertical);
      lab.style.maxWidth = `${Math.max(0, Math.round(room - 8))}px`;
      lab.toggleClass('is-cramped', room < 46);
      lab.style.left = `${d.mid.x}px`;
      lab.style.top = `${d.mid.y}px`;
    }
    // The dashes are set from the measurement, so the state is put on again after it.
    if (this.at >= 0) this.show(this.at, false);
  }

  // ── playing ─────────────────────────────────────────────────────────────

  private show(i: number, soft: boolean) {
    const s = this.scene;
    const n = Math.max(0, Math.min(s.steps.length - 1, i));
    const { on, fresh } = stateAt(s, n);
    this.at = n;
    // Nothing is ever hidden or faded out. A box is one of three things: still to come
    // (plain paper), part of the explanation (the book's colour), or the one the step is
    // about (the colour, and a ring round it).
    for (const [id, el] of this.els) {
      const lit = on.has(id);
      el.toggleClass('is-on', lit);
      el.toggleClass('is-now', lit && fresh.has(id));
      el.toggleClass('is-fresh', soft && fresh.has(id));
    }
    for (const [id, path] of this.paths) {
      const lit = on.has(id);
      path.classList.toggle('is-on', lit);
      path.style.strokeDashoffset = lit ? '0' : path.style.getPropertyValue('--sb-wire-len') || '400';
    }
    for (const [id, lab] of this.labels) lab.toggleClass('is-on', on.has(id));
    const say = s.steps[n]?.say || '';
    if (this.sayEl.textContent !== say) {
      this.sayEl.removeClass('is-in');
      this.sayEl.setText(say);
      void this.sayEl.offsetWidth;
      this.sayEl.addClass('is-in');
    }
    this.dots.forEach((d, k) => {
      d.toggleClass('is-now', k === n);
      d.toggleClass('is-past', k < n);
    });
  }

  play() {
    if (this.playing || !this.live) return;
    this.playing = true;
    setIcon(this.playBtn, 'pause');
    this.playBtn.setAttr('aria-label', 'Pause');
    this.el.addClass('is-playing');
    this.tick();
  }

  pause() {
    this.playing = false;
    window.clearTimeout(this.timer);
    setIcon(this.playBtn, 'play');
    this.playBtn.setAttr('aria-label', 'Play');
    this.el.removeClass('is-playing');
  }

  restart() {
    this.pause();
    this.show(0, true);
    this.play();
  }

  private tick() {
    window.clearTimeout(this.timer);
    const hold = this.scene.steps[this.at]?.hold || 2600;
    this.timer = window.setTimeout(() => {
      if (!this.el.isConnected) { this.stop(); return; }
      if (!this.playing) return;
      const last = this.at >= this.scene.steps.length - 1;
      if (last && !this.scene.loop) { this.pause(); return; }
      this.show(last ? 0 : this.at + 1, true);
      this.tick();
    }, hold);
  }

  /** The page this is on has been turned to, or away from. */
  private watch() {
    const quiet = stillness(this.el);
    if (quiet) { this.show(this.scene.steps.length - 1, false); return; }
    const own = winOf(this.el) as Window & typeof globalThis;
    this.watcher = new (own.IntersectionObserver ?? IntersectionObserver)(entries => {
      for (const e of entries) {
        if (e.isIntersecting && e.intersectionRatio > 0.45) {
          if (!this.seen) { this.seen = true; this.show(0, false); }
          this.play();
        } else {
          this.pause();
        }
      }
    }, { threshold: [0, 0.45, 1] });
    this.watcher.observe(this.el);
    this.sizer = new (own.ResizeObserver ?? ResizeObserver)(() => this.layout());
    this.sizer.observe(this.stage);
  }

  stop() {
    this.pause();
    this.watcher?.disconnect();
    this.sizer?.disconnect();
    this.watcher = null;
    this.sizer = null;
  }
}

type Box = { x: number; y: number; w: number; h: number };

function box(el: HTMLElement, stage: DOMRect): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left - stage.left, y: r.top - stage.top, w: r.width, h: r.height };
}

// Straight, or one right angle, and never across a box. Four shapes cover everything a
// grid of boxes can ask for: along a row, down a column, one corner, and the wrap that
// carries on at the start of the next row, which is drawn in the space between the rows
// the way a line of text carries on underneath.
function wire(a: Box, b: Box): { d: string; mid: { x: number; y: number }; vertical: boolean; room: number } {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const gap = 8;
  const sameRow = Math.abs(ac.y - bc.y) < 6;
  const sameCol = Math.abs(ac.x - bc.x) < 6;

  if (sameRow && !sameCol) {
    const right = ac.x < bc.x;
    const [x1, x2] = right ? [a.x + a.w + gap, b.x - gap] : [a.x - gap, b.x + b.w + gap];
    return { d: `M ${x1} ${ac.y} H ${x2}`, mid: { x: (x1 + x2) / 2, y: ac.y }, vertical: false, room: Math.abs(x2 - x1) };
  }
  if (sameCol) {
    const down = ac.y < bc.y;
    const [y1, y2] = down ? [a.y + a.h + gap, b.y - gap] : [a.y - gap, b.y + b.h + gap];
    return { d: `M ${ac.x} ${y1} V ${y2}`, mid: { x: ac.x, y: (y1 + y2) / 2 }, vertical: true, room: Math.abs(y2 - y1) };
  }
  if (bc.x < ac.x && sameRow) {
    // Back along the same row: under both boxes, out of everyone's way.
    const lane = Math.max(a.y + a.h, b.y + b.h) + 18;
    const d = `M ${ac.x} ${a.y + a.h + gap} V ${lane} H ${bc.x} V ${b.y + b.h + gap}`;
    return { d, mid: { x: (ac.x + bc.x) / 2, y: lane }, vertical: false, room: Math.abs(ac.x - bc.x) };
  }
  // Any other pair is on two different rows: out of the box, along the lane between the
  // rows, and in at the top (or the bottom, going back up). A wire drawn this way never
  // crosses a box, whichever way the drawing runs — which is why there is no other shape.
  const down = bc.y > ac.y;
  const from = down ? a.y + a.h + gap : a.y - gap;
  const into = down ? b.y - gap : b.y + b.h + gap;
  // The lane sits between the two rows, and never so close to the box it is going into
  // that the last turn doubles back on itself: that is what put an arrowhead in mid-air.
  const lane = down
    ? Math.min(Math.max((a.y + a.h + b.y) / 2, from + 6), into - 10)
    : Math.max(Math.min((b.y + b.h + a.y) / 2, from - 6), into + 10);
  return {
    d: `M ${ac.x} ${from} V ${lane} H ${bc.x} V ${into}`,
    mid: { x: (ac.x + bc.x) / 2, y: lane },
    vertical: false,
    room: Math.abs(ac.x - bc.x),
  };
}

export type { AnimNode };
