// The books recommended for the goal, in a window of their own.
//
// Each skill the jobs for the goal ask for, that no note teaches, is a book that could be
// on the shelf: a cover with a shine passing over it, what it is, how many of the jobs ask
// for it. Click one to see what the jobs say and what is asked in interviews. Not
// interested puts it away; a book a fifth of the jobs or more ask for asks first, because
// putting that one away leaves a gap the jobs will notice. Put-away books wait at the
// foot of the window and come back with a click.

import { Modal, setIcon } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { gapsOf, questionsFor, type SkillStat } from '../core/market/insight.ts';
import { SKILL, evidence, wordsOf } from '../core/market/skills.ts';
import { seedFor } from '../core/market/bookseed.ts';
import { confirm } from './confirm.ts';

/** A book a share of the jobs this large or more asks for is put away only after a warning. */
export const WARN_AT = 0.2;

/** The recommended books, most asked for first: the ones shown, and the ones put away. */
export function recommendations(plugin: StudyBookPlugin): { shown: SkillStat[]; away: SkillStat[] } {
  const m = plugin.market;
  if (!m.on || !m.last) return { shown: [], away: [] };
  const crossed = new Set(plugin.data.settings.market.dismissed || []);
  const all = gapsOf(m.read().market, 0.06).sort((a, b) => b.share - a.share || b.score - a.score);
  return { shown: all.filter(k => !crossed.has(k.id)), away: all.filter(k => crossed.has(k.id)) };
}

/** A colour for a recommended book, the same one every time: from its name. */
export function toneOf(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `sb-a${h % 8}`;
}

/** A book's cover as the shelf draws it, with the shine; `i` staggers the shine. */
export function drawCover(el: HTMLElement, k: SkillStat, i: number, cls = ''): HTMLElement {
  const cover = el.createDiv({ cls: `sb-lib-cover sb-rec-cover ${toneOf(k.id)} ${cls}`.trim() });
  cover.style.setProperty('--i', String(i));
  cover.createDiv({ cls: 'sb-lib-cover-num', text: k.label.replace(/[^A-Za-z0-9]/g, '').slice(0, 1).toUpperCase() || '★' });
  return cover;
}

export class RecommendModal extends Modal {
  /** The book open in the window, pushed over the list; none for the list. */
  private view: string | null = null;
  /** Which way the last move went, so the page slides in from the side it came from. */
  private dir: 'in' | 'out' | '' = '';

  constructor(private plugin: StudyBookPlugin) {
    super(plugin.app);
  }

  onOpen() {
    this.modalEl.addClass('sb-root', 'sb-rec-modal');
    this.draw();
    // Obsidian focuses the first thing it can; a ring round the first book reads as chosen.
    this.modalEl.tabIndex = -1;
    window.setTimeout(() => this.modalEl.focus(), 0);
  }

  onClose() {
    this.contentEl.empty();
  }

  private changed() {
    this.plugin.save();
    this.plugin.libraries().forEach(l => l.refreshSoon());
    this.draw();
  }

  private push(id: string | null) {
    this.dir = id ? 'in' : 'out';
    this.view = id;
    this.draw();
    this.contentEl.scrollTop = 0;
  }

  private draw() {
    const c = this.contentEl;
    c.empty();
    const { shown, away } = recommendations(this.plugin);
    const book = this.view ? [...shown, ...away].find(k => k.id === this.view) : undefined;
    if (book) { this.detail(c, book, shown.indexOf(book) < 0); return; }
    this.view = null;
    const page = c.createDiv({ cls: `sb-rec-page${this.dir === 'out' ? ' is-back' : ''}` });
    this.list(page, shown, away);
  }

