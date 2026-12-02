// A new book, made in the library.
//
// Three stages in one window, because they are one thought: what the book is about and how
// you want to study it, then the plan that came back, then the making of it. Nothing is
// written until the plan is on the screen and the button under it is pressed — the plugin
// creates files here, and that is the one place in StudyBook where it does.
//
// A book can also start from notes that already exist: a folder on this machine with a
// README and a docs folder in it, say. Then there is no plan to agree with, because
// nothing is being invented — the notes are copied in, in the order their own folders put
// them, and never changed.

import { Modal, Notice, Platform, setIcon, type App } from 'obsidian';
import { baseName, canImport, chooseFolder, isFolder, scanFolder, type Scan } from '../core/disk.ts';
import {
  bookFolder, noteCount, safeName, type BookKind, type BookPlan, type BookWish,
} from '../core/newbook.ts';
import type StudyBookPlugin from '../main.ts';

type Stage = 'wish' | 'plan' | 'making';

const LENGTHS: Array<[BookWish['length'], string, string]> = [
  ['short', 'Short', 'A weekend'],
  ['normal', 'Normal', 'A term'],
  ['deep', 'Deep', 'The whole subject'],
];
const DEPTHS: Array<[BookWish['depth'], string, string]> = [
  ['overview', 'Overview', 'The shape of it'],
  ['theory', 'Theory', 'Why it works'],
  ['interview', 'Interview', 'What gets asked'],
  ['practical', 'Practical', 'How it is done'],
];
const STYLES: Array<[BookWish['style'], string, string]> = [
  ['plain', 'Plain', 'Prose, no padding'],
  ['examples', 'Examples', 'Example first, rule after'],
  ['visual', 'Visual', 'Diagrams where they help'],
];
// What the book is, which is the paper it is read on. Kept with the book, so it can be
// changed afterwards from the book's own menu without changing any other book.
const KINDS: Array<[BookKind, string, string]> = [
  ['notes', 'Notebook', 'Handwriting, spiral pad'],
  ['textbook', 'Textbook', 'Serif, sewn spine'],
  ['plain', 'Plain', 'The app\u2019s own type'],
];

export class NewBookModal extends Modal {
  private stage: Stage = 'wish';
  private wish: BookWish = {
    topic: '', name: '', kind: 'notes',
    length: 'normal', depth: 'theory', style: 'plain', web: false, write: true,
  };
  private parent: string;
  private plan: BookPlan | null = null;
  private busy = false;
  /** The folder a book is being brought in from, and what was found in it. */
  private from = '';
  private scan: Scan | null = null;
  private typing = false;
  private madeAt: string | null = null;
  private steps: string[] = [];

  constructor(app: App, private plugin: StudyBookPlugin, parent = '') {
    super(app);
    this.parent = parent;
  }

  onOpen() {
    this.modalEl.addClass('sb-new-modal');
    this.contentEl.addClass('sb-root', 'sb-new');
    this.draw();
  }

  onClose() {
    this.contentEl.empty();
  }

  private draw() {
    const el = this.contentEl;
    el.empty();
    if (this.stage === 'wish') this.drawWish(el);
    else if (this.stage === 'plan') this.drawPlan(el);
    else this.drawMaking(el);
  }

  // ── what the book is, and how it should be studied ────────────────────────

  private drawWish(el: HTMLElement) {
    el.createDiv({ cls: 'sb-new-title', text: 'A new book' });
    el.createDiv({
      cls: 'sb-new-sub',
      text: this.scan
        ? 'Made from the notes in that folder, in the order their own folders put them.'
        : 'Say what it is about. The chapters come back as a plan before anything is written.',
    });

    const field = el.createDiv({ cls: 'sb-new-field' });
    if (this.scan) field.hide();
    const topic = field.createEl('textarea', {
      cls: 'sb-new-topic',
      attr: { rows: '2', placeholder: 'SwiftUI state \u2014 or: everything I need for the iOS interview' },
    });
    topic.value = this.wish.topic;
    topic.addEventListener('input', () => {
      this.wish.topic = topic.value;
      el.toggleClass('is-ready', !!topic.value.trim());
    });
    window.setTimeout(() => topic.focus(), 20);

    if (this.canBring()) this.bringIn(el);

    // What it is to read is the one choice worth making every time, so it is the only one
    // on the way in. The rest have answers that are right for most books, and they are
    // under "More" for the book where they are not.
    this.row(el, 'Paper', KINDS, this.wish.kind, v => { this.wish.kind = v; });

    const can = this.plugin.canAsk() && !this.scan;
    if (can) {
      this.toggle(el, 'Write the notes too', 'Each note is drafted. Off, the notes are made as headings for you to fill in.', this.wish.write, v => { this.wish.write = v; });
    } else if (!this.scan) {
      el.createDiv({ cls: 'sb-new-note', text: 'The Claude CLI is not on this machine, so the book is made as empty chapters you write yourself.' });
    }

    if (can) this.more(el);

    const acts = el.createDiv({ cls: 'sb-new-acts' });
    if (this.scan) {
      this.button(acts, 'Start again', false, () => { this.forget(); });
      this.button(acts, `Bring in ${this.scan.files.length} ${this.scan.files.length === 1 ? 'note' : 'notes'}`, true, () => void this.bring());
      return;
    }
    this.button(acts, 'Make it empty', false, () => void this.makeEmpty());
    if (can) this.button(acts, 'Plan it', true, () => void this.askForPlan());
  }

