// The pages StudyBook draws itself: the cover with the book's contents, and the page that
// opens every chapter and section. Both are flows like a note, so a long contents list
// simply runs onto a second page.

export interface Row {
  num: string;
  title: string;
  done: number;
  total: number;
  /** Entry to go to when the row is chosen. */
  go: string;
  folder: boolean;
}

export interface OpenerModel {
  eyebrow: string;
  num: string;
  title: string;
  meta: string;
  done: number;
  total: number;
  rows: Row[];
}

export interface CoverModel {
  kicker: string;
  num: string;
  title: string;
  meta: string;
  done: number;
  total: number;
}

export interface ContentsRow {
  num: string;
  title: string;
  go: string;
  level: number;
  folder: boolean;
  done: boolean;
  page?: number | null;
  /** The colour itself, since a plugin cannot add a stylesheet to carry it. */
  tint?: Record<string, string> | null;
  /** The colour class of the chapter it belongs to. */
  accent?: string;
}

const pct = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);

function progress(el: HTMLElement, done: number, total: number, words: string) {
  const wrap = el.createDiv({ cls: 'sb-progress' });
  const bar = wrap.createDiv({ cls: 'sb-progress-bar' });
  bar.createDiv({ cls: 'sb-progress-fill' }).style.width = `${pct(done, total)}%`;
  wrap.createDiv({ cls: 'sb-progress-text', text: `${pct(done, total)}% ${words} · ${done} of ${total} topics` });
}

function rows(el: HTMLElement, list: Row[]) {
  const ol = el.createEl('ol', { cls: 'sb-rows' });
  for (const r of list) {
    const li = ol.createEl('li', { cls: 'sb-row' + (r.folder ? ' is-folder' : '') });
    li.dataset.sbGo = r.go;
    li.createSpan({ cls: 'sb-row-num', text: r.num });
    li.createSpan({ cls: 'sb-row-title', text: r.title });
    li.createSpan({ cls: 'sb-row-leader' });
    const state = li.createSpan({ cls: 'sb-row-state' });
    if (r.total > 0 && r.done === r.total) state.addClass('is-done');
    else if (r.done > 0) state.setText(`${pct(r.done, r.total)}%`);
  }
}

export function buildOpener(el: HTMLElement, m: OpenerModel) {
  el.empty();
  const head = el.createDiv({ cls: 'sb-opener-head' });
  head.createDiv({ cls: 'sb-eyebrow', text: m.eyebrow });
  if (m.num) head.createDiv({ cls: 'sb-opener-num', text: m.num });
  head.createDiv({ cls: 'sb-opener-title', text: m.title });
  head.createDiv({ cls: 'sb-opener-meta', text: m.meta });
  progress(el, m.done, m.total, 'studied');
  el.createDiv({ cls: 'sb-rows-label', text: 'In this ' + (m.eyebrow.toLowerCase().startsWith('chapter') ? 'chapter' : 'section') });
  rows(el, m.rows);
  el.createDiv({ cls: 'sb-end' });
}

// The cover, set like Apple's own books: the page a gradient of the book's colour, the
// series in large white type, the book's name under it in the deep end of that same colour,
// its number in the corner, and a few pale shapes settled at the foot of the page.
export function buildCover(el: HTMLElement, m: CoverModel) {
  el.empty();
  const page = el.createDiv({ cls: 'sb-cover-page' });
  if (m.num) page.createDiv({ cls: 'sb-cover-num', text: m.num });
  const head = page.createDiv({ cls: 'sb-cover-head' });
  head.createDiv({ cls: 'sb-cover-series', text: m.kicker });
  head.createDiv({ cls: 'sb-cover-title', text: m.title });
  head.createDiv({ cls: 'sb-cover-meta', text: `${m.meta} · ${pct(m.done, m.total)}% studied` });
  el.createDiv({ cls: 'sb-end' });
}

// The back cover: plain, the book's colour and nothing else but, small at its foot, the
// book's name and how much of it has been studied.
export function buildBackCover(el: HTMLElement, m: CoverModel) {
  el.empty();
  const page = el.createDiv({ cls: 'sb-cover-page sb-back-page' });
  const foot = page.createDiv({ cls: 'sb-back-foot' });
  foot.createDiv({ cls: 'sb-back-title', text: m.title });
  foot.createDiv({ cls: 'sb-back-rule' });
  foot.createDiv({ cls: 'sb-back-meta', text: `${m.kicker} · ${pct(m.done, m.total)}% studied` });
  el.createDiv({ cls: 'sb-end' });
}

