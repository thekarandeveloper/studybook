// The job market, kept: fetched once a day, read for the target, and handed to the
// contents (its stars), the Job page, the page (stars on headings) and the library.
//
// Everything it fetches is kept in .studybook/market/ in the vault: the jobs and the
// interview write-ups in feed.json, a line a day in history.json. Nothing goes into a
// note. A run reads every source side by side, eight requests at a time, and a source
// that fails keeps what it had last time rather than emptying the list.

import { Notice, TFile, requestUrl } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { dedupe, type Job } from '../core/market/jobs.ts';
import { feedName, jobsPrompt, JOBS_SYSTEM, profilePrompt, PROFILE_SYSTEM, readJobs, readProfile, type RoleProfile } from '../core/market/roles.ts';
import type { Req } from '../core/market/sources.ts';
import { readNote, readResearch, researchPrompt, RESEARCH_SYSTEM, type Experience } from '../core/market/interviews.ts';
import { EMPTY, freshLive, runJobs, runWriteUps, useProfile, type Feed, type Live, type Run, type SourceRun } from '../core/market/run.ts';
import { keepHistory, planFor, readMarket, starsOf, today, topicsBySkill, withDone, type Day, type Market, type Note, type PlanItem, type Target, type TopicRef } from '../core/market/insight.ts';
import type { Aim } from '../core/market/life.ts';
import { shelfPlan, type ShelfPlan } from '../core/market/shelf.ts';
import { due, type MarketSettings } from '../core/market/settings.ts';
import { cliArgs, readResult, uuid } from '../core/ask.ts';
import { cliPath, runClaude } from '../core/claude.ts';
import { fileStats, isDone } from '../core/progress.ts';
import { parseName } from '../core/names.ts';

const DIR = '.studybook/market';
/** Each job's own files, so going back to a job finds its list and its history again. */
const feedFile = (p: RoleProfile) => `${DIR}/feed${feedName(p)}.json`;
const historyFile = (p: RoleProfile) => `${DIR}/history${feedName(p)}.json`;
const TIMEOUT = 25_000;
const RESEARCH_EVERY = 3.5 * 86_400_000;

export class MarketService {
  private feed: Feed = { ...EMPTY };
  private history: Day[] = [];
  /** The job whose files are loaded. */
  private loadedFor: string | null = null;
  running = false;
  /** What a run is doing now, for the Job page to say. */
  step = '';
  private topics: Map<string, TopicRef[]> | null = null;
  private cache: { market: Market; stars: ReturnType<typeof starsOf>; plan: PlanItem[] } | null = null;
  private listeners = new Set<() => void>();
  /** Told on every source that answers; kept apart from `listeners`, which redraw the book. */
  private watchers = new Set<() => void>();
  live: Live | null = null;

  constructor(private plugin: StudyBookPlugin) {}

  get settings(): MarketSettings { return this.plugin.data.settings.market; }
  /** The job set in Life, when it is the one studied for: read from Life, never fetched here. */
  get aim(): Aim | null { return this.plugin.life?.aim ?? null; }
  get on(): boolean { return !!this.aim || this.settings.enabled; }
  get target(): Target { return this.aim?.target ?? this.settings.target; }
  get last(): number { return this.feed.last; }
  get ran(): Record<string, SourceRun> { return this.feed.ran; }
  get experiences(): Experience[] { return this.feed.experiences; }
  /** The job as the engine reads it: the profile the CLI wrote when AI search has one. */
  get profile(): RoleProfile {
    const s = this.settings;
    if (this.aim) return this.aim.job;
    return s.search === 'ai' && s.aiJob && s.aiJob.id === s.job.id ? s.aiJob : s.job;
  }

  /** The skill list of the job in use, swapped in when the job changed. */
  private useProfile() {
    if (!useProfile(this.profile)) return;
    this.topics = null;
    this.cache = null;
  }

