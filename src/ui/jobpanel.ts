// The Job tab of the contents: what the job market wants, read against this vault.
//
// From the top: who the jobs are for (level and places, changed in place), the jobs
// themselves with how ready the reader is for each, the questions asked in interviews,
// and where all of it came from. What the market says about each topic is not here but
// on the topic itself, in the Contents tab, and what a book leaves out is at its foot.

import { DropdownComponent, TextComponent, ToggleComponent, setIcon } from 'obsidian';
import { onDesktop } from '../core/claude.ts';
import { PER_DAY } from '../core/market/life.ts';
import type { ReaderView } from './reader.ts';
import { ago, type Job, type Level, type Region } from '../core/market/jobs.ts';
import { GoalModal, LEVELS, REGIONS, toggle } from './goal.ts';
import { labelOf } from '../core/market/skills.ts';
import { readiness, type Market } from '../core/market/insight.ts';
import type { Experience } from '../core/market/interviews.ts';


export class JobPanel {
  private shut = new Set<string>(['sources']);
  private more = new Set<string>();
  private openJob: string | null = null;
  private openExp: string | null = null;

  /** The live search's way to stop being told, while one is drawn. */
  private unwatch: (() => void) | null = null;

  constructor(private view: ReaderView, private redraw: () => void) {}

  /** Another tab is drawn: nothing here is told of the run any more. */
  detach() {
    this.unwatch?.();
    this.unwatch = null;
  }

  private get market() { return this.view.plugin.market; }

  draw(el: HTMLElement, q: string) {
    this.detach();
    const m = this.market;
    if (!m.on) { this.intro(el); return; }
    if (!m.last && m.running) { this.searching(el); return; }
    this.head(el);
    if (!m.last) {
      el.createDiv({ cls: 'sb-job-empty', text: 'Nothing read yet. Press the arrow to read the job boards.' });
      return;
    }
    const { market } = m.read();
    const match = (s: string) => !q || s.toLowerCase().includes(q);
    if (!q) this.lifeBox(el);

    // ── jobs
    const jobs = market.jobs.filter(j => match(`${j.company} ${j.title} ${j.place}`));
    const jobsBody = this.section(el, 'jobs', 'Jobs for you', `${jobs.length}`);
    if (jobsBody) {
      if (!jobs.length) jobsBody.createDiv({ cls: 'sb-job-note', text: 'No open job matches the levels and places above. Try adding a level or a place.' });
      const shown = this.more.has('jobs') || q ? jobs : jobs.slice(0, 12);
      for (const j of shown) this.jobRow(jobsBody, j, market);
      if (shown.length < jobs.length) this.moreButton(jobsBody, 'jobs', `Show all ${jobs.length}`);
    }

    // ── interviews
    const exps = m.experiences.filter(e => e.questions.length && match(`${e.company} ${e.title} ${e.questions.map(x => x.text).join(' ')}`));
    const expBody = this.section(el, 'interviews', 'Asked in interviews', `${exps.length}`);
    if (expBody) {
      if (!exps.length) expBody.createDiv({ cls: 'sb-job-note', text: 'No interview write-ups yet. They are read from LeetCode Discuss, from a folder of your own notes, and from the web when Ask is on.' });
      const shown = this.more.has('interviews') || q ? exps : exps.slice(0, 10);
      for (const e of shown) this.expRow(expBody, e);
      if (shown.length < exps.length) this.moreButton(expBody, 'interviews', `Show all ${exps.length}`);
    }

    // ── sources
    if (!q) this.sources(el);
  }

  // ── the parts ─────────────────────────────────────────────────────────

