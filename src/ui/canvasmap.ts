// A chapter map: a canvas from the vault, drawn by StudyBook.
//
// On the page it is a picture sized to the text column: every card at its place, every
// connection, each note card tinted once its topics are done, so the map doubles as a
// picture of how far the chapter has been studied. A map taller than a page continues on
// the next one, sliced at page height. Opened full screen it is drawn again at full size,
// where note cards list their topics and text cards show their Markdown.

import { anchorPoint, bounds, canvasColor, cardTitle, edgePath, type Canvas } from '../core/maps.ts';

export interface NoteCard {
  num: string;
  title: string;
  done: number;
  total: number;
  topics?: Array<{ text: string; level: number; done: boolean }>;
}

export interface MapInfo {
  noteOf(path: string): NoteCard | null;
  /** Full-size text cards get their Markdown rendered by Obsidian. */
  renderMarkdown?(el: HTMLElement, markdown: string): void;
}

/** Draws the canvas into `host` at `scale`. `full` adds each card's contents. */
export function drawMap(host: HTMLElement, canvas: Canvas, scale: number, info: MapInfo, full: boolean): { w: number; h: number } {
  const b = bounds(canvas);
  const pad = 16 / scale;
  const W = (b.w + pad * 2) * scale, H = (b.h + pad * 2) * scale;
  const X = (x: number) => (x - b.x + pad) * scale;
  const Y = (y: number) => (y - b.y + pad) * scale;
  const map = host.createDiv({ cls: 'sb-map' + (full ? ' is-full' : ''), attr: { lang: 'en' } });
  map.style.width = `${W}px`;
  map.style.height = `${H}px`;

  // Groups sit underneath everything else, as on the canvas.
  for (const n of canvas.nodes.filter(n => n.type === 'group')) {
    const g = map.createDiv({ cls: 'sb-map-group' });
    place(g, X(n.x), Y(n.y), n.width * scale, n.height * scale);
    const c = canvasColor(n.color);
    if (c) g.style.setProperty('--card', c);
    if (n.label) g.createDiv({ cls: 'sb-map-group-label', text: n.label });
  }

  const byId = new Map(canvas.nodes.map(n => [n.id, n]));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sb-map-edges');
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const defs = document.createElementNS(svg.namespaceURI, 'defs');
  const marker = document.createElementNS(svg.namespaceURI, 'marker');
  for (const [k, v] of Object.entries({
    id: 'sb-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5',
    markerWidth: String(full ? 7 : 5), markerHeight: String(full ? 7 : 5), orient: 'auto-start-reverse',
  })) marker.setAttribute(k, v);
  const head = document.createElementNS(svg.namespaceURI, 'path');
  head.setAttribute('d', 'M0,0 L10,5 L0,10 z');
  head.setAttribute('fill', 'currentColor');
  marker.appendChild(head);
  defs.appendChild(marker);
  svg.appendChild(defs);
  for (const e of canvas.edges) {
    const from = byId.get(e.fromNode), to = byId.get(e.toNode);
    if (!from || !to) continue;
    const a = anchorPoint(from, e.fromSide, to), z = anchorPoint(to, e.toSide, from);
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', edgePath({ x: X(a.x), y: Y(a.y), side: a.side }, { x: X(z.x), y: Y(z.y), side: z.side }));
    path.setAttribute('fill', 'none');
    path.setAttribute('class', 'sb-map-edge');
    const c = canvasColor(e.color);
    if (c) path.setAttribute('style', `color:${c}`);
    if (e.toEnd !== 'none') path.setAttribute('marker-end', 'url(#sb-arrow)');
    if (e.fromEnd === 'arrow') path.setAttribute('marker-start', 'url(#sb-arrow)');
    svg.appendChild(path);
  }
  map.appendChild(svg);

  for (const n of canvas.nodes) {
    if (n.type === 'group') continue;
    const card = map.createDiv({ cls: `sb-map-card is-${n.type}` });
    place(card, X(n.x), Y(n.y), n.width * scale, n.height * scale);
    const c = canvasColor(n.color);
    if (c) card.style.setProperty('--card', c);
    if (n.width * scale < 90) card.addClass('is-tiny');

    if (n.type === 'file' && n.file) {
      const note = /\.md$/i.test(n.file) ? info.noteOf(n.file) : null;
      const name = n.file.split('/').pop()!.replace(/\.md$/i, '');
      if (note) {
        card.dataset.sbGo = n.file;
        if (note.total > 0 && note.done >= note.total) card.addClass('is-done');
        else if (note.done > 0) card.addClass('is-partial');
      }
      const head = card.createDiv({ cls: 'sb-map-card-head' });
      if (note?.num) head.createSpan({ cls: 'sb-map-card-num', text: note.num });
      head.createSpan({ cls: 'sb-map-card-state' });
      card.createDiv({ cls: 'sb-map-card-title', text: note?.title || name });
      if (full && note) {
        card.createDiv({ cls: 'sb-map-card-meta', text: `${note.done} of ${note.total} topics` });
        if (note.topics?.length) {
          const ul = card.createEl('ul', { cls: 'sb-map-topics' });
          const top = Math.min(...note.topics.map(t => t.level));
          for (const t of note.topics.slice(0, 14)) {
            const li = ul.createEl('li', { cls: t.done ? 'is-done' : '', text: t.text });
            li.style.paddingLeft = `${(t.level - top) * 10}px`;
          }
        }
      } else if (note && note.total > 0 && !card.hasClass('is-tiny')) {
        const bar = card.createDiv({ cls: 'sb-map-card-bar' });
        bar.createDiv().style.width = `${Math.round((note.done / note.total) * 100)}%`;
      }
    } else if (n.type === 'text') {
      if (full && info.renderMarkdown) {
        info.renderMarkdown(card.createDiv({ cls: 'sb-map-card-md markdown-rendered' }), n.text || '');
      } else {
        const t = cardTitle(n.text || '');
        card.createDiv({ cls: 'sb-map-card-title', text: t.title });
        if (t.sub) card.createDiv({ cls: 'sb-map-card-sub', text: t.sub });
      }
    } else if (n.type === 'link') {
      card.createDiv({ cls: 'sb-map-card-title', text: n.url || 'Link' });
    }
  }
  return { w: W, h: H };
}

