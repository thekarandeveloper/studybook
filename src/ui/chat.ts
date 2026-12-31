// The Ask panel: a conversation about everything being studied, down the right side.
//
// It is Life's Ask, on this side: the same head, bubbles, openers and box. The ask bar at the
// foot of a book is about the words under your hand; this is about all of it, and stays open
// while pages turn.
//
// The conversation belongs to the plugin, not to the panel (`Chat`), so closing the panel
// does not lose an answer on its way.

import { ItemView, MarkdownRenderer, Menu, Notice, setIcon, type WorkspaceLeaf } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { lineDiff, type Change } from '../core/agent.ts';
import { MODELS, modelName, newAskId, wantsEdit, type Ask, type Turn } from '../core/ask.ts';
import { CHAT, hashAt, noteNamed, placesFor, starters, type Live, type Place } from '../core/chat.ts';
import { joinPath, tempDir, wasStopped, writeFile } from '../core/claude.ts';
import { parseName } from '../core/names.ts';
import { AskBar } from './ask.ts';

export const CHAT_TYPE = 'studybook-chat';

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const titleOf = (path: string) => parseName(path.split('/').pop() || path).title || path;

interface Made { list: Change[]; applied: boolean }

/** The conversation itself. */
export class Chat {
  ask: Ask | null = null;
  /** The editing switch, off until the reader turns it on. */
  editing = false;
  live: Live | null = null;
  /** What each turn changed, or offers to. Not kept past this sitting: Undo is for now. */
  made = new WeakMap<Turn, Made>();
  /** Words given back to the box when a turn was stopped or failed. */
  back: { q: string; files: string[] } | null = null;
  onTurn: () => void = () => {};
  onLive: () => void = () => {};
  private stopper: AbortController | null = null;
  private begun = false;

  constructor(private plugin: StudyBookPlugin) {}

  get busy() { return !!this.stopper; }

  /** The thread last talked in, the first time the panel is opened. */
  begin() {
    if (this.begun) return;
    this.begun = true;
    this.ask = this.past()[0] ?? null;
  }

  past(): Ask[] {
    return (this.plugin.data.asks[CHAT] || []).filter(a => a.turns.length).sort((a, b) => b.updated - a.updated);
  }

  pick(ask: Ask | null) {
    if (this.busy) return;
    this.ask = ask;
    this.onTurn();
  }

  drop(ask: Ask) {
    if (this.busy) return;
    this.plugin.deleteAsk(CHAT, ask.id);
    if (this.ask === ask) this.ask = null;
    this.onTurn();
  }

  stop() { this.stopper?.abort(); }

  async send(q: string, files: string[] = []) {
    if (this.busy) return;
    const now = Date.now();
    const ask = this.ask ??= { id: newAskId(now), quote: '', prefix: '', suffix: '', heading: '', session: '', turns: [], created: now, updated: now };
    const edit = this.editing;
    const said = q || 'What is in this?';
    const turn: Turn = { q: said, a: '', t: now, files: files.length ? files : undefined, kind: edit ? 'edit' : 'chapter', model: this.plugin.data.settings.ask.model };
    ask.turns.push(turn);
    const stopper = this.stopper = new AbortController();
    this.live = { stage: 'thinking', text: '' };
    this.onTurn();
    try {
      const study = await this.plugin.study();
      const r = await this.plugin.runBook('all', '', ask, said, files, edit, study.open, stopper.signal, {
        study, live: l => { this.live = l; this.onLive(); },
      });
      turn.a = r.text;
      if (r.changes.length) await this.land(turn, r.changes);
    } catch (e) {
      ask.turns = ask.turns.filter(t => t !== turn);
      if (!ask.turns.length) this.ask = null;
      this.back = { q, files };
      if (!wasStopped(e)) new Notice(`Claude: ${(e as Error).message}`);
    } finally {
      this.stopper = null;
      this.live = null;
      if (ask.turns.length) this.plugin.saveAsk(CHAT, ask);
      this.onTurn();
    }
  }

  private async land(turn: Turn, list: Change[]) {
    if (this.plugin.data.settings.ask.editMode === 'review') { this.made.set(turn, { list, applied: false }); return; }
    await this.write(turn, list);
  }

  async write(turn: Turn, list: Change[]) {
    const r = await this.plugin.applyChanges(list);
    if (r.missed.length) new Notice(`Left alone, because they changed while Claude worked: ${r.missed.map(c => titleOf(c.path)).join(', ')}.`);
    if (r.done.length) this.made.set(turn, { list: r.done, applied: true });
    else this.made.delete(turn);
    this.onTurn();
  }

