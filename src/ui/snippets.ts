// A snippet on the page: the steps showing, the code behind a button.
//
// The format is in core/snippets.ts. This is what it looks like on the page: the steps
// callout and the fence under it become one block, the code is clipped to nothing, and the
// Show code button opens the full-screen view with the steps beside the code. The code is
// never opened on the page: the point is to write it out first.
//
// A snippet with no steps yet shows what it is missing, with one button that asks Claude
// for them and writes them into the note, so it is asked once and read for ever after.

import { setIcon, type App } from 'obsidian';
import type { Color } from '../core/anchors.ts';
import { STEPS, continuousRanges, isSnippet, langFromClasses, lineTag } from '../core/snippets.ts';
import type { AskCode } from './snipview.ts';
import { winOf } from './win.ts';
import { SnippetView, splitLines } from './snipview.ts';

export interface GenerateRequest {
  /** The code exactly as it is in the note, which is how the fence is found again. */
  code: string;
  lang: string;
}

export interface SnippetHost {
  /** Whether the steps can be asked for at all: the desktop app, with Ask turned on. */
  canGenerate: boolean;
  /** Why not, in one line, when they cannot. */
  cannotWhy?: string;
  /** Asks for the steps and writes them into the note. Rejects with what to show in place. */
  generate(req: GenerateRequest): Promise<void>;
  /** The app, for the full-screen view of a snippet. Without it the block does not open. */
  app?: App;
  /** Asks Claude about the snippet, coding only. Missing where Ask cannot run. */
  ask?: AskCode;
  /** Highlights words of the steps, or writes a note on them, the way the book's own bar
   *  does. The words are given as places in the page's text. Missing where it cannot. */
  mark?: MarkWords;
  /** Something in the block grew or shrank (a step's note opened or closed): the pages are
   *  laid out again, and the page that thing is on stays the page shown. */
  changed?(el: HTMLElement): void;
}

/** Words in a page's text, highlighted in a colour or given a note. */
export type MarkWords = (where: { body: HTMLElement; start: number; end: number }, how: Color | 'note') => void;

/**
 * Every snippet in a rendered note made into a block.
 *
 * Run on both passes, the quiet one that counts pages and the real one, and it builds the
 * same thing both times with the code closed, so a page count made while nobody is looking
 * is the count the reader sees. Only the real pass gets the buttons working.
 */
export function mountSnippets(body: HTMLElement, live: boolean, host?: SnippetHost): void {
  for (const code of Array.from(body.querySelectorAll<HTMLElement>('pre > code'))) {
    const pre = code.parentElement;
    if (!pre || !pre.instanceOf(HTMLElement) || pre.closest('.sb-snip')) continue;
    // A fence inside a callout or a quote is an example of something, not a snippet.
    if (pre.closest('.callout, blockquote')) continue;
    const lang = langFromClasses(code.classList);
    const text = code.textContent || '';
    if (!isSnippet(lang, text)) continue;

    const prev = pre.previousElementSibling as HTMLElement | null;
    const steps = prev?.matches(`.callout[data-callout="${STEPS}"]`) ? prev : null;
    build(pre, steps, { lang, text }, live, host);
  }
}

