// A flow: one entry of the book (a note, a chapter opener, the cover) laid out as a row of
// pages.
//
// The pages are CSS columns. A flow is exactly one text column wide and one page tall,
// and the browser pours whatever does not fit into further columns to its right, one
// page's stride apart. Showing page N is a translate, measuring is reading where the last
// element landed. This is how ebook readers paginate: the browser's own layout, nothing
// estimated, and it follows the theme, the font and every plugin that draws into a note.

import { Component, MarkdownRenderer, type App, type TFile } from 'obsidian';
import { baseKey, keyOf, type KeyedHeading } from '../core/headings.ts';
import { parseName } from '../core/names.ts';
import { MERMAID } from '../core/diagrams.ts';

export interface Flow {
  id: string;
  el: HTMLElement;
  component: Component;
  /** What the flow was made from: a note's mtime, an opener's contents. Stale when it differs. */
  version: string;
  path?: string;
  headings: KeyedHeading[];
  /** The element drawn for each heading, by heading index. */
  headingEls: Array<HTMLElement | null>;
  ready: Promise<void>;
  rendered: boolean;
}

export function newFlow(host: HTMLElement, id: string, version: string, cls: string): Flow {
  const el = host.createDiv({ cls: `sb-flow ${cls}` });
  el.dataset.id = id;
  const component = new Component();
  component.load();
  return { id, el, component, version, headings: [], headingEls: [], ready: Promise.resolve(), rendered: false };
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
  measuring: boolean
): Promise<void> {
  const el = flow.el;
  el.empty();
  flow.path = file.path;
  el.dataset.path = file.path;
  flow.headings = headings;

  const { num, title } = parseName(file.name);
  const lead = leadHeading(text, headings, title);

  let source = text;
  if (measuring) {
    source = text.replace(MERMAID, (_m, _i, _f, body: string) =>
      `\n<div class="sb-ph" data-lines="${body.split('\n').length}"></div>\n`);
  }

  if (lead === null) {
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

  flow.headingEls = matchHeadings(body, headings);
  if (lead !== null) flow.headingEls[lead]?.addClass('sb-lead');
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
  });
  ticksForTasks(body);
  el.createDiv({ cls: 'sb-end' });
  flow.rendered = true;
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

/** Ticks made in the book over what the note says. */
export function taskState(el: HTMLElement, made: Record<string, boolean> | undefined) {
  for (const b of Array.from(el.querySelectorAll<HTMLElement>('[data-sb-task]'))) {
    const key = b.dataset.sbTask!;
    const done = made && key in made ? made[key] : b.dataset.sbOrig === '1';
    b.closest('li')?.toggleClass('is-done', done);
  }
}

// A tick as a teacher's red pen makes it: one quick stroke, a short dip and a long rise.
const SVG = 'http://www.w3.org/2000/svg';
export function handTick(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'sb-tick');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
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
  const end = flow.el.querySelector('.sb-end');
  const pages = end ? pageOf(end, flow.el, stride) + 1 : 1;
  const headPages = flow.headingEls.map(h => (h ? pageOf(h, flow.el, stride) : 0));
  return { pages: Math.max(1, pages), headPages };
}

// The block a page starts with, so a relayout (a resize, a bigger font, an edit) can come
// back to the same place instead of the same page number.
export function anchorOf(flow: Flow, local: number, stride: number): number {
  const blocks = blocksOf(flow);
  let fallback = 0;
  for (let i = 0; i < blocks.length; i++) {
    const p = pageOf(blocks[i], flow.el, stride);
    if (p === local) return i;
    if (p < local) fallback = i;
    else break;
  }
  return fallback;
}

export function pageOfBlock(flow: Flow, index: number, stride: number): number {
  const b = blocksOf(flow)[index];
  return b ? pageOf(b, flow.el, stride) : 0;
}

function blocksOf(flow: Flow): Element[] {
  const body = flow.el.querySelector('.sb-body');
  const head = Array.from(flow.el.children).filter(c => !c.classList.contains('sb-body') && !c.classList.contains('sb-end'));
  return body ? [...head, ...Array.from(body.children)] : head;
}