  private list(c: HTMLElement, shown: SkillStat[], away: SkillStat[]) {
    const goal = this.plugin.data.settings.goal || this.plugin.data.settings.market.job.title;

    // The head stays; the books scroll under it.
    const head = c.createDiv({ cls: 'sb-rec-head' });
    const fan = head.createDiv({ cls: 'sb-rec-fan' });
    (shown.length ? shown : away).slice(0, 3).forEach((k, i) => fan.createDiv({ cls: `sb-lib-rec-book ${toneOf(k.id)}` }).style.setProperty('--i', String(i)));
    const words = head.createDiv({ cls: 'sb-rec-head-w' });
    words.createDiv({ cls: 'sb-rec-kicker', text: `For ${goal}` });
    words.createDiv({ cls: 'sb-rec-title', text: 'Recommended for you' });
    words.createDiv({ cls: 'sb-rec-lead', text: 'The jobs ask for these, and no note teaches them yet.' });

    const body = c.createDiv({ cls: 'sb-rec-body' });
    const list = body.createDiv({ cls: 'sb-rec-list' });
    if (!shown.length) {
      const none = list.createDiv({ cls: 'sb-rec-empty' });
      setIcon(none.createDiv({ cls: 'sb-rec-empty-i' }), 'check-circle-2');
      none.createDiv({ text: away.length ? 'Every recommendation is put away.' : 'Nothing to recommend: your shelf covers what the jobs ask for.' });
    }
    shown.forEach((k, i) => this.row(list, k, i));

    if (away.length) {
      const sec = body.createDiv({ cls: 'sb-rec-away' });
      const top = sec.createDiv({ cls: 'sb-rec-away-h' });
      top.createSpan({ text: `Not interested · ${away.length}` });
      const all = top.createEl('button', { cls: 'sb-rec-link', text: 'Bring all back', attr: { type: 'button' } });
      all.onclick = () => { this.setAway(away.map(k => k.id), false); };
      for (const k of away) {
        const row = sec.createDiv({ cls: 'sb-rec-away-row' });
        drawCover(row, k, 0, 'is-small');
        row.createSpan({ cls: 'sb-rec-away-t', text: k.label });
        row.createSpan({ cls: 'sb-rec-away-n', text: `${Math.round(k.share * 100)}%` });
        const back = row.createEl('button', { cls: 'sb-rec-link', text: 'Bring back', attr: { type: 'button' } });
        back.onclick = () => this.setAway([k.id], false);
      }
    }
  }

  private row(list: HTMLElement, k: SkillStat, i: number) {
    const item = list.createDiv({ cls: 'sb-rec-item' });
    const row = item.createDiv({ cls: 'sb-rec-row', attr: { role: 'button', tabindex: '0', 'aria-label': `Open ${k.label}` } });
    drawCover(row, k, i, 'is-mini');
    const info = row.createDiv({ cls: 'sb-rec-info' });
    const t = info.createDiv({ cls: 'sb-rec-t' });
    t.createSpan({ text: k.label });
    if (k.tier >= 3) t.createSpan({ cls: 'sb-rec-tag', text: 'Most wanted' });
    info.createDiv({ cls: 'sb-rec-meta', text: k.asked ? `Asked in ${k.asked} ${k.asked === 1 ? 'interview' : 'interviews'}` : 'Asked for in job posts' });
    const pct = row.createDiv({ cls: 'sb-rec-pct' });
    pct.createDiv({ cls: 'sb-rec-pct-n', text: `${Math.round(k.share * 100)}%` });
    pct.createDiv({ cls: 'sb-rec-pct-l', text: 'of jobs' });
    const no = row.createEl('button', { cls: 'sb-rec-no', attr: { type: 'button', 'aria-label': 'Not interested' } });
    setIcon(no, 'x');
    no.onclick = e => { e.stopPropagation(); void this.putAway(k); };
    setIcon(row.createSpan({ cls: 'sb-rec-chev' }), 'chevron-right');
    const open = () => this.push(k.id);
    row.onclick = open;
    row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  }

