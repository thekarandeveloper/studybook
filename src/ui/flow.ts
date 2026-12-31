// A flow: one entry of the book (a note, a chapter opener, the cover) laid out as a row of
// pages.
//
// The pages are CSS columns. A flow is exactly one text column wide and one page tall,
// and the browser pours whatever does not fit into further columns to its right, one
// page's stride apart. Showing page N is a translate, measuring is reading where the last
// element landed. This is how ebook readers paginate: the browser's own layout, nothing
// estimated, and it follows the theme, the font and every plugin that draws into a note.

import { Component, MarkdownRenderer, type App, type TFile } from 'obsidian';
import { mountScenes } from './anim.ts';
import { fitTrees, mountSnippets, type SnippetHost } from './snippets.ts';
import { spaceTables } from '../core/snippets.ts';
import { baseKey, keyOf, type KeyedHeading } from '../core/headings.ts';
import { parseName } from '../core/names.ts';
import { MERMAID } from '../core/diagrams.ts';
import type { Reach } from '../core/folds.ts';
import { partSource, type NotePart } from '../core/parts.ts';

export interface Flow {
  id: string;
  el: HTMLElement;
  component: Component;
  /** What the flow was made from: a note's mtime, an opener's contents. Stale when it differs. */
  version: string;
  path?: string;
  /** Which part of a long note this flow is, when it is one (see core/parts.ts). */
  part?: NotePart;
  /** All of the note's headings, a part's flow included: indices are the note's own. */
  headings: KeyedHeading[];
  /** The element drawn for each heading, by heading index; null where it is not in this
   *  flow (another part of the note, or not drawn). */
  headingEls: Array<HTMLElement | null>;
  ready: Promise<void>;
  /** Done when its diagrams have taken their room: until then what is under them moves. */
  fitted: Promise<void>;
  rendered: boolean;
  /** The animated diagrams on this page, so they can be stopped when it is thrown away. */
  players?: { stop(): void }[];
}

export function newFlow(host: HTMLElement, id: string, version: string, cls: string): Flow {
  const el = host.createDiv({ cls: `sb-flow ${cls}` });
  el.dataset.id = id;
  const component = new Component();
  component.load();
  return { id, el, component, version, headings: [], headingEls: [], ready: Promise.resolve(), fitted: Promise.resolve(), rendered: false };
}

export function destroyFlow(flow: Flow) {
  flow.component.unload();
  flow.el.remove();
}


