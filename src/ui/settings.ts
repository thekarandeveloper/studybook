// Settings: the reading itself (text size, one page or two) and which notes are left out.

import { PluginSettingTab, Setting, type App } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { AskBar } from './ask.ts';

export class StudyBookSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: StudyBookPlugin) {
    super(app, plugin);
  }

  display() {
    const { containerEl } = this;
    const p = this.plugin;
    const s = p.data.settings;
    const relayout = () => { p.save(); p.views().forEach(v => v.relayout()); };
    const reload = () => { p.save(); p.views().forEach(v => v.structureChanged()); };
    containerEl.empty();

    new Setting(containerEl).setName('Reading').setHeading();
    new Setting(containerEl)
      .setName('Size')
      .setDesc('How large the pages are shown, over fitting the pane. The book is laid out once, so its pages and page numbers never change.')
      .addSlider(sl => sl.setLimits(60, 250, 10).setValue(Math.round((s.zoom ?? 1) * 100)).setDynamicTooltip().onChange(v => p.setZoom(v / 100)));
    new Setting(containerEl)
      .setName('On a phone')
      .setDesc('The same book shows every heading and line where it is on the desktop, two pages at a time: pinch or double-tap a page to read it. A phone page sets the text again to the phone\'s width, which moves everything and counts the pages again.')
      .addDropdown(d => d
        .addOptions({ book: 'The same book, two pages', reflow: 'A page of its own' })
        .setValue(s.phone ?? 'book')
        .onChange(v => { s.phone = v as 'book' | 'reflow'; reload(); }));
    new Setting(containerEl)
      .setName('Typeface')
      .setDesc('Default is Apple’s system face, as in the course books. Handwriting is Kalam. Changing it sets the text again, so pages are counted again.')
      .addDropdown(d => d
        .addOptions({ default: 'Default', serif: 'Serif', hand: 'Handwriting' })
        .setValue(s.font)
        .onChange(v => p.setLook({ font: v as typeof s.font })));
    new Setting(containerEl)
      .setName('Binding')
      .addDropdown(d => d
        .addOptions({ spiral: 'Spiral', normal: 'Normal' })
        .setValue(s.binding ?? 'spiral')
        .onChange(v => p.setLook({ binding: v as 'spiral' | 'normal' })));
    new Setting(containerEl)
      .setName('Pages')
      .setDesc('Fit to the pane shows two pages when there is room for two readable ones, and one otherwise.')
      .addDropdown(d => d
        .addOptions({ auto: 'Fit to the pane', double: 'Two pages', single: 'One page' })
        .setValue(s.layout)
        .onChange(v => { s.layout = v as typeof s.layout; relayout(); }));
    new Setting(containerEl)
      .setName('Every note opens a fresh spread')
      .setDesc('Each note at the top of a book starts on a left-hand page, as a chapter does, with a blank page before it when needed. Off, notes follow on; folders still always open a fresh spread.')
      .addToggle(t => t.setValue(s.freshNotes !== false).onChange(v => { s.freshNotes = v; p.save(); p.views().forEach(view => view.reload()); }));
    new Setting(containerEl)
      .setName('Turn pages')
      .setDesc('Next and previous turn the page over like paper. Off, the next pages simply appear. Always off when the system asks for reduced motion.')
      .addToggle(t => t.setValue(s.pageTurn !== false).onChange(v => { s.pageTurn = v; p.save(); }));
    new Setting(containerEl)
      .setName('Justify text')
      .setDesc('Straight right edges, like a printed book. Code and tables are never justified.')
      .addToggle(t => t.setValue(s.justify).onChange(v => { s.justify = v; relayout(); }));

    new Setting(containerEl).setName('What is in a book').setHeading();
    new Setting(containerEl)
      .setName('Always leave out')
      .setDesc('File names skipped in every book, one per line. Hidden folders (.trash, .obsidian) are always skipped.')
      .addTextArea(t => {
        t.setValue(s.alwaysSkip.join('\n')).onChange(v => { s.alwaysSkip = v.split('\n').map(x => x.trim()).filter(Boolean); reload(); });
        t.inputEl.rows = 3;
      });

    for (const [root, b] of Object.entries(p.data.books)) {
      const name = root || `${this.app.vault.getName()} (whole vault)`;
      new Setting(containerEl)
        .setName(`Left out of “${name}”`)
        .setDesc('Paths inside the vault, one per line. A folder leaves out everything in it; * matches within one name.')
        .addTextArea(t => {
          t.setValue(b.exclude.join('\n')).onChange(v => { b.exclude = v.split('\n').map(x => x.trim()).filter(Boolean); reload(); });
          t.inputEl.rows = Math.min(8, Math.max(2, b.exclude.length + 1));
        })
        .addExtraButton(btn => btn.setIcon('arrow-down-a-z').setTooltip('Forget the custom order').onClick(() => { b.order = []; reload(); }));
    }

    // ── asking Claude ─────────────────────────────────────────────────────
    if (AskBar.possible()) {
      const a = s.ask;
      new Setting(containerEl).setName('Ask Claude').setHeading();
      new Setting(containerEl)
        .setName('Ask about a passage')
        .setDesc('Select words, or right-click a block, and ask the Claude CLI this machine is already signed in to. Every question spends that account. Off by default.')
        .addToggle(t => t.setValue(a.enabled).onChange(v => { a.enabled = v; p.save(); this.display(); }));
      if (a.enabled) {
        new Setting(containerEl)
          .setName('Model')
          .setDesc('Haiku answers a word in a couple of seconds for about half a rupee. Opus is for the ones worth paying for.')
          .addDropdown(d => d
            .addOptions({ haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' })
            .setValue(a.model)
            .onChange(v => { a.model = v as typeof a.model; p.save(); }));
        new Setting(containerEl)
          .setName('Send a picture of the passage')
          .setDesc('A photograph of that part of the page goes with the question, so a diagram is asked about as it is drawn, not as its source.')
          .addToggle(t => t.setValue(a.screenshot).onChange(v => { a.screenshot = v; p.save(); }));
        new Setting(containerEl)
          .setName('Where the CLI is')
          .setDesc('Left empty, the usual places are tried and then the PATH.')
          .addText(t => t.setPlaceholder('claude').setValue(a.cli).onChange(v => { a.cli = v.trim(); p.save(); }));
        const threads = Object.values(p.data.asks).reduce((n, l) => n + l.length, 0);
        if (threads) {
          new Setting(containerEl)
            .setName('Threads')
            .setDesc(`${threads} passage${threads === 1 ? '' : 's'} asked about. Each one carries on where it left off.`)
            .addButton(b => b.setButtonText('Forget them all').setWarning().onClick(() => { p.data.asks = {}; p.save(); this.display(); }));
        }
      }
    }

    new Setting(containerEl).setName('Progress and notes').setHeading();
    const marked = Object.values(p.data.progress).reduce((a, f) => a + Object.keys(f).length, 0);
    const notes = Object.values(p.data.annotations).reduce((a, l) => a + l.length, 0);
    new Setting(containerEl)
      .setName('Where it is kept')
      .setDesc(`${marked} topics marked done and ${notes} highlights and notes, in this plugin's data.json inside the vault's .obsidian folder. Your notes are never written to.`);
  }
}