  /** The job studied for changed: its own list is loaded, and everything drawn again. */
  async jobChanged() {
    this.loadedFor = null;
    this.feed = { ...EMPTY };
    this.history = [];
    await this.load();
    this.useProfile();
    if (this.aim) await this.indexAll();
    this.changed();
  }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  /** Told as a run goes, many times a second at most; returns the way to stop. */
  onProgress(f: () => void): () => void {
    this.watchers.add(f);
    return () => this.watchers.delete(f);
  }

  private progress() {
    for (const f of this.watchers) f();
  }

  private changed() {
    this.cache = null;
    for (const f of this.listeners) f();
  }

  /** Something about the market's settings changed: everything drawn from it is drawn again. */
  redraw() {
    this.changed();
  }

  /** Ticks changed: the matching stands, what is studied is read again. */
  ticksChanged() {
    if (!this.cache) return;
    this.cache = null;
    for (const f of this.listeners) f();
  }

  /** The vault's notes changed: the topics are matched again when next wanted. */
  notesChanged() {
    this.topics = null;
    this.cache = null;
  }

  async load() {
    const aim = this.aim;
    const job = this.settings.job;
    const id = aim ? `life:${aim.feed}:${aim.last}` : job.id;
    if (this.loadedFor === id) return;
    this.loadedFor = id;
    if (aim) {
      const f = this.plugin.life.feed(aim);
      // iCloud may bring the feed after the file that names it: looked for again next time.
      if (!f) this.loadedFor = null;
      else { this.feed = f; this.history = f.history; }
      return;
    }
    const a = this.plugin.app.vault.adapter;
    try {
      if (await a.exists(feedFile(job))) {
        const f = JSON.parse(await a.read(feedFile(job))) as Partial<Feed>;
        if (f.version === 2) this.feed = { ...EMPTY, ...f };
      }
      if (await a.exists(historyFile(job))) {
        const h = JSON.parse(await a.read(historyFile(job))) as unknown;
        if (Array.isArray(h)) this.history = h as Day[];
      }
    } catch (e) {
      console.warn('StudyBook: could not read the job market from .studybook/market', e);
    }
  }

  private async save() {
    const a = this.plugin.app.vault.adapter;
    try {
      if (!(await a.exists(DIR))) await a.mkdir(DIR);
      await a.write(feedFile(this.settings.job), JSON.stringify(this.feed));
      await a.write(historyFile(this.settings.job), JSON.stringify(this.history));
    } catch (e) {
      console.warn('StudyBook: could not write the job market to .studybook/market', e);
    }
  }

  // ── reading it ────────────────────────────────────────────────────────

  /** Every note of the vault with its headings, the knowledge records left out: the books
   *  read those, and the books are where the reader studies them. */
  private notes(): Note[] {
    const kb = this.plugin.knowledge.where();
    const skip = this.plugin.data.settings.alwaysSkip;
    return this.plugin.app.vault.getMarkdownFiles()
      .filter(f => !(kb && (f.path === kb || f.path.startsWith(`${kb}/`))) && !skip.includes(f.name) && !f.path.startsWith('.'))
      .map(f => ({ path: f.path, title: parseName(f.basename).title, headings: this.plugin.index.peek(f.path) || [] }));
  }

  private done = (path: string, key?: string): boolean => {
    const p = this.plugin.data.progress;
    if (key) return isDone(p, path, key);
    const st = fileStats(p, path, this.plugin.index.peek(path) || []);
    return st.total > 0 && st.done >= st.total;
  };

  /** Every note's headings indexed, so the topics can be matched against all of them. */
  async indexAll() {
    const files = this.plugin.app.vault.getMarkdownFiles();
    let fresh = false;
    for (let i = 0; i < files.length; i++) {
      if (!this.plugin.index.peek(files[i].path)) { await this.plugin.index.get(files[i]); fresh = true; }
      if (i % 80 === 79) await new Promise(r => window.setTimeout(r, 0));
    }
    if (fresh) this.notesChanged();
  }