// Lay a note out. `measuring` is the quick pass that counts pages for notes nobody is
// looking at: diagrams are stood in for by a block of about their size, because drawing
// hundreds of Mermaid diagrams to count pages would be the whole book rendered at once.
export async function renderNote(
  app: App,
  flow: Flow,
  file: TFile,
  text: string,
  headings: KeyedHeading[],
  measuring: boolean,
  part?: NotePart,
  snips?: SnippetHost
): Promise<void> {
  const el = flow.el;
  el.empty();
  flow.path = file.path;
  flow.part = part;
  el.dataset.path = file.path;
  if (part) el.dataset.part = String(part.index); else delete el.dataset.part;
  flow.headings = headings;

  const { num, title } = parseName(file.name);
  // Only the first part opens with the note's title; the others carry on from the last.
  const first = !part || part.index === 0;
  const lead = first ? leadHeading(text, headings, title) : -1;

  let source = spaceTables(part ? partSource(text, part) : text);
  if (measuring) {
    source = source.replace(MERMAID, (_m, _i, _f, body: string) =>
      `\n<div class="sb-ph" data-lines="${body.split('\n').length}"></div>\n`);
  }

  if (lead === -1) {
    // A later part of the note: no title, the text simply goes on.
  } else if (lead === null) {
    const head = el.createDiv({ cls: 'sb-title' });
    if (num) head.createDiv({ cls: 'sb-title-num', text: num });
    head.createDiv({ cls: 'sb-title-text', text: title });
  } else if (num) {
    el.createDiv({ cls: 'sb-title-num sb-title-num-alone', text: num });
  }

  const body = el.createDiv({ cls: 'sb-body' });
  await MarkdownRenderer.render(app, source, body, file.path, flow.component);

  for (const ph of Array.from(body.querySelectorAll<HTMLElement>('.sb-ph'))) {
    const lines = Number(ph.dataset.lines) || 8;
    ph.style.height = `min(calc(var(--sb-col-h) * 0.8), ${120 + lines * 18}px)`;
  }

  // Snippets first, before anything is measured or matched: a steps callout and the fence
  // under it become one block, with the code closed, which is the height the rest of the
  // page is laid out around.
  mountSnippets(body, !measuring, snips);
  fitTrees(body);

  // A table that would be cut by the end of a page is cut here instead, on a row, and
  // every piece carries the heading row again.
  splitTables(body, el);

  // A part matches only its own headings, and keeps them at the note's own indices.
  const from = part?.headFrom ?? 0, to = part?.headTo ?? headings.length;
  const mine = matchHeadings(body, headings.slice(from, to));
  flow.headingEls = headings.map((_, i) => (i >= from && i < to ? mine[i - from] : null));
  if (lead !== null && lead >= 0) flow.headingEls[lead]?.addClass('sb-lead');
  dropRulesUnderHeadings(body);
  flow.headingEls.forEach((h, i) => {
    if (!h) return;
    h.addClass('sb-heading');
    h.dataset.sbIndex = String(i);
    const btn = createEl('button', { cls: 'sb-check', attr: { type: 'button', 'aria-label': 'Done', 'data-sb-check': String(i) } });
    btn.appendChild(handTick());
    // No two ticks in a book lean quite the same way, as with a real pen.
    btn.style.setProperty('--sb-tilt', `${tilt(headings[i]?.key || String(i))}deg`);
    btn.style.setProperty('--sb-tick-scale', String(0.94 + (hash(headings[i]?.key || '') % 13) / 100));
    h.prepend(btn);
    // The chevron that folds what is under the heading away. It keeps out of the way until
    // the heading is under the pointer, and stays on once something is folded.
    const fold = createEl('button', {
      cls: 'sb-fold',
      attr: { type: 'button', 'aria-label': 'Fold this heading', 'aria-expanded': 'true', 'data-sb-fold': String(i) },
    });
    fold.appendChild(chevron());
    h.appendChild(fold);
  });
  ticksForTasks(body);
  ticksForBlocks(body);
  marksFor(body, headings.map(h => h.key));
  // Animated diagrams are built on both passes, so the page is counted at the height the
  // drawing really takes; only the real pass is allowed to play them.
  flow.players?.forEach(p => p.stop());
  flow.players = mountScenes(body, !measuring);
  el.createDiv({ cls: 'sb-end' });
  flow.rendered = true;
}

