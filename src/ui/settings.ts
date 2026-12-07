// Settings: the reading itself (text size, one page or two) and which notes are left out.

import { PluginSettingTab, Setting, requireApiVersion, type App, type SettingDefinitionItem } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { AskBar } from './ask.ts';
import { KB_FOLDER } from '../core/knowledge.ts';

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
                  reload();
                });
            }),
          },
          ...books,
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
            desc: 'Haiku answers a word in a couple of seconds for about half a rupee. Opus is for the ones worth paying for.',
            shown: asking,
            control: set => set.addDropdown(d => d
              .addOptions({ haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' })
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