  /**
   * One book, pushed over the list: its cover and name, how wanted it is, what it is
   * about, what the jobs say, what interviews ask, and Add book, which opens the new-book
   * window with everything already filled in from all that.
   */
  private detail(c: HTMLElement, k: SkillStat, away: boolean) {
    const m = this.plugin.market;
    const { market } = m.read();
    const job = this.plugin.data.settings.market.job.title;
    const page = c.createDiv({ cls: `sb-rec-page sb-rec-detail${this.dir === 'in' ? ' is-pushed' : ''}` });

    // The top (back, cover, name) and the foot (the two buttons) stay; the rest scrolls.
    const top = page.createDiv({ cls: 'sb-rec-top' });
    const bar = top.createDiv({ cls: 'sb-rec-nav' });
    const back = bar.createEl('button', { cls: 'sb-rec-back', attr: { type: 'button' } });
    setIcon(back.createSpan({ cls: 'sb-rec-back-i' }), 'chevron-left');
    back.createSpan({ text: 'Recommended' });
    back.onclick = () => this.push(null);

    const hero = top.createDiv({ cls: 'sb-rec-hero' });
    const body = page.createDiv({ cls: 'sb-rec-body' });
    drawCover(hero, k, 0, 'is-big');
    const words = hero.createDiv({ cls: 'sb-rec-hero-w' });
    const tags = words.createDiv({ cls: 'sb-rec-tags' });
    if (k.tier >= 3) tags.createSpan({ cls: 'sb-rec-tag', text: 'Most wanted' });
    tags.createSpan({ cls: 'sb-rec-tag is-plain', text: k.group });
    words.createDiv({ cls: 'sb-rec-hero-t', text: k.label });
    words.createDiv({ cls: 'sb-rec-hero-s', text: `A book for ${job}` });

    const stats = body.createDiv({ cls: 'sb-rec-stats' });
    const stat = (n: string, l: string) => { const s = stats.createDiv({ cls: 'sb-rec-stat' }); s.createDiv({ cls: 'sb-rec-stat-n', text: n }); s.createDiv({ cls: 'sb-rec-stat-l', text: l }); };
    stat(`${Math.round(k.share * 100)}%`, 'of jobs ask');
    stat(String(k.onTarget), k.onTarget === 1 ? 'job for you' : 'jobs for you');
    stat(String(k.asked), k.asked === 1 ? 'interview' : 'interviews');

    const sec = (title: string) => { const s = body.createDiv({ cls: 'sb-rec-sec' }); s.createDiv({ cls: 'sb-rec-sec-h', text: title }); return s; };
    const about = sec('About this book');
    const tested = k.asked ? `, and it came up in ${k.asked} interview ${k.asked === 1 ? 'write-up' : 'write-ups'}` : '';
    about.createDiv({ cls: 'sb-rec-p', text: `${k.label} is part of ${k.group.toLowerCase()}. ${k.onTarget} of the ${market.jobs.length} jobs for your goal ask for it${tested}. No note on your shelf teaches it yet, so this book would fill that gap.` });
    const covers = (SKILL.get(k.id) ? wordsOf(SKILL.get(k.id)!) : []).filter(w => w !== k.label.toLowerCase()).slice(0, 8);
    if (covers.length) {
      const chips = about.createDiv({ cls: 'sb-rec-chips' });
      for (const w of covers) chips.createSpan({ cls: 'sb-rec-chip', text: w });
    }

    const quotes = market.jobs.filter(j => j.skills.includes(k.id)).map(j => ({ j, line: evidence(j.text, k.id) })).filter(x => x.line).slice(0, 3);
    if (quotes.length) {
      const says = sec('What the jobs say');
      const re = SKILL.get(k.id)?.re;
      const list = says.createDiv({ cls: 'sb-rec-says' });
      for (const { j, line } of quotes) {
        const q = list.createDiv({ cls: 'sb-rec-say', attr: { role: 'link', tabindex: '0', 'aria-label': `Open ${j.title} at ${j.company}` } });
        const who = q.createDiv({ cls: 'sb-rec-say-who' });
        who.createDiv({ cls: `sb-rec-say-av ${toneOf(j.company)}`, text: (j.company.match(/[A-Za-z0-9]/)?.[0] || '?').toUpperCase() });
        const names = who.createDiv({ cls: 'sb-rec-say-names' });
        names.createDiv({ cls: 'sb-rec-say-co', text: j.company });
        names.createDiv({ cls: 'sb-rec-say-job', text: j.title.replace(new RegExp(`^${j.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—·:]\\s*`, 'i'), '') });
        setIcon(who.createSpan({ cls: 'sb-rec-say-go' }), 'arrow-up-right');
        // The line as the job wrote it, its list bullet dropped, the skill marked in it.
        const text = q.createDiv({ cls: 'sb-rec-say-t' });
        const clean = line.replace(/^[\s•·*\-–—]+/, '');
        const hit = re ? clean.match(re) : null;
        if (hit && hit.index !== undefined) {
          const lead = hit[0].match(/^[^a-z0-9]*/i)?.[0].length || 0;
          const at = hit.index + lead;
          text.appendText(clean.slice(0, at));
          text.createEl('mark', { text: hit[0].slice(lead) });
          text.appendText(clean.slice(hit.index + hit[0].length));
        } else text.setText(clean);
        q.onclick = () => window.open(j.url, '_blank');
        q.onkeydown = e => { if (e.key === 'Enter') window.open(j.url, '_blank'); };
      }
    }

    const asked = questionsFor(k.id, m.experiences, 4);
    if (asked.length) {
      const ask = sec('Asked in interviews');
      for (const a of asked) {
        const q = ask.createDiv({ cls: 'sb-rec-q' });
        q.createDiv({ cls: 'sb-rec-q-t', text: a.q });
        q.createDiv({ cls: 'sb-rec-q-f', text: [a.from.company || a.from.title, a.round].filter(Boolean).join(' · ') });
      }
    }

    const foot = page.createDiv({ cls: 'sb-rec-foot' });
    if (away) {
      const back2 = foot.createEl('button', { cls: 'sb-rec-btn', text: 'Bring back', attr: { type: 'button' } });
      back2.onclick = () => this.setAway([k.id], false);
    } else {
      const no = foot.createEl('button', { cls: 'sb-rec-btn', text: 'Not interested', attr: { type: 'button' } });
      no.onclick = () => void this.putAway(k);
    }
    const add = foot.createEl('button', { cls: 'mod-cta sb-rec-btn sb-rec-add', attr: { type: 'button' } });
    setIcon(add.createSpan({ cls: 'sb-rec-add-i' }), 'book-plus');
    add.createSpan({ text: 'Add book' });
    add.onclick = () => {
      const seed = seedFor(k, job, quotes.map(x => x.line), asked.map(a => a.q));
      this.close();
      this.plugin.newBook('', seed);
    };
  }

  /** Not interested: at once for most, after a warning for one many jobs ask for. */
  private async putAway(k: SkillStat) {
    if (k.share >= WARN_AT) {
      const pct = Math.round(k.share * 100);
      const ok = await confirm(this.app, `${k.label} is asked by ${pct}% of jobs`,
        `About one in ${Math.max(2, Math.round(100 / pct))} of the jobs for your goal asks for ${k.label}, and no note teaches it yet. Put away, it is no longer recommended, though the jobs will still ask for it. You can bring it back from the foot of this window.`,
        'Not interested anyway');
      if (!ok) return;
    }
    if (this.view === k.id) this.dir = 'out';
    this.view = null;
    this.setAway([k.id], true);
  }

  private setAway(ids: string[], away: boolean) {
    const mk = this.plugin.data.settings.market;
    const now = new Set(mk.dismissed || []);
    for (const id of ids) if (away) now.add(id); else now.delete(id);
    mk.dismissed = [...now];
    this.changed();
  }
}
