// The ask bar: a question about the passage under your hand, answered where you are.
//
// Select words and the selection bar offers Ask; right-click a block or a diagram and the
// menu offers the same for the whole of it. The bar comes up along the foot of the book
// with the passage named at its top, one line to type in, and the thread above it.
//
// A thread belongs to its words. Ask about the same passage tomorrow and the same thread
// opens, and the next question carries on from the last answer, because the CLI is given
// the session it already holds.
//
// An answer can be kept in two ways: as a sticky note on those words, which leaves the
// note alone, or written into the note itself in brackets, which is the one thing this
// plugin otherwise never does, so it is asked for by name and shown before it happens.

import { MarkdownRenderer, Menu, Notice, setIcon } from 'obsidian';
import { confirm } from './confirm.ts';
import { describe, locate, snapToWords } from '../core/anchors.ts';
import { MODELS, modelName, newAskId, uuid, wantsEdit, type Ask, type Model } from '../core/ask.ts';
import { hasChange, shapeOf, type EditPlan, type NewChapter } from '../core/edit.ts';
import { stillness } from './win.ts';
import { parseName } from '../core/names.ts';
import { joinPath, onDesktop, tempDir, wasStopped, writeFile } from '../core/claude.ts';
import type { ReaderView } from './reader.ts';
import { bodyText } from './annotate.ts';
import { shotOf } from './shot.ts';
import { isDrawing } from './flow.ts';
import { EDIT_MODES, lineDiff, SCOPES, threadKey, type Change, type EditMode, type Scope } from '../core/agent.ts';

/** The mark for asking: a four-pointed star, drawn solid so it reads at toolbar size.
 *  Obsidian's own sparkle is a hairline at 18px and breaks up on a dark bar. */
export function sparkIcon(el: HTMLElement) {
  // Plain DOM: Obsidian's element helpers are on HTMLElement, and an svg is not one of
  // those. Calling them on it throws, and a throw in here takes the toolbar with it.
  const ns = 'http://www.w3.org/2000/svg';
  el.empty();
  const svg = activeDocument.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'svg-icon sb-spark');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('stroke', 'none');
  const star = (d: string, o?: string) => {
    const path = activeDocument.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    if (o) path.setAttribute('opacity', o);
    svg.appendChild(path);
  };
  star('M12 2.6c.95 4.6 2.85 6.5 7.4 7.4-4.55.95-6.45 2.85-7.4 7.4-.95-4.55-2.85-6.45-7.4-7.4 4.55-.9 6.45-2.8 7.4-7.4Z');
  star('M18.6 15.2c.42 2.02 1.26 2.86 3.28 3.28-2.02.42-2.86 1.26-3.28 3.28-.42-2.02-1.26-2.86-3.28-3.28 2.02-.42 2.86-1.26 3.28-3.28Z', '0.72');
  el.appendChild(svg);
}

export interface Passage {
  path: string;
  quote: string;
  prefix: string;
  suffix: string;
  heading: string;
  around: string;
  /** The block the words sit in, to photograph. */
  el: HTMLElement;
  /** One box of a drawing: the prompt says so, and the drawing goes with it. */
  diagram?: boolean;
  /** Words selected in a line: that line is the context, and nothing else. */
  selection?: boolean;
}

/** The heading a block sits under, read off the page. */
function headingOf(el: HTMLElement): string {
  const body = el.closest<HTMLElement>('.sb-body');
  if (!body) return '';
  const blocks = Array.from(body.children);
  const top = el.closest<HTMLElement>('.sb-body > *') || el;
  let i = blocks.indexOf(top);
  if (i < 0) i = blocks.length;
  for (let k = i; k >= 0; k--) {
    const b = blocks[k] as HTMLElement | undefined;
    if (b && /^H[1-6]$/.test(b.tagName)) return (b.textContent || '').trim();
  }
  return (body.closest('.sb-flow')?.querySelector('.sb-title-text')?.textContent || '').trim();
}

export function passageFromBlock(el: HTMLElement, path: string): Passage | null {
  const body = el.closest<HTMLElement>('.sb-body');
  const block = el.closest<HTMLElement>('.sb-body > *') || el;
  if (!body || !path) return null;
  const words = (block.textContent || '').replace(/\s+/g, ' ').trim();
  const text = bodyText(body);
  const quote = words.slice(0, 220) || (block.tagName === 'DIV' ? 'this diagram' : 'this block');
  const at = locate(text, { quote, prefix: '', suffix: '' });
  const anchored = at ? describe(text, at.start, at.end) : { quote, prefix: '', suffix: '' };
  const drawing = !!block.matches?.('.mermaid, .sb-diagram, .sb-ph, .sb-anim');
  return { path, ...anchored, heading: headingOf(block), around: words.slice(0, 1200), el: block, diagram: drawing };
}

/** The dot in the margin that says a thread is on this passage. */
export function applyAskMarks(flowEl: HTMLElement, path: string, asks: Ask[]) {
  const body = flowEl.querySelector<HTMLElement>('.sb-body');
  if (!body) return;
  for (const d of Array.from(body.querySelectorAll('.sb-ask-dot'))) d.remove();
  for (const b of Array.from(body.querySelectorAll('.sb-has-ask'))) b.removeClass('sb-has-ask');
  if (!asks.length) return;
  const text = bodyText(body);
  const blocks = Array.from(body.children) as HTMLElement[];
  // Every space taken out, both sides: a block's text runs its parts together where the
  // page has none ("the whole trick" + "One password" is one word to textContent), and a
  // quote written out by hand has them. Without the spaces the two agree.
  const flat = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const said = blocks.map(b => flat(b.textContent || ''));
  for (const a of asks) {
    let block: HTMLElement | null = null;
    // By the words themselves first: a callout, a table or a listing is found this way
    // whatever the spacing in it, which locating an offset in the running text is not.
    const want = flat(a.quote).slice(0, 48);
    if (want.length > 6) {
      const i = said.findIndex(t => t.includes(want));
      if (i >= 0) block = blocks[i];
    }
    if (!block) {
      const at = locate(text, a);
      if (!at) continue;
      let pos = 0;
      for (const child of blocks) {
        const len = (child.textContent || '').length;
        if (at.start <= pos + len) { block = child; break; }
        pos += len;
      }
    }
    // Never inside a drawing: the dot would take the diagram's place in its box.
    if (!block || block.querySelector('.sb-ask-dot') || isDrawing(block)) continue;
    const dot = createEl('button', { cls: 'sb-ask-dot', attr: { type: 'button', 'aria-label': 'Open this thread' } });
    dot.dataset.ask = a.id;
    dot.setText(String(a.turns.length || 1));
    block.addClass('sb-has-ask');
    if (block.tagName === 'TABLE') {
      const cap = block.querySelector('caption') || block.createEl('caption', { cls: 'sb-blk-cap' });
      cap.appendChild(dot);
      if (!cap.parentElement) block.prepend(cap);
    } else {
      block.prepend(dot);
    }
  }
}

/** What counts as a picture when all there is to go on is a file name. */
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

export class AskBar {
  private el: HTMLElement;
  private threadEl!: HTMLElement;
  private input!: HTMLTextAreaElement;
  private titleEl!: HTMLElement;
  private whereEl!: HTMLElement;
  private sharedEl!: HTMLElement;
  private clipsEl!: HTMLElement;
  private picker!: HTMLInputElement;
  private here: { passage: Passage; ask: Ask } | null = null;
  /** What the bar grew out of, so it can go back into it. */
  private from: { el: HTMLElement | null; rect: DOMRect | null } = { el: null, rect: null };
  private leaveTimer = 0;
  private busy = false;
  /** Stops the run in flight: the send button turns into this while it goes. */
  private stopper: AbortController | null = null;
  private sendBtn!: HTMLElement;
  private marked: HTMLElement | null = null;
  private clips: { name: string; path: string; url?: string }[] = [];
  /** A picture for each attached image, so a thread shows what was sent, not its name. */
  private shots = new Map<string, string>();
  /** Asking about a passage, the chapter in front, the whole book or every book. */
  private mode: 'passage' | Scope = 'passage';
  /** The book a book-wide thread is about, as the reader names its folder. */
  private bookRoot = '';
  private scopeBtn!: HTMLElement;
  private scopeNameEl!: HTMLElement;
  private editModeBtn!: HTMLElement;
  private editModeNameEl!: HTMLElement;
  /** What the last turn changed in the vault, or offers to: written (auto), or waiting for
   *  a yes (review). Null once it is settled. */
  private changes: { list: Change[]; applied: boolean } | null = null;
  /** Edit on: whatever is typed is a change to make to the book, not a question. */
  private editing = false;
  private editBtn!: HTMLElement;
  /** Which model answers, shown and changed without leaving the question being typed. */
  private modelBtn!: HTMLElement;
  private modelNameEl!: HTMLElement;
  private plan: EditPlan | null = null;
  /** Where the plan in hand has to be written: a knowledge record, when the section open is
   *  shared. Null means the note in front, which is the usual case. */
  private planTo: { path: string; id: string; used: number } | null = null;
  private moodTimer = 0;
  /** Folded away rather than closed: the thread is still here. */
  private rested = false;
  private hintEl!: HTMLElement;
  private picks!: HTMLElement;
  private pickAt = 0;
  private picked: { text: string; page: number }[] = [];

