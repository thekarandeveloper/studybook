// The job market, kept: fetched once a day, read for the target, and handed to the
// contents (its Job tab and its stars), the page (stars on headings) and the library.
//
// Everything it fetches is kept in .studybook/market/ in the vault: the jobs and the
// interview write-ups in feed.json, a line a day in history.json. Nothing goes into a
// note. A run reads every source side by side, eight requests at a time, and a source
// that fails keeps what it had last time rather than emptying the list.

import { Notice, TFile, requestUrl } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { classify, dedupe, type Job, type RoleMatch } from '../core/market/jobs.ts';
import { feedName, jobsPrompt, JOBS_SYSTEM, matcherOf, profilePrompt, PROFILE_SYSTEM, readJobs, readProfile, skillsOf, wordsOfJob, type RoleProfile } from '../core/market/roles.ts';
import { useSkills } from '../core/market/skills.ts';
import {
  AGGREGATORS, BOARDS, adzunaLists, aggregatorLists, boardLists, hnThread, jsearchLists, readAdzuna, readAggregator,
  readBoard, readDetail, readHn, readJsearch, type Aggregator, type Ats, type Listed, type Req,
} from '../core/market/sources.ts';
import { isWriteUp, leetcodeLists, leetcodePost, readLeetcodeList, readLeetcodePost, readNote, readResearch, researchPrompt, RESEARCH_SYSTEM, type Experience, type LeetcodeHit } from '../core/market/interviews.ts';
import { keepHistory, planFor, readMarket, starsOf, today, topicsBySkill, withDone, type Day, type Market, type Note, type PlanItem, type TopicRef } from '../core/market/insight.ts';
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
/** A job not found again for this long, by a source that did answer, has closed. */
const CLOSED = 3 * 86_400_000;  // kept three times this while its source is not answering
const RESEARCH_EVERY = 3.5 * 86_400_000;

export interface SourceRun { at: number; ok: boolean; jobs: number; error?: string }

interface Feed {
  version: 2;
  last: number;
  researched: number;
  ran: Record<string, SourceRun>;
  jobs: Job[];
  experiences: Experience[];
}

/** One source as it answers, for the Job tab's live list. */
export interface LiveHit { name: string; apps: number; india: boolean; ok: boolean }

/** A run as it goes, for the Job tab to show while it waits. */
export interface Live {
  phase: 'ai-profile' | 'sources' | 'details' | 'ai-jobs' | 'interviews' | 'research' | 'notes';
  sources: number;
  answered: number;
  /** Every opening read so far, and those that build apps. */
  seen: number;
  apps: number;
  companies: number;
  details: number;
  detailed: number;
  /** The newest first, the last few. */
  feed: LiveHit[];
}

const EMPTY: Feed = { version: 2, last: 0, researched: 0, ran: {}, jobs: [], experiences: [] };

export class MarketService {
  private feed: Feed = { ...EMPTY };
  private history: Day[] = [];
  /** The job whose files are loaded. */
  private loadedFor: string | null = null;
  /** The profile whose skills are in use. */
  private applied: RoleProfile | null = null;
  running = false;
  /** What a run is doing now, for the Job tab to say. */
  step = '';
  private topics: Map<string, TopicRef[]> | null = null;
  private cache: { market: Market; stars: ReturnType<typeof starsOf>; plan: PlanItem[] } | null = null;
  private listeners = new Set<() => void>();
  /** Told on every source that answers; kept apart from `listeners`, which redraw the book. */
  private watchers = new Set<() => void>();
  live: Live | null = null;

  constructor(private plugin: StudyBookPlugin) {}

  get settings(): MarketSettings { return this.plugin.data.settings.market; }
  get on(): boolean { return this.settings.enabled; }
  get last(): number { return this.feed.last; }
  get ran(): Record<string, SourceRun> { return this.feed.ran; }
  get experiences(): Experience[] { return this.feed.experiences; }
  /** The job as the engine reads it: the profile the CLI wrote when AI search has one. */
  get profile(): RoleProfile {
    const s = this.settings;
    return s.search === 'ai' && s.aiJob && s.aiJob.id === s.job.id ? s.aiJob : s.job;
  }