function place(el: HTMLElement, x: number, y: number, w: number, h: number) {
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
}

export interface MapPage {
  eyebrow: string;
  title: string;
  meta: string;
  colW: number;
  colH: number;
}

// The map as a flow of pages: a heading, then the picture in page-high slices.
export function buildMapFlow(el: HTMLElement, canvas: Canvas, page: MapPage, info: MapInfo) {
  el.empty();
  const head = el.createDiv({ cls: 'sb-opener-head sb-map-head' });
  head.createDiv({ cls: 'sb-eyebrow', text: page.eyebrow });
  head.createDiv({ cls: 'sb-opener-title', text: page.title });
  head.createDiv({ cls: 'sb-opener-meta', text: page.meta });

  const b = bounds(canvas);
  // drawMap pads the picture by 16px a side, so the canvas itself gets the rest.
  const scale = Math.min(0.5, (page.colW - 34) / b.w);
  const sizer = el.createDiv();
  const { h } = drawMap(sizer, canvas, scale, info, false);
  sizer.remove();

  const used = head.getBoundingClientRect().height + 16;
  let first = page.colH - used;
  if (first < 160) first = 0;
  let offset = 0;
  let index = 0;
  while (offset < h) {
    const sliceH = Math.min(index === 0 && first ? first : page.colH, h - offset);
    const slice = el.createDiv({ cls: 'sb-map-slice' + (index === 0 && first ? '' : ' is-new-page') });
    slice.style.height = `${sliceH}px`;
    slice.dataset.sbMap = canvas.path;
    const inner = slice.createDiv({ cls: 'sb-map-window' });
    inner.style.top = `${-offset}px`;
    drawMap(inner, canvas, scale, info, false);
    offset += sliceH;
    index++;
  }
  el.createDiv({ cls: 'sb-end' });
}
