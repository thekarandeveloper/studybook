// The goal, set in one place: the modal the library's pencil and its Edit both open.
//
// A goal is knowledge or a job. Knowledge has a name and the books it covers; the job
// market stays off. A job is chosen from a list (the hand-made ones, and every occupation
// in ESCO, the European Union's open list, searched as one types), with the level, the
// places, and how to search: Normal runs on its own, AI lets the Claude CLI read postings,
// search the web for openings and find interview write-ups.

import { DropdownComponent, Modal, setIcon } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import type { Level, Region, Role } from '../core/market/jobs.ts';
import type { Target } from '../core/market/insight.ts';
import {
  OFFERED, escoDetailReq, escoSearchReq, escoSuggestReq, profileFromEsco, readEscoHits, rolesOf, typedProfile, type RoleProfile,
} from '../core/market/roles.ts';
import { send } from './market.ts';

export const LEVELS: [Level, string][] = [['intern', 'Intern'], ['junior', 'Junior'], ['mid', 'Mid'], ['senior', 'Senior'], ['staff', 'Staff+']];
export const REGIONS: [Region, string][] = [['india', 'India'], ['remote', 'Remote'], ['abroad', 'Abroad']];
const ROLES: [Role, string][] = [['ios', 'iOS'], ['mobile', 'Mobile']];

/** One choice turned on or off, never leaving none. */
export const toggle = <T extends string>(list: T[], id: T): T[] => (list.includes(id) ? (list.length > 1 ? list.filter(x => x !== id) : list) : [...list, id]);

/** Level and location, each a row of choices, on `t`; for iOS the role too. `changed` runs
 *  after every choice. */
export function drawGoal(el: HTMLElement, t: Target, changed: () => void, ios = true) {
  const ask = (label: string, items: [string, string][], on: string[], flip: (id: string) => void) => {
    const q = el.createDiv({ cls: 'sb-job-ask' });
    q.createDiv({ cls: 'sb-job-ask-t', text: label });
    const line = q.createDiv({ cls: 'sb-job-ask-opts' });
    for (const [id, text] of items) {
      const c = line.createEl('button', { cls: `sb-job-opt${on.includes(id) ? ' is-on' : ''}`, attr: { type: 'button', 'aria-pressed': String(on.includes(id)) } });
      c.setText(text);
      c.onclick = e => { e.stopPropagation(); flip(id); changed(); };
    }
  };
  if (ios) ask('Role', ROLES, t.roles, id => { t.roles = toggle(t.roles, id); });
  ask('Level', LEVELS, t.levels, id => { t.levels = toggle(t.levels, id as Level); });
  ask('Location', REGIONS, t.regions, id => { t.regions = toggle(t.regions, id as Region); });
}

/** A job picked in the list: a profile already made, or an ESCO occupation to fetch. */
type Pick = { profile: RoleProfile } | { uri: string; title: string };

const titleOf = (p: Pick) => ('profile' in p ? p.profile.title : p.title);
const cap = (s: string) => s.replace(/^\w/, c => c.toUpperCase());

/** A row of two or three choices, one of them on. */
function segmented<T extends string>(el: HTMLElement, items: [T, string, string?][], on: T, pick: (id: T) => void, disabled: T[] = []) {
  const bar = el.createDiv({ cls: 'sb-goal-seg', attr: { role: 'radiogroup' } });
  for (const [id, label, icon] of items) {
    const b = bar.createEl('button', { cls: `sb-goal-seg-b${id === on ? ' is-on' : ''}`, attr: { type: 'button', role: 'radio', 'aria-checked': String(id === on) } });
    if (icon) setIcon(b.createSpan({ cls: 'sb-goal-seg-i' }), icon);
    b.createSpan({ text: label });
    if (disabled.includes(id)) b.setAttr('disabled', 'true');
    b.onclick = () => pick(id);
  }
}

/**
 * What AI search does with the reader's account, agreed to before it is turned on: it runs
 * the Claude CLI signed in on this machine, so it is their account and their plan's usage.
 */
class AiTermsModal extends Modal {
  private agreed = false;

  constructor(plugin: StudyBookPlugin, private then: (ok: boolean) => void) {
    super(plugin.app);
  }