// Tables across a page break.
//
// The browser will happily put a table's heading row at the foot of one page and its
// contents on the next, and the reader is then looking at columns with no names. The page
// is a known height, so the table is cut here instead: whole rows, as many as fit, and
// every piece after the first gets the heading row again. A table that fits is told not to
// break at all, which is what stops the lone heading in the first place.
export function splitTables(body: HTMLElement, host: HTMLElement) {
  const colH = parseFloat(getComputedStyle(host).getPropertyValue('--sb-col-h'));
  // Two passes: every table is measured first and only then cut. Cutting one between two
  // measurements made the browser lay the whole note out again for each table after it,
  // which in a long note full of tables was most of the cost of opening it. A table's rows
  // are as tall wherever it lands, so the measurements still hold after the cuts.
  const plans: Array<{ table: HTMLTableElement; head: HTMLElement; pieces: HTMLElement[][] } | { table: HTMLTableElement; whole: true }> = [];
  for (const table of Array.from(body.querySelectorAll<HTMLTableElement>('table'))) {
    const head = table.querySelector('thead');
    const rows = Array.from(table.querySelectorAll<HTMLElement>('tbody > tr'));
    if (!head || rows.length < 4 || !colH || colH < 80) { plans.push({ table, whole: true }); continue; }
    const total = table.getBoundingClientRect().height;
    const room = colH - 28;
    if (!total || total <= room) { plans.push({ table, whole: true }); continue; }
    const headH = head.getBoundingClientRect().height;
    const budget = Math.max(60, room - headH);
    const heights = rows.map(r => r.getBoundingClientRect().height || 24);
    const pieces: HTMLElement[][] = [];
    let cur: HTMLElement[] = [], used = 0;
    rows.forEach((r, i) => {
      if (cur.length && used + heights[i] > budget) { pieces.push(cur); cur = []; used = 0; }
      cur.push(r);
      used += heights[i];
    });
    if (cur.length) pieces.push(cur);
    // A piece of one row on its own is worse than a slightly fuller page before it.
    if (pieces.length > 1 && pieces[pieces.length - 1].length === 1) {
      const last = pieces.pop()!;
      pieces[pieces.length - 1].push(...last);
    }
    plans.push(pieces.length < 2 ? { table, whole: true } : { table, head, pieces });
  }
  for (const plan of plans) {
    // A table that fits is not held together any more: held, it jumped whole to the next
    // page and left a hole behind it. It runs on over the break by whole rows instead, and
    // the stylesheet keeps its heading row with the first rows and never strands the last.
    if ('whole' in plan) continue;
    const { table, head, pieces } = plan;
    const out = createFragment();
    for (const [i, rs] of pieces.entries()) {
      const part = table.cloneNode(false) as HTMLTableElement;
      part.appendChild(head.cloneNode(true));
      const tbody = createEl('tbody');
      for (const r of rs) tbody.appendChild(r);
      part.appendChild(tbody);
      if (i) part.addClass('sb-table-on');
      out.appendChild(part);
    }
    table.replaceWith(out);
  }
}