  /** Before the market is on: the job it will look for, a way to change it, and a start. */
  private intro(el: HTMLElement) {
    const plugin = this.view.plugin;
    const mk = plugin.data.settings.market;
    const card = el.createDiv({ cls: 'sb-job-intro' });
    const top = card.createDiv({ cls: 'sb-job-intro-top' });
    setIcon(top.createDiv({ cls: 'sb-job-intro-i' }), 'briefcase');
    top.createDiv({ cls: 'sb-job-intro-t', text: 'Find what jobs want' });
    top.createDiv({ cls: 'sb-job-intro-d', text: 'Stars the topics open jobs ask for.' });

    const job = card.createDiv({ cls: 'sb-job-pick' });
    const words = job.createDiv({ cls: 'sb-job-pick-w' });
    words.createDiv({ cls: 'sb-job-ask-t', text: 'Looking for' });
    words.createDiv({ cls: 'sb-job-pick-t', text: mk.job.title });
    const lv = LEVELS.filter(([id]) => mk.target.levels.includes(id)).map(([, t]) => t);
    const pl = REGIONS.filter(([id]) => mk.target.regions.includes(id)).map(([, t]) => t);
    words.createDiv({ cls: 'sb-job-pick-s', text: [lv.join(', '), pl.join(', '), mk.search === 'ai' ? 'AI search' : ''].filter(Boolean).join(' · ') });
    const change = job.createEl('button', { cls: 'sb-job-pick-b', text: 'Change', attr: { type: 'button' } });
    change.onclick = () => new GoalModal(plugin, plugin.app.vault.getName(), false, 'job').open();

    const go = card.createEl('button', { cls: 'mod-cta sb-job-go', attr: { type: 'button' } });
    go.setText('Start');
    go.onclick = () => {
      mk.enabled = true;
      plugin.data.settings.goalKind = 'job';
      if (!plugin.data.settings.goal) plugin.data.settings.goal = mk.job.title;
      plugin.save();
      void this.market.refresh(true);
      this.redraw();
      plugin.libraries().forEach(l => l.refreshSoon());
    };
  }

