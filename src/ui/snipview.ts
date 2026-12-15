// A snippet full screen: the steps on the left, the code on the right.
//
// On the page the code is closed, so the reader writes it first. This is where they
// compare: the plan and the listing side by side, each scrolling on its own, the way a
// picture on the page opens to be read closely. On a narrow window the two are stacked.
//
// Blur and Copy sit in the code's bottom right corner. The code can be blurred, and peeked
// at only while Space is held, so one line can be checked without giving the rest away;
// the blur is kept while the app is open. There is no toolbar: the view closes with Esc or
// a click outside, and Ask comes from selecting something.
//
// Words selected in the steps get the book's selection bar: a colour highlights them on
// the page, Note writes a note on them there, Ask opens the book's own Ask card about them
// (blurred, it hints rather than shows). Lines selected in the code get the same bar with
// Ask alone.
// The listing is set the way Xcode sets it.

import { Component, MarkdownRenderer, Modal, Notice, setIcon, type App } from 'obsidian';
import { COLORS, type Color } from '../core/anchors.ts';
import { uuid } from '../core/ask.ts';
import type { CodeQuestion } from '../core/snippets.ts';
import { rangeOffsets } from './annotate.ts';
import { sparkIcon } from './ask.ts';
import { doneKey, wireDone, type MarkWords } from './snippets.ts';

/** Asks Claude one question about a snippet; a follow-up carries on the same session. */
export type AskCode = (q: CodeQuestion, session: string, resume: boolean) => Promise<string>;

/** What the reader chose last time, for the next snippet opened in this session. The code
 *  starts in the clear: the view is opened by asking to see the code. Blur is one press
 *  away (B) for practising. */
const kept = { blur: false };

/** While a snippet is open full screen the book's own floating bar is put away. */
const OPEN_CLASS = 'sb-snipview-open';

export class SnippetView extends Modal {
  private codePane!: HTMLElement;
  private blurBtn!: HTMLElement;
  private stepsHost!: HTMLElement;
  private steps!: HTMLElement;
  private selbar: HTMLElement | null = null;
  private input: HTMLTextAreaElement | null = null;
  private panel: HTMLElement | null = null;
  private askTitle: HTMLElement | null = null;
  private whereEl: HTMLElement | null = null;
  /** Words selected in the steps that the next question is about. */
  private about = '';
  private session = uuid();
  private asked = false;
  private busy = false;
  private md = new Component();
  private code = '';
  private unhook: Array<() => void> = [];
  /** Where the selection the bar is up for is: the steps, or the code. */
  private pickedIn: 'steps' | 'code' = 'steps';
  /** Whether the words the next question is about are code rather than steps. */
  private aboutCode = false;
  private leaving = 0;