  onOpen() {
    this.modalEl.addClass('sb-root', 'sb-goal-modal', 'sb-terms-modal');
    const c = this.contentEl;
    const head = c.createDiv({ cls: 'sb-goal-head' });
    setIcon(head.createDiv({ cls: 'sb-goal-badge' }), 'sparkles');
    const words = head.createDiv();
    words.createDiv({ cls: 'sb-goal-title', text: 'Before AI search' });
    words.createDiv({ cls: 'sb-goal-lead', text: 'AI search works through your own Claude account. Please read what that means.' });

    const terms: [string, string][] = [
      ['user-check', 'It uses the Claude account you are signed in to on this computer, through the Claude command-line tool. StudyBook has no account or key of its own.'],
      ['gauge', 'Each search counts towards your Claude plan’s usage: about three runs a day, each with web search.'],
      ['send', 'Claude is told the job, the levels and the places you chose, and the companies already found. Nothing from your notes or your vault is sent.'],
      ['globe', 'Claude searches the web and opens job postings and interview write-ups on your behalf. Anthropic’s terms for your account apply to these runs.'],
      ['shield-check', 'What it finds is checked before it is kept, but it can be wrong: open a posting before you apply.'],
      ['toggle-left', 'Switch back to Normal in this box at any time and it stops.'],
    ];
    const list = c.createDiv({ cls: 'sb-terms' });
    for (const [icon, text] of terms) {
      const row = list.createDiv({ cls: 'sb-terms-row' });
      setIcon(row.createSpan({ cls: 'sb-terms-i' }), icon);
      row.createDiv({ cls: 'sb-terms-t', text });
    }

    const tick = c.createEl('label', { cls: 'sb-terms-agree' });
    const box = tick.createEl('input', { attr: { type: 'checkbox' } });
    tick.createSpan({ text: 'I agree to StudyBook using my signed-in Claude account for job search.' });

    const foot = c.createDiv({ cls: 'sb-goal-foot' });
    const no = foot.createEl('button', { text: 'Cancel', attr: { type: 'button' } });
    const yes = foot.createEl('button', { cls: 'mod-cta', text: 'Accept and turn on', attr: { type: 'button', disabled: 'true' } });
    box.addEventListener('change', () => yes.toggleAttribute('disabled', !box.checked));
    no.onclick = () => this.close();
    yes.onclick = () => { if (!box.checked) return; this.agreed = true; this.close(); };
  }

  onClose() {
    this.contentEl.empty();
    this.then(this.agreed);
  }
}

export class GoalModal extends Modal {
  private kind: 'knowledge' | 'job';
  private name: string;
  private books: Set<string>;
  private pick: Pick;
  private target: Target;
  private search: 'normal' | 'ai';
  private body!: HTMLElement;

  constructor(private plugin: StudyBookPlugin, private vault: string, private focusName = false, kind?: 'knowledge' | 'job') {
    super(plugin.app);
    const s = plugin.data.settings;
    const m = s.market;
    this.kind = kind || s.goalKind || (m.enabled ? 'job' : 'knowledge');
    this.name = (s.goal || '').trim();
    this.books = new Set(s.goalBooks || []);
    this.pick = { profile: m.job };
    this.target = { roles: [...m.target.roles], levels: [...m.target.levels], regions: [...m.target.regions] };
    this.search = m.search;
  }