function build(
  pre: HTMLElement,
  steps: HTMLElement | null,
  snip: { lang: string; text: string },
  live: boolean,
  host?: SnippetHost
) {
  const block = createDiv({ cls: 'sb-snip' });
  if (steps) block.addClass('has-steps');
  (steps ?? pre).before(block);

  // The bar across the top, read before the block is filled, while the paragraph that
  // names the file is still the block's neighbour.
  const bar = block.createDiv({ cls: 'sb-snip-bar' });
  const path = filePathFor(block);
  const file = path.split('/').filter(Boolean).pop() || '';
  bar.createSpan({ cls: file ? 'sb-snip-file' : 'sb-snip-file is-lang', text: file || snip.lang });

  const plan = block.createDiv({ cls: 'sb-snip-plan' });
  if (steps) {
    plan.appendChild(steps);
    const tagged = takeLineTags(steps);
    splitParts(steps);
    // Each step's code joins on to the one before it, blank lines and all, so the line
    // numbers run on from one step to the next.
    const ranged = tagged.filter(el => el.dataset.sbLines);
    const ranges = ranged.map(el => { const [from, to] = el.dataset.sbLines!.split('-').map(Number); return { from, to }; });
    const total = snip.text.replace(/\n$/, '').split('\n').length;
    continuousRanges(ranges, total).forEach((r, i) => { ranged[i].dataset.sbLines = `${r.from}-${r.to}`; });
    for (const el of tagged) stepNote(el, pre, live, () => host?.changed?.(el));
    if (live && host?.app) wireDone(plan, host.app, snip.text);
    else showDone(plan, host?.app, snip.text);
  } else emptyState(plan, pre, snip, live, host);

  // The code stays in the block, clipped to nothing, and is never opened on the page:
  // the steps are what the page is for. Showing it opens the full-screen view, steps on
  // the left and code on the right, where it can be blurred again to practise.
  const wrap = block.createDiv({ cls: 'sb-snip-code' });
  wrap.appendChild(pre);

  // The same button twice: in the bar, where the eye lands first, and at the foot, where
  // the reader is when they have written it out.
  const eyes = [bar, block].map(parent => {
    const eye = parent.createEl('button', { cls: 'sb-snip-eye', attr: { type: 'button' } });
    setIcon(eye.createSpan({ cls: 'sb-snip-eye-i' }), 'eye');
    eye.createSpan({ cls: 'sb-snip-eye-t', text: 'Show code' });
    return eye;
  });
  eyes[0].addClass('is-top');
  if (!live) return;

  const app = host?.app;
  if (!app) return;
  const win = winOf(block);
  // Marked with the code it plans, so the view can find it on the page again after the page
  // was drawn afresh (a highlight made from the view redraws it).
  plan.dataset.sbSnip = doneKey(snip.text);
  const full = () => new SnippetView(app, plan, pre, snip.lang, titleFor(block), host?.ask, () => showDone(plan, app, snip.text), host?.mark, path).open();
  for (const eye of eyes) eye.onclick = e => { e.stopPropagation(); full(); };

  // A tap on the steps opens the same view, the way a picture opens. Not a tap on a
  // button or a link, and not the end of selecting some words.
  if (!steps) return;
  block.addClass('can-expand');
  // A figure in the steps, or the button that would enlarge it, opens the same view rather
  // than the picture viewer: the figure is part of the plan, and is read beside the code.
  // Caught on the way down, before the figure's own handlers or the book's picture viewer.
  block.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (!t.closest(FIGURE) || t.closest('.sb-snip-num, .sb-snip-eye')) return;
    e.preventDefault();
    e.stopPropagation();
    full();
  }, true);
  block.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (t.closest('button, a')) return;
    if ((win.getSelection()?.toString() || '').trim()) return;
    e.stopPropagation();
    full();
  });
}

/**
 * Where the code belongs, for the bar and the full-screen view: the note says it in a paragraph of its own
 * just above the snippet (**File:** `path`). Read from the nearest few paragraphs before
 * the block, and never across a heading or another snippet, so one snippet cannot wear the
 * file name of the one before it.
 */
function filePathFor(block: HTMLElement): string {
  let n: Element | null = block.previousElementSibling;
  for (let i = 0; n && i < 5; i++, n = n.previousElementSibling) {
    if (/^(H[1-6]|PRE|HR)$/.test(n.tagName) || n.matches('.sb-snip')) return '';
    if (n.tagName !== 'P') continue;
    const text = (n.textContent || '').trim();
    if (!/^file\s*:/i.test(text)) continue;
    // The whole path: the bar shows only the file's own name, the full-screen view both.
    return n.querySelector('code')?.textContent?.trim() || text.replace(/^file\s*:\s*/i, '').split(/[\s,]/)[0];
  }
  return '';
}

/**
 * The line tags written at the end of each bullet, "(lines 6-7)", and at the end of a table
 * part's name, taken off the words and kept on the element. Done before the parts are cut,
 * so a part's name reads as a name again.
 */
function takeLineTags(steps: HTMLElement): HTMLElement[] {
  const content = steps.querySelector<HTMLElement>('.callout-content');
  if (!content) return [];
  const out: HTMLElement[] = [];
  for (const el of Array.from(content.querySelectorAll<HTMLElement>('li, p'))) {
    if (el.closest('table, pre') || (el.tagName === 'P' && el.closest('li'))) continue;
    const last = lastText(el);
    const tag = last ? lineTag(last.textContent || '') : null;
    if (last && tag) {
      last.textContent = tag.text;
      el.dataset.sbLines = `${tag.from}-${tag.to}`;
    }
    if (tag || (el.tagName === 'LI' && hasWhy(el))) out.push(el);
  }
  return out;
}

