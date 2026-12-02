// A new book, made in the library.
//
// One question to a page. Somebody who has never made a book here should be able to get a
// good one by reading a line and tapping an answer, and somebody who knows what they want
// should be able to tap through it in a few seconds. So: no page asks two things, every
// answer is a sentence rather than a setting, and choosing one turns the page by itself.
//
// Three ways in, chosen on the first page: StudyBook writes the book, you write it, or it
// is made from notes that already exist somewhere on this machine. Whichever way, nothing
// is created until the last page, and every path it writes is a new one.

import { Modal, Notice, Platform, setIcon, type App } from 'obsidian';
import { baseName, canImport, chooseFolder, isFolder, scanFolder, type Scan } from '../core/disk.ts';
import {
  bookFolder, noteCount, safeName, type BookKind, type BookPlan, type BookWish,
} from '../core/newbook.ts';
import type StudyBookPlugin from '../main.ts';

/** How the book is going to be made. */
type Way = 'guided' | 'blank' | 'files';

type Step = 'start' | 'topic' | 'purpose' | 'size' | 'reads' | 'folder' | 'finish' | 'plan' | 'making';

/** The questions each way asks, in order, which is also what the progress marks count. */
const WALK: Record<Way, Step[]> = {
  guided: ['start', 'topic', 'purpose', 'size', 'reads', 'plan'],
  blank: ['start', 'finish'],
  files: ['start', 'folder', 'finish'],
};

type Choice<T extends string> = [T, string, string];

const PURPOSES: Array<Choice<BookWish['depth']>> = [
  ['overview', 'Just the big picture', 'The shape of the subject and the words it uses.'],
  ['theory', 'Why it works', 'The reasons under it, and where they stop working.'],
  ['interview', 'To get through an interview', 'The questions people are asked, and what a good answer has in it.'],
  ['practical', 'To actually do it', 'The steps, in order, with the mistakes people make.'],
];

const SIZES: Array<Choice<BookWish['length']>> = [
  ['short', 'Small', 'A weekend of reading. Four to six chapters.'],
  ['normal', 'Normal', 'A term of study. Seven to ten chapters.'],
  ['deep', 'Everything', 'The whole subject. Twelve to sixteen chapters.'],
];

const READS: Array<Choice<BookWish['style']>> = [
  ['plain', 'Straight explanations', 'Short paragraphs, no padding.'],
  ['examples', 'Examples first', 'A worked example, then the rule it shows.'],
  ['visual', 'With diagrams', 'Drawn wherever a thing has parts or steps.'],
];

const PAPERS: Array<Choice<BookKind>> = [
  ['notes', 'Notebook', 'Handwriting, spiral pad'],
  ['textbook', 'Textbook', 'Serif, sewn spine'],
  ['plain', 'Plain', 'The app’s own type'],
];

const WAYS: Array<[Way, string, string, string]> = [
  ['guided', 'Make one for me', 'Say what you want to learn and StudyBook writes the chapters, the notes and the headings in them.', 'sparkles'],
  ['blank', 'Start empty', 'A book with nothing in it yet. You write every note yourself.', 'file-plus'],
  ['files', 'From notes I already have', 'Turn a folder on this computer into a book. Your notes are copied in, never changed.', 'folder-open'],
];

export class NewBookModal extends Modal {
  /** Where we have been, so going back is going back and not guessing. */
  private trail: Step[] = ['start'];
  private way: Way = 'guided';
  private wish: BookWish = {
    topic: '', name: '', kind: 'notes',
    length: 'normal', depth: 'theory', style: 'plain', web: false, write: true,
  };
  private parent: string;
  private plan: BookPlan | null = null;
  private busy = false;
  private madeAt: string | null = null;
  private steps: string[] = [];
  private from = '';
  private scan: Scan | null = null;
  private typing = false;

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

  private get step(): Step {
    return this.trail[this.trail.length - 1];
  }

  private go(step: Step) {
    this.trail.push(step);
    this.draw();
  }

  private back() {
    if (this.trail.length > 1) this.trail.pop();
    this.draw();
  }

  // -- the window ------------------------------------------------------------