// A checklist item gets the same red pen tick as a heading, a size smaller, in place of
// Obsidian's checkbox. The note's own [x] is where it starts; a tick made in the book is
// kept in the plugin's data (taskState), never written into the note.
export function taskKey(li: HTMLElement): string {
  const c = li.cloneNode(true) as HTMLElement;
  c.querySelectorAll('ul, ol').forEach(n => n.remove());
  return (c.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function ticksForTasks(body: HTMLElement) {
  const seen = new Map<string, number>();
  for (const li of Array.from(body.querySelectorAll<HTMLElement>('li.task-list-item'))) {
    const input = Array.from(li.querySelectorAll<HTMLInputElement>('input.task-list-item-checkbox')).find(i => i.closest('li') === li);
    if (!input) continue;
    const base = taskKey(li);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    const key = n ? `${base}~${n + 1}` : base;
    const orig = input.checked || li.hasClass('is-checked');
    const btn = createEl('button', { cls: 'sb-check sb-task-check', attr: { type: 'button', 'aria-label': 'Done', 'data-sb-task': key, 'data-sb-orig': orig ? '1' : '0' } });
    btn.appendChild(handTick());
    btn.style.setProperty('--sb-tilt', `${tilt(key)}deg`);
    btn.style.setProperty('--sb-tick-scale', String(0.94 + (hash(key) % 13) / 100));
    input.replaceWith(btn);
    li.addClass('sb-task');
    li.toggleClass('is-done', orig);
  }
  // Every other line of a list, numbered or not, can be ticked too: its ring shows when the
  // pointer is on the line, to the left of its bullet or number, and the tick stays.
  const lines = new Map<string, number>();
  for (const li of Array.from(body.querySelectorAll<HTMLElement>('ul > li, ol > li'))) {
    if (li.hasClass('sb-task')) continue;
    const base = 'li:' + taskKey(li);
    if (base === 'li:') continue;
    const n = lines.get(base) || 0;
    lines.set(base, n + 1);
    const key = n ? `${base}~${n + 1}` : base;
    const btn = createEl('button', { cls: 'sb-check sb-item-check', attr: { type: 'button', 'aria-label': 'Done', 'data-sb-task': key, 'data-sb-orig': '0' } });
    btn.appendChild(handTick());
    btn.style.setProperty('--sb-tilt', `${tilt(key)}deg`);
    btn.style.setProperty('--sb-tick-scale', String(0.94 + (hash(key) % 13) / 100));
    li.prepend(btn);
    li.addClass('sb-item');
  }
}

// Everything else on the page can be ticked too: a callout, a table, a paragraph, a
// listing, a diagram. The ring is the heading's ring a size smaller, out in the margin,
// shown only while the pointer is on that block, and the tick stays once it is made.
// The key is the block's own first words, so re-ordering a note keeps every tick where it
// belongs, the way a list line does.
// A diagram is left out on purpose: its words are the mermaid source before it draws and
// the drawn labels afterwards, so a key taken from them would not be the same key twice.
const TICKABLE = 'p, blockquote, .callout, .sb-snip, table, pre, .math-block, .internal-embed, figure';
const NOT_TICKABLE = 'h1, h2, h3, h4, h5, h6, ul, ol, hr, .sb-end, .sb-title';

export function blockKey(el: HTMLElement): string {
  const words = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);
  if (words) return 'blk:' + words;
  const src = el.querySelector('img')?.getAttribute('src') || el.getAttribute('src') || '';
  return src ? 'blk:img:' + src.split('/').pop() : '';
}

export function ticksForBlocks(body: HTMLElement) {
  const seen = new Map<string, number>();
  for (const el of Array.from(body.children) as HTMLElement[]) {
    if (el.matches(NOT_TICKABLE) || !el.matches(TICKABLE)) continue;
    if (el.querySelector(':scope > code.language-mermaid')) continue;
    const base = blockKey(el);
    if (!base) continue;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    const key = n ? `${base}~${n + 1}` : base;
    const btn = createEl('button', { cls: 'sb-check sb-blk-check', attr: { type: 'button', 'aria-label': 'Done', 'data-sb-task': key, 'data-sb-orig': '0' } });
    btn.appendChild(handTick());
    btn.style.setProperty('--sb-tilt', `${tilt(key)}deg`);
    btn.style.setProperty('--sb-tick-scale', String(0.94 + (hash(key) % 13) / 100));
    el.addClass('sb-blk');
    el.dataset.sbBlk = key;
    // A table takes no button as a child; its caption does, and a caption is allowed to
    // stand first inside a table.
    if (el.tagName === 'TABLE') {
      const cap = createEl('caption', { cls: 'sb-blk-cap' });
      cap.appendChild(btn);
      el.prepend(cap);
    } else {
      el.prepend(btn);
    }
  }
}

// The bookmark: the mirror of the tick. On the right, hidden until the pointer is on the
// line, the picture or the heading, and kept showing once it is made. Each one is keyed
// the way the tick beside it is, so the two always agree about which thing they are on.
function markIcon(): SVGSVGElement {
  // Plain DOM: Obsidian's element helpers are not on SVG elements.
  const ns = 'http://www.w3.org/2000/svg';
  const svg = activeDocument.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sb-mark-i');
  const path = activeDocument.createElementNS(ns, 'path');
  path.setAttribute('d', 'M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1Z');
  svg.appendChild(path);
  return svg;
}

const DRAWING = '.mermaid, .sb-anim, .sb-diagram, .sb-ph, .sb-anim-bad';

/** A diagram, drawn or about to be: its box belongs to whoever draws it. */
export function isDrawing(el: Element): boolean {
  return el.matches(DRAWING) || !!el.querySelector(':scope > code.language-mermaid, :scope > .mermaid, :scope > .sb-diagram');
}

/** The diagrams of a note, in order: how a bookmark on one finds it again. */
export function drawingsOf(body: Element): HTMLElement[] {
  return (Array.from(body.children) as HTMLElement[]).filter(isDrawing);
}

/** What a drawing is called in a list: its first boxes, named one by one. The whole of a
 * diagram's text run together reads as one long word ("ViewView modelUse case"). */
export function labelOfDrawing(el: Element): string {
  const said: string[] = [];
  for (const t of Array.from(el.querySelectorAll('.nodeLabel, .label, text, title'))) {
    const one = (t.textContent || '').replace(/\s+/g, ' ').trim();
    if (one && one.length < 40 && !said.includes(one)) said.push(one);
  }
  if (!said.length) return (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return said.slice(0, 3).join(' · ') + (said.length > 3 ? ' …' : '');
}

export function marksFor(body: HTMLElement, headingKeys: string[]) {
  const put = (host: HTMLElement, key: string, kind: 'line' | 'image', label: string) => {
    if (!key || host.querySelector(':scope > .sb-mark, :scope > caption > .sb-mark')) return;
    host.dataset.sbMark = key;
    host.dataset.sbMarkKind = kind;
    host.dataset.sbMarkLabel = label.replace(/\s+/g, ' ').trim().slice(0, 120);
    host.addClass('sb-markable');
    const btn = createEl('button', { cls: 'sb-mark', attr: { type: 'button', 'aria-label': 'Bookmark' } });
    btn.appendChild(markIcon());
    if (host.tagName === 'TABLE') {
      const cap = host.querySelector<HTMLElement>(':scope > caption.sb-blk-cap') || createEl('caption', { cls: 'sb-blk-cap' });
      if (!cap.parentElement) host.prepend(cap);
      cap.appendChild(btn);
    } else {
      host.prepend(btn);
    }
  };
  const words = (el: HTMLElement) => (el.textContent || '').replace(/\s+/g, ' ').trim();

  for (const el of Array.from(body.children) as HTMLElement[]) {
    // A drawing is never given a button. Obsidian draws a diagram into its box after this
    // runs, and the page then measures, scales and slices that box; a button put inside
    // it took the drawing's place and the diagram vanished from the page. A drawing is
    // bookmarked from the right-click menu instead, by its place in the note.
    if (isDrawing(el)) continue;
    if (el.matches('.sb-blk') && el.dataset.sbBlk) {
      const picture = el.matches('.internal-embed, figure') || !!el.querySelector(':scope > img');
      const label = isDrawing(el) ? labelOfDrawing(el)
        : picture ? (el.querySelector('img')?.getAttribute('alt') || 'Picture')
        : words(el);
      put(el, el.dataset.sbBlk, picture || isDrawing(el) ? 'image' : 'line', label);
    }
  }
  for (const li of Array.from(body.querySelectorAll<HTMLElement>('li.sb-item, li.sb-task'))) {
    const key = li.querySelector<HTMLElement>(':scope > button[data-sb-task], :scope > p > button[data-sb-task]')?.dataset.sbTask;
    if (key) put(li, `ln:${key}`, 'line', taskKey(li));
  }
  for (const h of Array.from(body.querySelectorAll<HTMLElement>('.sb-heading'))) {
    const key = headingKeys[Number(h.dataset.sbIndex)];
    if (key !== undefined) put(h, `h:${key}`, 'line', words(h));
  }
}

/** Which of a note's things are bookmarked, shown on the page. */
export function markState(el: HTMLElement, marked: Set<string>) {
  for (const host of Array.from(el.querySelectorAll<HTMLElement>('[data-sb-mark]'))) {
    host.toggleClass('is-marked', marked.has(host.dataset.sbMark!));
  }
}

/** Ticks made in the book over what the note says. */
export function taskState(el: HTMLElement, made: Record<string, boolean> | undefined) {
  for (const b of Array.from(el.querySelectorAll<HTMLElement>('[data-sb-task]'))) {
    const key = b.dataset.sbTask!;
    const done = made && key in made ? made[key] : b.dataset.sbOrig === '1';
    const owner = b.closest<HTMLElement>('li') || b.closest<HTMLElement>('[data-sb-blk]');
    owner?.toggleClass('is-done', done);
  }
}

// Fold the headings this book says to fold. Blocks are hidden rather than removed, so
// unfolding is instant and the browser recounts the pages itself: a hidden block takes no
// room in the column, so the note is shorter while it stays folded.
//
// `reach` is how far one fold goes: 'section' to the next heading of the same level or
// higher, the way an outline folds; 'own' only to the next heading of any level, which
// leaves every heading standing and takes away the text between them.
/** `inherited`: for a part of a long note, the level of a heading folded in an earlier part
 *  whose section runs on into this one. What it covers here is put away too. */
export function applyFolds(flow: Flow, folded: (key: string, index: number) => boolean, reach: Reach, inherited: number | null = null) {
  const body = flow.el.querySelector<HTMLElement>('.sb-body');
  if (!body) return;
  for (const el of Array.from(body.querySelectorAll<HTMLElement>('.sb-away'))) el.removeClass('sb-away');

  const blocks = Array.from(body.children) as HTMLElement[];
  // Which top-level block each heading sits in: normally the heading itself, but a theme
  // or a plugin may have wrapped it.
  const headAt = new Map<number, number>();
  const blockOf = new Map<number, number>();
  flow.headingEls.forEach((h, i) => {
    if (!h) return;
    const at = blocks.findIndex(b => b === h || b.contains(h));
    if (at < 0) return;
    blockOf.set(i, at);
    if (!headAt.has(at)) headAt.set(at, i);
  });

  if (inherited !== null && reach === 'section') {
    for (let b = 0; b < blocks.length; b++) {
      const at = headAt.get(b);
      if (at !== undefined && (flow.headings[at]?.level ?? 9) <= inherited) break;
      blocks[b].addClass('sb-away');
    }
  }

  flow.headingEls.forEach((h, i) => {
    if (!h) return;
    const on = folded(flow.headings[i]?.key ?? '', i);
    h.toggleClass('is-folded', on);
    // A heading never breaks away from what follows it, so it is not left stranded at the
    // foot of a page. Folded, there is nothing following it to be stranded from, and a run
    // of folded headings would otherwise be one unbreakable chain: the whole list of
    // questions moves to the next page rather than starting where the first one stood. So
    // a folded heading lets the page break after it, and a long list runs over the page.
    h.style.breakAfter = on ? 'auto' : '';
    h.querySelector('.sb-fold')?.setAttr('aria-expanded', String(!on));
    if (!on) return;
    const from = blockOf.get(i);
    if (from === undefined) return;
    const level = flow.headings[i]?.level ?? 1;
    for (let b = from + 1; b < blocks.length; b++) {
      const next = headAt.get(b);
      if (next !== undefined && (reach === 'own' || (flow.headings[next]?.level ?? 9) <= level)) break;
      blocks[b].addClass('sb-away');
    }
  });
}

// A chevron, drawn rather than fetched, so a heading carries its own.
function chevron(): SVGSVGElement {
  const svg = activeDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'sb-chev');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = activeDocument.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M6 9.5 L12 15.5 L18 9.5');
  svg.appendChild(path);
  return svg;
}

// A tick as a teacher's red pen makes it: one quick stroke, a short dip and a long rise.
const SVG = 'http://www.w3.org/2000/svg';
export function handTick(): SVGSVGElement {
  const svg = activeDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'sb-tick');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  const path = activeDocument.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M5.5 21.8 C8.2 22.9 10.6 25.9 13.4 30.2 C14.1 31.3 15.2 31.2 15.8 30.1 C19.6 21.9 25.4 13.1 35.4 5.4');
  path.setAttribute('pathLength', '1');
  svg.appendChild(path);
  return svg;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

function tilt(key: string): number {
  return (hash(key) % 15) - 9;
}

// When a note opens with its own title as its first heading, that heading is the title:
// drawing the file name above it as well would print the title twice.
function leadHeading(text: string, headings: KeyedHeading[], title: string): number | null {
  const first = headings[0];
  if (!first) return null;
  const before = text.split(/\r?\n/).slice(0, first.line).join('\n');
  const withoutFrontmatter = before.replace(/^---\s*\n[\s\S]*?\n(---|\.\.\.)\s*(\n|$)/, '');
  if (withoutFrontmatter.trim() !== '') return null;
  const t = baseKey(title);
  const h = baseKey(first.text);
  return h === t || h.startsWith(t + ' ') || t.startsWith(h + ' ') ? 0 : null;
}

// The headings Obsidian drew, matched to the headings found in the text. They are the same
// list in the same order, so normally this is one to one; when something else drew extra
// headings (an embed, a plugin), each is matched by its text instead.
function matchHeadings(body: HTMLElement, headings: KeyedHeading[]): Array<HTMLElement | null> {
  const drawn = Array.from(body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))
    .filter(h => !h.closest('blockquote, .callout, .internal-embed, .markdown-embed, .sb-ph'));
  const out: Array<HTMLElement | null> = headings.map(() => null);
  const sameLevels = drawn.length === headings.length &&
    drawn.every((h, i) => Number(h.tagName.slice(1)) === headings[i].level);
  if (sameLevels) {
    drawn.forEach((h, i) => (out[i] = h));
    return out;
  }
  let j = 0;
  for (const h of drawn) {
    const key = baseKey(h.textContent || '');
    for (let k = j; k < headings.length; k++) {
      if (keyOf(headings[k].key) === key) { out[k] = h; j = k + 1; break; }
    }
  }
  return out;
}