/** The last piece of text that belongs to the element itself, not to a list under it. */
function lastText(el: HTMLElement): Text | null {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const owner = n.parentElement?.closest('li, p');
    const mine = owner === el || (el.tagName === 'LI' && owner?.tagName === 'P' && owner.parentElement?.closest('li') === el);
    if ((n.textContent || '').trim() && mine) last = n as Text;
  }
  return last;
}

const WHY = /(^|\s)Why:\s*/;
function hasWhy(li: HTMLElement): boolean {
  return Array.from(li.childNodes).some(n => n.nodeType === Node.TEXT_NODE && WHY.test(n.textContent || ''));
}

/** The reason, everything from "Why:" to the end of the bullet, taken out of it. */
function takeWhy(li: HTMLElement): DocumentFragment | null {
  const at = Array.from(li.childNodes).find(n => n.nodeType === Node.TEXT_NODE && WHY.test(n.textContent || '')) as Text | undefined;
  if (!at) return null;
  const m = WHY.exec(at.textContent || '')!;
  const range = li.ownerDocument.createRange();
  range.setStart(at, m.index);
  range.setEnd(li, li.childNodes.length);
  const frag = range.extractContents();
  const first = frag.firstChild;
  if (first?.nodeType === Node.TEXT_NODE) first.textContent = (first.textContent || '').replace(WHY, '');
  return (frag.textContent || '').trim() ? frag : null;
}

/**
 * One instruction, set the way a written test sets it: the instruction alone, plain, and an
 * info button at its right. The button opens a note under it with the reason, then the
 * lines of code the instruction stands for. Under a table part the button sits on the
 * part's name and its note after the table, with the code only. Closed on both passes, so
 * the pages counted are the pages shown; opening one lays the pages out again.
 */
function stepNote(el: HTMLElement, pre: HTMLElement, live: boolean, changed: () => void) {
  const [from, to] = (el.dataset.sbLines || '').split('-').map(Number);
  const isPart = el.hasClass('sb-snip-label');
  const why = isPart ? null : takeWhy(el);
  if (!from && !why) return;
  const doc = el.ownerDocument;
  let row: HTMLElement;
  if (isPart) {
    row = el;
  } else {
    // The words go in a span of their own, so the button can stand at the right of them.
    const text = doc.createElement('span');
    text.className = 'sb-step-text';
    while (el.firstChild && !(el.firstChild.instanceOf(HTMLElement) && el.firstChild.matches('ul, ol'))) text.appendChild(el.firstChild);
    // Trailing full stop or space left where the reason was cut off.
    const tail = text.lastChild;
    if (tail?.nodeType === Node.TEXT_NODE) tail.textContent = (tail.textContent || '').replace(/\s+$/, '');
    el.prepend(text);
    row = el;
  }
  row.addClass('sb-step');
  const btn = doc.createElement('button');
  btn.className = 'sb-step-info';
  btn.type = 'button';
  btn.setAttr('aria-expanded', 'false');
  btn.setAttr('aria-label', why ? 'Why, and the code' : 'The code');
  // An info mark for the reason, a code mark where there is only code to open.
  setIcon(btn.createSpan({ cls: 'sb-step-info-k' }), why ? 'info' : 'code');
  setIcon(btn.createSpan({ cls: 'sb-step-info-i' }), 'chevron-down');
  if (isPart) row.appendChild(btn);
  // Before the words: floated right, it then sits level with their first line.
  else el.querySelector('.sb-step-text')!.before(btn);

  const note = doc.createElement('div');
  note.className = 'sb-step-note';
  if (why) {
    const w = note.createDiv({ cls: 'sb-step-why' });
    w.createDiv({ cls: 'sb-step-k', text: 'Why' });
    w.createDiv({ cls: 'sb-step-v' }).appendChild(why);
  }
  if (from) {
    const c = note.createDiv({ cls: 'sb-step-code' });
    c.createDiv({ cls: 'sb-step-k', text: from === to ? `Code, line ${from}` : `Code, lines ${from} to ${to}` });
    c.createDiv({ cls: 'sb-step-lines' });
  }
  const part = el.closest<HTMLElement>('.sb-snip-part');
  if (isPart && part) part.appendChild(note);
  else el.appendChild(note);
  if (!live) return;

  const toggle = () => {
    const open = !note.hasClass('is-open');
    note.toggleClass('is-open', open);
    btn.toggleClass('is-open', open);
    row.toggleClass('is-open', open);
    btn.setAttr('aria-expanded', open ? 'true' : 'false');
    const list = note.querySelector<HTMLElement>('.sb-step-lines');
    if (open && list && !list.childElementCount) {
      const lines = splitLines(pre.querySelector('code') ?? pre);
      // Every line in the range, blank ones too, so the numbers never skip.
      const a = Math.max(1, from), b = Math.min(lines.length, to);
      for (let i = a; i <= b; i++) {
        const r = list.createDiv({ cls: 'sb-step-row' });
        r.createSpan({ cls: 'sb-step-num', text: String(i), attr: { 'aria-hidden': 'true' } });
        const cell = r.createSpan({ cls: 'sb-step-src' });
        const frag = lines[i - 1];
        if (frag?.childNodes.length) cell.appendChild(frag);
        else cell.setText('​');
      }
    }
    changed();
  };
  btn.onclick = e => { e.stopPropagation(); toggle(); };
  // The whole instruction opens its note, not only the button: it is one row, not a line
  // of text with a control stuck on the end. Not a link, not the note itself, and not the
  // end of selecting some words.
  if (!isPart) {
    el.addEventListener('click', e => {
      const t = e.target as HTMLElement;
      if (t.closest('a, button, .sb-step-note')) return;
      if ((el.win.getSelection()?.toString() || '').trim()) return;
      e.stopPropagation();
      toggle();
    });
  }
}

