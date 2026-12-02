// Asking first.
//
// One thing in this plugin writes into somebody's note, and it asks before it does. A
// window of Obsidian's own rather than the browser's confirm box: the browser's blocks
// the whole app, cannot be styled, and on some platforms does not appear at all.

import { Modal, type App } from 'obsidian';

class ConfirmModal extends Modal {
  private answered = false;

  constructor(
    app: App,
    private heading: string,
    private body: string,
    private yes: string,
    private then: (ok: boolean) => void,
  ) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-confirm-modal');
    const el = this.contentEl;
    el.addClass('sb-root', 'sb-confirm');
    el.createDiv({ cls: 'sb-confirm-t', text: this.heading });
    el.createDiv({ cls: 'sb-confirm-b', text: this.body });
    const acts = el.createDiv({ cls: 'sb-confirm-acts' });
    const no = acts.createEl('button', { cls: 'sb-confirm-btn', text: 'Cancel', attr: { type: 'button' } });
    no.onclick = () => this.close();
    const ok = acts.createEl('button', { cls: 'sb-confirm-btn is-primary', text: this.yes, attr: { type: 'button' } });
    ok.onclick = () => { this.answered = true; this.close(); this.then(true); };
    window.setTimeout(() => ok.focus(), 20);
  }

  onClose() {
    this.contentEl.empty();
    if (!this.answered) this.then(false);
  }
}

/** Yes or no, from the reader, before something is written. */
export function confirm(app: App, heading: string, body: string, yes: string): Promise<boolean> {
  return new Promise(resolve => {
    new ConfirmModal(app, heading, body, yes, resolve).open();
  });
}
