// Book colours: every book (a folder) has one. It colours the book's cover in the
// library, the band across the top of its pages, and its headings. Until one is chosen a
// book takes a colour from the palette by its place among the vault's folders, so the
// colours stay put however the shelf is rearranged.

import { Modal, Setting, type App } from 'obsidian';

// Clear, present-day colours, each still dark enough to set a heading in on white paper.
// No red and no yellow: red is the tick's colour and yellow the highlighter's, and both
// must always stand out from the page.
export const PALETTE = [
  '#1e3a8a', '#3e63dd', '#2b9a66', '#ef5f00', '#8e4ec6', '#0d9b8a', '#d6409f', '#5b5bd6',
  '#a1715a', '#5c7c2f', '#0797b9', '#60646c',
];

// Every colour a book can be given by hand: thirty, a row to a family (warm, green, blue,
// violet and pink, quiet), none of them red or yellow.
export const CHOICES: Array<[string, string]> = [
  ['#ef5f00', 'Orange'], ['#b4642d', 'Copper'], ['#a65a3c', 'Terracotta'], ['#a1715a', 'Bronze'], ['#8b5e4a', 'Clay'], ['#7c5a3a', 'Walnut'],
  ['#5c7c2f', 'Olive'], ['#3f8f3f', 'Grass'], ['#2b9a66', 'Green'], ['#1f8a70', 'Jade'], ['#0d9b8a', 'Teal'], ['#116149', 'Forest'],
  ['#0797b9', 'Cyan'], ['#0b84c6', 'Sky'], ['#0d74ce', 'Blue'], ['#3e63dd', 'Indigo'], ['#1e3a8a', 'Navy'], ['#3b5a7a', 'Steel'],
  ['#5b5bd6', 'Iris'], ['#6e56cf', 'Violet'], ['#8e4ec6', 'Purple'], ['#ab4aba', 'Plum'], ['#d6409f', 'Pink'], ['#a0277e', 'Berry'],
  ['#60646c', 'Slate'], ['#3a3f47', 'Graphite'], ['#5f7161', 'Sage'], ['#7a6378', 'Mauve'], ['#8d7a5b', 'Sand'], ['#1f2a44', 'Ink'],
];

export class ColorModal extends Modal {
  constructor(app: App, private title: string, private current: string, private chosen: boolean, private pick: (hex: string | null) => void) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-color-modal');
    this.titleEl.setText(`Colour of “${this.title}”`);
    const grid = this.contentEl.createDiv({ cls: 'sb-swatches' });
    for (const [hex, name] of CHOICES) {
      const b = grid.createEl('button', { cls: 'sb-swatch' + (hex.toLowerCase() === this.current.toLowerCase() ? ' is-current' : ''), attr: { type: 'button', 'aria-label': name } });
      b.style.setProperty('--swatch', hex);
      b.onclick = () => { this.pick(hex); this.close(); };
    }
    new Setting(this.contentEl)
      .setName('Any colour')
      .addColorPicker(c => c.setValue(this.current).onChange(v => this.pick(v)));
    if (this.chosen) {
      new Setting(this.contentEl)
        .setName('Back to its own colour')
        .addButton(b => b.setButtonText('Reset').onClick(() => { this.pick(null); this.close(); }));
    }
  }

  onClose() { this.contentEl.empty(); }
}