  /** The market for the target, its stars and today's plan. Cheap after the first time. */
  read(): { market: Market; stars: ReturnType<typeof starsOf>; plan: PlanItem[] } {
    this.useProfile();
    if (this.cache) return this.cache;
    if (!this.topics) this.topics = topicsBySkill(this.notes(), () => false);
    const topics = withDone(this.topics, this.done);
    const jobs = dedupe(this.feed.jobs);
    const market = readMarket(jobs, this.feed.experiences, this.target, topics, this.history);
    this.cache = { market, stars: starsOf(market), plan: planFor(market) };
    return this.cache;
  }

  /** Where what the jobs want belongs: in a book on the shelf, or a new one. The ones crossed
   *  off are left out, though what they teach still says what a book is about. */
  shelf(): ShelfPlan {
    const crossed = new Set(this.settings.dismissed || []);
    const { market } = this.read();
    const skills = market.skills.map(k => (crossed.has(k.id) ? { ...k, score: 0 } : k));
    const books = this.plugin.api.books().map(b => ({
      root: b.root, title: b.title, archived: b.archived,
      notes: this.plugin.api.filesOf(b.root).map(f => ({ path: f.path, title: f.title || f.name })),
    }));
    return shelfPlan({ ...market, skills }, books);
  }

  /** Stars for a note (`path`) or one of its headings (`path#index`), when there are any. */
  starOf(key: string): { tier: number; skills: string[] } | undefined {
    if (!this.on || !this.feed.last) return undefined;
    return this.read().stars.get(key);
  }

  // ── fetching it ───────────────────────────────────────────────────────

  /** A run when one is due: started by itself once a day while StudyBook is open. */
  async maybeRefresh() {
    await this.load();
    if (!this.aim && this.on && this.settings.daily && !this.running && due(this.feed.last, Date.now())) await this.refresh();
  }

  async refresh(loud = false) {
    if (this.running || this.aim) return;
    await this.load();
    this.running = true;
    this.step = 'Starting…';
    this.changed();
    const now = Date.now();
    const s = this.settings;
    const ran: Record<string, SourceRun> = { ...this.feed.ran };
    const live = freshLive();
    this.live = live;
    const ai = s.search === 'ai' && !!s.aiAgreed && this.plugin.canAsk();
    try {
      // With AI search, a job off the hand-made lists is first described by the CLI from
      // real postings: better search words, titles and skills than ESCO's.
      if (ai && s.job.how !== 'ios' && s.job.how !== 'built-in' && s.aiJob?.id !== s.job.id) {
        this.step = `Claude is reading postings for ${s.job.title}…`;
        live.phase = 'ai-profile';
        this.changed();
        const t = s.target;
        try {
          const out = await this.ask(profilePrompt(s.job.title, t.levels.join(' or '), t.regions.join(', ')), PROFILE_SYSTEM);
          const made = readProfile(out, s.job);
          if (made) { s.aiJob = made; this.plugin.save(); }
          ran['ai-profile'] = { at: now, ok: !!made, jobs: made?.skills.length || 0, error: made ? undefined : 'no profile in the answer' };
        } catch (e) { ran['ai-profile'] = { at: now, ok: false, jobs: 0, error: (e as Error).message }; }
      }
      const p = this.profile;
      this.useProfile();
      const t = s.target;
      const run: Run = {
        profile: p, sources: s.sources, keys: s.keys, before: this.feed, now, ran, live, send,
        progress: () => this.progress(),
        step: text => { this.step = text; this.changed(); },
        // LinkedIn, Naukri, careers pages: what the sources do not carry.
        extra: ai ? async have => readJobs(await this.ask(jobsPrompt(p.title, t.levels.join(' or '), t.regions.join(', '), have), JOBS_SYSTEM)) : undefined,
      };
      const jobs = await runJobs(run);
      let experiences = await runWriteUps(run, this.feed.experiences.filter(e => e.source !== 'note'));
      experiences.push(...(await this.ownNotes()));
      if ((s.research || ai) && this.plugin.canAsk() && now - this.feed.researched > RESEARCH_EVERY) {
        this.step = 'Searching the web for interview experiences…';
        live.phase = 'research';
        this.changed();
        const web = await this.research(jobs, experiences, now, p.title).catch((e: unknown) => { ran.research = { at: now, ok: false, jobs: 0, error: (e as Error).message }; return null; });
        if (web) {
          ran.research = { at: now, ok: true, jobs: web.length };
          const have = new Set(experiences.map(e => e.id));
          experiences.push(...web.filter(e => !have.has(e.id)));
          this.feed.researched = now;
        }
      }
      experiences = experiences.sort((a, b) => b.date - a.date).slice(0, 400);

      live.phase = 'notes';
      this.step = 'Matching your notes…';
      this.progress();
      this.feed = { ...this.feed, version: 2, last: now, ran, jobs, experiences };
      this.cache = null;
      await this.indexAll();
      this.history = keepHistory(this.history, today(this.read().market, now));
      await this.save();
      if (loud) new Notice(`StudyBook: ${this.read().market.jobs.length} jobs for you, from ${jobs.length} ${p.title} jobs.`);
    } catch (e) {
      console.warn('StudyBook: the job market run failed', e);
      if (loud) new Notice(`StudyBook could not read the job market: ${(e as Error).message}`);
    } finally {
      this.running = false;
      this.step = '';
      this.live = null;
      this.changed();
      this.plugin.statusSoon();
    }
  }