  leave(turn: Turn) { this.made.delete(turn); this.onTurn(); }

  async undo(turn: Turn) {
    const m = this.made.get(turn);
    if (!m?.applied) return;
    // Taken off first, so a second press while the first is working undoes nothing.
    this.made.delete(turn);
    const r = await this.plugin.undoChanges(m.list);
    if (r.missed) new Notice(`${r.missed} ${r.missed === 1 ? 'note was' : 'notes were'} changed again since, so left as ${r.missed === 1 ? 'it is' : 'they are'}.`);
    turn.a += '\n\n*Undone.*';
    if (this.ask) this.plugin.saveAsk(CHAT, this.ask);
    this.onTurn();
  }
}

export class ChatView extends ItemView {
  private headEl!: HTMLElement;
  private threadEl!: HTMLElement;
  private footEl!: HTMLElement;
  private liveEl: HTMLElement | null = null;
  private input: HTMLTextAreaElement | null = null;
  private clipsEl!: HTMLElement;
  private listEl!: HTMLElement;
  private sendEl!: HTMLButtonElement;
  private clips: { name: string; path: string }[] = [];
  private places: Place[] = [];
  private hash: { from: number; list: Place[]; at: number } | null = null;
  private timer = 0;

  constructor(leaf: WorkspaceLeaf, private plugin: StudyBookPlugin) { super(leaf); }

  getViewType() { return CHAT_TYPE; }
  getDisplayText() { return 'Ask'; }
  getIcon() { return 'sparkles'; }

  private get chat() { return this.plugin.chat; }