  constructor(app: App, private plan: HTMLElement, private pre: HTMLElement, private lang: string,
    private heading: string, private ask?: AskCode, private ticked?: () => void, private mark?: MarkWords, private file = '') {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-viewer', 'sb-snipview');
    // Obsidian's own close cross is taken away, as the picture viewer does: Esc or a click
    // outside closes the view.
    this.containerEl.addClass('sb-snipview-shell');
    // Obsidian draws it in the container beside the modal, not in the modal itself.
    const dropCross = () => this.containerEl.querySelectorAll('.modal-close-button, .modal-header').forEach(el => el.remove());
    dropCross();
    window.requestAnimationFrame(dropCross);
    this.modalEl.doc.body.addClass(OPEN_CLASS);
    this.contentEl.empty();
    // The book's own root, so its Ask card and selection bar look here as they do there.
    this.contentEl.addClass('sb-root');
    // The book's own typeface, whichever is chosen: handwriting stays handwriting here.
    const book = this.plan.closest('.sb-root');
    for (const face of ['sb-font-serif', 'sb-font-hand']) this.contentEl.toggleClass(face, !!book?.hasClass(face));
    this.md.load();
    this.code = this.pre.querySelector('code')?.textContent || '';

    const split = this.contentEl.createDiv({ cls: 'sb-snipview-split' });

    const left = split.createDiv({ cls: 'sb-snipview-pane is-steps' });
    left.createDiv({ cls: 'sb-snipview-heading', text: this.heading, attr: { title: this.heading } });
    this.stepsHost = left.createDiv({ cls: 'sb-snipview-steps' });
    this.drawSteps();

    const right = split.createDiv({ cls: 'sb-snipview-pane is-code' });
    // The code's header: the file's name, the folder it lives in under it, quieter, and the
    // language as a small tag at the far end. Without a file named, the language alone.
    const label = right.createDiv({ cls: 'sb-snipview-label' });
    const langText = this.lang ? this.lang[0].toUpperCase() + this.lang.slice(1) : 'Code';
    const parts = this.file.split('/').filter(Boolean);
    const name = parts.pop();
    if (name) {
      label.addClass('has-file');
      const where = label.createDiv({ cls: 'sb-snipview-where', attr: { title: this.file } });
      where.createDiv({ cls: 'sb-snipview-fname', text: name });
      if (parts.length) where.createDiv({ cls: 'sb-snipview-fdir', text: parts.join(' / ') });
      label.createSpan({ cls: 'sb-snipview-lang', text: langText });
    } else label.createSpan({ text: langText });
    // While the code is blurred, the header says so and how to look: not a pill over the
    // code, which the header would slide over as the code scrolls.
    this.codePane = right.createDiv({ cls: 'sb-snipview-code' });
    // While the code is blurred, one line in the middle of it says so and says how to
    // look. It is built in the split rather than in the pane the code scrolls in, so it
    // stays in the middle of what is being looked at instead of scrolling off the top.
    const hint = split.createDiv({ cls: 'sb-snipview-hint' });
    setIcon(hint.createSpan({ cls: 'sb-snipview-hint-i' }), 'eye-off');
    hint.createSpan({ cls: 'sb-snipview-hint-t is-hidden', text: 'Write it yourself first \u00b7 hold Space to peek' });
    hint.createSpan({ cls: 'sb-snipview-hint-t is-peek', text: 'Peeking \u00b7 let go to hide' });

    // One row a line, its number beside it, so a long line wraps under itself and its
    // number stays with it: nothing in this view ever scrolls sideways.
    const source = this.pre.querySelector('code') ?? this.pre;
    const list = this.codePane.createDiv({ cls: 'sb-snipview-lines' });
    splitLines(source).forEach((line, i) => {
      const row = list.createDiv({ cls: 'sb-snipview-row' });
      row.createSpan({ cls: 'sb-snipview-num', text: String(i + 1), attr: { 'aria-hidden': 'true' } });
      const cell = row.createSpan({ cls: 'sb-snipview-line' });
      if (line.childNodes.length) cell.appendChild(line);
      else cell.setText('\u200b');
    });

    this.drawTools(split);
    // No toolbar: Ask comes from selecting words or lines, and the view closes with Esc.
    this.drawAsk();
    this.drawSelbar();
    this.apply();

    // Keys work anywhere but in the question box, where they are letters.
    const key = (k: string, fn: () => void) => this.scope.register([], k, () => {
      if (this.typing()) return true;
      fn();
      return false;
    });
    key('b', () => this.setBlur(!kept.blur));
    if (this.ask) key('/', () => this.showAsk(true));
    // Space held is a peek: the code shows while it is down and goes again when it is let go.
    key(' ', () => this.peek(true));
    // Let go anywhere, it ends: the key may come up with the focus outside the modal, and a
    // button that has the focus (Blur, just pressed) would otherwise take the Space as a
    // press of its own and turn the blur off. Leaving the window ends it too.
    const doc = this.modalEl.doc;
    const up = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !this.codePane.parentElement?.hasClass('is-peeking')) return;
      e.preventDefault();
      e.stopPropagation();
      this.peek(false);
    };
    const away = () => this.peek(false);
    doc.addEventListener('keyup', up, true);
    window.addEventListener('blur', away);
    this.unhook.push(() => { doc.removeEventListener('keyup', up, true); window.removeEventListener('blur', away); });
  }

  private typing(): boolean {
    const a = this.modalEl.doc.activeElement;
    return !!a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
  }

  /**
   * The steps, copied from the page. Every button in them belongs to the page and does
   * nothing here, so none come along but the part numbers, which are ticks and work here as
   * there. Anything else is hidden rather than taken out, so the words are the page's words
   * one for one and a place in them is a place on the page.
   */
  private drawSteps() {
    const pane = this.stepsHost.parentElement;
    const scroll = pane?.scrollTop ?? 0;
    const plan = (this.livePlan() ?? this.plan).cloneNode(true) as HTMLElement;
    plan.querySelectorAll('button:not(.sb-snip-num, .sb-step-info)').forEach(el => el.remove());
    // The info buttons open the reason here too; the code is on the right already. As on
    // the page, the whole instruction opens it.
    for (const btn of Array.from(plan.querySelectorAll<HTMLElement>('.sb-step-info'))) {
      const row = btn.closest<HTMLElement>('.sb-step');
      if (!row) continue;
      const note = row.hasClass('sb-snip-label') ? row.closest('.sb-snip-part')?.querySelector<HTMLElement>(':scope > .sb-step-note') : row.querySelector<HTMLElement>(':scope > .sb-step-note');
      if (!note) continue;
      const toggle = () => {
        const open = !note.hasClass('is-open');
        note.toggleClass('is-open', open);
        btn.toggleClass('is-open', open);
        row.toggleClass('is-open', open);
      };
      btn.onclick = e => { e.stopPropagation(); toggle(); };
      if (row.tagName === 'LI') {
        row.addEventListener('click', e => {
          const t = e.target as HTMLElement;
          if (t.closest('a, button, .sb-step-note')) return;
          if ((row.win.getSelection()?.toString() || '').trim()) return;
          e.stopPropagation();
          toggle();
        });
      }
    }
    this.stepsHost.empty();
    this.stepsHost.appendChild(plan);
    this.steps = plan;
    wireDone(plan, this.app, this.code, this.ticked);
    if (pane) pane.scrollTop = scroll;
  }

  /** The steps as they are on the page now: the page is drawn afresh after a highlight. */
  private livePlan(): HTMLElement | null {
    if (this.plan.isConnected) return this.plan;
    const key = doneKey(this.code);
    const found = Array.from(this.modalEl.doc.querySelectorAll<HTMLElement>(`.sb-flow .sb-body .sb-snip-plan[data-sb-snip="${key}"]`));
    const live = found.find(el => el.isConnected) ?? null;
    if (live) this.plan = live;
    return live;
  }

  /** Blur and Copy, in the code's bottom right corner. */
  private drawTools(parent: HTMLElement) {
    const tools = parent.createDiv({ cls: 'sb-snipview-tools' });
    const tool = (icon: string, label: string, fn: () => void) => {
      const b = tools.createEl('button', { cls: 'sb-snipview-barbtn', attr: { type: 'button', 'aria-label': label } });
      setIcon(b, icon);
      // Pressed with the mouse it does not keep the focus: Space is the peek, not a press.
      b.onmousedown = e => e.preventDefault();
      b.onclick = fn;
      return b;
    };
    this.blurBtn = tool('eye-off', 'Blur the code to practise again (B). Hold Space to peek.', () => this.setBlur(!kept.blur));
    const copy = tool('copy', 'Copy the code', () => {
      void navigator.clipboard.writeText(this.code).then(() => {
        setIcon(copy, 'check');
        new Notice('Code copied');
        window.setTimeout(() => setIcon(copy, 'copy'), 1400);
      });
    });
  }

  /** The book's own Ask card: what it is about at its head, the thread, and the field. */
  private drawAsk() {
    if (!this.ask) return;
    const panel = this.contentEl.createDiv({ cls: 'sb-ask sb-snipview-ask' });
    const head = panel.createDiv({ cls: 'sb-ask-head' });
    sparkIcon(head.createDiv({ cls: 'sb-ask-spark' }));
    const names = head.createDiv({ cls: 'sb-ask-names' });
    this.askTitle = names.createDiv({ cls: 'sb-ask-quote' });
    this.whereEl = names.createDiv({ cls: 'sb-ask-where' });
    const shut = head.createEl('button', { cls: 'sb-ask-x', attr: { type: 'button', 'aria-label': 'Close' } });
    setIcon(shut, 'x');
    shut.onclick = () => this.showAsk(false);

    const thread = panel.createDiv({ cls: 'sb-ask-thread' });
    const foot = panel.createDiv({ cls: 'sb-ask-foot' });
    const chips = foot.createDiv({ cls: 'sb-snipview-chips' });
    const box = foot.createDiv({ cls: 'sb-ask-box' });
    const input = box.createEl('textarea', { cls: 'sb-ask-input', attr: { rows: '1', placeholder: 'Ask anything about this code\u2026' } });
    const tools = box.createDiv({ cls: 'sb-ask-tools' });
    tools.createDiv({ cls: 'sb-ask-hint', text: 'Enter to ask' });
    const send = tools.createEl('button', { cls: 'sb-ask-send', attr: { type: 'button', 'aria-label': 'Ask' } });
    setIcon(send, 'arrow-up');
    this.panel = panel;
    this.input = input;

    const steps = (this.plan.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    const go = () => {
      const question = input.value.trim();
      if (!question || this.busy || !this.ask) return;
      const about = this.about;
      const aboutCode = this.aboutCode;
      panel.addClass('has-thread');
      thread.createDiv({ cls: 'sb-ask-q' }).createSpan({ text: about ? `\u201c${clip(about.replace(/\s+/g, ' '))}\u201d  ${question}` : question });
      const from = thread.createDiv({ cls: 'sb-ask-from' });
      const star = from.createDiv({ cls: 'sb-ask-mark is-live' });
      sparkIcon(star);
      const wait = thread.createDiv({ cls: 'sb-ask-think' });
      wait.createDiv({ cls: 'sb-ask-mood' }).createSpan({ cls: 'sb-ask-word', text: 'reading the code' });
      const lines = wait.createDiv({ cls: 'sb-ask-skel' });
      for (const w of ['88%', '64%']) lines.createSpan().setCssProps({ width: w });
      thread.scrollTop = thread.scrollHeight;
      input.value = '';
      panel.removeClass('is-ready');
      this.busy = true;
      panel.addClass('is-busy');
      const resume = this.asked;
      this.asked = true;
      this.ask({ lang: this.lang, code: this.code, steps, heading: this.heading, question, practising: kept.blur, about, aboutCode }, this.session, resume)
        .then(answer => {
          wait.remove();
          const a = thread.createDiv({ cls: 'sb-ask-a markdown-rendered' });
          if (!answer.trim()) { a.addClass('is-bad'); a.setText('The answer came back empty. Try asking again.'); return; }
          void MarkdownRenderer.render(this.app, answer, a, '', this.md);
        })
        .catch((e: unknown) => {
          wait.remove();
          thread.createDiv({ cls: 'sb-ask-a is-bad', text: (e as Error)?.message || 'That could not be answered.' });
          if (!resume) this.asked = false;
        })
        .finally(() => {
          star.removeClass('is-live');
          this.busy = false;
          panel.removeClass('is-busy');
          thread.scrollTop = thread.scrollHeight;
        });
      // The words were what that one question was about; the next is about the code.
      this.setAbout('');
    };
    // A few questions to start from, one tap each.
    for (const q of ['What does each line do?', 'Why is it written this way?', 'Give me a hint for the next step']) {
      const chip = chips.createEl('button', { cls: 'sb-snipview-chip', text: q, attr: { type: 'button' } });
      chip.onclick = () => { input.value = q; go(); };
    }
    send.onclick = go;
    input.addEventListener('input', () => panel.toggleClass('is-ready', !!input.value.trim()));
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.showAsk(false); }
    });
    this.setAbout('');
  }

  /** What the card is about: the words selected, or the code as a whole. */
  private setAbout(text: string, code = this.aboutCode) {
    // Code keeps its lines; words of the steps are one line.
    this.aboutCode = code && !!text.trim();
    this.about = code ? text.replace(/^\n+|\s+$/g, '') : text.replace(/\s+/g, ' ').trim();
    this.askTitle?.setText(this.about ? `\u201c${clip(this.about.replace(/\s+/g, ' '))}\u201d` : 'Ask about this code');
    this.whereEl?.setText([this.heading, kept.blur ? 'Hints only' : ''].filter(Boolean).join('  \u00b7  '));
  }

  /** The card grows up out of the toolbar it replaces, and sinks back into it. */
  private showAsk(on: boolean) {
    const panel = this.panel;
    if (!panel) return;
    window.clearTimeout(this.leaving);
    if (on) {
      panel.removeClass('is-leaving');
      panel.addClass('is-shown');
      this.contentEl.addClass('is-asking');
      this.input?.focus();
      return;
    }
    if (!panel.hasClass('is-shown')) return;
    panel.addClass('is-leaving');
    this.contentEl.removeClass('is-asking');
    this.leaving = window.setTimeout(() => panel.removeClass('is-shown', 'is-leaving'), 200);
  }

  /**
   * The book's selection bar, for words selected in the steps: the five colours, Note and
   * Ask. A colour or a note is made on the page itself, where the words really are; the
   * steps here are then copied again, so the highlight shows here too.
   */
  private drawSelbar() {
    const bar = this.contentEl.createDiv({ cls: 'sb-selbar' });
    this.selbar = bar;
    const hold = (b: HTMLElement) => { b.onmousedown = e => e.preventDefault(); };
    if (this.mark) {
      for (const c of COLORS) {
        const dot = bar.createEl('button', { cls: `sb-selbar-color sb-c-${c}`, attr: { type: 'button', 'aria-label': `Highlight ${c}` } });
        hold(dot);
        dot.onclick = () => this.markSelection(c);
      }
      bar.createDiv({ cls: 'sb-selbar-sep' });
      const note = bar.createEl('button', { cls: 'sb-selbar-note', attr: { type: 'button' } });
      setIcon(note.createSpan(), 'sticky-note');
      note.createSpan({ text: 'Note' });
      hold(note);
      note.onclick = () => this.markSelection('note');
    }
    if (this.ask) {
      const ask = bar.createEl('button', { cls: 'sb-selbar-note sb-selbar-ask', attr: { type: 'button' } });
      sparkIcon(ask.createSpan());
      ask.createSpan({ text: 'Ask' });
      hold(ask);
      ask.onclick = () => {
        const range = this.pickedRange();
        const text = range ? this.textOf(range) : '';
        this.hideSelbar(true);
        this.setAbout(text, this.pickedIn === 'code');
        this.showAsk(true);
      };
    }
    if (!bar.childElementCount) return;

    // Watched on the whole document: a drag often ends past the last word, in the pane's
    // margin or outside the view, and the selection is no less made for that.
    const doc = this.modalEl.doc;
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => this.selectionChanged(), 30);
    };
    const away = (e: Event) => { if (!bar.contains(e.target as Node)) this.hideSelbar(false); };
    // The selection itself is watched as well as the mouse: an event the app stops on its
    // way down never reaches here, but a selection that changed always says so.
    doc.addEventListener('mouseup', check, true);
    doc.addEventListener('keyup', check, true);
    doc.addEventListener('selectionchange', check);
    doc.addEventListener('mousedown', away, true);
    this.stepsHost.parentElement?.addEventListener('scroll', () => this.hideSelbar(false));
    this.unhook.push(() => {
      window.clearTimeout(timer);
      doc.removeEventListener('mouseup', check, true);
      doc.removeEventListener('keyup', check, true);
      doc.removeEventListener('selectionchange', check);
      doc.removeEventListener('mousedown', away, true);
    });
  }

  /** The selection, cut to the words of the steps in it. */
  private pickedRange(): Range | null {
    const sel = this.modalEl.doc.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0).cloneRange();
    // Words of the steps, or lines of the code: each is cut to itself, so a drag that began
    // on the heading or ran past the last line still counts.
    for (const [el, which] of [[this.steps, 'steps'], [this.codePane, 'code']] as const) {
      if (!range.intersectsNode(el)) continue;
      if (!el.contains(range.startContainer)) range.setStart(el, 0);
      if (!el.contains(range.endContainer)) range.setEnd(el, el.childNodes.length);
      this.pickedIn = which;
      return this.textOf(range).trim() ? range : null;
    }
    return null;
  }

  /** What was selected, as it reads: in the code, without the line numbers beside it. */
  private textOf(range: Range): string {
    if (this.pickedIn !== 'code') return range.toString();
    const copy = range.cloneContents();
    copy.querySelectorAll('.sb-snipview-num').forEach(n => n.remove());
    const rows = copy.querySelectorAll('.sb-snipview-row');
    if (!rows.length) return copy.textContent || '';
    return Array.from(rows).map(r => r.textContent || '').join('\n');
  }

  private selectionChanged() {
    const bar = this.selbar;
    const range = this.pickedRange();
    if (!bar || !range || (this.pickedIn === 'code' && !this.ask)) { this.hideSelbar(false); return; }
    // Code cannot be highlighted on the page: over the code the bar only asks.
    bar.toggleClass('is-code', this.pickedIn === 'code');
    // Centred over what is selected, just above its first line: the selection's own box,
    // not counting the slivers a range has at a line's very start or end.
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 2 && r.height > 4);
    const box = rects.length ? {
      left: Math.min(...rects.map(r => r.left)),
      right: Math.max(...rects.map(r => r.right)),
      top: Math.min(...rects.map(r => r.top)),
      bottom: Math.max(...rects.map(r => r.bottom)),
    } : range.getBoundingClientRect();
    const host = this.contentEl.getBoundingClientRect();
    bar.addClass('is-shown');
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    let top = box.top - host.top - bh - 8;
    if (top < 6) top = box.bottom - host.top + 8;
    const left = Math.max(8, Math.min(host.width - bw - 8, (box.left + box.right) / 2 - host.left - bw / 2));
    bar.setCssProps({ top: `${top}px`, left: `${left}px` });
  }

  private hideSelbar(clear: boolean) {
    this.selbar?.removeClass('is-shown');
    if (clear) this.modalEl.doc.getSelection()?.removeAllRanges();
  }

  /** The selected words, as places in the page's own text. */
  private where(range: Range): { body: HTMLElement; start: number; end: number } | null {
    const live = this.livePlan();
    const body = live?.closest<HTMLElement>('.sb-flow .sb-body');
    if (!live || !body) return null;
    const whole = this.modalEl.doc.createRange();
    whole.selectNodeContents(live);
    const base = rangeOffsets(body, whole);
    const inner = rangeOffsets(this.steps, range);
    if (!base || !inner) return null;
    return { body, start: base.start + inner.start, end: base.start + inner.end };
  }

  private markSelection(how: Color | 'note') {
    const range = this.pickedRange();
    if (this.pickedIn === 'code') return;
    const at = range && this.where(range);
    this.hideSelbar(true);
    if (!at || !this.mark) {
      new Notice('StudyBook: those words could not be found on the page.');
      return;
    }
    if (how === 'note') {
      // A note is written in its card on the page, beside the words: the view makes way.
      this.close();
      window.setTimeout(() => this.mark?.(at, 'note'), 60);
      return;
    }
    this.mark(at, how);
    window.setTimeout(() => this.drawSteps(), 120);
  }

  private setBlur(on: boolean) {
    kept.blur = on;
    this.apply();
  }

  private peek(on: boolean) {
    const pane = this.codePane.parentElement;
    pane?.toggleClass('is-peeking', on);
    // The hint is the split's own child, so the split is told as well.
    pane?.parentElement?.toggleClass('is-peeking', on);
  }

  private apply() {
    const pane = this.codePane.parentElement!;
    pane.toggleClass('is-blurred', kept.blur);
    pane.parentElement?.toggleClass('is-blurred', kept.blur);
    this.blurBtn.toggleClass('is-on', kept.blur);
    this.setAbout(this.about);
  }

  onClose() {
    this.modalEl.doc.body.removeClass(OPEN_CLASS);
    this.unhook.forEach(f => f());
    this.md.unload();
    this.contentEl.empty();
  }
}