const NS = 'http://www.w3.org/2000/svg';
// The shapes at the foot of the cover: a switch, a few cards and bars, a burst of strokes.
// All white, all faint, so they sit in the colour rather than on it.
export function coverArt(): SVGSVGElement {
  const svg = activeDocument.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'sb-cover-art');
  svg.setAttribute('viewBox', '0 0 640 420');
  svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag: string, attrs: Record<string, string | number>) => {
    const n = activeDocument.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    svg.appendChild(n);
    return n;
  };
  const tilt = 'rotate(-20 320 300)';
  // a switch, on the right
  add('rect', { x: 470, y: 40, width: 220, height: 104, rx: 52, fill: '#fff', 'fill-opacity': 0.14, transform: 'rotate(-20 580 92)' });
  add('ellipse', { cx: 542, cy: 104, rx: 44, ry: 40, fill: '#fff', 'fill-opacity': 0.28 });
  // three bars, lower left
  for (let i = 0; i < 3; i++) {
    add('rect', { x: -40 + i * 26, y: 250 + i * 54, width: 250, height: 44, rx: 4, fill: '#fff', 'fill-opacity': [0.2, 0.28, 0.16][i], transform: tilt });
  }
  // outlined cards, lower middle and right
  add('rect', { x: 300, y: 330, width: 230, height: 120, rx: 8, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.4, 'stroke-width': 2.5, transform: tilt });
  add('rect', { x: 316, y: 366, width: 196, height: 30, rx: 3, fill: '#fff', 'fill-opacity': 0.22, transform: tilt });
  add('rect', { x: 560, y: 180, width: 150, height: 210, rx: 10, fill: 'none', stroke: '#fff', 'stroke-opacity': 0.32, 'stroke-width': 2.5, transform: 'rotate(-20 635 285)' });
  add('rect', { x: 520, y: 330, width: 150, height: 120, rx: 12, fill: '#fff', 'fill-opacity': 0.24, transform: 'rotate(-20 595 390)' });
  // a burst of short strokes, left
  const cx = 70, cy = 150;
  [[-70, 0], [-35, 1], [0, 0], [30, 1], [60, 0], [95, 1]].forEach(([deg, long], i) => {
    const a = (deg * Math.PI) / 180, r0 = 34, r1 = long ? 64 : 54;
    add('line', {
      x1: cx + Math.cos(a) * r0, y1: cy + Math.sin(a) * r0, x2: cx + Math.cos(a) * r1, y2: cy + Math.sin(a) * r1,
      stroke: '#fff', 'stroke-opacity': 0.3 + (i % 2) * 0.08, 'stroke-width': 6, 'stroke-linecap': 'round', fill: 'none',
    });
  });
  return svg;
}

// The contents, set like a printed book's: number, title, a dotted leader, the page.
export function buildContents(el: HTMLElement, m: { title: string; rows: ContentsRow[] }) {
  el.empty();
  el.createDiv({ cls: 'sb-cont-head', text: m.title });
  const list = el.createDiv({ cls: 'sb-cont' });
  for (const r of m.rows) {
    const row = list.createDiv({ cls: `sb-cont-line level-${Math.min(r.level, 2)}` + (r.folder ? ' is-part' : '') + (r.done ? ' is-done' : '') });
    row.dataset.sbGo = r.go;
    if (r.accent) row.addClass(r.accent);
    if (r.tint) row.setCssProps(r.tint);
    row.createSpan({ cls: 'sb-cont-n', text: r.num });
    row.createSpan({ cls: 'sb-cont-t', text: r.title });
    row.createSpan({ cls: 'sb-cont-dots' });
    if (r.done) row.createSpan({ cls: 'sb-cont-tick' });
    row.createSpan({ cls: 'sb-cont-p', text: r.page ? String(r.page) : '' });
  }
  el.createDiv({ cls: 'sb-end' });
}