  onOpen() {
    this.modalEl.addClass('sb-root', 'sb-goal-modal');
    const c = this.contentEl;
    const head = c.createDiv({ cls: 'sb-goal-head' });
    setIcon(head.createDiv({ cls: 'sb-goal-badge' }), 'target');
    const words = head.createDiv();
    words.createDiv({ cls: 'sb-goal-title', text: 'Your goal' });
    words.createDiv({ cls: 'sb-goal-lead', text: 'What all this reading is for.' });

    const kind = c.createDiv({ cls: 'sb-goal-field' });
    kind.createDiv({ cls: 'sb-job-ask-t', text: 'Studying for' });
    const seg = kind.createDiv();
    const drawKind = () => {
      seg.empty();
      segmented(seg, [['knowledge', 'Knowledge', 'book-open'], ['job', 'A job', 'briefcase']], this.kind, k => { this.kind = k; drawKind(); this.draw(); });
    };
    drawKind();

    this.body = c.createDiv({ cls: 'sb-goal-body' });
    this.draw();

    const foot = c.createDiv({ cls: 'sb-goal-foot' });
    const cancel = foot.createEl('button', { cls: 'sb-goal-cancel', text: 'Cancel', attr: { type: 'button' } });
    const save = foot.createEl('button', { cls: 'mod-cta sb-goal-save', text: 'Save', attr: { type: 'button' } });
    cancel.onclick = () => this.close();
    save.onclick = () => void this.keep(save);
    window.setTimeout(() => {
      const first = this.body.querySelector('input');
      if (this.focusName && first?.instanceOf(HTMLInputElement)) { first.focus(); first.select(); } else save.focus();
    }, 0);
  }

  onClose() {
    this.contentEl.empty();
  }

  private draw() {
    const el = this.body;
    el.empty();
    if (this.kind === 'knowledge') this.drawKnowledge(el);
    else this.drawJob(el);
  }

  // ── knowledge ─────────────────────────────────────────────────────────