/**
 * Each flow tree drawn as large as its box allows and no larger: one wider than the box is
 * set smaller until its longest line fits, down to seven tenths, and past that it scrolls
 * in its own box. Never wider than the page. All the widths are read first, then the sizes
 * set, so the note is laid out again once rather than once per tree.
 */
export function fitTrees(body: HTMLElement): void {
  const trees = Array.from(body.querySelectorAll<HTMLElement>('.sb-snip-part.is-flow pre'));
  const fits = trees.map(pre => {
    const code = pre.querySelector<HTMLElement>('code');
    if (!code) return 1;
    const cs = getComputedStyle(pre);
    const room = pre.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const need = code.scrollWidth;
    return room > 0 && need > room ? Math.max(0.7, room / need) : 1;
  });
  trees.forEach((pre, i) => {
    if (fits[i] < 1) pre.style.setProperty('--sb-tree-k', fits[i].toFixed(3));
  });
}

/** The heading the snippet sits under, for the top of the full-screen view. */
function titleFor(block: HTMLElement): string {
  let n: Element | null = block.previousElementSibling;
  for (let i = 0; n && i < 12; i++, n = n.previousElementSibling) {
    if (/^H[1-6]$/.test(n.tagName)) return (n.textContent || '').trim();
  }
  return 'Snippet';
}

/**
 * The steps cut into their parts. A part starts at a paragraph that is only a bold label
 * (Struct, Body) and runs to the next one; each part goes in a box of its own, so the
 * stylesheet can number them and draw a light rule between them, and a reader sees where
 * one part of the code ends and the next begins.
 */
function splitParts(steps: HTMLElement) {
  const content = steps.querySelector<HTMLElement>('.callout-content');
  if (!content) return;
  let part: HTMLElement | null = null;
  let n = 0;
  for (const child of Array.from(content.children) as HTMLElement[]) {
    if (isLabel(child) && /^flow$/i.test((child.textContent || '').trim())) {
      // The flow is the map of the whole snippet, read first: not a part to write, so it
      // has no number and no tick.
      part = createDiv({ cls: 'sb-snip-part is-flow' });
      child.before(part);
      child.addClass('sb-snip-label');
    } else if (isLabel(child)) {
      part = createDiv({ cls: 'sb-snip-part' });
      part.dataset.sbPart = String(n);
      // The part's number, which is also its tick: pressed, the part is done.
      const num = part.createEl('button', {
        cls: 'sb-snip-num',
        attr: { type: 'button', 'aria-pressed': 'false', 'aria-label': `Part ${n + 1} done` },
      });
      num.createSpan({ cls: 'sb-snip-num-n', text: String(n + 1) });
      setIcon(num.createSpan({ cls: 'sb-snip-num-i' }), 'check');
      n++;
      child.before(part);
      child.addClass('sb-snip-label');
    }
    part?.appendChild(child);
  }
}

/** Where the ticked parts of one snippet are kept: by its code, so a note edited around it keeps them. */
/** A figure in the steps, or anything laid over it to enlarge it. */
const FIGURE = 'img, svg, .mermaid, .internal-embed, .image-embed, .sb-diagram';

