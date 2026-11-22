// Renaming a book: its folder, through Obsidian's own rename, so links into its notes are
// kept and everything StudyBook keeps about it (progress, highlights, colour, order) follows
// the new name.

import { Modal, Notice, TFolder, type App } from 'obsidian';

export class RenameModal extends Modal {
  constructor(app: App, private folder: TFolder) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-rename-modal');
    this.titleEl.setText('Rename book');
    const input = this.contentEl.createEl('input', { cls: 'sb-rename-input', attr: { type: 'text', spellcheck: 'false' } });
    input.value = this.folder.name;
    const hint = this.contentEl.createDiv({ cls: 'sb-rename-hint' });
    const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: 'Cancel' });
    const save = buttons.createEl('button', { cls: 'mod-cta', text: 'Rename' });
    cancel.onclick = () => this.close();

    const problem = (name: string): string => {
      if (!name) return 'A book needs a name.';
      if (/[\\/:]/.test(name)) return 'A name cannot have / \\ or : in it.';
      if (name.startsWith('.')) return 'A name cannot start with a dot.';
      const parent = this.folder.parent?.path && this.folder.parent.path !== '/' ? this.folder.parent.path + '/' : '';
      if (name !== this.folder.name && this.app.vault.getAbstractFileByPath(parent + name)) return 'There is already a folder with that name here.';
      return '';
    };
    const check = () => {
      const p = problem(input.value.trim());
      hint.setText(p);
      save.toggleAttribute('disabled', !!p);
      return !p;
    };
    const go = async () => {
      const name = input.value.trim();
      if (!check()) return;
      if (name === this.folder.name) { this.close(); return; }
      const parent = this.folder.parent?.path && this.folder.parent.path !== '/' ? this.folder.parent.path + '/' : '';
      try {
        await this.app.fileManager.renameFile(this.folder, parent + name);
        this.close();
      } catch (e) {
        new Notice(`Could not rename: ${(e as Error).message}`);
      }
    };
    input.addEventListener('input', check);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); void go(); }
    });
    save.onclick = () => void go();
    window.setTimeout(() => {
      input.focus();
      // The name chosen, its number left as it is: "3. Concurrency" selects "Concurrency".
      const m = /^\d+(?:\.\d+)*(?:[.)\-_:]\s*|\s+)/.exec(this.folder.name);
      input.setSelectionRange(m ? m[0].length : 0, input.value.length);
    }, 0);
  }

  onClose() { this.contentEl.empty(); }
}