  /** The skill list of the job in use, swapped in when the job changed. */
  private useProfile() {
    const p = this.profile;
    if (this.applied === p) return;
    this.applied = p;
    useSkills(skillsOf(p));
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
    const job = this.settings.job;
    if (this.loadedFor === job.id) return;
    this.loadedFor = job.id;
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
    const market = readMarket(jobs, this.feed.experiences, this.settings.target, topics, this.history);
    this.cache = { market, stars: starsOf(market), plan: planFor(market) };
    return this.cache;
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
    if (this.on && this.settings.daily && !this.running && due(this.feed.last, Date.now())) await this.refresh();
  }

  async refresh(loud = false) {
    if (this.running) return;
    await this.load();
    this.running = true;
    this.step = 'Starting…';
    this.changed();
    const now = Date.now();
    const s = this.settings;
    const ran: Record<string, SourceRun> = { ...this.feed.ran };
    const listed: (Listed & { ats?: Ats })[] = [];
    const answered = new Set<string>();
    let ok = false;
    const live: Live = { phase: 'sources', sources: 0, answered: 0, seen: 0, apps: 0, companies: 0, details: 0, detailed: 0, feed: [] };
    const companies = new Set<string>();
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
      const match: RoleMatch = matcherOf(p);
      const q = p.queries;

      // The lists, every source side by side.
      const tasks: (() => Promise<void>)[] = [];
      const source = (name: string, label: string, india: boolean, reqs: Req[], read: (body: unknown, text: string) => Promise<Listed[]> | Listed[], ats?: Ats) => {
        if (!reqs.length) return;
        tasks.push(async () => {
          let n = 0, apps = 0, error: string | undefined;
          for (const r of reqs) {
            try {
              const res = await send(r);
              const got = await read(res.json, res.text);
              n += got.length;
              for (const j of got) if (match(j.title, j.text)) { apps++; companies.add(j.company.toLowerCase()); }
              listed.push(...got.map(j => ({ ...j, ats })));
            } catch (e) { error = (e as Error).message; }
          }
          const ok = n > 0 || !error;
          ran[name] = { at: now, ok, jobs: n, error: ok ? undefined : error };
          if (ok) answered.add(name);
          live.answered++;
          live.seen += n;
          live.apps += apps;
          live.companies = companies.size;
          live.feed = [{ name: label, apps, india, ok }, ...live.feed].slice(0, 7);
          this.progress();
        });
      };
      if (s.sources.boards) for (const b of BOARDS) source(`${b.ats}:${b.token}`, b.name, !!b.india, boardLists(b, q), body => readBoard(b, body), b.ats);
      const agg = (id: Aggregator) => (id === 'amazon' || id === 'atlassian' ? s.sources.employers : id === 'hn' ? s.sources.hn : s.sources.remote);
      for (const a of AGGREGATORS) {
        if (!agg(a.id)) continue;
        if (a.id === 'hn') {
          source('hn', a.name, false, aggregatorLists('hn'), async body => {
            const t = hnThread(body);
            return t ? readHn((await send(t)).json, wordsOfJob(p)) : [];
          });
        } else source(a.id, a.name, a.id === 'amazon', aggregatorLists(a.id, q), (body, text) => readAggregator(a.id, body, text));
      }
      source('adzuna', 'Adzuna India', true, adzunaLists(s.keys, p.how === 'ios' ? undefined : p.title), body => readAdzuna(body));
      source('jsearch', 'JSearch', false, jsearchLists(s.keys, p.how === 'ios' ? undefined : p.title), body => readJsearch(body));
      live.sources = tasks.length;
      this.step = `Reading ${tasks.length} sources…`;
      this.changed();
      await pool(tasks, 8);

      // The jobs that build apps, the descriptions fetched for the new ones that lack one.
      const before = new Map(this.feed.jobs.map(j => [j.id, j]));
      const wanted = new Map<string, Listed & { ats?: Ats }>();
      for (const j of listed) if (match(j.title, j.text) && !wanted.has(j.id)) wanted.set(j.id, j);
      const need = [...wanted.values()].filter(j => j.detail && !j.text && !before.get(j.id)?.text);
      this.step = `Reading ${need.length} new job descriptions…`;
      live.phase = 'details';
      live.details = need.length;
      this.changed();
      await pool(need.map(j => async () => {
        try {
          const d = readDetail(j.ats!, (await send(j.detail!)).json);
          j.text = d.text;
          if (d.place && !j.place) j.place = d.place;
          if (d.url) j.url = d.url;
        } catch { /* kept without a description; its title still counts */ }
        live.detailed++;
        this.progress();
      }), 8);
      // With AI search, the CLI looks on the web for openings the sources do not carry:
      // LinkedIn, Naukri, careers pages. What it finds was asked for as this job, so a
      // title the rules would not have matched is kept as one.
      const found = new Set<string>();
      if (ai) {
        this.step = 'Claude is searching the web for openings…';
        live.phase = 'ai-jobs';
        this.changed();
        try {
          const t = s.target;
          const have = [...new Set([...wanted.values()].map(j => j.company))];
          const got = readJobs(await this.ask(jobsPrompt(p.title, t.levels.join(' or '), t.regions.join(', '), have), JOBS_SYSTEM));
          for (const g of got) {
            const id = `ai:${hash(g.url)}`;
            found.add(id);
            if (!wanted.has(id)) wanted.set(id, { id, via: 'AI search', ...g });
          }
          ran.ai = { at: now, ok: true, jobs: got.length };
          live.seen += got.length;
          live.apps += got.length;
          live.feed = [{ name: 'AI web search', apps: got.length, india: false, ok: true }, ...live.feed].slice(0, 7);
          this.progress();
        } catch (e) { ran.ai = { at: now, ok: false, jobs: 0, error: (e as Error).message }; }
      }
      const role = p.how === 'ios' ? 'ios' : 'main';
      const keep: RoleMatch = (title, text) => match(title, text) ?? role;
      const jobs: Job[] = [];
      for (const j of wanted.values()) {
        const had = before.get(j.id);
        const { detail: _d, ats: _a, ...raw } = j;
        const c = classify({ ...raw, text: raw.text || had?.text || '' }, now, had, found.has(j.id) ? keep : match);
        if (c) jobs.push(c);
      }
      // A job its source did not list again has closed, unless the source did not answer.
      for (const old of this.feed.jobs) {
        if (wanted.has(old.id)) continue;
        const src = sourceOf(old.id);
        if (!answered.has(src) && now - old.last < CLOSED * 3) jobs.push(old);
      }

      // Interview write-ups.
      let experiences = this.feed.experiences.filter(e => e.source !== 'note');
      if (s.sources.leetcode) {
        this.step = 'Reading interview write-ups…';
        live.phase = 'interviews';
        this.changed();
        experiences = await this.leetcode(experiences, ran, now, p.how === 'ios' ? undefined : p.interview);
      }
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
      // The tasks in Todoist follow the new list.
      ok = true;
    } catch (e) {
      console.warn('StudyBook: the job market run failed', e);
      if (loud) new Notice(`StudyBook could not read the job market: ${(e as Error).message}`);
    } finally {
      this.running = false;
      this.step = '';
      this.live = null;
      this.changed();
      this.plugin.statusSoon();
      if (ok) void this.plugin.todoist.sync();
    }
  }

  private async leetcode(have: Experience[], ran: Record<string, SourceRun>, now: number, words?: string[]): Promise<Experience[]> {
    const known = new Set(have.map(e => e.id));
    const hits: LeetcodeHit[] = [];
    try {
      for (const r of leetcodeLists(words)) hits.push(...readLeetcodeList((await send(r)).json));
    } catch (e) {
      ran.leetcode = { at: now, ok: false, jobs: 0, error: (e as Error).message };
      return have;
    }
    const fresh = [...new Map(hits.filter(h => isWriteUp(h.title) && !known.has(`leetcode:${h.topicId}`)).map(h => [h.topicId, h])).values()].slice(0, 20);
    const read: Experience[] = [];
    await pool(fresh.map(h => async () => {
      try {
        const e = readLeetcodePost(h, (await send(leetcodePost(h.topicId))).json);
        // Kept even with no question in it, so it is not fetched again on every run.
        if (e) read.push(e);
      } catch { /* the next run tries again */ }
    }), 3);
    ran.leetcode = { at: now, ok: true, jobs: read.length };
    return [...have, ...read];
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

/** The run a job's source is kept under: a board, or an aggregator. */
function sourceOf(id: string): string {
  const [a, b] = id.split(':');
  return ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday', 'recruitee'].includes(a) ? `${a}:${b}` : a;
}

/** A short, stable name for a link. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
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

async function pool(tasks: (() => Promise<void>)[], n: number) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) await tasks[i++]();
  }));
}