  /**
   * The first run, shown as it goes: a radar sweeping the world, a dot for every company
   * found hiring for apps, the counts climbing, the steps ticked off, and the boards as
   * they answer. Changed in place on every answer rather than drawn again.
   */
  private searching(el: HTMLElement) {
    const m = this.market;
    const box = el.createDiv({ cls: 'sb-job-search' });
    const radar = box.createDiv({ cls: 'sb-job-radar' });
    for (const r of [1, 2, 3]) radar.createDiv({ cls: `sb-job-radar-ring is-r${r}` });
    radar.createDiv({ cls: 'sb-job-radar-sweep' });
    setIcon(radar.createDiv({ cls: 'sb-job-radar-core' }), 'globe');
    const blips = radar.createDiv({ cls: 'sb-job-radar-blips' });

    const title = box.createDiv({ cls: 'sb-job-search-t', text: 'Searching jobs worldwide' });
    const sub = box.createDiv({ cls: 'sb-job-search-d' });

    const stats = box.createDiv({ cls: 'sb-job-stats' });
    const stat = (label: string) => {
      const c = stats.createDiv({ cls: 'sb-job-stat' });
      const n = c.createDiv({ cls: 'sb-job-stat-n', text: '0' });
      c.createDiv({ cls: 'sb-job-stat-l', text: label });
      return n;
    };
    const nSeen = stat('openings');
    const nApps = stat('matching');
    const nCos = stat('companies');

    const bar = box.createDiv({ cls: 'sb-job-progress' }).createDiv({ cls: 'sb-job-progress-fill' });

    const steps = box.createDiv({ cls: 'sb-job-steps' });
    const mk = this.view.plugin.data.settings.market;
    const ai = mk.search === 'ai' && !!mk.aiAgreed && this.view.plugin.canAsk();
    const STEPS: [string, string][] = [
      ...(ai && mk.job.how !== 'ios' && mk.job.how !== 'built-in' ? [['ai-profile', 'What the job asks for']] as [string, string][] : []),
      ['sources', 'Job boards'], ['details', 'Job descriptions'],
      ...(ai ? [['ai-jobs', 'AI web search']] as [string, string][] : []),
      ['interviews', 'Interview write-ups'], ['notes', 'Matching your notes'],
    ];
    const stepEls = STEPS.map(([id, label]) => {
      const row = steps.createDiv({ cls: 'sb-job-step' });
      row.createSpan({ cls: 'sb-job-step-dot' });
      row.createSpan({ cls: 'sb-job-step-t', text: label });
      return { id, row, n: row.createSpan({ cls: 'sb-job-step-n' }) };
    });

    box.createDiv({ cls: 'sb-job-feed-h', text: 'Just checked' });
    const feed = box.createDiv({ cls: 'sb-job-feed' });

    const shown = new Set<string>();
    let frame = 0;
    const paint = () => {
      frame = 0;
      const live = m.live;
      if (!live) return;
      nSeen.setText(live.seen.toLocaleString());
      nApps.setText(live.apps.toLocaleString());
      nCos.setText(live.companies.toLocaleString());
      const order = ['ai-profile', 'sources', 'details', 'ai-jobs', 'interviews', 'research', 'notes'];
      const at = order.indexOf(live.phase);
      const part = live.phase === 'sources' ? (live.sources ? live.answered / live.sources : 0)
        : live.phase === 'details' ? (live.details ? live.detailed / live.details : 1) : 1;
      // The boards are most of the wait: they fill the bar to 70%, the rest is shared out.
      const pct = live.phase === 'ai-profile' ? 3 : live.phase === 'sources' ? 5 + part * 60 : live.phase === 'details' ? 65 + part * 13
        : live.phase === 'ai-jobs' ? 82 : live.phase === 'notes' ? 97 : 90;
      bar.style.setProperty('--p', `${pct.toFixed(1)}%`);
      title.setText(live.phase === 'notes' ? 'Matching what jobs want to your notes' : `Searching ${mk.job.title} jobs worldwide`);
      sub.setText(live.phase === 'ai-profile' ? 'Claude is reading real postings to learn what this job asks for…'
        : live.phase === 'ai-jobs' ? 'Claude is searching LinkedIn, Naukri and careers pages…'
        : live.phase === 'sources' ? (live.feed[0] ? `Checked ${live.feed[0].name}` : 'Asking the job boards…')
        : live.phase === 'details' ? 'Reading what each job asks for…'
        : live.phase === 'interviews' ? 'Reading what people were asked in interviews…'
        : live.phase === 'research' ? 'Searching the web for interview experiences…'
        : 'Almost there…');
      for (const st of stepEls) {
        const i = order.indexOf(st.id);
        const done = i < at && !(st.id === 'interviews' && live.phase === 'research');
        const now = st.id === live.phase || (st.id === 'interviews' && live.phase === 'research');
        st.row.toggleClass('is-done', done);
        st.row.toggleClass('is-now', now);
        st.n.setText(st.id === 'sources' && live.sources ? `${live.answered}/${live.sources}` : st.id === 'details' && live.details ? `${live.detailed}/${live.details}` : '');
      }
      feed.empty();
      for (const h of live.feed) {
        const row = feed.createDiv({ cls: `sb-job-hit${h.apps ? ' has-jobs' : ''}${h.ok ? '' : ' is-failed'}` });
        row.createSpan({ cls: 'sb-job-hit-dot' });
        row.createSpan({ cls: 'sb-job-hit-name', text: h.name });
        if (h.india) row.createSpan({ cls: 'sb-job-hit-tag', text: 'India' });
        row.createSpan({ cls: 'sb-job-hit-n', text: !h.ok ? 'no answer' : h.apps ? `${h.apps} ${h.apps === 1 ? 'job' : 'jobs'}` : 'none' });
        if (h.apps && !shown.has(h.name)) {
          shown.add(h.name);
          // A dot for the company, where its name puts it: the same place every run.
          let hash = 0;
          for (const ch of h.name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
          const angle = (hash % 360) * (Math.PI / 180);
          const r = 18 + ((hash >>> 9) % 26);
          const dot = blips.createSpan({ cls: `sb-job-blip${h.india ? ' is-india' : ''}`, attr: { 'aria-hidden': 'true' } });
          dot.style.setProperty('--x', `${(50 + r * Math.cos(angle)).toFixed(1)}%`);
          dot.style.setProperty('--y', `${(50 + r * Math.sin(angle)).toFixed(1)}%`);
        }
      }
    };
    paint();
    this.unwatch = m.onProgress(() => { if (!frame) frame = box.win.requestAnimationFrame(paint); });
  }

  private head(el: HTMLElement) {
    const m = this.market;
    const head = el.createDiv({ cls: 'sb-job-head' });
    this.target(head);
    const meta = head.createDiv({ cls: 'sb-job-meta' });
    const text = meta.createDiv({ cls: 'sb-job-meta-t' });
    if (m.last) {
      const { market } = m.read();
      text.setText(`${market.jobs.length} jobs for you · ${market.counted} ${this.view.plugin.data.settings.market.job.title} jobs read · ${m.experiences.filter(e => e.questions.length).length} interviews · ${ago(m.last, Date.now()) === 'today' ? 'updated today' : `updated ${ago(m.last, Date.now())} ago`}`);
    }
    if (m.running) {
      const say = () => {
        const live = m.live;
        text.setText(live?.phase === 'sources' ? `Checking job boards · ${live.answered}/${live.sources} · ${live.apps} matching` : m.step || 'Reading…');
      };
      say();
      this.unwatch = m.onProgress(say);
    }
    const again = meta.createEl('button', { cls: `clickable-icon sb-job-refresh${m.running ? ' is-running' : ''}`, attr: { type: 'button', 'aria-label': 'Read the job market again' } });
    setIcon(again, 'refresh-cw');
    again.onclick = () => void m.refresh(true);
  }

  /** Who the jobs are for: levels and places, each a chip that turns on and off. */
  private target(el: HTMLElement) {
    const t = this.view.plugin.data.settings.market.target;
    const row = (items: [string, string][], on: string[], flip: (id: string) => void) => {
      const line = el.createDiv({ cls: 'sb-job-chips' });
      for (const [id, label] of items) {
        const c = line.createEl('button', { cls: `sb-job-chip${on.includes(id) ? ' is-on' : ''}`, attr: { type: 'button', 'aria-pressed': String(on.includes(id)) } });
        c.setText(label);
        c.onclick = () => { flip(id); this.view.plugin.save(); this.market.ticksChanged(); this.redraw(); };
      }
    };
    row(LEVELS, t.levels, id => { t.levels = toggle(t.levels, id as Level); });
    row(REGIONS, t.regions, id => { t.regions = toggle(t.regions, id as Region); });
  }

  /**
   * Life: the purpose and goal the jobs go to, read from Life's own list, and how many to
   * apply to a day. With the switch on, Life makes a task for each job, a few a day; off, it
   * puts them in its bin, and on again they come back. Life does the making: this only says.
   */
  private lifeBox(el: HTMLElement) {
    if (!onDesktop()) return;
    const life = this.view.plugin.life;
    const s = life.s;
    life.loadPlaces();
    const places = life.places;
    const box = el.createDiv({ cls: 'sb-life' });
    const top = box.createDiv({ cls: 'sb-life-top' });
    const words = top.createDiv({ cls: 'sb-life-words' });
    words.createDiv({ cls: 'sb-life-t', text: 'Sync with Life' });
    words.createDiv({ cls: 'sb-life-d', text: 'Each job for you becomes a task in a goal of yours, a few a day.' });
    const ready = !!s.purpose && !!s.goal.trim();
    new ToggleComponent(top)
      .setValue(s.on)
      .setDisabled(!ready)
      .setTooltip(ready ? (s.on ? 'Take the job tasks out of Life' : 'Put the jobs in Life') : 'Pick a purpose and a goal first')
      .onChange(v => void life.set({ on: v }));

    if (!places) {
      const say = box.createDiv({ cls: 'sb-life-note' });
      say.setText('Open Life once, so its purposes and goals show here. ');
      const again = say.createEl('a', { text: 'Look again', href: '#' });
      again.onclick = e => { e.preventDefault(); this.redraw(); };
      if (!s.purpose) return;
    }

    const row = (label: string) => {
      const r = box.createDiv({ cls: 'sb-life-row' });
      r.createSpan({ cls: 'sb-life-label', text: label });
      return r;
    };

    // the purpose
    const purposes = places?.purposes || [{ id: s.purpose, name: s.purposeName, group: '', goals: s.goal ? [s.goal] : [] }];
    const pp = new DropdownComponent(row('Purpose'));
    pp.selectEl.addClass('sb-life-pick');
    if (!s.purpose) pp.addOption('', 'Choose a purpose');
    for (const p of purposes) pp.addOption(p.id, p.name);
    pp.setValue(s.purpose);
    pp.onChange(id => {
      const p = purposes.find(x => x.id === id);
      if (!p) return;
      // a goal of the same name there is kept; else the first that sounds like jobs, else a new one
      const goal = p.goals.includes(s.goal) ? s.goal : p.goals.find(g => /job|career|appl/i.test(g)) || 'Job Applications';
      void life.set({ purpose: p.id, purposeName: p.name, goal });
      this.redraw();
    });

    // the goal: one of the purpose's, or a new one Life makes
    const p = purposes.find(x => x.id === s.purpose);
    if (p) {
      const gr = row('Goal');
      const NEW = '\u0000new';
      const goals = [...p.goals];
      const fresh = !!s.goal && !goals.includes(s.goal);
      const gp = new DropdownComponent(gr);
      gp.selectEl.addClass('sb-life-pick');
      for (const g of goals) gp.addOption(g, g);
      if (fresh) gp.addOption(s.goal, `${s.goal} (new)`);
      gp.addOption(NEW, 'New goal…');
      gp.setValue(s.goal);
      const name = new TextComponent(gr).setPlaceholder('Goal name').setValue(fresh ? s.goal : '');
      name.inputEl.addClass('sb-life-name');
      name.inputEl.toggle(fresh);
      const keepName = () => {
        const v = name.getValue().trim();
        if (v && v !== s.goal) { void life.set({ goal: v }); this.redraw(); }
      };
      name.inputEl.onkeydown = e => { if (e.key === 'Enter') keepName(); };
      name.inputEl.onblur = keepName;
      gp.onChange(v => {
        if (v === NEW) { name.setValue(''); name.inputEl.toggle(true); name.inputEl.focus(); return; }
        void life.set({ goal: v });
        this.redraw();
      });
    }

    // how many a day
    const dp = new DropdownComponent(row('A day'));
    dp.selectEl.addClass('sb-life-pick');
    for (const n of PER_DAY) dp.addOption(String(n), `${n} jobs`);
    dp.setValue(String(s.perDay));
    dp.onChange(v => void life.set({ perDay: Number(v) }));

    const foot = box.createDiv({ cls: 'sb-life-foot' });
    const say = foot.createSpan({ cls: 'sb-life-status' });
    const j = places?.jobs;
    say.setText(
      !ready ? 'Pick the purpose and goal the jobs go to.'
        : !s.on ? 'Off. Job tasks are out of Life.'
        : `${j ? `${j.open} to apply, ${j.applied} applied, in ${s.goal}` : `Jobs go to ${s.goal}`}${s.last ? ` · sent ${ago(s.last, Date.now()) === 'today' ? 'today' : `${ago(s.last, Date.now())} ago`}` : ''}`,
    );
    if (s.on && ready) {
      const again = foot.createEl('button', { cls: 'clickable-icon sb-life-sync', attr: { type: 'button', 'aria-label': 'Send again' } });
      setIcon(again, 'refresh-cw');
      again.onclick = () => void life.sync();
    }
  }

  /** A section's heading, which folds it; returns its body, or null while it is folded. */
  private section(el: HTMLElement, id: string, title: string, count: string): HTMLElement | null {
    const shut = this.shut.has(id);
    const h = el.createDiv({ cls: 'sb-job-sec' });
    const tw = h.createSpan({ cls: `sb-toc-twist${shut ? '' : ' is-open'}` });
    setIcon(tw, 'chevron-right');
    h.createSpan({ cls: 'sb-job-sec-t', text: title });
    h.createSpan({ cls: 'sb-job-sec-n', text: count });
    h.onclick = () => { if (shut) this.shut.delete(id); else this.shut.add(id); this.redraw(); };
    return shut ? null : el.createDiv({ cls: 'sb-job-body' });
  }

  private moreButton(el: HTMLElement, id: string, label: string) {
    const b = el.createEl('button', { cls: 'sb-job-more', attr: { type: 'button' } });
    b.setText(label);
    b.onclick = () => { this.more.add(id); this.redraw(); };
  }

  private jobRow(el: HTMLElement, j: Job, market: Market) {
    const open = this.openJob === j.id;
    const r = readiness(j, market);
    const row = el.createDiv({ cls: `sb-job-job${open ? ' is-open' : ''}` });
    const top = row.createDiv({ cls: 'sb-job-job-top' });
    top.createSpan({ cls: 'sb-job-job-co', text: j.company });
    if (r.of) top.createSpan({ cls: `sb-job-ready${r.ready / r.of >= 0.6 ? ' is-good' : ''}`, text: `${r.ready}/${r.of} ready` });
    row.createDiv({ cls: 'sb-job-job-title', text: j.title });
    row.createDiv({ cls: 'sb-job-job-meta', text: [j.place.split(' · ')[0], j.level === 'mid' ? 'Mid' : j.level[0].toUpperCase() + j.level.slice(1), ago(j.posted || j.seen, Date.now()), j.via].filter(Boolean).join(' · ') });
    row.onclick = () => { this.openJob = open ? null : j.id; this.redraw(); };
    if (!open) return;
    const box = row.createDiv({ cls: 'sb-job-detail' });
    if (r.missing.length) {
      box.createDiv({ cls: 'sb-job-detail-h', text: 'To study for this one' });
      const chips = box.createDiv({ cls: 'sb-job-chips' });
      for (const id of r.missing) {
        chips.createSpan({ cls: 'sb-job-chip', text: labelOf(id) });
      }
    }
    if (j.years !== undefined) box.createDiv({ cls: 'sb-job-note', text: `Asks for ${j.years}+ years.` });
    const apply = box.createEl('button', { cls: 'mod-cta sb-job-apply', attr: { type: 'button' } });
    apply.setText('Open the job');
    apply.onclick = e => { e.stopPropagation(); window.open(j.url, '_blank'); };
  }

  private expRow(el: HTMLElement, e: Experience) {
    const open = this.openExp === e.id;
    const row = el.createDiv({ cls: `sb-job-exp${open ? ' is-open' : ''}` });
    row.createDiv({ cls: 'sb-job-job-title', text: e.title });
    const src = e.source === 'leetcode' ? 'LeetCode' : e.source === 'note' ? 'Your note' : 'Web';
    row.createDiv({ cls: 'sb-job-job-meta', text: [e.company, e.level, `${e.questions.length} questions`, ago(e.date, Date.now()), src].filter(Boolean).join(' · ') });
    row.onclick = () => { this.openExp = open ? null : e.id; this.redraw(); };
    if (!open) return;
    const box = row.createDiv({ cls: 'sb-job-detail' });
    let round: string | undefined = '\u0000';
    for (const q of e.questions) {
      if (q.round !== round) { round = q.round; if (round) box.createDiv({ cls: 'sb-job-detail-h', text: round }); }
      const qd = box.createDiv({ cls: 'sb-job-q' });
      qd.createDiv({ text: q.text });
      if (q.skills.length) qd.createDiv({ cls: 'sb-job-quote-from', text: q.skills.map(labelOf).join(' · ') });
    }
    const go = box.createEl('button', { cls: 'sb-job-more', attr: { type: 'button' } });
    go.setText(e.source === 'note' ? 'Open the note' : 'Read the write-up');
    go.onclick = ev => {
      ev.stopPropagation();
      if (e.source === 'note') void this.market.openTopic({ path: e.url, text: e.title, done: false });
      else window.open(e.url, '_blank');
    };
  }

  private sources(el: HTMLElement) {
    const ran = Object.entries(this.market.ran);
    if (!ran.length) return;
    const ok = ran.filter(([, r]) => r.ok);
    const body = this.section(el, 'sources', 'Sources', `${ok.length} of ${ran.length} answered`);
    if (!body) return;
    const failing = ran.filter(([, r]) => !r.ok);
    for (const [name, r] of failing) body.createDiv({ cls: 'sb-job-src is-bad', text: `${name}: ${r.error || 'no answer'}` });
    const named = ok.filter(([, r]) => r.jobs > 0).sort((a, b) => b[1].jobs - a[1].jobs);
    body.createDiv({ cls: 'sb-job-src', text: named.map(([n, r]) => `${n.replace(/^[a-z]+:/, '')} ${r.jobs}`).join(' · ') });
    body.createDiv({ cls: 'sb-job-note', text: 'Counts are every job each source lists; only the ones for the job you study for are kept. Add keys for Adzuna or JSearch in settings to reach Naukri, LinkedIn and Indeed listings.' });
  }
}
