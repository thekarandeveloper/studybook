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
  bookFolder, noteCount, safeName, whyNot, type BookKind, type BookPlan, type BookWish,
  type Into,
} from '../core/newbook.ts';
import type StudyBookPlugin from '../main.ts';

/** How the book is going to be made. */
type Way = 'guided' | 'blank' | 'files';

type Step = 'review' | 'start' | 'allow' | 'topic' | 'purpose' | 'size' | 'reads' | 'look' | 'folder' | 'finish' | 'plan' | 'making';

/**
 * A book already worked out elsewhere (a recommended one, from what the jobs ask for): every
 * answer filled in, each with why, so making it is reviewing one page and pressing on.
 */
export interface BookSeed {
  wish: Partial<BookWish>;
  /** Why each answer was chosen, by question. */
  why: Partial<Record<'depth' | 'length' | 'style', string>>;
  /** The book it is a chapter of, when it is one: nothing new is made on the shelf. */
  into?: Into;
  /** One line over the page: where these answers came from. */
  from: string;
}

/** What the button under a page says, and what it does. */
type Act = [string, () => void];

/** The questions each way asks, in order, which is also what the progress marks count. */
const WALK: Record<Way, Step[]> = {
  guided: ['start', 'allow', 'topic', 'purpose', 'size', 'reads', 'look', 'plan'],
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

/** The same answers in a word each, for the one page that shows them all together. */
const SHORT: Record<string, string> = {
  overview: 'Overview', theory: 'Theory', interview: 'Interview', practical: 'Practical',
  short: 'Small', normal: 'Normal', deep: 'Full', plain: 'Plain', examples: 'Examples', visual: 'Diagrams',
};

/** The two ways to make a book from nothing. Bringing notes in is its own row, below. */
const WAYS: Array<[Way, string, string, string]> = [
  ['guided', 'Make one for me', 'Say what you want to learn and it is written for you.', 'sparkles'],
  ['blank', 'Start empty', 'You write every note yourself.', 'file-plus'],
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
  /** What is finished, what is happening now, and how far through it is. */
  private steps: string[] = [];
  private now = '';
  private at = 0;
  private of = 0;
  /** Why there is no plan, when the CLI could not give one. */
  private failed: string | null = null;
  /** The job under way, so closing the window or pressing Stop really stops it. */
  private job: AbortController | null = null;
  private stopped = false;
  private from = '';
  private scan: Scan | null = null;
  private typing = false;
  /** A recommended book's subject, and the lines from the jobs that go to Claude with it. */
  private subject = '';
  private evidence = '';
  /** The page last drawn: the same page drawn again is an update, and does not slide in. */
  private drawn: Step | null = null;
  private head: HTMLElement | null = null;

  constructor(app: App, private plugin: StudyBookPlugin, parent = '', private seed?: BookSeed) {
    super(app);
    this.parent = parent;
    if (seed) {
      this.way = 'guided';
      this.wish = { ...this.wish, ...seed.wish };
      this.trail = ['review'];
      const [first = '', ...rest] = this.wish.topic.split('\n');
      this.subject = first;
      this.evidence = rest.join('\n');
    }
  }

  onOpen() {
    this.modalEl.addClass('sb-new-modal');
    this.contentEl.addClass('sb-root', 'sb-new');
    this.draw();
  }

  onClose() {
    // Closing the window stops the work. A book half written is left as it is: the notes
    // already made keep what they have, and the rest keep their headings.
    this.stop();
    this.contentEl.empty();
  }

  /** Give up on whatever is running. The files already made are left alone. */
  private stop() {
    if (!this.job) return;
    this.stopped = true;
    this.job.abort();
    this.job = null;
  }

  /** A fresh signal, for a job about to start. */
  private begin(): AbortSignal {
    this.job?.abort();
    this.stopped = false;
    this.job = new AbortController();
    return this.job.signal;
  }

  private get step(): Step {
    return this.trail[this.trail.length - 1];
  }

  /** The questions this way asks, which is what the marks under the page count. */
  private walk(): Step[] {
    const steps: Step[] = this.seed ? ['review', 'allow', 'plan'] : WALK[this.way];
    return this.allowed() ? steps.filter(s => s !== 'allow') : steps;
  }

  /** Whether using the CLI to write a book has been agreed to. */
  private allowed(): boolean {
    return this.plugin.data.settings.ask.writeBooks === true;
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
    // A head, a page and a foot, in a window that is one size on every step: the title and
    // the buttons never move, and only what is between them changes.
    this.head = el.createDiv({ cls: 'sb-new-head' });
    const page = el.createDiv({ cls: 'sb-new-page' });

    // Each page says what the button under it does, so the row below is the same row on
    // every page: back on the left, how far along in the middle, on with it on the right.
    let on: Act | null = null;
    let also: Act | null = null;
    switch (this.step) {
      case 'review':
        on = this.pageReview(page);
        break;
      case 'start':
        on = this.pageStart(page);
        break;
      case 'allow':
        on = this.pageAllow(page);
        break;
      case 'topic':
        on = this.pageTopic(page);
        break;
      case 'purpose':
        on = this.pageChoice(page, 'What do you need it for?', '', PURPOSES, this.wish.depth, v => { this.wish.depth = v; }, 'size');
        break;
      case 'size':
        on = this.pageChoice(page, 'How much do you want?', '', SIZES, this.wish.length, v => { this.wish.length = v; }, 'reads');
        break;
      case 'reads':
        on = this.pageChoice(page, 'How should the notes read?', '', READS, this.wish.style, v => { this.wish.style = v; }, 'look');
        break;
      case 'look':
        on = this.pageChoice(page, 'What should it look like?', '', PAPERS, this.wish.kind, v => { this.wish.kind = v; }, 'plan');
        break;
      case 'folder':
        on = this.pageFolder(page);
        break;
      case 'finish':
        on = this.pageFinish(page);
        break;
      case 'plan':
        on = this.pagePlan(page);
        also = ['Plan again', () => { this.plan = null; this.trail = this.seed ? ['review'] : ['start', 'topic', 'purpose', 'size', 'reads', 'look']; this.draw(); }];
        break;
      case 'making':
        on = this.pageMaking(page);
        // Anything that runs for minutes can be given up on, and the window says so while
        // it runs rather than only letting somebody close it and hope.
        if (this.busy) also = ['Stop', () => this.stop()];
        break;
    }
    this.footRow(el, on, also);
    // The page arrives rather than appears: it is the same window, one question on.
    if (this.drawn === this.step) page.addClass('is-in', 'is-still');
    else window.requestAnimationFrame(() => page.addClass('is-in'));
    this.drawn = this.step;
  }

  /** Back, how far along, and on with it. The same row under every page. */
  private footRow(el: HTMLElement, on: Act | null, also: Act | null) {
    const row = el.createDiv({ cls: 'sb-new-foot' });
    if (this.trail.length > 1 && !this.busy) {
      const back = row.createEl('button', { cls: 'sb-new-back', attr: { type: 'button', 'aria-label': 'Back' } });
      setIcon(back, 'chevron-left');
      back.createSpan({ text: 'Back' });
      back.onclick = () => this.back();
    }
    const walk = this.walk();
    const at = walk.indexOf(this.step);
    if (at >= 0 && walk.length > 2 && !this.seed) {
      const marks = row.createDiv({ cls: 'sb-new-marks' });
      walk.forEach((_, i) => marks.createDiv({ cls: 'sb-new-mark' + (i <= at ? ' is-done' : '') }));
    }
    const acts = row.createDiv({ cls: 'sb-new-acts' });
    if (also) this.button(acts, also[0], false, also[1]);
    if (on) this.button(acts, on[0], true, on[1]);
  }

  private ask(el: HTMLElement, title: string, hint?: string) {
    this.head?.createDiv({ cls: 'sb-new-q', text: title });
    if (hint) el.createDiv({ cls: 'sb-new-hint', text: hint });
  }

  /** The answers. One is marked; the button under them goes on to the next question. */
  private pageChoice<T extends string>(el: HTMLElement, title: string, hint: string, items: Array<Choice<T>>, now: T, pick: (v: T) => void, then: Step): Act {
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
        pick(value);
        list.findAll('.sb-new-opt').forEach(x => x.toggleClass('is-on', x === b));
      };
      // Choosing and going on in one movement, for somebody who knows what they want.
      b.ondblclick = () => { pick(value); this.onward(then); };
    }
    return ['Next', () => this.onward(then)];
  }

  /** Where the question after this one leads, which for the last one is the plan itself. */
  private onward(then: Step) {
    if (then === 'plan') { void this.askForPlan(); return; }
    this.go(then);
  }

  private pageStart(el: HTMLElement): Act | null {
    this.ask(el, 'New book');
    const can = this.plugin.canAsk();

    // The two ways to make one from nothing, side by side; bringing in notes you already
    // have is a different kind of thing, so it sits under them as one line.
    const ways = el.createDiv({ cls: 'sb-new-ways' });
    for (const [way, name, says, icon] of WAYS) {
      if (way === 'guided' && !can) continue;
      const b = ways.createEl('button', { cls: 'sb-new-way' + (way === this.way ? ' is-on' : ''), attr: { type: 'button' } });
      const mark = b.createDiv({ cls: 'sb-new-way-i' });
      setIcon(mark, icon);
      b.createDiv({ cls: 'sb-new-way-t', text: name });
      b.createDiv({ cls: 'sb-new-way-h', text: says });
      b.onclick = () => {
        this.way = way;
        ways.findAll('.sb-new-way').forEach(x => x.toggleClass('is-on', x === b));
      };
      b.ondblclick = () => { this.way = way; this.onward(way === 'guided' ? this.first() : 'finish'); };
    }
    if (!can) {
      el.createDiv({ cls: 'sb-new-hint', text: 'The Claude CLI is not on this machine, so a book cannot be written for you.' });
    }

    if (this.canBring()) {
      const line = el.createEl('button', { cls: 'sb-new-import', attr: { type: 'button' } });
      setIcon(line.createSpan({ cls: 'sb-new-import-i' }), 'folder-open');
      const words = line.createDiv({ cls: 'sb-new-import-w' });
      words.createDiv({ cls: 'sb-new-import-t', text: 'Bring in notes I already have' });
      words.createDiv({ cls: 'sb-new-import-h', text: 'A folder on this computer becomes the book.' });
      const chev = line.createSpan({ cls: 'sb-new-import-c' });
      setIcon(chev, 'chevron-right');
      line.onclick = () => { this.way = 'files'; this.go('folder'); };
    }

    if (!can && !this.canBring()) return ['Next', () => { this.way = 'blank'; this.go('finish'); }];
    return ['Next', () => this.onward(this.way === 'guided' ? this.first() : this.way === 'blank' ? 'finish' : 'folder')];
  }

  /** Where "make one for me" goes: the asking, until it has been agreed to. */
  private first(): Step {
    return this.allowed() ? 'topic' : 'allow';
  }

  /**
   * Nothing is asked of Claude until this page is agreed with. Writing a book is one run
   * of the CLI for the plan and one for every note, all on whatever account that CLI is
   * signed in to, so it says what it will do, with what, and at whose cost, in words
   * rather than in a settings toggle somebody ticked months ago.
   */
  private pageAllow(el: HTMLElement): Act {
    this.ask(el, 'Let Claude write it?');
    const says: Array<[string, string, string]> = [
      ['terminal', 'Runs on this computer', 'Through the Claude Code you are signed in to.'],
      ['wallet', 'Uses your Claude account', 'One run for the plan, then one for each note.'],
      ['lock', 'Your notes stay here', 'Only the subject, lines from the jobs, note titles and headings are sent.'],
    ];
    const list = el.createDiv({ cls: 'sb-new-says' });
    for (const [icon, name, line] of says) {
      const row = list.createDiv({ cls: 'sb-new-say' });
      setIcon(row.createSpan({ cls: 'sb-new-say-i' }), icon);
      const words = row.createDiv({ cls: 'sb-new-say-w' });
      words.createDiv({ cls: 'sb-new-say-t', text: name });
      words.createDiv({ cls: 'sb-new-say-h', text: line });
    }
    return ['Allow', () => {
      this.plugin.data.settings.ask.writeBooks = true;
      this.plugin.save();
      if (this.seed) void this.askForPlan(); else this.go('topic');
    }];
  }

  private pageTopic(el: HTMLElement): Act {
    this.ask(el, 'What do you want to study?');
    const field = el.createDiv({ cls: 'sb-new-field' });
    const topic = field.createEl('textarea', {
      cls: 'sb-new-topic',
      attr: { rows: '3', placeholder: 'How operating systems work, or everything I need for the iOS interview' },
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

    this.switch(el, 'Look it up on the web first', '', this.wish.web, v => { this.wish.web = v; });
    return ['Next', next];
  }

  /**
   * A recommended book, every answer filled in from what the jobs ask for: its name, what it
   * is about, and the four choices, each with the reason it was made. Anything can be
   * changed here; then the plan is made, as for any book written for you.
   */
  private pageReview(el: HTMLElement): Act {
    const seed = this.seed!;
    this.ask(el, seed.into ? `Add to ${seed.into.title}` : 'New book');

    const field = (label: string) => {
      const f = el.createEl('label', { cls: 'sb-new-rvf' });
      f.createSpan({ cls: 'sb-new-rv-l', text: label });
      return f;
    };
    const name = field('Name').createEl('input', { cls: 'sb-new-text', attr: { type: 'text', spellcheck: 'false' } });
    name.value = this.wish.name;
    name.addEventListener('input', () => { this.wish.name = name.value; });

    const topic = field('Covers').createEl('textarea', { cls: 'sb-new-topic', attr: { rows: '2' } });
    topic.value = this.subject;
    // The jobs' own lines go to Claude with it, so they can be read by resting on it.
    if (this.evidence) topic.title = this.evidence;
    topic.addEventListener('input', () => {
      this.subject = topic.value;
      this.wish.topic = this.subject.trim() ? [this.subject, this.evidence].filter(Boolean).join('\n') : '';
    });
    const rows = el.createDiv({ cls: 'sb-new-rvs' });
    const row = <T extends string>(label: string, items: Array<Choice<T>>, now: T, set: (v: T) => void, why?: string) => {
      const r = rows.createDiv({ cls: 'sb-new-rv' });
      r.createDiv({ cls: 'sb-new-rv-l', text: label, attr: why ? { title: why } : {} });
      const seg = r.createDiv({ cls: 'sb-new-rv-opts', attr: { role: 'group', 'aria-label': label } });
      for (const [value, text, says] of items) {
        const b = seg.createEl('button', {
          cls: 'sb-new-rv-opt' + (value === now ? ' is-on' : ''), text: SHORT[value] ?? text,
          attr: { type: 'button', title: says, 'aria-pressed': String(value === now) },
        });
        b.onclick = () => {
          set(value);
          seg.findAll('.sb-new-rv-opt').forEach(x => { x.toggleClass('is-on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        };
      }
    };
    row('For', PURPOSES, this.wish.depth, v => { this.wish.depth = v; }, seed.why.depth);
    if (!seed.into) row('Size', SIZES, this.wish.length, v => { this.wish.length = v; }, seed.why.length);
    row('Style', READS, this.wish.style, v => { this.wish.style = v; }, seed.why.style);
    if (!seed.into) row('Look', PAPERS, this.wish.kind, v => { this.wish.kind = v; });

    if (!this.plugin.canAsk() && seed.into) {
      const { root } = seed.into;
      el.createDiv({ cls: 'sb-new-hint', text: 'The Claude CLI is not on this machine, so it cannot be written for you.' });
      return ['Add an empty note', () => { this.close(); void this.plugin.addNote(root); }];
    }
    if (!this.plugin.canAsk()) {
      el.createDiv({ cls: 'sb-new-hint', text: 'The Claude CLI is not on this machine, so the book cannot be written for you. It can be made empty, with this name, for you to write.' });
      return ['Create empty book', () => void this.makeEmpty()];
    }
    const go = () => {
      if (!this.wish.name.trim() || !this.wish.topic.trim()) { new Notice('StudyBook: the book needs a name and what it covers'); return; }
      if (this.allowed()) void this.askForPlan(); else this.go('allow');
    };
    return [seed.into ? 'Plan the chapter' : 'Create book', go];
  }

  // -- notes that already exist ------------------------------------------------

  private canBring(): boolean {
    return !Platform.isMobile && canImport();
  }

  private pageFolder(el: HTMLElement): Act | null {
    this.ask(el, 'Which folder?', 'Its notes become the pages, and the folders in it the chapters.');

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
    return this.scan ? ['Next', () => this.go('finish')] : null;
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

  private pageFinish(el: HTMLElement): Act {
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
    return [found ? `Bring in ${found.files.length} ${found.files.length === 1 ? 'note' : 'notes'}` : 'Make the book', make];
  }

  /** What the book is read on. Kept with this book, not with the app. */
  private paper(el: HTMLElement) {
    el.createDiv({ cls: 'sb-new-label', text: 'Look' });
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
  }

  private switch(el: HTMLElement, label: string, hint: string, now: boolean, set: (v: boolean) => void) {
    const row = el.createDiv({ cls: 'sb-new-check' + (now ? ' is-on' : '') });
    const words = row.createDiv({ cls: 'sb-new-words' });
    words.createDiv({ cls: 'sb-new-check-t', text: label });
    if (hint) words.createDiv({ cls: 'sb-new-check-h', text: hint });
    row.createDiv({ cls: 'sb-new-knob' });
    row.setAttrs({ role: 'switch', tabindex: '0', 'aria-checked': String(now) });
    let on = now;
    const flip = () => { on = !on; set(on); row.toggleClass('is-on', on); row.setAttribute('aria-checked', String(on)); };
    row.onclick = flip;
    row.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } };
  }

  private button(parent: HTMLElement, text: string, primary: boolean, fn: () => void) {
    const b = parent.createEl('button', { cls: 'sb-new-btn' + (primary ? ' is-primary' : ''), text, attr: { type: 'button' } });
    b.onclick = fn;
    return b;
  }

  // -- the plan that came back -------------------------------------------------

  /** One step on: what was happening is finished, and this is happening now. */
  private said(text: string, at = 0, of = 0) {
    if (this.now) this.steps.push(this.now);
    this.now = text;
    this.at = at;
    this.of = of;
    this.draw();
  }

  /** Nothing is happening yet: the start of a making page. */
  private clearSteps() {
    this.steps = [];
    this.now = '';
    this.at = 0;
    this.of = 0;
    this.failed = null;
  }

  private async askForPlan() {
    if (this.busy) return;
    if (!this.wish.topic.trim()) { new Notice('StudyBook: say what the book is about first'); return; }
    this.busy = true;
    this.clearSteps();
    this.now = this.wish.web ? 'Looking the subject up' : 'Working out the chapters';
    const stop = this.begin();
    this.trail.push('making');
    this.draw();
    try {
      const plan = await this.plugin.runOutline(this.wish, stop, this.seed?.into);
      this.busy = false;
      if (this.stopped) { this.now = ''; this.draw(); return; }
      if (!plan) {
        this.failed = 'That did not come back as a plan. Saying the subject a different way usually fixes it.';
        this.now = '';
        this.draw();
        return;
      }
      this.trail.pop();
      this.plan = plan;
      this.go('plan');
    } catch (e) {
      this.busy = false;
      this.now = '';
      if (!this.stopped) this.failed = whyNot(e instanceof Error ? e.message : String(e));
      this.draw();
    } finally {
      this.job = null;
    }
  }

  private pagePlan(el: HTMLElement): Act | null {
    const plan = this.plan;
    if (!plan) return null;
    const n = noteCount(plan);
    this.ask(el, 'Here is the plan', `${plan.chapters.length} chapters, ${n} ${n === 1 ? 'note' : 'notes'}`);

    const list = el.createDiv({ cls: 'sb-new-list' });
    plan.chapters.forEach((c, i) => {
      const ch = list.createDiv({ cls: 'sb-new-ch' });
      ch.createSpan({ cls: 'sb-new-ch-n', text: String(i + 1).padStart(2, '0') });
      ch.createSpan({ cls: 'sb-new-ch-t', text: c.title });
      for (const note of c.notes) {
        const row = list.createDiv({ cls: 'sb-new-note-row' });
        row.createSpan({ cls: 'sb-new-row-t', text: note.title });
      }
    });

    if (!this.seed?.into) el.createDiv({ cls: 'sb-new-label', text: 'Name' });
    const name = el.createEl('input', {
      cls: 'sb-new-text',
      attr: { type: 'text', placeholder: plan.title, spellcheck: 'false' },
    });
    name.value = this.wish.name;
    name.toggle(!this.seed?.into);
    const where = el.createDiv({ cls: 'sb-new-hint' });
    const told = () => {
      where.setText(this.seed?.into ? `New notes at the end of ${this.seed.into.title}. Nothing already in it is changed.` : `Made in ${bookFolder(plan, this.parent, this.wish.name)}. Nothing you already have is touched.`);
    };
    told();
    name.addEventListener('input', () => { this.wish.name = name.value; told(); });

    // The one thing left to decide. Without the CLI there is nothing to decide: the book
    // is laid out either way, and the page says so rather than offering a dead switch.
    if (this.plugin.canWriteBooks()) {
      this.switch(el, 'Write the notes too', 'Off, each one is only its headings.', this.wish.write, v => { this.wish.write = v; });
    } else {
      el.createDiv({ cls: 'sb-new-hint', text: `All ${n} notes are laid out as their headings, for you to fill in.` });
    }
    return [this.seed?.into ? 'Add to the book' : 'Make the book', () => void this.make()];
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
    this.clearSteps();
    const stop = this.begin();
    this.trail.push('making');
    this.draw();
    try {
      this.madeAt = await this.plugin.importBook(this.from, scan, this.wish.name, this.parent, this.wish.kind,
        (text, at, of) => this.said(text, at, of), stop);
      this.said('');
    } catch (e) {
      if (!this.stopped) this.failed = `It stopped: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      this.busy = false;
      this.job = null;
      this.draw();
    }
  }

  private async make() {
    const plan = this.plan;
    if (!plan || this.busy) return;
    this.busy = true;
    this.clearSteps();
    const stop = this.begin();
    this.trail.push('making');
    this.draw();
    try {
      const into = this.seed?.into;
      const tell = (text: string, at?: number, of?: number) => this.said(text, at, of);
      this.madeAt = into ? await this.plugin.addTopic(plan, into.root, this.wish, tell, stop)
        : await this.plugin.createBook(plan, this.parent, this.wish, tell, stop);
      this.said('');
    } catch (e) {
      if (!this.stopped) this.failed = `It stopped: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      this.busy = false;
      this.job = null;
      this.draw();
    }
  }

  /** What the book is called before it exists, which is what this page is headed with. */
  private bookName(): string {
    return this.wish.name.trim() || this.plan?.title || (this.from ? baseName(this.from) : '') || 'A new book';
  }

  private pageMaking(el: HTMLElement): Act | null {
    if (this.failed) return this.pageFailed(el);
    const gaveUp = this.stopped && !this.busy;
    this.ask(el, this.bookName(), gaveUp
      ? (this.madeAt ? 'Stopped. What was made is yours to keep; the rest keep their headings.' : 'Stopped. Nothing was made.')
      : this.madeAt ? 'Made. It is in your library.'
      : undefined);

    if (this.now) {
      const line = el.createDiv({ cls: 'sb-new-now' });
      line.createSpan({ cls: 'sb-new-now-t', text: this.now });
      if (this.of) line.createSpan({ cls: 'sb-new-now-n', text: `${this.at} of ${this.of}` });
    }

    // How far along, as a bar: filling where the work can be counted, and sweeping while
    // the CLI is thinking, which cannot be.
    const bar = el.createDiv({ cls: 'sb-new-bar' + (this.busy && !this.of ? ' is-guessing' : '') + (gaveUp ? ' is-stopped' : '') });
    const run = bar.createDiv({ cls: 'sb-new-bar-run' });
    const through = this.madeAt && !gaveUp ? 1 : this.of ? this.at / this.of : 0;
    if (!this.busy || this.of) run.style.setProperty('--sb-through', `${Math.round(through * 100)}%`);

    // What is already done, newest first, so the thing just finished is under the line
    // that says what is happening.
    if (this.steps.length) {
      const list = el.createDiv({ cls: 'sb-new-steps' });
      for (const text of [...this.steps].reverse()) {
        const row = list.createDiv({ cls: 'sb-new-step' });
        setIcon(row.createSpan({ cls: 'sb-new-step-i' }), 'check');
        row.createSpan({ text });
      }
    }

    if (this.busy) return null;
    if (!this.madeAt) return gaveUp ? ['Close', () => this.close()] : null;
    return ['Open the book', () => {
      const at = this.madeAt as string, into = this.seed?.into;
      this.close();
      void (into ? this.plugin.api.open(into.root, at) : this.plugin.openBook(at));
    }];
  }

  /**
   * The CLI could not give a plan: most often because Claude Code is not signed in on this
   * machine. The book can still be made the way it was asked for, with every chapter and
   * note laid out as headings, so the answers already given are not thrown away.
   */
  private pageFailed(el: HTMLElement): Act | null {
    this.ask(el, 'Claude could not plan it', this.failed || '');
    const sign = el.createDiv({ cls: 'sb-new-note' });
    setIcon(sign.createSpan({ cls: 'sb-new-note-i' }), 'book-open');
    const words = sign.createDiv({ cls: 'sb-new-note-w' });
    words.createDiv({ cls: 'sb-new-note-t', text: 'You can still start the book' });
    words.createDiv({
      cls: 'sb-new-note-h',
      text: `“${this.bookName()}” is made as ${PAPERS.find(p => p[0] === this.wish.kind)?.[1].toLowerCase() || 'a notebook'}, empty, for you to write in. The chapters can be asked for again once Claude Code is signed in.`,
    });
    return ['Start it empty', () => void this.makeEmpty()];
  }
}