export function doneKey(code: string): string {
  let h = 5381;
  for (let i = 0; i < code.length; i++) h = ((h << 5) + h + code.charCodeAt(i)) | 0;
  return `studybook-snip-done-${(h >>> 0).toString(36)}`;
}

function readDone(app: App, code: string): number[] {
  const v: unknown = app.loadLocalStorage(doneKey(code));
  return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
}

/** Shows which parts are ticked, from what was saved. */
export function showDone(root: HTMLElement, app: App | undefined, code: string): void {
  const done = app ? new Set(readDone(app, code)) : new Set<number>();
  for (const part of Array.from(root.querySelectorAll<HTMLElement>('.sb-snip-part'))) {
    const on = done.has(Number(part.dataset.sbPart));
    part.toggleClass('is-done', on);
    part.querySelector('.sb-snip-num')?.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

/** Makes each part's number a tick that is saved, and tells `changed` when one is pressed. */
export function wireDone(root: HTMLElement, app: App, code: string, changed?: () => void): void {
  showDone(root, app, code);
  for (const num of Array.from(root.querySelectorAll<HTMLElement>('.sb-snip-num'))) {
    num.onclick = e => {
      e.stopPropagation();
      const i = Number(num.closest<HTMLElement>('.sb-snip-part')?.dataset.sbPart);
      const done = new Set(readDone(app, code));
      if (done.has(i)) done.delete(i);
      else done.add(i);
      app.saveLocalStorage(doneKey(code), [...done].sort((a, b) => a - b));
      showDone(root, app, code);
      changed?.();
    };
  }
}

/** A paragraph holding nothing but one bold run: a part's name. */
function isLabel(el: HTMLElement): boolean {
  if (el.tagName !== 'P' || el.children.length !== 1 || el.children[0].tagName !== 'STRONG') return false;
  return (el.textContent || '').trim() === (el.children[0].textContent || '').trim();
}

/** What a snippet with no steps shows: what is missing, and the one button that fills it. */
function emptyState(
  plan: HTMLElement,
  pre: HTMLElement,
  snip: { lang: string; text: string },
  live: boolean,
  host?: SnippetHost
) {
  const box = plan.createDiv({ cls: 'sb-snip-empty' });
  box.createDiv({ cls: 'sb-snip-empty-t', text: 'No steps for this one yet' });
  box.createDiv({
    cls: 'sb-snip-empty-h',
    text: host?.canGenerate || !host?.cannotWhy
      ? 'The plan says what each part has to do, so the code can stay behind the eye and you write it yourself.'
      : host.cannotWhy,
  });
  if (!host?.canGenerate) return;

  // The button is drawn on the quiet pass too, though it does nothing there: the pages are
  // counted on that pass, and a block that is one button shorter while it is being counted
  // is a page count that does not match the page.
  const btn = box.createEl('button', { cls: 'sb-snip-gen', attr: { type: 'button' } });
  setIcon(btn.createSpan({ cls: 'sb-snip-gen-i' }), 'sparkles');
  btn.createSpan({ text: 'Generate instructions' });
  if (!live) return;

  btn.onclick = () => {
    const waiting = plan.createDiv({ cls: 'sb-snip-wait' });
    waiting.createDiv({ cls: 'sb-snip-wait-t', text: 'Writing the steps' });
    for (const w of [92, 74, 84]) waiting.createDiv({ cls: 'sb-snip-skel' }).style.setProperty('--sb-snip-w', `${w}%`);
    box.hide();
    host.generate({ code: snip.text, lang: snip.lang })
      .then(() => {
        // The note has the steps now, and writing to it brings the page back through the
        // renderer: this block is thrown away and built again, with them.
        waiting.empty();
        waiting.addClass('is-done');
        setIcon(waiting.createSpan({ cls: 'sb-snip-wait-i' }), 'check');
        waiting.createSpan({ text: 'Written into the note' });
      })
      .catch((e: unknown) => {
        waiting.remove();
        box.show();
        failed(box, (e as Error)?.message || 'the steps could not be written');
      });
  };
}

function failed(box: HTMLElement, why: string) {
  box.querySelector('.sb-snip-bad')?.remove();
  const bad = box.createDiv({ cls: 'sb-snip-bad' });
  setIcon(bad.createSpan({ cls: 'sb-snip-bad-i' }), 'alert-triangle');
  bad.createSpan({ text: why });
}