  constructor(private view: ReaderView, host: HTMLElement) {
    this.el = host.createDiv({ cls: 'sb-ask' });
    this.build();
  }

  /** Whether asking can work at all here. */
  static possible(): boolean {
    return onDesktop();
  }

  get open(): boolean {
    return this.el.hasClass('is-shown');
  }

  private build() {
    const head = this.el.createDiv({ cls: 'sb-ask-head' });
    // Back: the panel folds into the toolbar it grew out of and the thread is kept, so
    // pressing Ask again carries on where it stopped. The cross is the other thing: it
    // puts the asking down altogether.
    const back = head.createEl('button', { cls: 'sb-ask-back', attr: { type: 'button', 'aria-label': 'Back to the toolbar' } });
    setIcon(back, 'chevron-left');
    back.onclick = () => this.collapse();
    const spark = head.createDiv({ cls: 'sb-ask-spark' });
    sparkIcon(spark);
    const names = head.createDiv({ cls: 'sb-ask-names' });
    this.titleEl = names.createDiv({ cls: 'sb-ask-quote' });
    this.whereEl = names.createDiv({ cls: 'sb-ask-where' });
    // Said before a change is asked for, not after it was made somewhere unexpected.
    this.sharedEl = names.createDiv({ cls: 'sb-ask-shared' });
    // Edit: one switch that turns every message into a change to the book. Off, the bar
    // answers; on, it rewrites, and shows the change before anything is written. It sits
    // in the head beside the cross, because it says what the whole bar is for, not what is
    // being done to the message being typed.
    this.editBtn = head.createEl('button', { cls: 'sb-ask-pill sb-ask-edit', attr: { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Edit the book' } });
    setIcon(this.editBtn.createSpan({ cls: 'sb-ask-pill-i' }), 'pencil');
    this.editBtn.createSpan({ cls: 'sb-ask-pill-t', text: 'Edit' });
    // How a change lands is part of the same pill, its right end, and only while editing:
    // the left end switches editing, the right end says Auto or Review and changes it.
    this.editModeBtn = this.editBtn.createSpan({ cls: 'sb-ask-editmode', attr: { role: 'button', tabindex: '0', 'aria-label': 'How changes are written' } });
    this.editModeNameEl = this.editModeBtn.createSpan({ cls: 'sb-ask-editmode-t' });
    setIcon(this.editModeBtn.createSpan({ cls: 'sb-ask-model-i' }), 'chevron-down');
    this.editBtn.onclick = e => {
      if (this.editing && this.editModeBtn.contains(e.target as Node)) { this.pickEditMode(e); return; }
      this.setEditing(!this.editing);
    };
    const shut = head.createEl('button', { cls: 'sb-ask-x', attr: { type: 'button', 'aria-label': 'Close' } });
    setIcon(shut, 'x');
    shut.onclick = () => this.close();

    this.threadEl = this.el.createDiv({ cls: 'sb-ask-thread' });

    const foot = this.el.createDiv({ cls: 'sb-ask-foot' });
    // Type # and the note's own headings come up, with the page each one is on, so a
    // question can point at a chapter exactly rather than describing it.
    this.picks = foot.createDiv({ cls: 'sb-ask-picks' });
    this.clipsEl = foot.createDiv({ cls: 'sb-ask-clips' });
    // The field is a composer, not a toolbar with a slot in it: what you are writing has
    // the whole width and sits at the top, and the few things you can do to it are a row
    // under it — attach on the left, ask on the right, where the eye ends up.
    const box = foot.createDiv({ cls: 'sb-ask-box' });
    this.input = box.createEl('textarea', { cls: 'sb-ask-input', attr: { rows: '1', placeholder: 'Ask anything about this…' } });
    const tools = box.createDiv({ cls: 'sb-ask-tools' });

    const clip = tools.createEl('button', { cls: 'sb-ask-clip', attr: { type: 'button', 'aria-label': 'Attach a file' } });
    setIcon(clip, 'paperclip');
    clip.onclick = () => this.picker.click();
    this.picker = box.createEl('input', { cls: 'sb-ask-picker', attr: { type: 'file', multiple: 'true' } });
    this.picker.addEventListener('change', () => void this.take(Array.from(this.picker.files || [])));

    // Which model answers, beside the message it will answer: the choice belongs to the
    // question being asked, not to a settings tab two rooms away. It is the same setting,
    // so what is picked here is what the settings tab shows and what the next thread uses.
    this.modelBtn = tools.createEl('button', { cls: 'sb-ask-pill sb-ask-model', attr: { type: 'button', 'aria-label': 'Which model answers' } });
    setIcon(this.modelBtn.createSpan({ cls: 'sb-ask-pill-i' }), 'sparkles');
    this.modelNameEl = this.modelBtn.createSpan({ cls: 'sb-ask-pill-t' });
    setIcon(this.modelBtn.createSpan({ cls: 'sb-ask-model-i' }), 'chevron-down');
    this.modelBtn.onclick = e => this.pickModel(e);
    this.drawModel();

    // How far the question reaches: the chapter, the book, or every book. Not offered on a
    // passage, which is about its own words.
    this.scopeBtn = tools.createEl('button', { cls: 'sb-ask-pill sb-ask-model sb-ask-scope', attr: { type: 'button', 'aria-label': 'What the question is about' } });
    setIcon(this.scopeBtn.createSpan({ cls: 'sb-ask-pill-i' }), 'library');
    this.scopeNameEl = this.scopeBtn.createSpan({ cls: 'sb-ask-pill-t' });
    setIcon(this.scopeBtn.createSpan({ cls: 'sb-ask-model-i' }), 'chevron-down');
    this.scopeBtn.onclick = e => this.pickScope(e);

    this.hintEl = tools.createDiv({ cls: 'sb-ask-hint', text: 'Enter to ask' });

    this.input.addEventListener('input', () => { this.grow(); this.offerHeadings(); this.ready(); });
    this.input.addEventListener('keydown', e => {
      if (this.picks.hasClass('is-shown')) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          this.pickAt = (this.pickAt + (e.key === 'ArrowDown' ? 1 : this.picked.length - 1)) % this.picked.length;
          this.drawPicks();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.takeHeading(this.pickAt); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hidePicks(); return; }
      }
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void this.send(); }
      e.stopPropagation();
    });
    this.input.addEventListener('paste', e => {
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length) { e.preventDefault(); void this.take(files); }
    });
    const send = this.sendBtn = tools.createEl('button', { cls: 'sb-ask-send', attr: { type: 'button', 'aria-label': 'Ask' } });
    setIcon(send, 'arrow-up');
    // While a run goes the same button stops it, where the eye already is.
    send.onclick = () => { if (this.stopper) this.stopper.abort(); else void this.send(); };

    // A click anywhere else, on the page or the desk, puts the bar away. Not a click on
    // the dot that opens a thread, and not on the bar itself.
    this.view.registerDomEvent(activeDocument, 'pointerdown', e => {
      if (!this.open) return;
      const t = e.target as HTMLElement;
      if (this.el.contains(t) || t.closest('.sb-ask, .sb-ask-dot, .sb-selbar, .menu')) return;
      this.close();
    });