  async onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass('sb-root', 'sb-chat');
    this.headEl = el.createDiv({ cls: 'sb-chat-head' });
    this.threadEl = el.createDiv({ cls: 'sb-chat-thread' });
    this.footEl = el.createDiv({ cls: 'sb-chat-foot' });
    this.chat.begin();
    this.chat.onTurn = () => { this.takeBack(); this.draw(); };
    this.chat.onLive = () => this.liveSoon();
    this.registerDomEvent(el, 'dragover', e => { e.preventDefault(); el.addClass('is-over'); });
    this.registerDomEvent(el, 'dragleave', e => { if (!el.contains(e.relatedTarget as Node)) el.removeClass('is-over'); });
    this.registerDomEvent(el, 'drop', e => {
      e.preventDefault();
      el.removeClass('is-over');
      if (this.plugin.canAsk()) void this.take([...(e.dataTransfer?.files ?? [])]);
    });
    this.buildFoot();
    this.draw();
  }

  async onClose() {
    window.clearTimeout(this.timer);
    this.chat.onTurn = () => {};
    this.chat.onLive = () => {};
  }

  focus() { window.setTimeout(() => this.input?.focus(), 30); }

  // ── drawing ─────────────────────────────────────────────────────────────

  private button(host: HTMLElement, icon: string, label: string, run: (e: MouseEvent) => void, cls = 'sb-chat-ib') {
    const b = host.createEl('button', { cls, attr: { type: 'button', 'aria-label': label } });
    setIcon(b, icon);
    b.onclick = run;
    return b;
  }

  private drawHead() {
    const h = this.headEl;
    h.empty();
    setIcon(h.createSpan({ cls: 'sb-chat-star' }), 'sparkles');
    h.createDiv({ cls: 'sb-chat-title', text: 'Ask' });
    if (!this.chat.busy) {
      if (this.chat.past().length > (this.chat.ask ? 1 : 0)) this.button(h, 'history', 'Earlier chats', e => this.earlier(e));
      if (this.chat.ask) this.button(h, 'message-square-plus', 'New chat', () => { this.chat.pick(null); this.focus(); });
    }
    this.button(h, 'x', 'Close Ask', () => void this.plugin.toggleChat());
  }

  private earlier(e: MouseEvent) {
    const menu = new Menu();
    for (const a of this.chat.past().slice(0, 15)) {
      const q = a.turns[0].q.replace(/\s+/g, ' ');
      menu.addItem(it => it.setTitle(q.length > 46 ? `${q.slice(0, 46)}…` : q).setChecked(a === this.chat.ask).onClick(() => this.chat.pick(a)));
    }
    const open = this.chat.ask;
    if (open) {
      menu.addSeparator();
      menu.addItem(it => it.setTitle('Delete this chat').setIcon('trash-2').onClick(() => this.chat.drop(open)));
    }
    menu.showAtMouseEvent(e);
  }

  private draw() {
    this.drawHead();
    const el = this.threadEl;
    el.empty();
    this.liveEl = null;
    const on = this.plugin.canAsk();
    this.footEl.toggleClass('is-off', !on);
    if (!on) { this.drawAllow(); return; }
    this.drawSend();
    const turns = this.chat.ask?.turns ?? [];
    if (!turns.length) { this.drawStarters(); return; }
    const paths = this.app.vault.getMarkdownFiles().map(f => f.path);
    turns.forEach((t, i) => {
      if (t.files?.length) {
        const row = el.createDiv({ cls: 'sb-chat-sent' });
        for (const f of t.files) this.chip(row, f.split('/').pop()?.replace(/^\d+-/, '') || 'file');
      }
      el.createDiv({ cls: 'sb-chat-q' }).createSpan({ text: t.q });
      const last = i === turns.length - 1;
      if (last && this.chat.busy) { this.liveEl = el.createDiv({ cls: 'sb-chat-live' }); this.drawLive(); return; }
      const a = el.createDiv({ cls: 'sb-chat-a markdown-rendered' });
      void this.markdown(t.a, a, paths).then(() => { if (last) this.toEnd(); });
      const made = this.chat.made.get(t);
      if (made) this.drawMade(el, t, made);
      else if (last && t.kind !== 'edit' && wantsEdit(t.q)) {
        this.act(el.createDiv({ cls: 'sb-chat-acts' }), 'file-pen', 'Turn on Edit and do it', () => {
          this.setEditing(true);
          void this.chat.send(t.q, t.files);
        });
      }
    });
    this.toEnd();
  }

  private toEnd() { this.threadEl.scrollTop = this.threadEl.scrollHeight; }

  /** An answer set as a note is, with the notes it names made into something to press. */
  private async markdown(text: string, host: HTMLElement, paths: string[]) {
    await MarkdownRenderer.render(this.app, text, host, '', this);
    host.findAll('code').forEach(c => {
      if (c.closest('pre')) return;
      const path = noteNamed(c.textContent || '', paths);
      if (!path) return;
      const b = createEl('a', { cls: 'sb-chat-note', text: titleOf(path), attr: { 'aria-label': path } });
      b.onclick = e => { e.preventDefault(); this.openNote(path); };
      c.replaceWith(b);
    });
  }

  private openNote(path: string) {
    const book = this.plugin.api.books().filter(b => path.startsWith(`${b.root}/`)).sort((a, b) => b.root.length - a.root.length)[0];
    void this.plugin.api.open(book?.root ?? '', path);
  }

  private drawAllow() {
    const box = this.threadEl.createDiv({ cls: 'sb-chat-allow' });
    box.createDiv({ text: AskBar.possible() ? 'Ask sends your notes and progress to Claude, on your own account.' : 'Ask needs the desktop app.' });
    if (!AskBar.possible()) return;
    const b = box.createEl('button', { cls: 'sb-chat-go', text: 'Turn on Ask', attr: { type: 'button' } });
    b.onclick = () => {
      this.plugin.data.settings.ask.enabled = true;
      this.plugin.save();
      this.plugin.views().forEach(v => v.contentEl.addClass('sb-can-ask'));
      this.draw();
      this.focus();
    };
  }

  private drawStarters() {
    const m = this.plugin.market;
    const box = this.threadEl.createDiv({ cls: 'sb-chat-starts' });
    for (const s of starters(!!this.plugin.activeReader(), m.on ? m.profile.title : '')) {
      const b = box.createEl('button', { cls: 'sb-chat-start', text: s, attr: { type: 'button' } });
      b.onclick = () => void this.chat.send(s);
    }
  }

  // Told many times a second while an answer is written; drawn a few times a second.
  private liveSoon() {
    if (this.timer) return;
    this.timer = window.setTimeout(() => { this.timer = 0; this.drawLive(); }, 140);
  }

  private drawLive() {
    const l = this.chat.live;
    const el = this.liveEl;
    if (!l || !el) return;
    const t = this.threadEl;
    const follow = t.scrollHeight - t.scrollTop - t.clientHeight < 60;
    if (l.text) {
      const next = createDiv({ cls: 'sb-chat-a markdown-rendered' });
      void MarkdownRenderer.render(this.app, l.text, next, '', this).then(() => {
        if (this.liveEl !== el || !this.chat.busy) return;
        el.replaceChildren(next);
        if (follow) this.toEnd();
      });
      return;
    }
    const file = l.file && !l.file.startsWith('.') && l.file.endsWith('.md') ? titleOf(l.file) : '';
    const words = { thinking: 'Thinking', reading: file ? `Reading ${file}` : 'Looking through your notes', searching: 'Looking it up on the web', changing: file ? `Changing ${file}` : 'Changing your notes', writing: 'Writing' }[l.stage];
    el.empty();
    const row = el.createDiv({ cls: 'sb-chat-stage' });
    setIcon(row.createSpan({ cls: 'sb-chat-spin' }), 'loader-2');
    row.createSpan({ text: words });
    if (follow) this.toEnd();
  }

  private act(row: HTMLElement, icon: string, label: string, run: () => void) {
    const b = row.createEl('button', { cls: 'sb-chat-act', attr: { type: 'button' } });
    setIcon(b, icon);
    b.createSpan({ text: label });
    b.onclick = run;
  }

  /** The notes a turn changed, or would: each one opens to show its lines. */
  private drawMade(host: HTMLElement, turn: Turn, m: Made) {
    const card = host.createDiv({ cls: 'sb-chat-made' });
    for (const c of m.list) {
      const d = card.createEl('details');
      d.open = !m.applied && m.list.length === 1;
      const s = d.createEl('summary');
      setIcon(s.createSpan({ cls: 'sb-chat-made-i' }), m.applied ? 'check' : 'file-pen');
      s.createSpan({ cls: 'sb-chat-made-n', text: titleOf(c.path), attr: { 'aria-label': c.path } });
      if (c.before === null) s.createSpan({ cls: 'sb-chat-made-new', text: 'New' });
      const lines = c.before === null ? c.after.split('\n').map(text => ({ kind: 'in' as const, text })) : lineDiff(c.before, c.after);
      const box = d.createDiv({ cls: 'sb-chat-diff' });
      for (const l of lines.slice(0, 60)) box.createDiv({ cls: `is-${l.kind}`, text: l.kind === 'gap' ? '…' : l.text || ' ' });
      if (lines.length > 60) box.createDiv({ cls: 'is-gap', text: `${lines.length - 60} more lines` });
    }
    const row = host.createDiv({ cls: 'sb-chat-acts' });
    if (m.applied) this.act(row, 'undo-2', 'Undo', () => void this.chat.undo(turn));
    else {
      this.act(row, 'check', m.list.length > 1 ? 'Write all' : 'Write it', () => void this.chat.write(turn, m.list));
      this.act(row, 'x', 'Leave it', () => this.chat.leave(turn));
    }
  }

  // ── the box ─────────────────────────────────────────────────────────────

  private editEl!: HTMLButtonElement;

  private buildFoot() {
    const box = this.footEl.createDiv({ cls: 'sb-chat-box' });
    this.listEl = box.createDiv({ cls: 'sb-chat-list' });
    this.clipsEl = box.createDiv({ cls: 'sb-chat-clips' });
    const input = this.input = box.createEl('textarea', { cls: 'sb-chat-in', attr: { rows: '3', placeholder: 'Ask about your books' } });
    input.oninput = () => { this.look(); this.drawSend(); };
    input.onclick = () => this.look();
    input.onblur = () => this.closeList();
    input.onpaste = e => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) { e.preventDefault(); void this.take(files); }
    };
    input.onkeydown = e => this.key(e);

    const row = box.createDiv({ cls: 'sb-chat-row' });
    const picker = box.createEl('input', { cls: 'sb-chat-file', attr: { type: 'file', multiple: 'true' } });
    picker.onchange = () => { void this.take([...(picker.files ?? [])]); picker.value = ''; };
    this.button(row, 'paperclip', 'Attach files', () => picker.click());
    this.editEl = row.createEl('button', { cls: 'sb-chat-pill', attr: { type: 'button', 'aria-label': 'Let it change your notes' } });
    setIcon(this.editEl, 'file-pen');
    this.editEl.createSpan({ text: 'Edit' });
    this.editEl.onclick = () => { this.setEditing(!this.chat.editing); input.focus(); };
    this.setEditing(this.chat.editing);
    const model = row.createEl('button', { cls: 'sb-chat-pill', text: modelName(this.plugin.data.settings.ask.model), attr: { type: 'button', 'aria-label': 'Model' } });
    model.onclick = e => {
      const s = this.plugin.data.settings.ask;
      const menu = new Menu();
      for (const m of MODELS) menu.addItem(it => it.setTitle(m.name).setChecked(s.model === m.id).onClick(() => { s.model = m.id; this.plugin.save(); model.setText(m.name); }));
      menu.showAtMouseEvent(e);
    };
    row.createDiv({ cls: 'sb-chat-gap' });
    this.sendEl = this.button(row, 'arrow-up', 'Send', () => { if (this.chat.busy) this.chat.stop(); else this.say(); }, 'sb-chat-send');
  }

  private setEditing(on: boolean) {
    this.chat.editing = on;
    this.editEl.toggleClass('is-on', on);
    this.editEl.setAttribute('aria-pressed', String(on));
  }

  private drawSend() {
    const busy = this.chat.busy;
    setIcon(this.sendEl, busy ? 'square' : 'arrow-up');
    this.sendEl.setAttribute('aria-label', busy ? 'Stop' : 'Send');
    this.sendEl.toggleClass('is-stop', busy);
    this.sendEl.disabled = !busy && !this.input?.value.trim() && !this.clips.length;
  }

  private say() {
    const input = this.input;
    if (!input || this.chat.busy) return;
    const q = input.value.trim();
    if (!q && !this.clips.length) return;
    const files = this.clips.map(c => c.path);
    input.value = '';
    this.clips = [];
    this.drawClips();
    this.closeList();
    void this.chat.send(q, files);
  }

  // Stopped, or it failed: the words are back in the box, unless others were typed since.
  private takeBack() {
    const b = this.chat.back;
    if (!b || !this.input) return;
    this.chat.back = null;
    if (this.input.value.trim()) return;
    this.input.value = b.q;
    this.clips = b.files.map(path => ({ path, name: path.split('/').pop()?.replace(/^\d+-/, '') || 'file' }));
    this.drawClips();
  }

  private key(e: KeyboardEvent) {
    const h = this.hash;
    if (h) {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step) { e.preventDefault(); h.at = (h.at + step + h.list.length) % h.list.length; this.drawList(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.point(h.list[h.at]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeList(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.say(); }
  }

  private look() {
    const input = this.input;
    const t = input && hashAt(input.value, input.selectionStart);
    if (!t) { this.closeList(); return; }
    if (!this.hash) {
      this.places = this.plugin.api.books().flatMap(b => [
        { path: b.root, title: b.title, book: '' },
        ...this.plugin.api.filesOf(b.root).map(f => ({ path: f.path, title: f.title || titleOf(f.path), book: b.title })),
      ]);
    }
    const list = placesFor(t.frag, this.places);
    if (!list.length) { this.closeList(); return; }
    this.hash = { from: t.from, list, at: 0 };
    this.drawList();
  }

  private drawList() {
    this.listEl.empty();
    this.listEl.toggleClass('is-shown', !!this.hash);
    this.hash?.list.forEach((p, i) => {
      const b = this.listEl.createDiv({ cls: `sb-chat-item${i === this.hash?.at ? ' is-at' : ''}` });
      b.createSpan({ cls: 'sb-chat-item-t', text: p.title });
      b.createSpan({ cls: 'sb-chat-item-w', text: p.book || 'Book' });
      b.onmousedown = e => { e.preventDefault(); this.point(p); };
    });
  }

  private closeList() { this.hash = null; this.drawList(); }

  /** The # and what was typed after it become the note's own path, which the agent can open. */
  private point(p: Place) {
    const input = this.input;
    if (!input || !this.hash) return;
    const said = `\`${p.path}\` `;
    input.setRangeText(said, this.hash.from, input.selectionStart, 'end');
    this.closeList();
    this.drawSend();
  }

  private chip(host: HTMLElement, name: string): HTMLElement {
    const c = host.createDiv({ cls: 'sb-chat-chip' });
    setIcon(c, IMAGE.test(name) ? 'image' : 'file-text');
    c.createSpan({ text: name });
    return c;
  }

  private async take(files: File[]) {
    const dir = tempDir();
    if (!dir) return;
    for (const f of files.slice(0, 4)) {
      const path = joinPath(dir, 'studybook-ask', `${Date.now()}-${f.name.replace(/[^\w.-]+/g, '_')}`);
      if (writeFile(path, new Uint8Array(await f.arrayBuffer()))) this.clips.push({ name: f.name, path });
    }
    this.drawClips();
    this.input?.focus();
  }

  private drawClips() {
    this.clipsEl.empty();
    for (const c of this.clips) {
      this.button(this.chip(this.clipsEl, c.name), 'x', `Remove ${c.name}`, () => { this.clips = this.clips.filter(o => o !== c); this.drawClips(); }, 'sb-chat-chip-x');
    }
    this.drawSend();
  }
}