  private async ownNotes(): Promise<Experience[]> {
    const dir = this.settings.notesFolder.trim().replace(/\/+$/, '');
    if (!dir) return [];
    const files = this.plugin.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(`${dir}/`));
    const out: Experience[] = [];
    for (const f of files) out.push(readNote(f.path, await this.plugin.app.vault.cachedRead(f), f.stat.mtime));
    return out;
  }

  /** The Claude CLI, with web search, asked for interview experiences at the companies
   *  hiring on target. One run, a few times a week. */
  private async research(jobs: Job[], have: Experience[], now: number, role: string): Promise<Experience[]> {
    const t = this.settings.target;
    const mine = jobs.filter(j => t.levels.includes(j.level) && t.regions.includes(j.region));
    const count = new Map<string, number>();
    for (const j of mine.length ? mine : jobs) count.set(j.company, (count.get(j.company) || 0) + 1);
    const companies = [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c).filter(Boolean);
    if (this.settings.job.how === 'ios') for (const c of ['Swiggy', 'Flipkart', 'PhonePe', 'Zomato', 'CRED', 'Razorpay', 'Meesho', 'Paytm']) if (!companies.includes(c)) companies.push(c);
    const prompt = researchPrompt(role, t.levels.join(' or '), companies, have.filter(e => e.source === 'web').map(e => e.url));
    return readResearch(await this.ask(prompt, RESEARCH_SYSTEM), now);
  }

  /** One run of the Claude CLI, with web search, and the text of its answer. */
  private async ask(prompt: string, system: string): Promise<string> {
    const a = this.plugin.data.settings.ask;
    const out = await runClaude(cliPath(a.cli), cliArgs({ prompt, model: a.model, session: uuid(), resume: false, withImage: false, web: true, system }), this.plugin.vaultPath() || '.');
    return readResult(out).text;
  }

  /** Where to read a topic: its note, in its book, at its heading. */
  async openTopic(t: TopicRef) {
    const file = this.plugin.app.vault.getAbstractFileByPath(t.path);
    if (!(file instanceof TFile)) return;
    await this.plugin.api.open(this.plugin.bookFor(t.path), t.path, t.heading);
  }
}

export async function send(r: Req): Promise<{ json: unknown; text: string }> {
  const go = requestUrl({ url: r.url, method: r.method || 'GET', headers: { Accept: 'application/json', ...(r.headers || {}) }, body: r.body, throw: false });
  const res = await Promise.race([go, new Promise<never>((_, no) => window.setTimeout(() => no(new Error('timed out')), TIMEOUT))]);
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  const text = res.text;
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* a feed, not JSON */ }
  return { json, text };
}