  private draw() {
    const el = this.contentEl;
    el.empty();
    const step = this.step;

    if (step !== 'making') this.topRow(el);

    const page = el.createDiv({ cls: 'sb-new-page' });
    switch (step) {
      case 'start':
        this.pageStart(page);
        break;
      case 'topic':
        this.pageTopic(page);
        break;
      case 'purpose':
        this.pageChoice(page, 'What do you need it for?', 'This changes what the notes talk about.', PURPOSES, this.wish.depth, v => { this.wish.depth = v; this.go('size'); });
        break;
      case 'size':
        this.pageChoice(page, 'How much do you want?', 'You can always make another book later.', SIZES, this.wish.length, v => { this.wish.length = v; this.go('reads'); });
        break;
      case 'reads':
        this.pageChoice(page, 'How should the notes read?', 'Last question. The plan comes next.', READS, this.wish.style, v => { this.wish.style = v; void this.askForPlan(); });
        break;
      case 'folder':
        this.pageFolder(page);
        break;
      case 'finish':
        this.pageFinish(page);
        break;
      case 'plan':
        this.pagePlan(page);
        break;
      case 'making':
        this.pageMaking(page);
        break;
    }
    // The page arrives rather than appears: it is the same window, one question on.
    window.requestAnimationFrame(() => page.addClass('is-in'));
  }

  /** Back, and how far along this is. */
  private topRow(el: HTMLElement) {
    const row = el.createDiv({ cls: 'sb-new-top' });
    if (this.trail.length > 1 && !this.busy) {
      const back = row.createEl('button', { cls: 'sb-new-back', attr: { type: 'button', 'aria-label': 'Back' } });
      setIcon(back, 'chevron-left');
      back.onclick = () => this.back();
    }
    const walk = WALK[this.way];
    const at = walk.indexOf(this.step);
    if (at >= 0 && walk.length > 2) {
      const marks = row.createDiv({ cls: 'sb-new-marks' });
      walk.forEach((_, i) => marks.createDiv({ cls: 'sb-new-mark' + (i <= at ? ' is-done' : '') }));
    }
  }

  private ask(el: HTMLElement, title: string, hint?: string) {
    el.createDiv({ cls: 'sb-new-q', text: title });
    if (hint) el.createDiv({ cls: 'sb-new-hint', text: hint });
  }

  /** The answers. Choosing one is the answer and the page turn both. */
  private pageChoice<T extends string>(el: HTMLElement, title: string, hint: string, items: Array<Choice<T>>, now: T, pick: (v: T) => void) {
    this.ask(el, title, hint);
    const list = el.createDiv({ cls: 'sb-new-opts' });
    for (const [value, name, says] of items) {
      const b = list.createEl('button', { cls: 'sb-new-opt' + (value === now ? ' is-on' : ''), attr: { type: 'button' } });
      const words = b.createDiv({ cls: 'sb-new-opt-w' });
      words.createDiv({ cls: 'sb-new-opt-t', text: name });
      words.createDiv({ cls: 'sb-new-opt-h', text: says });
      const tick = b.createDiv({ cls: 'sb-new-opt-c' });
      setIcon(tick, 'check');
      b.onclick = () => {
        // The mark lands before the page turns, so the tap is seen to have been taken.
        list.findAll('.sb-new-opt').forEach(x => x.toggleClass('is-on', x === b));
        window.setTimeout(() => pick(value), 140);
      };
    }
  }

  private pageStart(el: HTMLElement) {
    this.ask(el, 'A new book', 'A book is a folder of notes, read two pages at a time.');
    const list = el.createDiv({ cls: 'sb-new-opts' });
    for (const [way, name, says, icon] of WAYS) {
      if (way === 'files' && !this.canBring()) continue;
      if (way === 'guided' && !this.plugin.canAsk()) continue;
      const b = list.createEl('button', { cls: 'sb-new-opt is-wide' + (way === this.way ? ' is-on' : ''), attr: { type: 'button' } });
      const mark = b.createDiv({ cls: 'sb-new-opt-i' });
      setIcon(mark, icon);
      const words = b.createDiv({ cls: 'sb-new-opt-w' });
      words.createDiv({ cls: 'sb-new-opt-t', text: name });
      words.createDiv({ cls: 'sb-new-opt-h', text: says });
      b.onclick = () => {
        list.findAll('.sb-new-opt').forEach(x => x.toggleClass('is-on', x === b));
        this.way = way;
        window.setTimeout(() => this.go(way === 'guided' ? 'topic' : way === 'blank' ? 'finish' : 'folder'), 140);
      };
    }
    if (!this.plugin.canAsk()) {
      el.createDiv({ cls: 'sb-new-hint', text: 'The Claude CLI is not on this machine, so a book cannot be written for you. The other two need nothing.' });
    }
  }