  /** Only where there is a disk to read and a dialogue to ask with. */
  private canBring(): boolean {
    return !Platform.isMobile && canImport();
  }

  // Notes that already exist: the folder, what is in it, and what it will be called. Shown
  // as one line until a folder is chosen, so it costs nothing to ignore.
  private bringIn(el: HTMLElement) {
    const scan = this.scan;
    if (!scan) {
      const ask = el.createEl('button', { cls: 'sb-new-reveal', attr: { type: 'button' } });
      const ic = ask.createSpan({ cls: 'sb-new-chev is-still' });
      setIcon(ic, 'folder-open');
      ask.createSpan({ text: 'Bring in notes I already have' });
      ask.onclick = () => this.pickFolder();
      if (this.typing) this.typePath(el);
      return;
    }

    const card = el.createDiv({ cls: 'sb-new-from' });
    const icon = card.createDiv({ cls: 'sb-new-from-i' });
    setIcon(icon, 'folder-open');
    const words = card.createDiv({ cls: 'sb-new-from-w' });
    words.createDiv({ cls: 'sb-new-from-t', text: baseName(this.from) });
    const folders = new Set(scan.files.map(f => (f.rel.includes('/') ? f.rel.slice(0, f.rel.lastIndexOf('/')) : ''))).size;
    const bits = [`${scan.files.length} ${scan.files.length === 1 ? 'note' : 'notes'}`];
    if (folders > 1) bits.push(`${folders} folders`);
    if (scan.skipped) bits.push(`${scan.skipped} other ${scan.skipped === 1 ? 'file' : 'files'} left out`);
    words.createDiv({ cls: 'sb-new-from-h', text: bits.join(' \u00b7 ') });
    const change = card.createEl('button', { cls: 'sb-new-from-x', attr: { type: 'button', 'aria-label': 'Choose another folder' } });
    setIcon(change, 'refresh-cw');
    change.onclick = () => this.pickFolder();

    const named = el.createDiv({ cls: 'sb-new-row' });
    named.createDiv({ cls: 'sb-new-label', text: 'Called' });
    const name = named.createEl('input', {
      cls: 'sb-new-text',
      attr: { type: 'text', placeholder: baseName(this.from), spellcheck: 'false' },
    });
    name.value = this.wish.name;
    name.addEventListener('input', () => { this.wish.name = name.value; });
    el.createDiv({ cls: 'sb-new-aside', text: 'The notes are copied in as they are, in the order their folders put them. Nothing where they came from is changed.' });
  }

  /** The system's own dialogue, or a path typed in where there is none. */
  private pickFolder() {
    const got = chooseFolder();
    if (!got) { this.typing = true; this.draw(); return; }
    this.lookAt(got);
  }

