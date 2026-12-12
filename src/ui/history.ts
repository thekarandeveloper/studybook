// The history panel: every version of a note, and the way back to one.
//
// It opens over the desk like the ask bar does: the versions of the note in front of you
// down the left, newest first, and what changed in the one you are on down the right, in
// the same two colours the edit card uses. Moving through the list with the arrow keys
// walks the note backwards through its own writing.
//
// Putting a version back is the only thing here that writes, it asks first, and it keeps
// what it replaced as a version of its own, so nothing can be lost by pressing it.

import { MarkdownRenderer, setIcon } from 'obsidian';
import { previewOf } from '../core/diffview.ts';
import { confirm } from './confirm.ts';
import { whenSaid, type DiffLine, type Version } from '../core/git.ts';
import { noteName } from '../core/git.ts';
import type { ReaderView } from './reader.ts';

type Scope = 'note' | 'book';
/** How a change is shown: as the note reads, or as the lines of markdown that changed. */
type Look = 'page' | 'lines';
let look: Look = 'page';

export class HistoryPanel {
  private el: HTMLElement;
  private whereEl!: HTMLElement;
  private listEl!: HTMLElement;
  private changeEl!: HTMLElement;
  private footEl!: HTMLElement;
  private segEl!: HTMLElement;

  private path = '';
  private scope: Scope = 'note';
  private versions: Version[] = [];
  private at = 0;
  /** The read in flight, so an answer that arrives after the panel moved on is dropped. */
  private token = 0;

  constructor(private view: ReaderView, host: HTMLElement) {
    this.el = host.createDiv({ cls: 'sb-hist', attr: { role: 'dialog', 'aria-label': 'History' } });
    this.build();
  }

  get open(): boolean {
    return this.el.hasClass('is-shown');
  }