    // A file dropped anywhere on the bar is attached to the next question.
    this.el.addEventListener('dragover', e => { e.preventDefault(); this.el.addClass('is-dropping'); });
    this.el.addEventListener('dragleave', () => this.el.removeClass('is-dropping'));
    this.el.addEventListener('drop', e => {
      e.preventDefault();
      this.el.removeClass('is-dropping');
      void this.take(Array.from(e.dataTransfer?.files || []));
    });
  }

  /** Nothing typed, nothing to send: the button says so rather than waiting to be found
   *  out, and the hint under the field gives way to what is attached. */
  private ready() {
    this.el.toggleClass('is-ready', !!this.input.value.trim() || this.clips.length > 0);
  }

  /** The name on the button, from the setting, which is the one place it is kept. */
  private drawModel() {
    const m = this.view.plugin.data.settings.ask.model;
    this.modelNameEl.setText(modelName(m));
    this.modelBtn.setAttr('title', `Answering with ${modelName(m)}. Click to change.`);
  }

  private pickModel(e: MouseEvent) {
    const s = this.view.plugin.data.settings.ask;
    const menu = new Menu();
    for (const m of MODELS) {
      menu.addItem(it => it
        .setTitle(`${m.name}  ·  ${m.note}`)
        .setChecked(s.model === m.id)
        .onClick(() => this.setModel(m.id)));
    }
    menu.showAtMouseEvent(e);
  }

  private setModel(m: Model) {
    const s = this.view.plugin.data.settings.ask;
    if (s.model === m) return;
    s.model = m;
    this.view.plugin.save();
    this.drawModel();
    this.input.focus();
  }

  private get editMode(): EditMode {
    return this.view.plugin.data.settings.ask.editMode === 'review' ? 'review' : 'auto';
  }

  private pickEditMode(e: MouseEvent) {
    const menu = new Menu();
    for (const m of EDIT_MODES) {
      menu.addItem(it => it.setTitle(`${m.name}  ·  ${m.note}`).setChecked(this.editMode === m.id).onClick(() => {
        this.view.plugin.data.settings.ask.editMode = m.id;
        this.view.plugin.save();
        this.drawEditMode();
        this.input.focus();
      }));
    }
    menu.showAtMouseEvent(e);
  }

  private drawEditMode() {
    const m = EDIT_MODES.find(x => x.id === this.editMode) ?? EDIT_MODES[0];
    this.editModeNameEl.setText(m.name);
    this.editModeBtn.setAttr('title', m.note);
  }

  private pickScope(e: MouseEvent) {
    const menu = new Menu();
    for (const sc of SCOPES) {
      menu.addItem(it => it.setTitle(`${sc.name}  ·  ${sc.note}`).setChecked(this.mode === sc.id).onClick(() => this.setScope(sc.id)));
    }
    menu.showAtMouseEvent(e);
  }

  /** The same panel, asking about more or less: the thread for that reach opens. */
  private setScope(sc: Scope) {
    if (this.busy || this.mode === sc) return;
    const here = this.view.currentChapter();
    if (sc === 'chapter') {
      if (here) this.askChapter(here.path, here.heading, null);
    } else {
      this.askBook(sc, this.view.root, null);
    }
  }

  private drawScope() {
    this.el.toggleClass('is-passage', this.mode === 'passage');
    const sc = SCOPES.find(x => x.id === this.mode);
    this.scopeNameEl.setText(sc?.name ?? '');
    this.scopeBtn.setAttr('title', sc ? `${sc.note}. Click to change.` : '');
  }

  private setEditing(on: boolean) {
    this.editing = on;
    this.el.toggleClass('is-editing', on);
    this.editBtn.setAttr('aria-pressed', String(on));
    this.input.setAttr('placeholder', on ? 'Tell it what to change in the book…' : 'Ask anything about this…');
    this.hintEl.setText(on ? 'Enter to draft the change' : 'Enter to ask');
    this.input.focus();
  }

  /** The send button while a run goes: a stop button, lit, that ends it. */
  private running(on: boolean) {
    this.el.toggleClass('is-running', on);
    this.sendBtn.empty();
    setIcon(this.sendBtn, on ? 'square' : 'arrow-up');
    this.sendBtn.setAttr('aria-label', on ? 'Stop' : 'Ask');
  }

  private grow() {
    this.input.style.removeProperty('height');
    this.input.style.height = `${Math.min(140, this.input.scrollHeight)}px`;
  }

  // ── pointing at a chapter ───────────────────────────────────────────────

  /** The # being typed, if one is: everything after it up to the caret. */
  private hashQuery(): string | null {
    const caret = this.input.selectionStart ?? this.input.value.length;
    const m = /(?:^|\s)#([^\s#]*)$/.exec(this.input.value.slice(0, caret));
    return m ? m[1] : null;
  }

  private offerHeadings() {
    const h = this.here;
    const q = this.hashQuery();
    if (!h || q === null) { this.hidePicks(); return; }
    const want = q.toLowerCase();
    const all = this.view.headingsOf(h.passage.path);
    this.picked = all
      .map((x, i) => ({ text: x.text, page: this.view.pageNumberOf(h.passage.path, i) || 0 }))
      .filter(x => !want || x.text.toLowerCase().includes(want))
      .slice(0, 8);
    this.pickAt = 0;
    if (!this.picked.length) { this.hidePicks(); return; }
    this.picks.addClass('is-shown');
    this.drawPicks();
  }

  private drawPicks() {
    this.picks.empty();
    this.picked.forEach((p, i) => {
      const row = this.picks.createDiv({ cls: 'sb-ask-pick' + (i === this.pickAt ? ' is-on' : '') });
      row.createSpan({ cls: 'sb-ask-pick-t', text: p.text });
      if (p.page) row.createSpan({ cls: 'sb-ask-pick-p', text: String(p.page) });
      row.onmousedown = e => { e.preventDefault(); this.takeHeading(i); };
    });
  }

  private hidePicks() {
    this.picks.removeClass('is-shown');
    this.picks.empty();
    this.picked = [];
  }

  private takeHeading(i: number) {
    const pick = this.picked[i];
    if (!pick) return;
    const caret = this.input.selectionStart ?? this.input.value.length;
    const before = this.input.value.slice(0, caret).replace(/#[^\s#]*$/, '');
    const after = this.input.value.slice(caret);
    this.input.value = `${before}#${pick.text} ${after.replace(/^\s+/, '')}`;
    const at = before.length + pick.text.length + 2;
    this.input.setSelectionRange(at, at);
    this.hidePicks();
    this.grow();
    this.input.focus();
  }

  // ── what is attached ────────────────────────────────────────────────────

  // A dropped or chosen file is copied where the CLI can read it, so it works the same
  // whether it came from the vault, the desktop or the clipboard.
  private async take(files: File[]) {
    for (const f of files.slice(0, 4)) {
      const dir = tempDir();
      if (!dir) return;
      const path = joinPath(dir, 'studybook-ask', `${Date.now()}-${f.name.replace(/[^\w.-]+/g, '_')}`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (!writeFile(path, bytes)) continue;
      // An image is shown as itself from here on: in the chip before it is sent, and in
      // the message after. Drawn from the file in hand, not from a path on disk, because
      // a page cannot always read one.
      const url = f.type.startsWith('image/') || IMAGE.test(f.name) ? URL.createObjectURL(f) : undefined;
      if (url) this.shots.set(path, url);
      this.clips.push({ name: f.name, path, url });
    }
    this.picker.value = '';
    this.drawClips();
  }

  private drawClips() {
    this.clipsEl.empty();
    this.clipsEl.toggleClass('is-shown', this.clips.length > 0);
    this.ready();
    for (const c of this.clips) {
      const chip = this.clipsEl.createDiv({ cls: `sb-ask-chip${c.url ? ' is-img' : ''}` });
      if (c.url) {
        chip.createEl('img', { cls: 'sb-ask-chip-img', attr: { src: c.url, alt: c.name } });
      } else {
        setIcon(chip.createSpan({ cls: 'sb-ask-chip-i' }), 'file-text');
        chip.createSpan({ cls: 'sb-ask-chip-n', text: c.name });
      }
      const x = chip.createEl('button', { cls: 'sb-ask-chip-x', attr: { type: 'button', 'aria-label': `Remove ${c.name}` } });
      setIcon(x, 'x');
      x.onclick = () => { this.clips = this.clips.filter(o => o !== c); this.drawClips(); };
    }
  }

  // ── opening ─────────────────────────────────────────────────────────────

  /** Ask about a block: the whole callout, table, listing or diagram. */
  askBlock(el: HTMLElement, path: string) {
    this.mode = 'passage';
    this.plan = null; this.planTo = null;
    const p = passageFromBlock(el, path);
    if (p) this.askAbout(p, el);
  }

  /** Ask about the chapter in front of you, which may answer by changing it. */
  askChapter(path: string, heading: string, anchor: HTMLElement | null) {
    const bodies = this.bodiesOf(path);
    const file = path.split('/').pop()?.replace(/\.md$/, '') || path;
    // The ring goes round the chapter's own heading. Never round the page, and never
    // round the view: a line drawn there is a line drawn round everything.
    const head = heading
      ? bodies.flatMap(b => Array.from(b.querySelectorAll<HTMLElement>('.sb-heading'))).find(h => (h.textContent || '').trim() === heading.trim()) ?? null
      : null;
    const body = head?.closest<HTMLElement>('.sb-body') ?? bodies[0] ?? null;
    this.mode = 'chapter';
    this.plan = null; this.planTo = null;
    this.askAbout({
      path,
      quote: heading || file,
      prefix: '', suffix: '',
      heading,
      around: '',
      el: head || body || this.view.contentEl,
    }, anchor);
  }

  /**
   * Ask about the whole book, or every book. Nothing of it is pasted in: the agent is told
   * where the notes are and reads what the question needs.
   */
  askBook(scope: 'book' | 'all', root: string, anchor: HTMLElement | null) {
    this.mode = scope;
    this.bookRoot = scope === 'all' ? '' : root;
    this.plan = null; this.planTo = null;
    const name = scope === 'all'
      ? 'All books'
      : parseName(root.split('/').pop() || this.view.app.vault.getName()).title || root || this.view.app.vault.getName();
    this.askAbout({
      path: threadKey(scope, this.bookRoot),
      quote: name,
      prefix: '', suffix: '',
      heading: '',
      around: '',
      el: this.view.contentEl,
    }, anchor);
  }

  /** One box of a drawing, asked about by what it says. */
  askNode(path: string, text: string, around: string, anchor: HTMLElement | null) {
    this.mode = 'passage';
    this.plan = null; this.planTo = null;
    this.askAbout({
      path, quote: text, prefix: '', suffix: '',
      heading: anchor ? headingOf(anchor) : '',
      around,
      el: anchor || this.view.contentEl,
      diagram: true,
    }, anchor);
  }

  /** Ask about what is selected. */
  askSelection(path: string, body: HTMLElement, start: number, end: number, rect: DOMRect | null = null, line: HTMLElement | null = null) {
    this.mode = 'passage';
    this.plan = null; this.planTo = null;
    const text = bodyText(body);
    const w = snapToWords(text, start, end);
    const d = describe(text, w.start, w.end);
    // The line the words were selected in, taken from the selection itself. Counting
    // characters through the page to find it drifts as soon as there is a diagram above
    // (its labels are text to the DOM but not to the note), and the question then went
    // off with the wrong block: a flowchart instead of the sentence the word was in.
    const el = (line && body.contains(line) ? line : this.blockAt(body, w.start)) || body;
    this.askAbout({
      path, ...d,
      heading: headingOf(el),
      around: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1200),
      el,
      selection: true,
    }, rect);
  }

  private blockAt(body: HTMLElement, offset: number): HTMLElement | null {
    let pos = 0;
    for (const child of Array.from(body.children) as HTMLElement[]) {
      const len = (child.textContent || '').length;
      if (offset <= pos + len) return child;
      pos += len;
    }
    return null;
  }

  // `anchor` is the thing the bar should come out of: the button that was pressed, the
  // words that were selected, the dot in the margin. It is not the passage: asking about
  // a chapter from the toolbar must fly from the toolbar, not from the chapter's heading
  // halfway up the page.
  private askAbout(p: Passage, anchor: HTMLElement | DOMRect | null = null) {
    if (!AskBar.possible()) { new Notice('Asking only works in the desktop app.'); return; }
    if (!this.view.plugin.data.settings.ask.enabled) {
      new Notice('Turn on “Ask Claude” in StudyBook’s settings first.');
      return;
    }
    // One request at a time: while one runs in the background, asking again opens it.
    if (this.working) {
      new Notice('Claude is still on the last request. Here it is.');
      if (!this.open) this.show();
      return;
    }
    const now = Date.now();
    const existing = this.existingFor(p);
    const ask: Ask = existing || {
      id: newAskId(now), quote: p.quote, prefix: p.prefix, suffix: p.suffix,
      heading: p.heading, session: uuid(), turns: [], created: now, updated: now,
    };
    this.here = { passage: p, ask };
    this.changes = null;
    const el = anchor instanceof HTMLElement ? anchor : null;
    const rect = el ? el.getBoundingClientRect() : (anchor as DOMRect | null);
    this.from = { el: el ?? (rect ? null : p.el), rect: rect ?? p.el.getBoundingClientRect() };
    this.mark(p.el);
    this.show();
  }

  /** The text of a note on the pages in front: one body, or one per part of a note read
   *  in parts when two of them share the spread. */
  private bodiesOf(path: string): HTMLElement[] {
    return Array.from(this.view.contentEl.querySelectorAll<HTMLElement>(`.sb-viewport .sb-flow[data-path="${CSS.escape(path)}"] .sb-body`));
  }

  /** The thread already on these words, if there is one. */
  private existingFor(p: Passage): Ask | null {
    const list = this.view.plugin.data.asks[p.path] || [];
    const same = list.find(a => a.quote === p.quote);
    if (same) return same;
    for (const body of this.bodiesOf(p.path)) {
      const text = bodyText(body);
      const mine = locate(text, p);
      if (!mine) continue;
      for (const a of list) {
        const at = locate(text, a);
        if (at && at.start < mine.end && at.end > mine.start) return a;
      }
    }
    return null;
  }

  /** The thread on this passage, opened from the dot in the margin. */
  openThread(path: string, id: string) {
    const ask = (this.view.plugin.data.asks[path] || []).find(a => a.id === id);
    if (!ask) return;
    const bodies = this.bodiesOf(path);
    let body: HTMLElement | null = bodies[0] ?? null;
    let at: { start: number; end: number } | null = null;
    for (const b of bodies) {
      at = locate(bodyText(b), ask);
      if (at) { body = b; break; }
    }
    const el = (at && body ? this.blockAt(body, at.start) : null) || body;
    if (!el) return;
    this.here = {
      passage: {
        path, quote: ask.quote, prefix: ask.prefix, suffix: ask.suffix, heading: ask.heading,
        around: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1200), el,
      },
      ask,
    };
    const dot = this.view.contentEl.querySelector<HTMLElement>(`.sb-viewport [data-ask="${CSS.escape(id)}"]`);
    this.from = { el: dot || el, rect: (dot || el).getBoundingClientRect() };
    this.mark(el);
    this.show();
  }

  // Out of the words it was asked about: the bar starts the size of them, where they are,
  // and opens into its place at the foot of the book. Closing is the same walk backwards,
  // so it is clear what the answer belonged to.
  private startTransform(): string {
    // Asked for less motion: the panel only fades, from where it stands.
    if (stillness(this.el)) return 'translate(-50%, 0)';
    const rect = (this.from.el?.isConnected ? this.from.el.getBoundingClientRect() : null) || this.from.rect;
    const bar = this.el.getBoundingClientRect();
    if (!rect || !bar.width || !bar.height || (rect.width === 0 && rect.height === 0)) return 'translate(-50%, 26px) scale(0.92)';
    const dx = rect.left + rect.width / 2 - (bar.left + bar.width / 2);
    const dy = rect.top + rect.height / 2 - (bar.top + bar.height / 2);
    // Width and height are taken separately, so the panel starts as the button's own box
    // and grows into its own, rather than as a scaled-down picture of the panel.
    const sx = Math.max(0.04, Math.min(0.9, (rect.width || 120) / bar.width));
    const sy = Math.max(0.08, Math.min(0.9, (rect.height || 40) / bar.height));
    return `translate(-50%, 0) translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
  }

  private show() {
    const h = this.here;
    if (!h) return;
    this.titleEl.setText(h.passage.quote.replace(/\s+/g, ' ').trim().slice(0, 90));
    this.titleEl.setAttr('title', h.passage.quote);
    // The note as the book calls it: "001-Proton Clone" is a file name, not a chapter.
    const file = parseName(h.passage.path.split('/').pop() || '').title;
    // The chapter is already the title when the chapter is what is being asked about.
    const where = this.mode === 'book' ? ['The whole book']
      : this.mode === 'all' ? ['Every book on the shelf']
      : h.passage.heading && h.passage.heading.trim() !== h.passage.quote.trim()
        ? [h.passage.heading, file]
        : [file];
    this.whereEl.setText(where.filter(Boolean).join('  ·  ').slice(0, 70));
    this.drawScope();
    this.drawEditMode();
    this.drawShared();
    window.clearTimeout(this.leaveTimer);
    const fresh = !this.open;
    // It comes to rest just above the toolbar, wherever that is, and in the middle of the
    // desk the book lies on, so a docked sidebar does not push it off to one side.
    const host = this.view.contentEl.getBoundingClientRect();
    const bar = this.view.contentEl.querySelector('.sb-bar')?.getBoundingClientRect();
    const desk = this.view.contentEl.querySelector('.sb-desk')?.getBoundingClientRect();
    // It stands where the toolbar stands, because for as long as it is open the toolbar
    // is folded away: the panel is what the bar turned into.
    this.el.style.bottom = bar ? `${Math.round(host.bottom - bar.bottom)}px` : '';
    this.el.style.left = desk && desk.width > 80
      ? `${Math.round(desk.left - host.left + desk.width / 2)}px`
      : '';
    this.el.removeClass('is-leaving');
    this.el.toggleClass('is-editing', this.editing);
    this.drawModel();
    this.el.addClass('is-shown');
    this.el.closest('.sb-root')?.addClass('sb-asking');
    this.rested = false;
    this.view.askRested(false);
    this.view.askDone(false);
    this.drawThread();
    if (fresh) {
      // Placed over the words with no transition, then let go: the transition does the
      // growing, and the measurement happens while it is already laid out.
      this.el.addClass('is-flying');
      this.el.style.transform = this.startTransform();
      void this.el.offsetWidth;
      this.el.removeClass('is-flying');
      this.el.style.removeProperty('transform');
    }
    window.setTimeout(() => this.input.focus(), 30);
  }

  /** Folded into the toolbar, with the thread kept for when Ask is pressed again. */
  get kept(): boolean {
    return this.rested && !!this.here;
  }

  /** Back to the toolbar: the same walk back, but nothing is thrown away. */
  collapse() {
    if (!this.open) return;
    this.rested = true;
    this.hide(false);
  }

  close() {
    // A request still running is never thrown away by a click elsewhere or by Esc: the
    // panel folds into the toolbar and the work goes on. Stop is the stop button.
    if (this.busy && this.stopper) { this.collapse(); return; }
    this.rested = false;
    this.hide(true);
  }

  /** Whether a request is running, panel open or not. */
  get working(): boolean {
    return this.busy && !!this.stopper;
  }

  /** Pressing Ask on a folded thread: open it again, where it was left. */
  resume(): boolean {
    if (!this.kept) return false;
    this.show();
    return true;
  }

  private hide(forget: boolean) {
    if (!this.open) return;
    this.hidePicks();
    window.clearInterval(this.moodTimer);
    window.clearTimeout(this.leaveTimer);
    const back = this.startTransform();
    this.el.addClass('is-leaving');
    this.el.style.transform = back;
    if (forget) {
      this.here = null;
      this.input.value = '';
      this.clips = [];
      this.drawClips();
      this.grow();
    }
    // The mark stays until it has gone back in, so there is something to go back into.
    this.leaveTimer = window.setTimeout(() => {
      this.el.removeClass('is-shown');
      this.el.closest('.sb-root')?.removeClass('sb-asking');
      this.el.removeClass('is-leaving');
      this.el.style.removeProperty('transform');
      if (forget) {
        this.threadEl.empty();
        this.said();
        this.unmark();
      }
      this.view.askRested(this.kept);
    }, 300);
  }

  private mark(el: HTMLElement) {
    this.unmark();
    // A ring round the body or the view is a ring round the whole book: not that.
    if (el.hasClass('sb-body') || el.hasClass('sb-flow') || el.hasClass('sb-root') || el === this.view.contentEl) return;
    el.addClass('sb-ask-on');
    this.marked = el;
  }

  private unmark() {
    this.marked?.removeClass('sb-ask-on');
    this.marked = null;
  }

  // ── the thread ──────────────────────────────────────────────────────────

  private drawThread() {
    const h = this.here;
    this.threadEl.empty();
    window.clearInterval(this.moodTimer);
    if (!h) return;
    for (const [i, t] of h.ask.turns.entries()) {
      if (!t.a && this.busy) { this.drawThinking(t.q); continue; }
      this.drawSent(t.files);
      this.threadEl.createDiv({ cls: 'sb-ask-q' }).createSpan({ text: t.q });
      // Which side said it: a question is a bubble on the right, an answer is marked with
      // the star and set in its own column on the left. Without that the two sides are
      // the same grey text and a thread reads as one long paragraph.
      this.drawFrom();
      const a = this.threadEl.createDiv({ cls: 'sb-ask-a markdown-rendered' });
      // The answer comes as bullets, sometimes with a snippet: it is set as the note's own
      // text is set, so a list looks like a list and code looks like code.
      void MarkdownRenderer.render(this.view.app, t.a, a, h.passage.path, this.view);
      if (i === h.ask.turns.length - 1 && !this.busy) {
        if (this.changes) this.drawChanges(this.changes);
        if (this.plan) this.drawPlan(this.plan);
        // A change already drafted, made or let go: its line says so, and there is nothing
        // to save or to offer to make again.
        else if (t.kind !== 'edit') this.drawActions(t.a);
      }
    }
    this.threadEl.scrollTop = this.threadEl.scrollHeight;
    this.said();
  }

  /** What went with a question, over the question itself: a picture is shown as the
   *  picture, so the thread reads as what was actually sent. */
  private drawSent(files?: string[]) {
    if (!files?.length) return;
    const row = this.threadEl.createDiv({ cls: 'sb-ask-sent' });
    for (const path of files) {
      const name = path.split('/').pop()?.replace(/^\d+-/, '') || 'file';
      const url = this.shots.get(path) || (IMAGE.test(name) ? `file://${encodeURI(path)}` : '');
      if (url) {
        const img = row.createEl('img', { cls: 'sb-ask-sent-img', attr: { src: url, alt: name } });
        // A temporary file the system has since cleared out: its name, rather than a
        // broken picture.
        img.addEventListener('error', () => {
          img.remove();
          const chip = row.createDiv({ cls: 'sb-ask-chip' });
          setIcon(chip.createSpan({ cls: 'sb-ask-chip-i' }), 'image');
          chip.createSpan({ cls: 'sb-ask-chip-n', text: name });
        });
      } else {
        const chip = row.createDiv({ cls: 'sb-ask-chip' });
        setIcon(chip.createSpan({ cls: 'sb-ask-chip-i' }), 'file-text');
        chip.createSpan({ cls: 'sb-ask-chip-n', text: name });
      }
    }
  }

  /** Whether anything has been asked yet: an empty bar is one piece, head and field, with
   *  no rule across the middle of it. */
  private said() {
    this.el.toggleClass('has-thread', this.threadEl.childElementCount > 0);
  }

  /** The mark an answer begins with: the star in the gutter, and nothing written beside
   *  it. Which model answered is on the pill by the field; over the answer it is noise.
   *  Live while the answer is still coming, so the star breathes where it will stand. */
  private drawFrom(live = false) {
    const row = this.threadEl.createDiv({ cls: 'sb-ask-from' });
    sparkIcon(row.createDiv({ cls: `sb-ask-mark${live ? ' is-live' : ''}` }));
  }

  // Waiting has something to watch: the question stands, the star breathes beside the word
  // for what is being done, and three lines of paper fill in under it. It is the one thing
  // on the glass that moves, so it is light: a glow and a sheen, nothing spinning.
  private drawThinking(question: string) {
    this.el.addClass('has-thread');
    this.threadEl.createDiv({ cls: 'sb-ask-q' }).createSpan({ text: question });
    // Marked before it is written: the answer lands in the column the star is already in.
    this.drawFrom(true);
    this.drawKeepReading();
    if (this.editing) { this.drawDrafting(); return; }
    const wait = this.threadEl.createDiv({ cls: 'sb-ask-think' });
    const mood = wait.createDiv({ cls: 'sb-ask-mood' });
    const wide = this.mode === 'book' || this.mode === 'all';
    const word = mood.createSpan({ cls: 'sb-ask-word', text: wide ? 'finding the notes' : 'reading the passage' });
    const lines = wait.createDiv({ cls: 'sb-ask-skel' });
    for (const w of ['94%', '82%', '61%']) lines.createSpan().style.width = w;
    const says = wide
      ? ['finding the notes', 'reading what matters', 'thinking it through', 'writing it short']
      : ['reading the passage', 'thinking it through', 'checking the numbers', 'writing it short'];
    let n = 0;
    this.moodTimer = window.setInterval(() => {
      n = (n + 1) % says.length;
      word.setText(says[n]);
      // One word gives way to the next rather than cutting to it: the animation is
      // restarted by hand, because setting the same class again does nothing.
      word.removeClass('is-swap');
      void word.offsetWidth;
      word.addClass('is-swap');
    }, 2600);
  }

  /** A long request need not be watched: this folds the panel into the toolbar and the
   *  work goes on, with the Ask button saying when it is done. */
  private drawKeepReading() {
    const b = this.threadEl.createEl('button', { cls: 'sb-ask-act sb-ask-bg', attr: { type: 'button' } });
    setIcon(b.createSpan({ cls: 'sb-ask-act-i' }), 'book-open');
    b.createSpan({ text: 'Keep reading, it runs in the background' });
    b.onclick = () => this.collapse();
  }

  // Waiting for a change is not waiting for an answer, and it should not look like it.
  // What is coming is a card with words leaving the note and words arriving, so what
  // stands in for it is that card with its lines not written yet: the same frame, the
  // same two colours, filling in. When the real one arrives it takes its place rather
  // than appearing somewhere else.
  private drawDrafting() {
    const card = this.threadEl.createDiv({ cls: 'sb-edit sb-edit-wait' });
    const head = card.createDiv({ cls: 'sb-edit-head' });
    setIcon(head.createSpan({ cls: 'sb-edit-i' }), 'file-pen');
    const wide = this.mode === 'book' || this.mode === 'all';
    const word = head.createSpan({ cls: 'sb-edit-shape', text: wide ? 'finding the notes' : 'reading the chapter' });
    const dots = head.createSpan({ cls: 'sb-ask-dots' });
    for (let i = 0; i < 3; i++) dots.createSpan();
    const row = card.createDiv({ cls: 'sb-edit-row' });
    for (const [cls, w] of [['is-out', '88%'], ['is-out', '54%'], ['is-in', '92%'], ['is-in', '76%'], ['is-in', '47%']] as const) {
      row.createDiv({ cls: `sb-edit-ghost ${cls}` }).style.width = w;
    }
    // What it is doing, in its own words. It says what the work is, not how far along it
    // is: nothing here knows that, and a bar that guessed would be a lie.
    const says = wide
      ? ['finding the notes', 'reading what matters', 'making the change', 'checking it still fits']
      : ['reading the chapter', 'finding the words to change', 'writing the new version', 'checking it still fits'];
    let n = 0;
    this.moodTimer = window.setInterval(() => {
      n = (n + 1) % says.length;
      word.setText(says[n]);
    }, 2600);
  }

  private drawActions(answer: string) {
    const h = this.here;
    if (!h) return;
    // Asked to change the note with editing off, it answers by asking for it: one button,
    // which turns editing on and sends the same thing again as a change.
    const asked = h.ask.turns[h.ask.turns.length - 1]?.q || '';
    const last = h.ask.turns[h.ask.turns.length - 1];
    if (!this.editing && last?.kind !== 'chapter' && wantsEdit(asked)) {
      const ask = this.threadEl.createDiv({ cls: 'sb-ask-allow' });
      ask.createDiv({ cls: 'sb-ask-allow-t', text: this.editMode === 'auto'
        ? 'That is a change to the book. Allow editing and I will make it, with Undo after.'
        : 'That is a change to the book. Allow editing and I will make it, and show you the change before anything is written.' });
      const go = ask.createEl('button', { cls: 'sb-ask-act is-primary', attr: { type: 'button' } });
      setIcon(go.createSpan({ cls: 'sb-ask-act-i' }), 'file-pen');
      go.createSpan({ text: 'Allow editing and do it' });
      go.onclick = () => {
        this.setEditing(true);
        this.input.value = asked;
        this.ready();
        void this.send();
      };
    }
    const row = this.threadEl.createDiv({ cls: 'sb-ask-acts' });
    const act = (icon: string, label: string, run: () => void | Promise<void>) => {
      const b = row.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
      setIcon(b.createSpan({ cls: 'sb-ask-act-i' }), icon);
      b.createSpan({ text: label });
      b.onclick = () => void run();
      return b;
    };
    // What is wanted after an answer is almost always the same answer said another way:
    // shorter, or in the words an interview wants, or with something to hold on to. Each
    // chip asks for it in the thread the answer is already in, so nothing is explained
    // twice.
    const again = (icon: string, label: string, said: string) => {
      const b = act(icon, label, () => {
        this.input.value = said;
        this.ready();
        void this.send();
      });
      b.addClass('is-again');
    };
    again('minimize-2', 'In one line', 'Say that in one line.');
    again('mic', 'For an interview', 'Say that the way I would answer it in an interview: two sentences, spoken, no bullets.');
    again('lightbulb', 'Give an example', 'One concrete example of that, from this note\'s own subject, with real names and numbers.');
    act('copy', 'Copy', () => {
      void navigator.clipboard.writeText(answer);
      new Notice('Copied.');
    });
    // Keeping the answer is a quieter thing than asking again: the two live on, by their
    // marks alone, where they do not crowd the chips that shape the reply.
    const keep = (icon: string, label: string, run: () => void | Promise<void>) => {
      const b = row.createEl('button', { cls: 'sb-ask-act is-mark', attr: { type: 'button', 'aria-label': label, title: label } });
      setIcon(b.createSpan({ cls: 'sb-ask-act-i' }), icon);
      b.onclick = () => void run();
    };
    keep('sticky-note', 'Save as a note on these words', () => {
      this.view.plugin.keepAsNote(h.passage.path, { quote: h.passage.quote, prefix: h.passage.prefix, suffix: h.passage.suffix }, answer);
      new Notice('Saved as a note on these words.');
      this.view.refreshAnnotations(h.passage.path);
    });
    keep('file-pen', 'Put this in the notebook', () => this.putInNote(row));
  }

  // What the chapter would become: every change, the words out and the words in, and one
  // button to make it so. Nothing is written until that button is pressed.
  private drawPlan(plan: EditPlan) {
    if (plan.edits.length) this.drawEdits(plan);
    for (const ch of plan.chapters || []) this.drawChapter(plan, ch);
    if (plan.book) this.drawBookAsk(plan, plan.book.topic);
  }

  /** What is left of a plan once one part of it was taken or let go: nothing, or the rest. */
  private settle(plan: EditPlan) {
    this.plan = hasChange(plan) ? plan : null;
    if (!this.plan) this.planTo = null;
    this.drawThread();
  }

  /** A chapter of its own: its name, where it goes, the chapter as it will read, and one
   *  button to make the note. Nothing is written until it is pressed. */
  private drawChapter(plan: EditPlan, ch: NewChapter) {
    const h = this.here;
    if (!h) return;
    const card = this.threadEl.createDiv({ cls: 'sb-edit is-new' });
    const head = card.createDiv({ cls: 'sb-edit-head' });
    setIcon(head.createSpan({ cls: 'sb-edit-i' }), 'file-plus');
    head.createSpan({ cls: 'sb-edit-shape', text: `New chapter: ${ch.title}` });
    card.createDiv({ cls: 'sb-edit-where', text: ch.after ? `Read after ${ch.after.replace(/\.md$/i, '')}` : 'At the end of the book' });
    const md = card.createDiv({ cls: 'sb-edit-body is-preview' }).createDiv({ cls: 'sb-edit-md markdown-rendered' });
    void MarkdownRenderer.render(this.view.app, ch.text, md, h.passage.path, this.view);
    const acts = card.createDiv({ cls: 'sb-ask-acts' });
    const add = acts.createEl('button', { cls: 'sb-ask-act is-go', attr: { type: 'button' } });
    setIcon(add.createSpan({ cls: 'sb-ask-act-i' }), 'check');
    add.createSpan({ text: 'Add the chapter' });
    add.onclick = async () => {
      if (this.busy) return;
      this.busy = true;
      acts.addClass('is-busy');
      try {
        const file = await this.view.plugin.addChapter(h.passage.path, ch);
        // Opened on once the book is laid out again with it in; before that it has no pages.
        this.view.showOnceIn(file.path);
        new Notice(`${ch.title} is in the book.`);
        plan.chapters = (plan.chapters || []).filter(c => c !== ch);
      } catch (e) {
        new Notice(`StudyBook: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        this.busy = false;
        acts.removeClass('is-busy');
        this.settle(plan);
      }
    };
    const no = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
    setIcon(no.createSpan({ cls: 'sb-ask-act-i' }), 'x');
    no.createSpan({ text: 'Leave it' });
    no.onclick = () => { plan.chapters = (plan.chapters || []).filter(c => c !== ch); this.settle(plan); };
  }

  /** A whole new book: planned the way any book is, with them, starting from the topic. */
  private drawBookAsk(plan: EditPlan, topic: string) {
    const card = this.threadEl.createDiv({ cls: 'sb-edit is-new' });
    const head = card.createDiv({ cls: 'sb-edit-head' });
    setIcon(head.createSpan({ cls: 'sb-edit-i' }), 'book-plus');
    head.createSpan({ cls: 'sb-edit-shape', text: `New book: ${topic}` });
    const acts = card.createDiv({ cls: 'sb-ask-acts' });
    const go = acts.createEl('button', { cls: 'sb-ask-act is-go', attr: { type: 'button' } });
    setIcon(go.createSpan({ cls: 'sb-ask-act-i' }), 'check');
    go.createSpan({ text: 'Plan the book' });
    go.onclick = () => {
      this.view.plugin.newBook('', { wish: { topic }, why: {}, from: 'Asked for from the book' });
      plan.book = undefined;
      this.settle(plan);
    };
    const no = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
    setIcon(no.createSpan({ cls: 'sb-ask-act-i' }), 'x');
    no.createSpan({ text: 'Leave it' });
    no.onclick = () => { plan.book = undefined; this.settle(plan); };
  }

  private drawEdits(plan: EditPlan) {
    const h = this.here;
    if (!h) return;
    const card = this.threadEl.createDiv({ cls: 'sb-edit' });
    const head = card.createDiv({ cls: 'sb-edit-head' });
    setIcon(head.createSpan({ cls: 'sb-edit-i' }), 'file-pen');
    head.createSpan({ cls: 'sb-edit-shape', text: shapeOf(plan.edits) });
    // Set as the page will set it, or as the note holds it. A table written out as pipes
    // and dashes is not something anyone can say yes or no to; the same table drawn is.
    const seg = head.createDiv({ cls: 'sb-edit-seg', attr: { role: 'group', 'aria-label': 'How to show the change' } });
    const body = card.createDiv({ cls: 'sb-edit-body' });
    const draw = (preview: boolean) => {
      body.empty();
      body.toggleClass('is-preview', preview);
      for (const [i, e] of plan.edits.entries()) {
        const row = body.createDiv({ cls: 'sb-edit-row' });
        if (plan.edits.length > 1) row.createDiv({ cls: 'sb-edit-n', text: `${i + 1} of ${plan.edits.length}` });
        if (preview) this.drawBeforeAfter(row, e, h.passage.path);
        else this.drawRaw(row, e);
      }
    };
    for (const [label, preview] of [['Preview', true], ['Markdown', false]] as const) {
      const b = seg.createEl('button', { cls: 'sb-edit-segbtn', text: label, attr: { type: 'button' } });
      b.onclick = () => {
        Array.from(seg.children).forEach(c => c.toggleClass('is-on', c === b));
        draw(preview);
      };
      if (preview) b.addClass('is-on');
    }
    draw(true);
    const acts = card.createDiv({ cls: 'sb-ask-acts' });
    const apply = acts.createEl('button', { cls: 'sb-ask-act is-go', attr: { type: 'button' } });
    setIcon(apply.createSpan({ cls: 'sb-ask-act-i' }), 'check');
    apply.createSpan({ text: 'Change the note' });
    apply.onclick = () => void this.applyPlan(plan, acts);
    const no = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
    setIcon(no.createSpan({ cls: 'sb-ask-act-i' }), 'x');
    no.createSpan({ text: 'Leave it' });
    no.onclick = () => { plan.edits = []; this.settle(plan); };
  }

  /** One change, as the note reads now and as it would read. Removed words are shown
   *  struck through rather than redrawn, because what matters is that they go. */
  private drawBeforeAfter(row: HTMLElement, e: { find: string; replace: string }, path: string) {
    const side = (label: string, text: string, cls: string) => {
      const part = row.createDiv({ cls: `sb-edit-side ${cls}` });
      part.createDiv({ cls: 'sb-edit-label', text: label });
      const md = part.createDiv({ cls: 'sb-edit-md markdown-rendered' });
      void MarkdownRenderer.render(this.view.app, text, md, path, this.view);
    };
    side(e.replace.trim() ? 'Now' : 'Taken out', e.find, 'is-out');
    if (e.replace.trim()) side('After', e.replace, 'is-in');
  }

  /** The same change as the note holds it: the lines out, the lines in. */
  private drawRaw(row: HTMLElement, e: { find: string; replace: string }) {
    const lines = (s: string, cls: string, sign: string) => {
      const all = s.split('\n').filter(l => l.length);
      for (const l of all.slice(0, 8)) row.createDiv({ cls: `sb-edit-line ${cls}`, text: `${sign} ${l}` });
      if (all.length > 8) row.createDiv({ cls: `sb-edit-line ${cls} is-more`, text: `${sign} …${all.length - 8} more` });
    };
    lines(e.find, 'is-out', '−');
    lines(e.replace, 'is-in', '+');
  }

  private async applyPlan(plan: EditPlan, acts: HTMLElement) {
    const h = this.here;
    if (!h || this.busy) return;
    this.busy = true;
    acts.addClass('is-busy');
    try {
      const to = this.planTo;
      const r = await this.view.plugin.applyToNote(to ? to.path : h.passage.path, plan.edits);
      if (r.done.length) {
        // A chapter or a book offered with the change is still there to say yes to.
        plan.edits = [];
        this.plan = hasChange(plan) ? plan : null;
        if (!this.plan) this.planTo = null;
        const others = to ? to.used - 1 : 0;
        new Notice(r.missed.length
          ? `${r.done.length} change${r.done.length === 1 ? '' : 's'} made, ${r.missed.length} did not fit the ${to ? 'record' : 'note'} any more.`
          : to
            ? others > 0
              ? `${to.id} has it, and so do the ${others} other note${others === 1 ? '' : 's'} that read it.`
              : `${to.id} has it.`
            : 'The note has it.');
        // The page redraws itself when the file changes; the new words light up once it has.
        this.view.flashEdits(h.passage.path, r.done.map(e => e.replace));
      } else {
        new Notice('Those words are not in the note as it is now, so nothing was changed.');
      }
    } catch (e) {
      new Notice(`Could not change the note: ${(e as Error).message}`);
    } finally {
      this.busy = false;
      acts.removeClass('is-busy');
      this.drawThread();
    }
  }

  private tellDone(answer: string) {
    if (!answer) return;
    this.view.askDone(true);
    const waiting = this.changes && !this.changes.applied;
    const line = answer.replace(/[*`_#>-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 110);
    const n = new Notice(`Claude ${waiting ? 'has changes for you to look at' : 'is done'}: ${line}${line.length >= 110 ? '…' : ''}\nClick to open.`, 10_000);
    n.messageEl.addEventListener('click', () => { n.hide(); this.resume(); });
  }

  // ── changes that land in the vault ─────────────────────────────────────

  /** What a book-wide ask changed: written now (auto), or held for a yes (review). */
  private async land(list: Change[]) {
    if (this.editMode === 'review') { this.changes = { list, applied: false }; return; }
    const r = await this.view.plugin.applyChanges(list);
    this.changes = r.done.length ? { list: r.done, applied: true } : null;
    this.tellLanded(r.done.length, r.missed);
  }

  /** A plan for the note in front, made at once: its edits and any chapter it offered. A
   *  new book is still a card, because it is a conversation of its own. */
  private async landPlan(plan: EditPlan) {
    const h = this.here;
    if (!h) return;
    const made: Change[] = [];
    if (plan.edits.length) {
      const to = this.planTo;
      const path = to ? to.path : h.passage.path;
      const r = await this.view.plugin.applyTracked(path, plan.edits);
      if (r.change) made.push(r.change);
      if (r.missed.length) new Notice(`${r.missed.length} change${r.missed.length === 1 ? '' : 's'} did not fit the note any more, so ${r.missed.length === 1 ? 'it was' : 'they were'} left out.`);
      if (r.done.length) this.view.flashEdits(h.passage.path, r.done.map(e => e.replace));
      plan.edits = [];
    }
    for (const ch of plan.chapters || []) {
      try {
        const file = await this.view.plugin.addChapter(h.passage.path, ch);
        made.push({ path: file.path, before: null, after: ch.text });
      } catch (e) {
        new Notice(`StudyBook: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    plan.chapters = [];
    this.plan = hasChange(plan) ? plan : null;
    if (!this.plan) this.planTo = null;
    this.changes = made.length ? { list: made, applied: true } : null;
  }

  private tellLanded(done: number, missed: Change[]) {
    if (missed.length) {
      new Notice(`${done} note${done === 1 ? '' : 's'} changed. ${missed.length} ${missed.length === 1 ? 'was' : 'were'} left alone because ${missed.length === 1 ? 'it' : 'they'} changed while Claude worked: ${missed.map(c => this.nameOf(c.path)).join(', ')}.`);
    } else if (done) {
      new Notice(`${done} note${done === 1 ? '' : 's'} changed.`);
    }
  }

  private nameOf(path: string): string {
    return parseName(path.split('/').pop() || path).title || path;
  }

  /**
   * The notes a turn changed. Written: each one named, a look at what changed, and Undo.
   * In review: each one with its change, written or let go one at a time or all at once.
   */
  private drawChanges(state: { list: Change[]; applied: boolean }) {
    const card = this.threadEl.createDiv({ cls: 'sb-edit sb-changes' });
    const head = card.createDiv({ cls: 'sb-edit-head' });
    setIcon(head.createSpan({ cls: 'sb-edit-i' }), state.applied ? 'check' : 'file-pen');
    const n = state.list.length;
    head.createSpan({ cls: 'sb-edit-shape', text: state.applied
      ? `Changed ${n} note${n === 1 ? '' : 's'}`
      : `${n} note${n === 1 ? '' : 's'} to change` });
    const body = card.createDiv({ cls: 'sb-edit-body' });
    for (const c of state.list) {
      const row = body.createDiv({ cls: 'sb-edit-row' });
      const top = row.createDiv({ cls: 'sb-changes-file' });
      top.createSpan({ cls: 'sb-changes-name', text: `${c.before === null ? 'New: ' : ''}${this.nameOf(c.path)}`, attr: { title: c.path } });
      const diff = row.createDiv({ cls: 'sb-changes-diff' });
      const lines = c.before === null ? c.after.split('\n').map(text => ({ kind: 'in' as const, text })) : lineDiff(c.before, c.after);
      const shown = lines.slice(0, 40);
      for (const l of shown) {
        if (l.kind === 'gap') { diff.createDiv({ cls: 'sb-edit-line is-more', text: '…' }); continue; }
        const cls = l.kind === 'in' ? 'is-in' : l.kind === 'out' ? 'is-out' : 'is-same';
        diff.createDiv({ cls: `sb-edit-line ${cls}`, text: `${l.kind === 'in' ? '+' : l.kind === 'out' ? '\u2212' : ' '} ${l.text}` });
      }
      if (lines.length > shown.length) diff.createDiv({ cls: 'sb-edit-line is-more', text: `…${lines.length - shown.length} more lines` });
      // Written ones fold their change away; one waiting for a yes shows it.
      if (state.applied) {
        row.addClass('is-folded');
        top.onclick = () => row.toggleClass('is-folded', !row.hasClass('is-folded'));
      } else {
        const acts = row.createDiv({ cls: 'sb-ask-acts' });
        const yes = acts.createEl('button', { cls: 'sb-ask-act is-go', attr: { type: 'button' } });
        setIcon(yes.createSpan({ cls: 'sb-ask-act-i' }), 'check');
        yes.createSpan({ text: 'Write it' });
        yes.onclick = () => void this.writeSome(state, [c]);
        const no = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
        setIcon(no.createSpan({ cls: 'sb-ask-act-i' }), 'x');
        no.createSpan({ text: 'Leave it' });
        no.onclick = () => this.dropSome(state, [c]);
      }
    }
    const acts = card.createDiv({ cls: 'sb-ask-acts' });
    if (state.applied) {
      const undo = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
      setIcon(undo.createSpan({ cls: 'sb-ask-act-i' }), 'undo-2');
      undo.createSpan({ text: 'Undo' });
      undo.onclick = () => void this.undoLanded(state, acts);
    } else if (n > 1) {
      const all = acts.createEl('button', { cls: 'sb-ask-act is-go', attr: { type: 'button' } });
      setIcon(all.createSpan({ cls: 'sb-ask-act-i' }), 'check-check');
      all.createSpan({ text: 'Write all' });
      all.onclick = () => void this.writeSome(state, state.list.slice());
      const none = acts.createEl('button', { cls: 'sb-ask-act', attr: { type: 'button' } });
      setIcon(none.createSpan({ cls: 'sb-ask-act-i' }), 'x');
      none.createSpan({ text: 'Leave all' });
      none.onclick = () => this.dropSome(state, state.list.slice());
    }
  }

  private async writeSome(state: { list: Change[]; applied: boolean }, some: Change[]) {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this.view.plugin.applyChanges(some);
      this.tellLanded(r.done.length, r.missed);
      state.list = state.list.filter(c => !some.includes(c));
      if (!state.list.length) this.changes = null;
    } finally {
      this.busy = false;
      this.drawThread();
    }
  }

  private dropSome(state: { list: Change[]; applied: boolean }, some: Change[]) {
    state.list = state.list.filter(c => !some.includes(c));
    if (!state.list.length) this.changes = null;
    this.drawThread();
  }

  private async undoLanded(state: { list: Change[]; applied: boolean }, acts: HTMLElement) {
    const h = this.here;
    if (!h || this.busy) return;
    this.busy = true;
    acts.addClass('is-busy');
    try {
      const r = await this.view.plugin.undoChanges(state.list);
      new Notice(r.missed
        ? `Undone in ${r.done}. ${r.missed} ${r.missed === 1 ? 'note was' : 'notes were'} changed again since, so ${r.missed === 1 ? 'it was' : 'they were'} left as ${r.missed === 1 ? 'it is' : 'they are'}.`
        : 'Undone.');
      const last = h.ask.turns[h.ask.turns.length - 1];
      if (last) last.a += '\n\n*Undone.*';
      this.changes = null;
      this.view.plugin.saveAsk(h.passage.path, h.ask);
    } finally {
      this.busy = false;
      acts.removeClass('is-busy');
      this.drawThread();
    }
  }

  private async putInNote(row: HTMLElement) {
    const h = this.here;
    if (!h || this.busy) return;
    this.busy = true;
    row.addClass('is-busy');
    try {
      const gloss = await this.view.plugin.glossFor(h.ask);
      const ok = await confirm(
        this.view.app,
        'Write this into the note?',
        `${h.passage.path}\n\n\u2026${h.passage.quote.trim()} (${gloss})`,
        'Write it',
      );
      if (!ok) return;
      const done = await this.view.plugin.writeGloss(h.passage.path, h.ask, gloss);
      new Notice(done ? 'Written into the note.' : 'Could not find those exact words in the note, so nothing was changed.');
    } catch (e) {
      new Notice(`Claude: ${(e as Error).message}`);
    } finally {
      this.busy = false;
      row.removeClass('is-busy');
    }
  }

  /** The section the panel is about, as the book names it. */
  private headingHere(): string {
    const h = this.here;
    if (!h) return '';
    const here = this.view.currentChapter();
    return h.passage.heading || (here && here.path === h.passage.path ? here.heading : '');
  }

  /** Whether the section open is one the knowledge base holds, and who else reads it. */
  private sharedHere(): { path: string; id: string; field: string; used: number } | null {
    const h = this.here;
    if (this.mode === 'book' || this.mode === 'all') return null;
    return h ? this.view.sharedAt(h.passage.path, this.headingHere()) : null;
  }

  /**
   * Said in the panel's head, before anything is asked: these words are kept once and read
   * by every book that needs them, so a change here is a change there.
   */
  private drawShared() {
    const shared = this.sharedHere();
    this.sharedEl.empty();
    this.el.toggleClass('is-shared', !!shared);
    if (!shared) return;
    const others = shared.used - 1;
    this.sharedEl.setText(others > 0
      ? `Shared · ${shared.id} · also read by ${others} other note${others === 1 ? '' : 's'}`
      : `Shared · ${shared.id}`);
    this.sharedEl.setAttr('title',
      `These words live in the knowledge base, in ${shared.path}. A change asked for here is written there, and every book that reads it changes with it.`);
  }

  private async send() {
    const h = this.here;
    if (!h || this.busy) return;
    const q = this.input.value.trim();
    // Edit off means edit off. This used to turn the switch on by itself whenever what was
    // typed looked like an instruction, which is most of what gets typed in Hinglish
    // ("ise chhota karo", "explain karo"): with Edit off the note was still rewritten, and
    // the switch stayed on afterwards, so turning it off changed nothing. Asked for a
    // change with Edit off, the answer offers to make it and one button sends it again as
    // a change (see `drawActions`) — the reader is the one who turns it on.
    const clips = this.clips.map(c => c.path);
    const kept = this.clips;
    this.input.value = '';
    this.clips = [];
    this.drawClips();
    this.grow();
    this.busy = true;
    this.el.addClass('is-busy');
    const stopper = this.stopper = new AbortController();
    this.running(true);
    this.view.askWorking(true);
    this.changes = null;
    const kind = this.editing ? 'edit' : this.mode === 'passage' ? 'ask' : 'chapter';
    h.ask.turns.push({ q: q || 'What does this mean here?', a: '', t: Date.now(), files: clips.length ? clips : undefined, kind, model: this.view.plugin.data.settings.ask.model });
    this.drawThread();
    let image: string | null = null;
    try {
      if (this.mode === 'book' || this.mode === 'all') {
        const here = this.view.currentChapter() ?? undefined;
        const r = await this.view.plugin.runBook(this.mode, this.bookRoot, h.ask,
          q || (this.mode === 'all' ? 'What is on my shelf? One line a book.' : 'What is this book about, chapter by chapter?'),
          clips, this.editing, here, stopper.signal);
        h.ask.turns[h.ask.turns.length - 1].a = r.text;
        if (r.changes.length) await this.land(r.changes);
        else if (this.editing) h.ask.turns[h.ask.turns.length - 1].a += '\n\n*No note was changed.*';
      } else if (this.editing || this.mode === 'chapter') {
        const heading = this.headingHere();
        // Words selected in the book go with it: "iski jagah callout use karo" is about them.
        const selected = this.mode === 'chapter' ? '' : h.passage.quote;
        // A section the knowledge base holds is asked about, and changed, where it lives:
        // the record. Changing the book that reads it would only put a second copy back.
        const shared = this.sharedHere();
        this.planTo = shared ? { path: shared.path, id: shared.id, used: shared.used } : null;
        const r = shared
          ? await this.view.plugin.runChapter(shared.path, shared.field, h.ask, q || 'What is this chapter about?', clips, this.editing, selected, stopper.signal)
          : await this.view.plugin.runChapter(h.passage.path, heading, h.ask, q || 'What is this chapter about?', clips, this.editing, selected, stopper.signal);
        // A plan with nothing in it is an answer, not a change: its reason is shown as text.
        // And with Edit off there is no change to show at all, whatever came back: the
        // switch is the reader's, and a card offering to rewrite the note under it would
        // be the one thing they did not ask for. The line it came with is the answer, and
        // the actions under it offer to turn editing on and do it.
        this.plan = this.editing && hasChange(r.plan) ? r.plan : null;
        // Auto: the change is made now, and the thread offers Undo instead of a yes.
        if (this.plan && this.editMode === 'auto') await this.landPlan(this.plan);
        // A plan is kept as the line that says what it does, so the thread reads as a
        // conversation and not as a wall of json when it is opened again tomorrow.
        h.ask.turns[h.ask.turns.length - 1].a = r.plan ? r.plan.why : r.text;
      } else {
        // A question about a drawing always carries the drawing, whatever the setting
        // says: the words in a box mean little without the arrows around them.
        // A word in a line goes as words: the line says it exactly, and a picture of it
        // only gives the model something else to talk about.
        if ((this.view.plugin.data.settings.ask.screenshot && !h.passage.selection) || h.passage.diagram) {
          image = await shotOf(h.passage.el);
        }
        const answer = await this.view.plugin.runAsk(h.passage, h.ask, q, image, clips, stopper.signal);
        h.ask.turns[h.ask.turns.length - 1].a = answer;
      }
    } catch (e) {
      h.ask.turns.pop();
      if (wasStopped(e)) {
        // Stopped: the words go back in the field, to be changed and sent again.
        this.input.value = q;
        this.clips = kept;
        this.drawClips();
        this.grow();
        this.ready();
      } else {
        new Notice(`Claude: ${(e as Error).message}`);
      }
    } finally {
      this.busy = false;
      this.stopper = null;
      this.running(false);
      this.el.removeClass('is-busy');
      this.view.plugin.saveAsk(h.passage.path, h.ask);
      this.drawThread();
      this.view.refreshAsks(h.passage.path);
      this.view.askWorking(false);
      // Finished while folded away: the button says so, and a notice says what happened,
      // with a click on it opening the answer.
      if (!this.open && this.here === h) this.tellDone(h.ask.turns[h.ask.turns.length - 1]?.a || '');
    }
  }
}