  private typePath(el: HTMLElement) {
    const row = el.createDiv({ cls: 'sb-new-row' });
    row.createDiv({ cls: 'sb-new-label', text: 'The folder' });
    const input = row.createEl('input', {
      cls: 'sb-new-text',
      attr: { type: 'text', placeholder: '/Users/you/Documents/notes', spellcheck: 'false' },
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.lookAt(input.value.trim()); }
    });
    row.createDiv({ cls: 'sb-new-aside', text: 'Paste the folder and press Enter.' });
    window.setTimeout(() => input.focus(), 20);
  }

  /** What is in that folder, counted before anything is made. */
  private lookAt(folder: string) {
    const path = folder.replace(/^file:\/\//, '').replace(/\/+$/, '');
    if (!isFolder(path)) { new Notice('StudyBook: that is not a folder on this machine'); return; }
    const scan = scanFolder(path);
    if (!scan.files.length) {
      new Notice('StudyBook: no notes in that folder');
      return;
    }
    this.from = path;
    this.scan = scan;
    this.typing = false;
    this.draw();
  }

  private forget() {
    this.from = '';
    this.scan = null;
    this.typing = false;
    this.draw();
  }

  /** The notes, brought in. */
  private async bring() {
    const scan = this.scan;
    if (!scan || this.busy) return;
    this.busy = true;
    this.stage = 'making';
    this.steps = [];
    this.draw();
    try {
      this.madeAt = await this.plugin.importBook(this.from, scan, this.wish.name, this.parent, this.wish.kind, step => {
        this.steps.push(step);
        this.draw();
      });
    } catch (e) {
      this.steps.push(`It stopped: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
      this.draw();
    }
  }

  /** The answers most books do not need, behind one word. */
  private more(el: HTMLElement) {
    const show = el.createEl('button', { cls: 'sb-new-reveal', attr: { type: 'button' } });
    const chev = show.createSpan({ cls: 'sb-new-chev' });
    setIcon(chev, 'chevron-right');
    show.createSpan({ text: 'More' });

    const extra = el.createDiv({ cls: 'sb-new-extra' });
    // One child, so the window can grow from nothing to its own height rather than jump.
    const inner = extra.createDiv({ cls: 'sb-new-extra-in' });
    show.onclick = () => {
      const open = !extra.hasClass('is-open');
      extra.toggleClass('is-open', open);
      show.toggleClass('is-open', open);
    };

    const named = inner.createDiv({ cls: 'sb-new-row' });
    named.createDiv({ cls: 'sb-new-label', text: 'Called' });
    const name = named.createEl('input', {
      cls: 'sb-new-text',
      attr: { type: 'text', placeholder: 'The title the plan comes back with', spellcheck: 'false' },
    });
    name.value = this.wish.name;
    name.addEventListener('input', () => { this.wish.name = name.value; });

    this.row(inner, 'How much', LENGTHS, this.wish.length, v => { this.wish.length = v; });
    this.row(inner, 'What it is for', DEPTHS, this.wish.depth, v => { this.wish.depth = v; });
    this.row(inner, 'How it reads', STYLES, this.wish.style, v => { this.wish.style = v; });
    this.toggle(inner, 'Look it up first', 'Claude searches the web so the plan is current, not remembered.', this.wish.web, v => { this.wish.web = v; });
  }

  // A segmented row. It marks itself rather than redrawing the window, because a redraw
  // takes the caret out of whatever is being typed in above it.
  private row<T extends string>(el: HTMLElement, label: string, items: Array<[T, string, string]>, now: T, pick: (v: T) => void) {
    const row = el.createDiv({ cls: 'sb-new-row' });
    row.createDiv({ cls: 'sb-new-label', text: label });
    const seg = row.createDiv({ cls: 'sb-new-seg' });
    const buttons: HTMLElement[] = [];
    for (const [value, name, hint] of items) {
      const b = seg.createEl('button', {
        cls: 'sb-new-segbtn' + (value === now ? ' is-on' : ''),
        attr: { type: 'button', title: hint },
      });
      b.createSpan({ cls: 'sb-new-segname', text: name });
      b.createSpan({ cls: 'sb-new-seghint', text: hint });
      b.onclick = () => {
        pick(value);
        buttons.forEach(x => x.toggleClass('is-on', x === b));
      };
      buttons.push(b);
    }
  }

  private toggle(el: HTMLElement, label: string, hint: string, now: boolean, set: (v: boolean) => void) {
    const row = el.createDiv({ cls: 'sb-new-check' + (now ? ' is-on' : '') });
    const box = row.createDiv({ cls: 'sb-new-box' });
    setIcon(box, 'check');
    const words = row.createDiv({ cls: 'sb-new-words' });
    words.createDiv({ cls: 'sb-new-check-t', text: label });
    words.createDiv({ cls: 'sb-new-check-h', text: hint });
    let on = now;
    row.onclick = () => { on = !on; set(on); row.toggleClass('is-on', on); };
  }

  private button(parent: HTMLElement, text: string, primary: boolean, fn: () => void) {
    const b = parent.createEl('button', { cls: 'sb-new-btn' + (primary ? ' is-primary' : ''), text, attr: { type: 'button' } });
    b.onclick = fn;
    return b;
  }

  // ── the plan that came back ───────────────────────────────────────────────

  private async askForPlan() {
    if (this.busy) return;
    if (!this.wish.topic.trim()) { new Notice('StudyBook: say what the book is about first'); return; }
    this.busy = true;
    this.stage = 'making';
    this.steps = ['Planning the book…'];
    this.draw();
    try {
      const plan = await this.plugin.runOutline(this.wish);
      if (!plan) {
        this.steps.push('That did not come back as a plan. Try saying the subject differently.');
        this.stage = 'making';
        this.draw();
        return;
      }
      this.plan = plan;
      this.stage = 'plan';
      this.draw();
    } catch (e) {
      this.steps.push(`It could not be planned: ${e instanceof Error ? e.message : String(e)}`);
      this.draw();
    } finally {
      this.busy = false;
    }
  }

  private drawPlan(el: HTMLElement) {
    const plan = this.plan;
    if (!plan) return;
    el.createDiv({ cls: 'sb-new-title', text: plan.title });
    if (plan.about) el.createDiv({ cls: 'sb-new-sub', text: plan.about });

    const where = bookFolder(plan, this.parent, this.wish.name);
    const n = noteCount(plan);
    el.createDiv({
      cls: 'sb-new-note',
      text: `${plan.chapters.length} chapters, ${n} ${n === 1 ? 'note' : 'notes'}, all new, in ${where}. Nothing you already have is touched.`,
    });

    const list = el.createDiv({ cls: 'sb-new-list' });
    plan.chapters.forEach((c, i) => {
      const ch = list.createDiv({ cls: 'sb-new-ch' });
      ch.createSpan({ cls: 'sb-new-ch-n', text: String(i + 1).padStart(2, '0') });
      ch.createSpan({ cls: 'sb-new-ch-t', text: c.title });
      for (const note of c.notes) {
        const row = list.createDiv({ cls: 'sb-new-note-row' });
        row.createSpan({ cls: 'sb-new-note-t', text: note.title });
        row.createSpan({ cls: 'sb-new-note-h', text: `${note.headings.length} ${note.headings.length === 1 ? 'heading' : 'headings'}` });
      }
    });

    const acts = el.createDiv({ cls: 'sb-new-acts' });
    this.button(acts, 'Start again', false, () => { this.stage = 'wish'; this.draw(); });
    this.button(acts, this.wish.write ? `Make it and write ${n} notes` : `Make it, ${n} notes to fill in`, true, () => void this.make());
  }

  // ── the making ────────────────────────────────────────────────────────────

  private async makeEmpty() {
    if (this.busy) return;
    // Empty, it needs a name and nothing else: what it is called, or failing that what
    // it is about.
    const title = safeName(this.wish.name) || safeName(this.wish.topic);
    if (!title) { new Notice('StudyBook: the book needs a name'); return; }
    this.busy = true;
    try {
      const root = await this.plugin.createEmptyBook(title, this.parent, this.wish.kind);
      this.close();
      await this.plugin.openBook(root);
    } catch (e) {
      new Notice(`StudyBook: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
    }
  }

  private async make() {
    const plan = this.plan;
    if (!plan || this.busy) return;
    this.busy = true;
    this.stage = 'making';
    this.steps = [];
    this.draw();
    try {
      this.madeAt = await this.plugin.createBook(plan, this.parent, this.wish, step => {
        this.steps.push(step);
        this.draw();
      });
    } catch (e) {
      this.steps.push(`It stopped: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
      this.draw();
    }
  }

  private drawMaking(el: HTMLElement) {
    el.createDiv({ cls: 'sb-new-title', text: this.plan?.title || (this.from ? baseName(this.from) : 'A new book') });
    const list = el.createDiv({ cls: 'sb-new-steps' });
    for (const s of this.steps) list.createDiv({ cls: 'sb-new-step', text: s });
    if (this.busy) {
      const wait = list.createDiv({ cls: 'sb-new-step is-waiting' });
      wait.createSpan({ text: this.stage === 'plan' ? 'Planning' : 'Writing' });
      const dots = wait.createSpan({ cls: 'sb-ask-dots' });
      dots.createSpan(); dots.createSpan(); dots.createSpan();
    }
    if (!this.busy) {
      const acts = el.createDiv({ cls: 'sb-new-acts' });
      if (this.madeAt) {
        this.button(acts, 'Open the book', true, () => {
          const root = this.madeAt as string;
          this.close();
          void this.plugin.openBook(root);
        });
      } else {
        this.button(acts, 'Back', false, () => { this.stage = this.plan ? 'plan' : 'wish'; this.draw(); });
      }
    }
  }
}