// Which page each thing sits on, read from where the browser put it.
export function pageOf(el: Element, flowEl: HTMLElement, stride: number): number {
  const box = flowEl.getBoundingClientRect();
  // Pages are shown scaled; the stride is in layout pixels, the boxes in screen pixels.
  const k = flowEl.offsetWidth ? box.width / flowEl.offsetWidth : 1;
  return Math.max(0, Math.floor((el.getBoundingClientRect().left - box.left + 2 * k) / (stride * k)));
}

export interface Measure { pages: number; headPages: number[] }

export function measureFlow(flow: Flow, stride: number): Measure {
  relaxTallBlocks(flow.el);
  keepSnippetHeads(flow.el, stride);
  const end = flow.el.querySelector('.sb-end');
  const pages = end ? pageOf(end, flow.el, stride) + 1 : 1;
  // -1 for a heading this flow does not draw: in another part of the note, or not drawn.
  const headPages = flow.headingEls.map(h => (h ? pageOf(h, flow.el, stride) : -1));
  return { pages: Math.max(1, pages), headPages };
}

// A callout or a quotation is kept whole on a page when it fits; one taller than about half
// a page is let run on to the next instead, or it would jump whole to the next page and
// leave the rest of this one empty. Done before a note's pages are counted, in the copy
// that is counted as in the one that is read, so the two agree.
export function relaxTallBlocks(el: HTMLElement) {
  const colH = el.clientHeight;
  if (!colH) return;
  const k = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
  // Every height is read before any block is changed: a change between two reads makes the
  // browser lay the whole note out again for the second one.
  const tall = Array.from(el.querySelectorAll<HTMLElement>('.callout, blockquote'))
    .filter(b => !b.dataset.sbRuns)
    .filter(b => Array.from(b.getClientRects()).reduce((a, r) => a + r.height, 0) / (k || 1) > colH * 0.55);
  for (const b of tall) {
    b.addClass('sb-may-break');
    b.dataset.sbRuns = '1';
  }
}