  private pageTopic(el: HTMLElement) {
    this.ask(el, 'What do you want to study?', 'Write it the way you would say it out loud: a subject, a course, or the thing you have to be ready for.');
    const field = el.createDiv({ cls: 'sb-new-field' });
    const topic = field.createEl('textarea', {
      cls: 'sb-new-topic',
      attr: { rows: '3', placeholder: 'How operating systems work — or: everything I need for the iOS interview' },
    });
    topic.value = this.wish.topic;
    const next = () => {
      if (!this.wish.topic.trim()) { new Notice('StudyBook: say what the book is about first'); return; }
      this.go('purpose');
    };
    topic.addEventListener('input', () => { this.wish.topic = topic.value; });
    topic.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); next(); }
    });
    window.setTimeout(() => topic.focus(), 20);

    this.switch(el, 'Look it up on the web first', 'So the plan is what the subject contains now, not what was remembered about it.', this.wish.web, v => { this.wish.web = v; });
    this.foot(el, 'Next', next);
  }

  // -- notes that already exist ------------------------------------------------

  private canBring(): boolean {
    return !Platform.isMobile && canImport();
  }

  private pageFolder(el: HTMLElement) {
    this.ask(el, 'Which folder?', 'Every Markdown note in it becomes a page of the book, and the folders inside it become chapters.');

    const choose = el.createEl('button', { cls: 'sb-new-pick', attr: { type: 'button' } });
    setIcon(choose.createSpan({ cls: 'sb-new-pick-i' }), 'folder-open');
    choose.createSpan({ text: this.from ? baseName(this.from) : 'Choose a folder…' });
    choose.onclick = () => this.pickFolder();

    if (this.typing) {
      const input = el.createEl('input', {
        cls: 'sb-new-text',
        attr: { type: 'text', placeholder: '/Users/you/Documents/notes', spellcheck: 'false' },
      });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this.lookAt(input.value.trim()); }
      });
      el.createDiv({ cls: 'sb-new-hint', text: 'Paste the folder’s path and press Enter.' });
      window.setTimeout(() => input.focus(), 20);
    }

    el.createDiv({ cls: 'sb-new-hint', text: 'Your notes are copied in exactly as they are. Nothing in that folder is changed.' });
  }

  private pickFolder() {
    const got = chooseFolder();
    if (!got) { this.typing = true; this.draw(); return; }
    this.lookAt(got);
  }

  /** What is in that folder, counted before anything is made. */
  private lookAt(folder: string) {
    const path = folder.replace(/^file:\/\//, '').replace(/\/+$/, '');
    if (!isFolder(path)) { new Notice('StudyBook: that is not a folder on this machine'); return; }
    const scan = scanFolder(path);
    if (!scan.files.length) { new Notice('StudyBook: no notes in that folder'); return; }
    this.from = path;
    this.scan = scan;
    this.typing = false;
    this.go('finish');
  }

  // -- the last page: what it is called, and what it looks like ----------------

  private pageFinish(el: HTMLElement) {
    const found = this.scan;
    this.ask(el, 'Name it', found
      ? `${found.files.length} ${found.files.length === 1 ? 'note' : 'notes'} from ${baseName(this.from)}, ready to come in.`
      : 'An empty book, with one note in it to start writing.');

    const name = el.createEl('input', {
      cls: 'sb-new-text sb-new-big',
      attr: { type: 'text', placeholder: found ? baseName(this.from) : 'Operating systems', spellcheck: 'false' },
    });
    name.value = this.wish.name;
    name.addEventListener('input', () => { this.wish.name = name.value; });
    const make = () => void (found ? this.bring() : this.makeEmpty());
    name.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); make(); }
    });
    window.setTimeout(() => name.focus(), 20);

    this.paper(el);
    this.foot(el, found ? `Bring in ${found.files.length} ${found.files.length === 1 ? 'note' : 'notes'}` : 'Make the book', make);
  }

  /** What the book is read on. Kept with this book, not with the app. */
  private paper(el: HTMLElement) {
    el.createDiv({ cls: 'sb-new-label', text: 'What it looks like' });
    const seg = el.createDiv({ cls: 'sb-new-seg' });
    for (const [value, name, says] of PAPERS) {
      const b = seg.createEl('button', {
        cls: 'sb-new-segbtn' + (value === this.wish.kind ? ' is-on' : ''),
        attr: { type: 'button', title: says },
      });
      b.createSpan({ cls: 'sb-new-segname', text: name });
      b.createSpan({ cls: 'sb-new-seghint', text: says });
      b.onclick = () => {
        this.wish.kind = value;
        seg.findAll('.sb-new-segbtn').forEach(x => x.toggleClass('is-on', x === b));
      };
    }
    el.createDiv({ cls: 'sb-new-hint', text: 'Only this book. You can change it later from the book’s own menu.' });
  }

  private switch(el: HTMLElement, label: string, hint: string, now: boolean, set: (v: boolean) => void) {
    const row = el.createDiv({ cls: 'sb-new-check' + (now ? ' is-on' : '') });
    const box = row.createDiv({ cls: 'sb-new-box' });
    setIcon(box, 'check');
    const words = row.createDiv({ cls: 'sb-new-words' });
    words.createDiv({ cls: 'sb-new-check-t', text: label });
    words.createDiv({ cls: 'sb-new-check-h', text: hint });
    let on = now;
    row.onclick = () => { on = !on; set(on); row.toggleClass('is-on', on); };
  }

  private foot(el: HTMLElement, text: string, fn: () => void, second?: [string, () => void]) {
    const acts = el.createDiv({ cls: 'sb-new-acts' });
    if (second) this.button(acts, second[0], false, second[1]);
    this.button(acts, text, true, fn);
  }

  private button(parent: HTMLElement, text: string, primary: boolean, fn: () => void) {
    const b = parent.createEl('button', { cls: 'sb-new-btn' + (primary ? ' is-primary' : ''), text, attr: { type: 'button' } });
    b.onclick = fn;
    return b;
  }

  // -- the plan that came back -------------------------------------------------

  private async askForPlan() {
    if (this.busy) return;
    if (!this.wish.topic.trim()) { new Notice('StudyBook: say what the book is about first'); return; }
    this.busy = true;
    this.steps = this.wish.web ? ['Looking it up…'] : ['Working out the chapters…'];
    this.trail.push('making');
    this.draw();
    try {
      const plan = await this.plugin.runOutline(this.wish);
      this.trail.pop();
      this.busy = false;
      if (!plan) {
        this.steps = ['That did not come back as a plan. Try saying the subject differently.'];
        this.trail.push('making');
        this.draw();
        return;
      }
      this.plan = plan;
      this.go('plan');
    } catch (e) {
      this.busy = false;
      this.steps = [`It could not be planned: ${e instanceof Error ? e.message : String(e)}`];
      this.draw();
    }
  }

  private pagePlan(el: HTMLElement) {
    const plan = this.plan;
    if (!plan) return;
    const n = noteCount(plan);
    this.ask(el, 'Here is the plan', `${plan.chapters.length} chapters, ${n} ${n === 1 ? 'note' : 'notes'}. Nothing is written until you say so.`);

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

    const name = el.createEl('input', {
      cls: 'sb-new-text',
      attr: { type: 'text', placeholder: plan.title, spellcheck: 'false' },
    });
    name.value = this.wish.name;
    name.addEventListener('input', () => { this.wish.name = name.value; });
    el.createDiv({
      cls: 'sb-new-hint',
      text: `It is made in ${bookFolder(plan, this.parent, this.wish.name)}, all new. Nothing you already have is touched.`,
    });

    this.paper(el);
    this.switch(el, 'Write the notes too', 'Each note is drafted now. Off, they are made as headings for you to fill in.', this.wish.write, v => { this.wish.write = v; });
    this.foot(
      el,
      this.wish.write ? `Make it and write ${n} notes` : `Make it, ${n} notes to fill in`,
      () => void this.make(),
      ['Ask again', () => { this.plan = null; this.trail = ['start', 'topic', 'purpose', 'size', 'reads']; this.draw(); }],
    );
  }

  // -- the making --------------------------------------------------------------

  private async makeEmpty() {
    if (this.busy) return;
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

  private async bring() {
    const scan = this.scan;
    if (!scan || this.busy) return;
    this.busy = true;
    this.steps = [];
    this.trail.push('making');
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

  private async make() {
    const plan = this.plan;
    if (!plan || this.busy) return;
    this.busy = true;
    this.steps = [];
    this.trail.push('making');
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

  private pageMaking(el: HTMLElement) {
    el.createDiv({ cls: 'sb-new-q', text: this.plan?.title || (this.from ? baseName(this.from) : this.wish.name || 'A new book') });
    const list = el.createDiv({ cls: 'sb-new-steps' });
    for (const s of this.steps) list.createDiv({ cls: 'sb-new-step', text: s });
    if (this.busy) {
      const wait = list.createDiv({ cls: 'sb-new-step is-waiting' });
      wait.createSpan({ text: this.plan ? 'Writing' : 'Thinking' });
      const dots = wait.createSpan({ cls: 'sb-ask-dots' });
      dots.createSpan(); dots.createSpan(); dots.createSpan();
      return;
    }
    if (this.madeAt) {
      this.foot(el, 'Open the book', () => {
        const root = this.madeAt as string;
        this.close();
        void this.plugin.openBook(root);
      });
    } else {
      this.foot(el, 'Back', () => this.back());
    }
  }
}
