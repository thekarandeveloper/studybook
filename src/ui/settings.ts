// Settings: the reading itself (text size, one page or two) and which notes are left out.

import { PluginSettingTab, Setting, requireApiVersion, type App, type SettingDefinitionItem } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { AskBar } from './ask.ts';
import { KB_FOLDER } from '../core/knowledge.ts';
import { MODELS } from '../core/ask.ts';

/** One row of settings: what it is called, what it says, and the control it carries. */
interface Row {
  name: string;
  desc?: string;
  /** Shown only while this is true; read again each time the tab is drawn. */
  shown?: () => boolean;
  /** Adds the control to a row that already has its name and description. */
  control?: (s: Setting) => void;
}

interface Group {
  heading: string;
  rows: Row[];
  shown?: () => boolean;
}

export class StudyBookSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: StudyBookPlugin) {
    super(app, plugin);
  }

  /**
   * The settings, once, for both ways Obsidian draws a tab: from definitions since 1.13,
   * which is also what its settings search reads, and by hand before that.
   */
  private groups(): Group[] {
    const p = this.plugin;
    const s = p.data.settings;
    const relayout = () => { p.save(); p.views().forEach(v => v.relayout()); };
    const reload = () => { p.save(); p.views().forEach(v => v.structureChanged()); };
    const a = s.ask;
    const asking = () => a.enabled;
    const mk = s.market;
    const marketOn = () => mk.enabled;

    const books: Row[] = Object.entries(p.data.books).map(([root, b]) => ({
      name: `Left out of “${root || `${this.app.vault.getName()} (whole vault)`}”`,
      desc: 'Paths inside the vault, one per line. A folder leaves out everything in it; * matches within one name.',
      control: set => set
        .addTextArea(t => {
          t.setValue(b.exclude.join('\n')).onChange(v => { b.exclude = v.split('\n').map(x => x.trim()).filter(Boolean); reload(); });
          t.inputEl.rows = Math.min(8, Math.max(2, b.exclude.length + 1));
        })
        .addExtraButton(btn => btn.setIcon('arrow-down-a-z').setTooltip('Forget the custom order').onClick(() => { b.order = []; reload(); })),
    }));

    // Where the versions are and whether they are being kept, said in one line rather
    // than left for the reader to guess from a toggle.
    const keeping = () => {
      const st = p.vcs?.status;
      if (!st) return 'History is kept on the desktop only.';
      if (st.ready) return `Kept in ${p.vcs.where || 'this vault'}, as ordinary git commits. Open it with git, or in any git client, whenever you like.`;
      return `Not being kept: ${st.why}.`;
    };

    const threads = () => Object.values(p.data.asks).reduce((n, l) => n + l.length, 0);
    const marked = Object.values(p.data.progress).reduce((n, f) => n + Object.keys(f).length, 0);
    const notes = Object.values(p.data.annotations).reduce((n, l) => n + l.length, 0);

    return [
      {
        heading: 'Reading',
        rows: [
          {
            name: 'Size',
            desc: 'How large the pages are shown, over fitting the pane. The book is laid out once, so its pages and page numbers never change.',
            control: set => set.addSlider(sl => sl.setLimits(60, 250, 10).setValue(Math.round((s.zoom ?? 1) * 100)).onChange(v => p.setZoom(v / 100))),
          },
          {
            name: 'On a phone',
            desc: 'The same book shows every heading and line where it is on the desktop, two pages at a time: pinch or double-tap a page to read it. A phone page sets the text again to the phone\'s width, which moves everything and counts the pages again.',
            control: set => set.addDropdown(d => d
              .addOptions({ book: 'The same book, two pages', reflow: 'A page of its own' })
              .setValue(s.phone ?? 'book')
              .onChange(v => { s.phone = v as 'book' | 'reflow'; reload(); })),
          },
          {
            name: 'Typeface',
            desc: 'Default is Apple’s system face, as in the course books. Handwriting is Kalam. Changing it sets the text again, so pages are counted again.',
            control: set => set.addDropdown(d => d
              .addOptions({ default: 'Default', serif: 'Serif', hand: 'Handwriting' })
              .setValue(s.font)
              .onChange(v => p.setLook({ font: v as typeof s.font }))),
          },
          {
            name: 'Binding',
            control: set => set.addDropdown(d => d
              .addOptions({ spiral: 'Spiral', normal: 'Normal' })
              .setValue(s.binding ?? 'spiral')
              .onChange(v => p.setLook({ binding: v as 'spiral' | 'normal' }))),
          },
          {
            name: 'Pages',
            desc: 'Fit to the pane shows two pages when there is room for two readable ones, and one otherwise.',
            control: set => set.addDropdown(d => d
              .addOptions({ auto: 'Fit to the pane', double: 'Two pages', single: 'One page' })
              .setValue(s.layout)
              .onChange(v => { s.layout = v as typeof s.layout; relayout(); })),
          },
          {
            name: 'Every note opens a fresh spread',
            desc: 'Each note at the top of a book starts on a left-hand page, as a chapter does, with a blank page before it when needed. Off, notes follow on; folders still always open a fresh spread.',
            control: set => set.addToggle(t => t.setValue(s.freshNotes !== false).onChange(v => { s.freshNotes = v; p.save(); p.views().forEach(view => view.reload()); })),
          },
          {
            name: 'Turn pages',
            desc: 'Next and previous turn the page over like paper. Off, the next pages simply appear. Always off when the system asks for reduced motion.',
            control: set => set.addToggle(t => t.setValue(s.pageTurn !== false).onChange(v => { s.pageTurn = v; p.save(); })),
          },
          {
            name: 'Justify text',
            desc: 'Straight right edges, like a printed book. Code and tables are never justified.',
            control: set => set.addToggle(t => t.setValue(s.justify).onChange(v => { s.justify = v; relayout(); })),
          },
        ],
      },
      {
        heading: 'What is in a book',
        rows: [
          {
            name: 'Always leave out',
            desc: 'File names skipped in every book, one per line. Hidden folders are always skipped.',
            control: set => set.addTextArea(t => {
              t.setValue(s.alwaysSkip.join('\n')).onChange(v => { s.alwaysSkip = v.split('\n').map(x => x.trim()).filter(Boolean); reload(); });
              t.inputEl.rows = 3;
            }),
          },
          {
            name: 'Knowledge base folder',
            desc: 'Where the records live: one note per topic, laid into every book that embeds it. No book holds this folder itself. Leave it empty to turn records off.',
            control: set => set.addText(t => {
              t.setPlaceholder(KB_FOLDER)
                .setValue(s.knowledge ?? KB_FOLDER)
                .onChange(v => {
                  s.knowledge = v.trim();
                  this.plugin.knowledge.moveTo(s.knowledge);
                  this.plugin.hideRecords();
                  reload();
                });
            }),
          },
          {
            name: 'Hide it in the file explorer',
            desc: 'The records folder is a database every book reads, not a book anybody opens, so Obsidian\u2019s file list leaves it out. Nothing is moved and nothing is lost: every record a note or a book embeds is laid out exactly as before, and turning this off brings the folder back at once.',
            shown: () => !!(s.knowledge ?? KB_FOLDER),
            control: set => set.addToggle(t => t.setValue(s.hideRecords !== false).onChange(v => {
              s.hideRecords = v;
              p.save();
              p.hideRecords();
            })),
          },
          ...books,
        ],
      },
      {
        heading: 'Version history',
        shown: () => !!p.vcs,
        rows: [
          {
            name: 'Keep every change',
            desc: 'The vault is a git repository and StudyBook commits each note a moment after it is written to, so a single word changed is a version you can go back to. Nothing is ever pushed anywhere, and nothing is deleted. Open it from the book\u2019s \u22ef menu.',
            control: set => set.addToggle(t => t.setValue(p.data.settings.history?.enabled !== false).onChange(v => {
              p.data.settings.history = { enabled: v };
              p.save();
              if (v) void p.vcs.setup(true).then(() => this.redraw());
              else this.redraw();
            })),
          },
          {
            name: 'Where it is kept',
            desc: keeping(),
            shown: () => p.data.settings.history?.enabled !== false,
            control: set => set.addButton(b => b.setButtonText(p.vcs.ready ? 'Check again' : 'Set it up now').onClick(() => {
              void p.vcs.setup(true).then(() => this.redraw());
            })),
          },
        ],
      },
      {
        heading: 'Ask Claude',
        shown: () => AskBar.possible(),
        rows: [
          {
            name: 'Ask about a passage',
            desc: 'Select words, or right-click a block, and ask the Claude CLI this machine is already signed in to. Every question spends that account. Off by default.',
            control: set => set.addToggle(t => t.setValue(a.enabled).onChange(v => { a.enabled = v; p.save(); this.redraw(); })),
          },
          {
            name: 'Model',
            desc: 'Opus answers as well as it can be answered, and StudyBook starts on it every time. Sonnet is quicker for most questions, Haiku answers a word in a couple of seconds. The ask bar has the same chooser beside the question, and a change in either lasts until Obsidian is started again.',
            shown: asking,
            control: set => set.addDropdown(d => d
              .addOptions(Object.fromEntries(MODELS.map(m => [m.id, m.name])))
              .setValue(a.model)
              .onChange(v => { a.model = v as typeof a.model; p.save(); })),
          },
          {
            name: 'Let Claude write whole books',
            desc: 'A new book can be planned and written by the CLI: one run for the plan, then one for every note in it. Agreed to in the new-book window the first time; turning this off asks again.',
            shown: asking,
            control: set => set.addToggle(t => t.setValue(a.writeBooks === true).onChange(v => { a.writeBooks = v; p.save(); })),
          },
          {
            name: 'Send a picture of the passage',
            desc: 'A photograph of that part of the page goes with the question, so a diagram is asked about as it is drawn, not as its source.',
            shown: asking,
            control: set => set.addToggle(t => t.setValue(a.screenshot).onChange(v => { a.screenshot = v; p.save(); })),
          },
          {
            name: 'Where the CLI is',
            desc: 'Left empty, the usual places are tried and then the PATH.',
            shown: asking,
            control: set => set.addText(t => t.setPlaceholder('claude').setValue(a.cli).onChange(v => { a.cli = v.trim(); p.save(); })),
          },
          {
            name: 'Threads',
            desc: `${threads()} passage${threads() === 1 ? '' : 's'} asked about. Each one carries on where it left off.`,
            shown: () => asking() && threads() > 0,
            control: set => set.addButton(b => b.setButtonText('Forget them all').setClass('mod-warning').onClick(() => { p.data.asks = {}; p.save(); this.redraw(); })),
          },
        ],
      },
      {
        heading: 'Job market',
        rows: [
          {
            name: 'Study for the job you want',
            desc: 'Reads open jobs for the job you study for (set it with the pencil over the library) from company job boards, remote job boards and Hacker News, and interview write-ups from LeetCode, then stars the topics they ask for and plans what to read each day. It is the one part of StudyBook that reads the web by itself; nothing from your vault is sent. See the Job tab in the contents.',
            control: set => set.addToggle(t => t.setValue(mk.enabled).onChange(v => { mk.enabled = v; p.save(); p.market.ticksChanged(); this.redraw(); if (v) void p.market.refresh(true); })),
          },
          {
            name: 'Read it again every day',
            desc: 'Once a day while StudyBook is open, a little after it starts.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.daily).onChange(v => { mk.daily = v; p.save(); })),
          },
          {
            name: 'Roles',
            desc: 'iOS roles only, or mobile roles that do not name a platform too.',
            shown: () => marketOn() && mk.job.how === 'ios',
            control: set => set.addDropdown(d => d.addOptions({ both: 'iOS and mobile', ios: 'iOS only' })
              .setValue(mk.target.roles.includes('mobile') ? 'both' : 'ios')
              .onChange(v => { mk.target.roles = v === 'ios' ? ['ios'] : ['ios', 'mobile']; p.save(); p.market.ticksChanged(); })),
          },
          {
            name: 'Company job boards',
            desc: 'Greenhouse, Lever, Ashby, SmartRecruiters, Workday and Recruitee boards of about 85 companies: Swiggy, Paytm, Meesho, CRED, Groww, Freshworks, PayPal, Adobe, Airbnb, Spotify and more.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.sources.boards).onChange(v => { mk.sources.boards = v; p.save(); })),
          },
          {
            name: 'Amazon and Atlassian',
            desc: 'Their own careers sites, searched for the job in India.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.sources.employers).onChange(v => { mk.sources.employers = v; p.save(); })),
          },
          {
            name: 'Remote job boards',
            desc: 'Himalayas, Remotive, RemoteOK, Jobicy, We Work Remotely and Arbeitnow.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.sources.remote).onChange(v => { mk.sources.remote = v; p.save(); })),
          },
          {
            name: 'Hacker News',
            desc: 'The month’s “Who is hiring?” thread.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.sources.hn).onChange(v => { mk.sources.hn = v; p.save(); })),
          },
          {
            name: 'Interview write-ups from LeetCode',
            desc: 'The newest iOS interview experiences on LeetCode Discuss, read for the questions asked.',
            shown: marketOn,
            control: set => set.addToggle(t => t.setValue(mk.sources.leetcode).onChange(v => { mk.sources.leetcode = v; p.save(); })),
          },
          {
            name: 'Search the web for interview experiences',
            desc: 'Every few days the Claude CLI searches GeeksforGeeks, Glassdoor, Blind, Reddit and blogs for interviews at the companies hiring for you. Uses Ask, and spends that account, a few rupees a search.',
            shown: () => marketOn() && AskBar.possible(),
            control: set => set.addToggle(t => t.setValue(mk.research).setDisabled(!asking()).onChange(v => { mk.research = v; p.save(); })),
          },
          {
            name: 'Your own interview notes',
            desc: 'A folder of notes about interviews you sat. Their questions count beside everyone else’s.',
            shown: marketOn,
            control: set => set.addText(t => t.setPlaceholder('Interviews').setValue(mk.notesFolder).onChange(v => { mk.notesFolder = v.trim(); p.save(); })),
          },
          {
            name: 'Adzuna (India)',
            desc: 'An app id and key from developer.adzuna.com, free: reaches the Indian listings Naukri and Indeed carry. Kept in this plugin’s data.json.',
            shown: marketOn,
            control: set => set
              .addText(t => t.setPlaceholder('App id').setValue(mk.keys.adzunaId || '').onChange(v => { mk.keys.adzunaId = v.trim() || undefined; p.save(); }))
              .addText(t => { t.setPlaceholder('App key').setValue(mk.keys.adzunaKey || '').onChange(v => { mk.keys.adzunaKey = v.trim() || undefined; p.save(); }); t.inputEl.type = 'password'; }),
          },
          {
            name: 'JSearch',
            desc: 'A RapidAPI key for JSearch, which reads Google for Jobs: LinkedIn, Naukri, Indeed and the rest. Kept in this plugin’s data.json.',
            shown: marketOn,
            control: set => set.addText(t => { t.setPlaceholder('RapidAPI key').setValue(mk.keys.jsearch || '').onChange(v => { mk.keys.jsearch = v.trim() || undefined; p.save(); }); t.inputEl.type = 'password'; }),
          },
          {
            name: 'Read it now',
            desc: p.market.last ? `Last read ${new Date(p.market.last).toLocaleString()}.` : 'Not read yet.',
            shown: marketOn,
            control: set => set.addButton(b => b.setButtonText('Read the market').onClick(() => void p.market.refresh(true))),
          },
        ],
      },
      {
        heading: 'Progress and notes',
        rows: [
          {
            name: 'Where it is kept',
            desc: `${marked} topics marked done and ${notes} highlights and notes, in this plugin's data.json inside the vault's ${this.app.vault.configDir} folder. Your notes are never written to.`,
          },
        ],
      },
    ];
  }

  private static fill(set: Setting, row: Row) {
    set.setName(row.name);
    if (row.desc) set.setDesc(row.desc);
    row.control?.(set);
  }

  /** Since 1.13: the tab as definitions, which Obsidian draws and searches. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return this.groups().map(g => ({
      type: 'group' as const,
      heading: g.heading,
      visible: g.shown,
      items: g.rows.map(r => ({
        name: r.name,
        desc: r.desc,
        visible: r.shown,
        render: (set: Setting) => StudyBookSettingTab.fill(set, r),
      })),
    }));
  }

  /** Before 1.13, the same rows drawn by hand. */
  display() {
    const { containerEl } = this;
    containerEl.empty();
    for (const g of this.groups()) {
      if (g.shown && !g.shown()) continue;
      new Setting(containerEl).setName(g.heading).setHeading();
      for (const r of g.rows) {
        if (r.shown && !r.shown()) continue;
        StudyBookSettingTab.fill(new Setting(containerEl), r);
      }
    }
  }

  /** After a change that adds or takes away rows. */
  private redraw() {
    if (requireApiVersion('1.13.0')) this.update();
    else this.display();
  }
}