  private drawKnowledge(el: HTMLElement) {
    const field = el.createDiv({ cls: 'sb-goal-field' });
    field.createEl('label', { cls: 'sb-job-ask-t', text: 'What are you learning?', attr: { for: 'sb-goal-name' } });
    const name = field.createEl('input', { cls: 'sb-goal-name', attr: { id: 'sb-goal-name', type: 'text', spellcheck: 'false', maxlength: '60', placeholder: `e.g. Computer science, Finals · ${this.vault}` } });
    name.value = this.name;
    name.addEventListener('input', () => { this.name = name.value; });
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.contentEl.querySelector<HTMLElement>('.sb-goal-save')?.click(); } });

    const books = this.shelf();
    if (books.length) {
      const q = el.createDiv({ cls: 'sb-job-ask' });
      const top = q.createDiv({ cls: 'sb-goal-row' });
      top.createDiv({ cls: 'sb-job-ask-t', text: 'Books it covers' });
      top.createDiv({ cls: 'sb-goal-hint', text: this.books.size ? `${this.books.size} of ${books.length}` : 'All' });
      const line = q.createDiv({ cls: 'sb-job-ask-opts' });
      for (const b of books) {
        const on = this.books.has(b.path);
        const c = line.createEl('button', { cls: `sb-job-opt${on ? ' is-on' : ''}`, attr: { type: 'button', 'aria-pressed': String(on) } });
        c.setText(b.title);
        c.onclick = () => { if (on) this.books.delete(b.path); else this.books.add(b.path); this.draw(); };
      }
      q.createDiv({ cls: 'sb-goal-hint', text: 'The library counts how much is studied over these. None picked is the whole shelf.' });
    }
    el.createDiv({ cls: 'sb-goal-note', text: 'No job market for a knowledge goal: no job stars, and the Job tab waits until a job is set.' });
  }

  /** The books on the shelf: the top folders of the vault, archived ones left out. */
  private shelf(): { path: string; title: string }[] {
    const s = this.plugin.data;
    const skip = new Set([...s.settings.alwaysSkip, ...s.archived]);
    const kb = this.plugin.knowledge.where();
    return this.app.vault.getRoot().children
      .filter(f => 'children' in f && !f.name.startsWith('.') && !skip.has(f.name) && !skip.has(f.path) && f.path !== kb)
      .map(f => ({ path: f.path, title: f.name.replace(/^\d+(?:\.\d+)*[.)]?\s*/, '') }))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  }

  // ── a job ─────────────────────────────────────────────────────────────

  private drawJob(el: HTMLElement) {
    const field = el.createDiv({ cls: 'sb-goal-field' });
    field.createEl('label', { cls: 'sb-job-ask-t', text: 'Which job?', attr: { for: 'sb-goal-job' } });
    const box = field.createDiv({ cls: 'sb-goal-combo' });
    setIcon(box.createSpan({ cls: 'sb-goal-combo-i' }), 'search');
    const input = box.createEl('input', { cls: 'sb-goal-name', attr: { id: 'sb-goal-job', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'Search any job: iOS developer, data scientist, nurse…' } });
    input.value = titleOf(this.pick);
    const list = box.createDiv({ cls: 'sb-goal-list' });
    list.hide();
    const hint = field.createDiv({ cls: 'sb-goal-hint' });
    const sayHint = () => {
      const p = 'profile' in this.pick ? this.pick.profile : null;
      hint.setText(!p ? 'From ESCO, the EU’s list of occupations: its names and skills.'
        : p.how === 'ios' || p.how === 'built-in' ? 'Hand-made for this job: search words, titles and skills.'
        : p.how === 'esco' || p.how === 'ai' ? 'From ESCO, the EU’s list of occupations. AI search sharpens it from real postings.'
        : 'Typed in, on no list: only its own words to go on. AI search works it out properly.');
    };
    sayHint();

    let rows: { label: string; sub: string; pick: Pick }[] = [];
    let at = -1;
    let ask = 0;
    const show = () => {
      list.empty();
      if (!rows.length) { list.hide(); return; }
      list.show();
      rows.forEach((r, i) => {
        const row = list.createDiv({ cls: `sb-goal-opt${i === at ? ' is-at' : ''}` });
        row.createDiv({ cls: 'sb-goal-opt-t', text: r.label });
        if (r.sub) row.createDiv({ cls: 'sb-goal-opt-s', text: r.sub });
        row.onmousedown = e => { e.preventDefault(); choose(r.pick); };
      });
    };
    const choose = (p: Pick) => {
      this.pick = p;
      input.value = titleOf(p);
      rows = [];
      show();
      sayHint();
      this.draw();
    };
    const fill = async () => {
      const text = input.value.trim();
      const low = text.toLowerCase();
      const mine = OFFERED.filter(p => !low || p.title.toLowerCase().includes(low) || p.titles.some(t => t.includes(low)))
        .map(p => ({ label: p.title, sub: p.how === 'ios' || p.how === 'built-in' ? 'Hand-made' : '', pick: { profile: p } }));
      rows = mine;
      at = rows.length ? 0 : -1;
      show();
      if (text.length < 2) return;
      const n = ++ask;
      let hits = [] as ReturnType<typeof readEscoHits>;
      try {
        hits = readEscoHits((await send(escoSuggestReq(text))).json);
        if (!hits.length) hits = readEscoHits((await send(escoSearchReq(text))).json);
      } catch { /* the hand-made list and the typed text still stand */ }
      if (n !== ask) return;
      const have = new Set(mine.map(r => r.label.toLowerCase()));
      const esco = hits.filter(h => !have.has(h.title.toLowerCase())).slice(0, 8)
        .map(h => ({ label: cap(h.title), sub: h.hit.toLowerCase() !== h.title.toLowerCase() ? `also “${h.hit}”` : 'ESCO', pick: { uri: h.uri, title: cap(h.title) } }));
      const typed = [...mine, ...esco].some(r => r.label.toLowerCase() === low) ? [] : [{ label: `Use “${text}”`, sub: 'As typed', pick: { profile: typedProfile(text) } as Pick }];
      rows = [...mine, ...esco, ...typed];
      if (at < 0 && rows.length) at = 0;
      show();
    };
    let timer = 0;
    input.addEventListener('focus', () => { input.select(); void fill(); });
    input.addEventListener('input', () => { window.clearTimeout(timer); timer = window.setTimeout(() => void fill(), 220); });
    input.addEventListener('blur', () => window.setTimeout(() => { rows = []; show(); input.value = titleOf(this.pick); }, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' && rows.length) { e.preventDefault(); at = (at + 1) % rows.length; show(); }
      else if (e.key === 'ArrowUp' && rows.length) { e.preventDefault(); at = (at - 1 + rows.length) % rows.length; show(); }
      else if (e.key === 'Enter' && rows[at]) { e.preventDefault(); choose(rows[at].pick); }
      else if (e.key === 'Escape' && rows.length) { e.preventDefault(); e.stopPropagation(); rows = []; show(); }
    });

    const asks = el.createDiv({ cls: 'sb-goal-asks' });
    const ios = 'profile' in this.pick && this.pick.profile.how === 'ios';
    const drawAsks = () => { asks.empty(); drawGoal(asks, this.target, drawAsks, ios); };
    drawAsks();

    // How to search: a dropdown, Normal or AI; AI greyed out until Ask is on.
    const how = el.createDiv({ cls: 'sb-goal-field' });
    how.createEl('label', { cls: 'sb-job-ask-t', text: 'Search', attr: { for: 'sb-goal-search' } });
    const can = this.plugin.canAsk();
    const drop = new DropdownComponent(how)
      .addOption('normal', 'Normal: job boards and LeetCode')
      .addOption('ai', can ? 'AI: Claude searches too' : 'AI: turn on Ask in settings first')
      .setValue(this.search);
    drop.selectEl.addClass('sb-goal-select');
    drop.selectEl.id = 'sb-goal-search';
    if (!can) drop.selectEl.querySelector('option[value="ai"]')?.setAttr('disabled', 'true');
    const note = how.createDiv({ cls: 'sb-goal-hint' });
    const say = () => note.setText(this.search === 'ai'
      ? 'Also lets the Claude CLI read real postings to learn the job, search LinkedIn, Naukri and careers pages for openings, and find interview write-ups. Uses your Claude plan, once a day.'
      : 'Reads 60+ job boards and LeetCode by itself, every day. Nothing else needed.');
    drop.onChange(v => {
      if (v !== 'ai') { this.search = 'normal'; say(); return; }
      // AI uses the reader's own Claude account: agreed to once, before it is chosen.
      if (this.plugin.data.settings.market.aiAgreed) { this.search = 'ai'; say(); return; }
      new AiTermsModal(this.plugin, ok => {
        if (ok) { this.plugin.data.settings.market.aiAgreed = Date.now(); this.plugin.save(); }
        this.search = ok ? 'ai' : 'normal';
        drop.setValue(this.search);
        say();
      }).open();
    });
    say();
  }

  // ── keeping it ────────────────────────────────────────────────────────

  private async keep(save: HTMLButtonElement) {
    const p = this.plugin;
    const s = p.data.settings;
    const m = p.market;
    if (this.kind === 'knowledge') {
      s.goalKind = 'knowledge';
      s.goal = this.name.trim().slice(0, 60) || undefined;
      const shelf = new Set(this.shelf().map(b => b.path));
      s.goalBooks = [...this.books].filter(b => shelf.has(b));
      const was = s.market.enabled;
      s.market.enabled = false;
      p.save();
      this.close();
      if (was) m.redraw();
      p.libraries().forEach(l => l.refreshSoon());
      return;
    }

    // An occupation from ESCO is fetched for its names and skills before it is kept.
    let job: RoleProfile;
    if ('profile' in this.pick) job = this.pick.profile;
    else {
      save.setText('Getting the job…');
      save.setAttr('disabled', 'true');
      try {
        job = profileFromEsco((await send(escoDetailReq(this.pick.uri))).json, this.pick.title) || typedProfile(this.pick.title);
      } catch {
        job = typedProfile(this.pick.title);
      }
    }
    const mk = s.market;
    const moved = mk.job.id !== job.id;
    const aimed = JSON.stringify(mk.target) !== JSON.stringify(this.target);
    const toAi = this.search === 'ai' && mk.search !== 'ai';
    const start = !mk.enabled;
    if (moved) { mk.job = job; mk.aiJob = undefined; }
    const roles = rolesOf(job);
    this.target.roles = this.target.roles.filter(r => roles.includes(r));
    if (!this.target.roles.length) this.target.roles = roles;
    mk.target = this.target;
    mk.search = this.search;
    mk.enabled = true;
    s.goalKind = 'job';
    s.goal = job.title;
    p.save();
    this.close();
    if (moved) await m.jobChanged();
    if (start || moved || toAi || !m.last) void m.refresh(true);
    else if (aimed) { m.redraw(); void p.todoist.sync(); }
    else m.redraw();
    p.libraries().forEach(l => l.refreshSoon());
  }
}