  private build() {
    const head = this.el.createDiv({ cls: 'sb-hist-head' });
    const mark = head.createDiv({ cls: 'sb-hist-mark' });
    setIcon(mark, 'history');
    const names = head.createDiv({ cls: 'sb-hist-names' });
    names.createDiv({ cls: 'sb-hist-title', text: 'History' });
    this.whereEl = names.createDiv({ cls: 'sb-hist-where' });

    // This note, or everything that has changed in the vault: the same list, read two
    // ways, because "what did I change this morning" is not about one note.
    this.segEl = head.createDiv({ cls: 'sb-hist-seg', attr: { role: 'group', 'aria-label': 'What to show' } });
    const seg = (label: string, which: Scope) => {
      const b = this.segEl.createEl('button', { cls: 'sb-hist-segbtn', text: label, attr: { type: 'button' } });
      b.onclick = () => { if (this.scope !== which) { this.scope = which; void this.load(); } };
      return b;
    };
    seg('This note', 'note');
    seg('Everything', 'book');

    const shut = head.createEl('button', { cls: 'sb-hist-x', attr: { type: 'button', 'aria-label': 'Close' } });
    setIcon(shut, 'x');
    shut.onclick = () => this.close();

    const body = this.el.createDiv({ cls: 'sb-hist-body' });
    this.listEl = body.createDiv({ cls: 'sb-hist-list', attr: { role: 'listbox', 'aria-label': 'Versions' } });
    const right = body.createDiv({ cls: 'sb-hist-right' });
    this.changeEl = right.createDiv({ cls: 'sb-hist-change' });
    this.footEl = right.createDiv({ cls: 'sb-hist-foot' });

    this.el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.goTo(this.at + (e.key === 'ArrowDown' ? 1 : -1));
      }
    });
    this.view.registerDomEvent(activeDocument, 'pointerdown', e => {
      if (!this.open) return;
      const t = e.target as HTMLElement;
      if (this.el.contains(t) || t.closest('.sb-hist, .menu, .modal-container')) return;
      this.close();
    });
  }

  toggle(path: string) {
    if (this.open) { this.close(); return; }
    void this.show(path);
  }

  async show(path: string) {
    this.path = path;
    this.el.addClass('is-shown');
    this.el.setAttr('tabindex', '-1');
    this.el.focus();
    await this.load();
  }

  close() {
    this.el.removeClass('is-shown');
    this.view.contentEl.focus();
  }

  // ── the list ────────────────────────────────────────────────────────────

  private async load() {
    const h = this.view.plugin.vcs;
    for (const b of Array.from(this.segEl.children)) {
      b.toggleClass('is-on', (b.textContent === 'This note') === (this.scope === 'note'));
    }
    this.whereEl.setText(this.scope === 'note' ? noteName(this.path) : 'Every note in the vault');
    this.listEl.empty();
    this.changeEl.empty();
    this.footEl.empty();
    this.at = 0;

    if (!h.ready) {
      this.sayNothing(h.status.why || 'history is not set up');
      return;
    }
    this.listEl.createDiv({ cls: 'sb-hist-wait', text: 'Reading the history…' });
    // Anything typed a moment ago is a version before the list is drawn, so what is on
    // the page and what is at the top of the list are the same thing.
    await h.flush();
    const mine = ++this.token;
    const list = this.scope === 'note' ? await h.versions(this.path) : await h.allVersions();
    if (mine !== this.token) return;
    this.versions = list;
    this.listEl.empty();
    if (!list.length) {
      this.sayNothing(this.scope === 'note'
        ? 'This note has not changed since StudyBook started keeping history.'
        : 'Nothing has changed yet.');
      return;
    }
    for (const [i, v] of list.entries()) {
      const row = this.listEl.createDiv({ cls: 'sb-hist-row', attr: { role: 'option' } });
      row.createDiv({ cls: 'sb-hist-when', text: whenSaid(v.at) });
      row.createDiv({ cls: 'sb-hist-what', text: v.subject });
      const counts = row.createDiv({ cls: 'sb-hist-counts' });
      if (v.added) counts.createSpan({ cls: 'sb-hist-n is-in', text: `+${v.added}` });
      if (v.removed) counts.createSpan({ cls: 'sb-hist-n is-out', text: `−${v.removed}` });
      if (i === list.length - 1) row.createDiv({ cls: 'sb-hist-first', text: 'where it begins' });
      row.onclick = () => this.goTo(i);
    }
    this.goTo(0);
  }

  private sayNothing(why: string) {
    const box = this.listEl.createDiv({ cls: 'sb-hist-none' });
    setIcon(box.createDiv({ cls: 'sb-hist-none-i' }), 'history');
    box.createDiv({ cls: 'sb-hist-none-t', text: why });
    if (!this.view.plugin.vcs.ready) {
      const go = box.createEl('button', { cls: 'sb-hist-btn is-primary', text: 'Set it up now', attr: { type: 'button' } });
      go.onclick = () => void this.setUp(go);
    }
  }

  private async setUp(btn: HTMLElement) {
    btn.setText('Setting up…');
    const state = await this.view.plugin.vcs.setup(true);
    if (state.ready) void this.load();
    else btn.setText(state.why || 'It could not be set up');
  }

  // ── one version ─────────────────────────────────────────────────────────

  private goTo(i: number) {
    if (!this.versions.length) return;
    this.at = Math.max(0, Math.min(this.versions.length - 1, i));
    const rows = Array.from(this.listEl.querySelectorAll<HTMLElement>('.sb-hist-row'));
    rows.forEach((r, n) => {
      r.toggleClass('is-on', n === this.at);
      r.setAttr('aria-selected', String(n === this.at));
    });
    rows[this.at]?.scrollIntoView({ block: 'nearest' });
    void this.drawChange();
  }

  private async drawChange() {
    const v = this.versions[this.at];
    if (!v) return;
    const mine = ++this.token;
    this.changeEl.empty();
    this.changeEl.createDiv({ cls: 'sb-hist-wait', text: 'Reading the change…' });
    // In the whole-vault list a version may be of another note: it is shown as the change
    // to whatever it touched, which is what was asked for.
    const path = this.scope === 'note' ? this.path : '';
    const lines = await this.view.plugin.vcs.changeIn(v.hash, path || '.');
    if (mine !== this.token) return;
    this.changeEl.empty();
    const head = this.changeEl.createDiv({ cls: 'sb-hist-change-head' });
    head.createSpan({ cls: 'sb-hist-change-when', text: whenSaid(v.at) });
    head.createSpan({ cls: 'sb-hist-change-id', text: v.hash.slice(0, 7) });
    if (!lines.length) {
      this.changeEl.createDiv({ cls: 'sb-hist-flat', text: 'Nothing of this note changed in this version.' });
    } else {
      // As the note reads, or as its lines: the page is for reading what changed, the lines
      // for seeing exactly which characters did.
      const seg = head.createDiv({ cls: 'sb-hist-seg sb-hist-look', attr: { role: 'group', 'aria-label': 'Show the change' } });
      const body = this.changeEl.createDiv();
      const draw = () => {
        body.empty();
        if (look === 'page') this.drawPage(body, lines, path);
        else {
          const box = body.createDiv({ cls: 'sb-hist-diff' });
          for (const l of lines) this.drawLine(box, l);
        }
      };
      for (const [label, which] of [['Page', 'page'], ['Lines', 'lines']] as const) {
        const b = seg.createEl('button', { cls: 'sb-hist-segbtn', text: label, attr: { type: 'button' } });
        b.toggleClass('is-on', look === which);
        b.onclick = () => {
          look = which;
          for (const x of Array.from(seg.children)) x.toggleClass('is-on', x === b);
          draw();
        };
      }
      draw();
    }
    this.drawFoot(v);
  }

  /** The change as the note reads: what went struck through, what came marked in. */
  private drawPage(box: HTMLElement, lines: DiffLine[], path: string) {
    const parts = previewOf(lines);
    parts.forEach((md, i) => {
      if (i) box.createDiv({ cls: 'sb-hist-gap' });
      const page = box.createDiv({ cls: 'sb-hist-page markdown-rendered' });
      void MarkdownRenderer.render(this.view.app, md, page, path, this.view);
    });
  }

  private drawLine(box: HTMLElement, l: DiffLine) {
    if (l.kind === 'gap') { box.createDiv({ cls: 'sb-hist-gap' }); return; }
    const row = box.createDiv({ cls: `sb-hist-line is-${l.kind}` });
    row.createSpan({ cls: 'sb-hist-sign', text: l.kind === 'in' ? '+' : l.kind === 'out' ? '−' : '' });
    row.createSpan({ cls: 'sb-hist-text', text: l.text || ' ' });
  }

  private drawFoot(v: Version) {
    this.footEl.empty();
    const n = this.versions.length;
    this.footEl.createDiv({ cls: 'sb-hist-count', text: `${n} version${n === 1 ? '' : 's'} kept` });
    const acts = this.footEl.createDiv({ cls: 'sb-hist-acts' });
    const act = (icon: string, label: string, run: () => void | Promise<void>, primary = false) => {
      const b = acts.createEl('button', { cls: `sb-hist-btn${primary ? ' is-primary' : ''}`, attr: { type: 'button' } });
      setIcon(b.createSpan({ cls: 'sb-hist-btn-i' }), icon);
      b.createSpan({ text: label });
      b.onclick = () => void run();
      return b;
    };
    if (this.scope === 'note') {
      act('rotate-ccw', 'Put this version back', () => this.putBack(v), true);
      act('copy', 'Copy this version', async () => {
        const text = await this.view.plugin.vcs.noteAt(v.hash, this.path);
        if (text === null) return;
        await navigator.clipboard.writeText(text);
        this.footEl.createDiv({ cls: 'sb-hist-said', text: 'Copied.' });
        window.setTimeout(() => this.footEl.querySelector('.sb-hist-said')?.remove(), 1600);
      });
    } else {
      this.footEl.createDiv({ cls: 'sb-hist-count', text: 'Open a note to put one of its versions back.' });
    }
  }

  private async putBack(v: Version) {
    const when = whenSaid(v.at);
    const ok = await confirm(
      this.view.app,
      'Put this version back?',
      `${noteName(this.path)} goes back to how it read at ${when}. What is in it now is kept as a version of its own, so this can be undone by coming back here.`,
      'Put it back',
    );
    if (!ok) return;
    const done = await this.view.plugin.vcs.restore(v.hash, this.path);
    if (done) await this.load();
  }
}