// A snippet's bar is never left alone at the foot of a page with its plan overleaf. The
// stylesheet asks for that (the bar avoids a break after it), but the browser treats it as
// a wish and gives it up when the plan is tall. So it is checked where the browser actually
// put things: a bar on one page and the plan's first line on the next, and the whole block
// starts the next page instead. Undone first each time, since a new size or font may no
// longer need it; only blocks that do need it cost a second layout.
export function keepSnippetHeads(el: HTMLElement, stride: number) {
  for (const b of Array.from(el.querySelectorAll<HTMLElement>('.sb-snip.sb-snip-pushed'))) b.removeClass('sb-snip-pushed');
  for (const block of Array.from(el.querySelectorAll<HTMLElement>('.sb-snip'))) {
    const bar = block.querySelector('.sb-snip-bar');
    const first = block.querySelector('.sb-snip-plan :is(li, tr, .sb-snip-empty-t, .sb-snip-wait-t)');
    if (!bar || !first || !isShown(block)) continue;
    if (pageOf(first, el, stride) > pageOf(bar, el, stride)) block.addClass('sb-snip-pushed');
  }
}

// The block a page starts with, so a relayout (a resize, a bigger font, an edit) can come
// back to the same place instead of the same page number.
export function anchorOf(flow: Flow, local: number, stride: number): number {
  const blocks = blocksOf(flow);
  let fallback = 0;
  for (let i = 0; i < blocks.length; i++) {
    // A folded block has no place on any page, and would otherwise read as page 0.
    if (!isShown(blocks[i])) continue;
    const p = pageOf(blocks[i], flow.el, stride);
    if (p === local) return i;
    if (p < local) fallback = i;
    else break;
  }
  return fallback;
}

