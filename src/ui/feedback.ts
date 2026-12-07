// Feedback, written where the reader is and sent from there.
//
// The words go to the developer's inbox through Formspree, a form-to-email service: the
// plugin has no server of its own, and the form id below only lets a message be delivered
// to the one address it was made for; it reads nothing and cannot be used to reach anybody
// else. Nothing is sent until Send is pressed, and only what the box shows is sent, with
// the versions under it, so a problem can be told apart from another.

import { apiVersion, Modal, Notice, Platform, requestUrl, setIcon, type App } from 'obsidian';

/** The Formspree form that delivers to the developer's inbox (the part after /f/ in its
 *  address). Empty: feedback is not set up, and Send says so rather than pretending. */
export const FEEDBACK_FORM = 'xyejyqgd';

type Kind = 'idea' | 'problem' | 'other';
/** Each kind: its label, its icon, and what the box asks for once it is chosen. */
const KINDS: [Kind, string, string, string][] = [
  ['idea', 'An idea', 'lightbulb', 'What would you like StudyBook to do?'],
  ['problem', 'Something is wrong', 'bug', 'What happened, and what did you expect instead?'],
  ['other', 'Something else', 'message-circle', 'Write anything at all…'],
];

/** The line under the message: which StudyBook, which Obsidian, which kind of device. */
export function aboutHere(version: string): string {
  const device = Platform.isPhone ? 'phone' : Platform.isTablet ? 'tablet' : Platform.isMacOS ? 'Mac' : Platform.isWin ? 'Windows' : Platform.isLinux ? 'Linux' : 'desktop';
  return `StudyBook ${version} · Obsidian ${apiVersion} · ${device}`;
}

async function send(body: Record<string, string>): Promise<boolean> {
  try {
    const r = await requestUrl({
      url: `https://formspree.io/f/${FEEDBACK_FORM}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      throw: false,
    });
    return r.status >= 200 && r.status < 300;
  } catch {
    return false;
  }
}

export class FeedbackModal extends Modal {
  private kind: Kind = 'idea';

  constructor(app: App, private version: string) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass('sb-feedback-modal');
    const c = this.contentEl;
    // A head of its own in place of Obsidian's plain title: the same heart-in-a-bubble as
    // the button that opened it, so the box is plainly where that button leads.
    const head = c.createDiv({ cls: 'sb-fb-head' });
    setIcon(head.createDiv({ cls: 'sb-fb-badge' }), 'message-square-heart');
    const words0 = head.createDiv({ cls: 'sb-fb-headwords' });
    words0.createDiv({ cls: 'sb-fb-title', text: 'Send feedback' });
    words0.createDiv({ cls: 'sb-fb-lead', text: 'What would make StudyBook better, or what got in your way? It goes straight to the person who makes it, and every word is read.' });

    const kinds = c.createDiv({ cls: 'sb-fb-kinds', attr: { role: 'radiogroup', 'aria-label': 'Kind of feedback' } });
    const text = c.createEl('textarea', { cls: 'sb-fb-text', attr: { rows: '6' } });
    const chips = KINDS.map(([k, label, icon, ask]) => {
      const b = kinds.createEl('button', { cls: 'sb-fb-kind', attr: { type: 'button', role: 'radio' } });
      setIcon(b.createSpan({ cls: 'sb-fb-kind-i' }), icon);
      b.createSpan({ text: label });
      const pick = () => {
        this.kind = k;
        chips.forEach(x => { x.toggleClass('is-on', x === b); x.setAttr('aria-checked', String(x === b)); });
        text.setAttr('placeholder', ask);
      };
      b.onclick = () => { pick(); text.focus(); };
      if (k === this.kind) queueMicrotask(pick);
      return b;
    });

    const replyRow = c.createDiv({ cls: 'sb-fb-reply' });
    setIcon(replyRow.createSpan({ cls: 'sb-fb-reply-i' }), 'mail');
    const reply = replyRow.createEl('input', { attr: { type: 'email', placeholder: 'Your email, if you would like a reply (optional)' } });

    const foot = c.createDiv({ cls: 'sb-fb-foot' });
    const buttons = foot.createDiv({ cls: 'sb-fb-buttons' });
    const cancel = buttons.createEl('button', { cls: 'sb-fb-cancel', text: 'Cancel', attr: { type: 'button' } });
    const go = buttons.createEl('button', { cls: 'sb-fb-send mod-cta', attr: { type: 'button' } });
    const goLabel = go.createSpan({ text: 'Send' });
    setIcon(go.createSpan({ cls: 'sb-fb-send-i' }), 'send');
    cancel.onclick = () => this.close();
    const ready = () => go.toggleAttribute('disabled', !text.value.trim());
    text.addEventListener('input', ready);
    ready();

    // Sent: the box gives way to a thank-you, which closes itself.
    const thanks = () => {
      c.empty();
      const done = c.createDiv({ cls: 'sb-fb-done' });
      setIcon(done.createDiv({ cls: 'sb-fb-done-badge' }), 'heart');
      done.createDiv({ cls: 'sb-fb-title', text: 'Thank you!' });
      done.createDiv({ cls: 'sb-fb-lead', text: reply.value.trim() ? 'It is on its way. You will hear back at the address you gave.' : 'It is on its way, and it will be read.' });
      window.setTimeout(() => this.close(), 1800);
    };

    const submit = async () => {
      const words = text.value.trim();
      if (!words || go.hasAttribute('disabled')) return;
      if (!FEEDBACK_FORM) { new Notice('StudyBook: feedback is not set up in this build yet.'); return; }
      goLabel.setText('Sending…');
      go.addClass('is-sending');
      go.setAttr('disabled', 'true');
      const kindName = KINDS.find(([k]) => k === this.kind)![1];
      const first = words.split('\n')[0].slice(0, 60);
      const from = reply.value.trim();
      const ok = await send({
        _subject: `StudyBook feedback · ${kindName} · ${first}`,
        kind: kindName,
        message: words,
        ...(from ? { email: from } : {}),
        about: aboutHere(this.version),
      });
      if (ok) { thanks(); return; }
      goLabel.setText('Send');
      go.removeClass('is-sending');
      ready();
      new Notice('StudyBook: the feedback could not be sent. Check the connection and try again; what you wrote is still here.');
    };
    go.onclick = () => void submit();
    text.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); }
    });
    window.setTimeout(() => text.focus(), 20);
  }

  onClose() {
    this.contentEl.empty();
  }
}