/** Words quoted in a line: the start of them, when there are many. */
function clip(text: string): string {
  return text.length > 80 ? `${text.slice(0, 78).trimEnd()}\u2026` : text;
}

/**
 * The highlighted listing cut into its lines. The colours are spans, and a span can run
 * over a line break (a long comment, a string), so each piece of text is copied out under
 * a copy of every span it sits in, and a new line starts at every break.
 */
export function splitLines(code: Element): DocumentFragment[] {
  const doc = code.ownerDocument;
  const lines: DocumentFragment[] = [doc.createDocumentFragment()];
  const walk = (node: Node, wrap: Element[]) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent || '').split('\n');
      parts.forEach((part, i) => {
        if (i > 0) lines.push(doc.createDocumentFragment());
        if (!part) return;
        let leaf: Node = doc.createTextNode(part);
        for (let w = wrap.length - 1; w >= 0; w--) {
          const shell = wrap[w].cloneNode(false);
          shell.appendChild(leaf);
          leaf = shell;
        }
        lines[lines.length - 1].appendChild(leaf);
      });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.classList.contains('copy-code-button')) return;
    for (const child of Array.from(el.childNodes)) walk(child, el === code ? wrap : [...wrap, el]);
  };
  walk(code, []);
  // The fence's last line break leaves one empty line at the end; it is not a line.
  if (lines.length > 1 && !lines[lines.length - 1].childNodes.length) lines.pop();
  return lines;
}