/**
 * Which pages of this flow have anything on them. A block that runs across pages counts on
 * every page it crosses, and a hidden one (folded away) counts nowhere. Folding leaves a
 * note shorter than the page count the book last worked out, so this is how the reader
 * knows a page has nothing left to show.
 */
export function filledPages(flow: Flow, stride: number): Set<number> {
  const out = new Set<number>();
  const box = flow.el.getBoundingClientRect();
  // Pages are shown scaled; the stride is in layout pixels, the boxes in screen pixels.
  const k = flow.el.offsetWidth ? box.width / flow.el.offsetWidth : 1;
  if (!(stride > 0) || !(k > 0)) return out;
  for (const b of blocksOf(flow)) {
    const r = b.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) continue;
    const from = Math.max(0, Math.floor((r.left - box.left + 2 * k) / (stride * k)));
    const to = Math.max(from, Math.floor((r.right - box.left - 2 * k) / (stride * k)));
    for (let p = from; p <= to; p++) out.add(p);
  }
  return out;
}

// Where a block sits now. If that block has since been folded away it has no page of its
// own, so the nearest thing still showing above it answers instead: turning revise mode on
// leaves you at the heading you were reading under, not back at the start of the note.
export function pageOfBlock(flow: Flow, index: number, stride: number): number {
  const blocks = blocksOf(flow);
  for (let i = Math.min(index, blocks.length - 1); i >= 0; i--) {
    if (isShown(blocks[i])) return pageOf(blocks[i], flow.el, stride);
  }
  return 0;
}

function isShown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

function blocksOf(flow: Flow): Element[] {
  const body = flow.el.querySelector('.sb-body');
  const head = Array.from(flow.el.children).filter(c => !c.classList.contains('sb-body') && !c.classList.contains('sb-end'));
  return body ? [...head, ...Array.from(body.children)] : head;
}



/**
 * The book underlines H1 to H3 itself, so a "---" right under one is not drawn twice. The
 * rule may sit beside the heading (the stylesheet hides that one) or, where the renderer
 * wrapped each block, alone in the wrapper after the heading's: that one is marked here.
 */
function dropRulesUnderHeadings(body: HTMLElement) {
  for (const h of Array.from(body.querySelectorAll<HTMLElement>('h1, h2, h3, .sb-lead'))) {
    const next = h.parentElement?.nextElementSibling;
    const only = next && next.childElementCount === 1 ? next.firstElementChild : null;
    if (only?.instanceOf(HTMLElement) && only.tagName === 'HR') only.addClass('sb-rule-gone');
  }
}
