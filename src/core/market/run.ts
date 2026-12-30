// One read of the job market: every source side by side, eight requests at a time, then the
// descriptions the lists left out, then the interview write-ups. Nothing here knows which app
// it runs in: StudyBook hands it Obsidian's requests, Life its own main process's.
//
// A source that does not answer keeps what it had last time rather than emptying the list; a
// job its source did not list again has closed.

import { classify, type Job, type RoleMatch } from './jobs.ts';
import { isWriteUp, leetcodeLists, leetcodePost, readLeetcodeList, readLeetcodePost, type Experience, type LeetcodeHit } from './interviews.ts';
import type { Day } from './insight.ts';
import { matcherOf, skillsOf, wordsOfJob, type FoundJob, type RoleProfile } from './roles.ts';
import { useSkills } from './skills.ts';
import {
  AGGREGATORS, BOARDS, adzunaLists, aggregatorLists, boardLists, hnThread, jsearchLists, readAdzuna, readAggregator,
  readBoard, readDetail, readHn, readJsearch, type Aggregator, type Ats, type Keys, type Listed, type Req,
} from './sources.ts';

/** A job not found again for this long, by a source that is not answering, is let go. */
const CLOSED = 9 * 86_400_000;

export interface SourceRun { at: number; ok: boolean; jobs: number; error?: string }

/** What is kept of the market for one job, by whichever app reads it. */
export interface Feed {
  version: 2;
  last: number;
  researched: number;
  ran: Record<string, SourceRun>;
  jobs: Job[];
  experiences: Experience[];
}
export const EMPTY: Feed = { version: 2, last: 0, researched: 0, ran: {}, jobs: [], experiences: [] };
/** The feed file, with its history beside it when Life writes it. */
export interface FeedFile extends Feed { history?: Day[] }

/** One source as it answers, for a page to show while it waits. */
export interface LiveHit { name: string; apps: number; india: boolean; ok: boolean }
export interface Live {
  phase: 'ai-profile' | 'sources' | 'details' | 'ai-jobs' | 'interviews' | 'research' | 'notes';
  sources: number;
  answered: number;
  /** Every opening read so far, and those that are for the job. */
  seen: number;
  apps: number;
  companies: number;
  details: number;
  detailed: number;
  /** The newest first, the last few. */
  feed: LiveHit[];
}
export const freshLive = (): Live => ({ phase: 'sources', sources: 0, answered: 0, seen: 0, apps: 0, companies: 0, details: 0, detailed: 0, feed: [] });

export type Send = (r: Req) => Promise<{ json: unknown; text: string }>;
export interface Sources { boards: boolean; employers: boolean; remote: boolean; hn: boolean; leetcode: boolean }

export interface Run {
  profile: RoleProfile;
  sources: Sources;
  keys: Keys;
  /** What the last run kept. */
  before: Feed;
  now: number;
  send: Send;
  /** Filled in as sources answer. */
  ran: Record<string, SourceRun>;
  live: Live;
  /** Told on every answer. */
  progress(): void;
  /** Told as each part of the run begins. */
  step(text: string): void;
  /** More openings, found some other way; asked with the companies already in hand. */
  extra?: (companies: string[]) => Promise<FoundJob[]>;
}

let inUse: RoleProfile | null = null;
/** The skill list of a job, swapped in; true when it was another's. Reading anything against
 *  the list asks for this first, since two jobs can be read in turn. */
export function useProfile(p: RoleProfile): boolean {
  if (inUse === p) return false;
  useSkills(skillsOf(p));
  inUse = p;
  return true;
}

export async function runJobs(o: Run): Promise<Job[]> {
  const { profile: p, now, send, ran, live } = o;
  const match: RoleMatch = matcherOf(p);
  const listed: (Listed & { ats?: Ats })[] = [];
  const answered = new Set<string>(), companies = new Set<string>();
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
      o.progress();
    });
  };
  if (o.sources.boards) for (const b of BOARDS) source(`${b.ats}:${b.token}`, b.name, !!b.india, boardLists(b, p.queries), body => readBoard(b, body), b.ats);
  const on = (id: Aggregator) => (id === 'amazon' || id === 'atlassian' ? o.sources.employers : id === 'hn' ? o.sources.hn : o.sources.remote);
  for (const a of AGGREGATORS) {
    if (!on(a.id)) continue;
    if (a.id === 'hn') {
      source('hn', a.name, false, aggregatorLists('hn'), async body => {
        const t = hnThread(body);
        return t ? readHn((await send(t)).json, wordsOfJob(p)) : [];
      });
    } else source(a.id, a.name, a.id === 'amazon', aggregatorLists(a.id, p.queries), (body, text) => readAggregator(a.id, body, text));
  }
  const title = p.how === 'ios' ? undefined : p.title;
  source('adzuna', 'Adzuna India', true, adzunaLists(o.keys, title), body => readAdzuna(body));
  source('jsearch', 'JSearch', false, jsearchLists(o.keys, title), body => readJsearch(body));
  live.phase = 'sources';
  live.sources = tasks.length;
  o.step(`Reading ${tasks.length} sources…`);
  await pool(tasks, 8);

  // The jobs that are this job, the descriptions fetched for the new ones that lack one.
  const before = new Map(o.before.jobs.map(j => [j.id, j]));
  const wanted = new Map<string, Listed & { ats?: Ats }>();
  for (const j of listed) if (match(j.title, j.text) && !wanted.has(j.id)) wanted.set(j.id, j);
  const need = [...wanted.values()].filter(j => j.detail && !j.text && !before.get(j.id)?.text);
  live.phase = 'details';
  live.details = need.length;
  o.step(`Reading ${need.length} new job descriptions…`);
  await pool(need.map(j => async () => {
    try {
      const d = readDetail(j.ats!, (await send(j.detail!)).json);
      j.text = d.text;
      if (d.place && !j.place) j.place = d.place;
      if (d.url) j.url = d.url;
    } catch { /* kept without a description; its title still counts */ }
    live.detailed++;
    o.progress();
  }), 8);

  // What was found another way was asked for as this job, so a title the rules would not
  // have matched is kept as one.
  const found = new Set<string>();
  if (o.extra) {
    live.phase = 'ai-jobs';
    o.step('Claude is searching the web for openings…');
    try {
      const got = await o.extra([...new Set([...wanted.values()].map(j => j.company))]);
      for (const g of got) {
        const id = `ai:${hash(g.url)}`;
        found.add(id);
        if (!wanted.has(id)) wanted.set(id, { id, via: 'AI search', ...g });
      }
      ran.ai = { at: now, ok: true, jobs: got.length };
      live.seen += got.length;
      live.apps += got.length;
      live.feed = [{ name: 'AI web search', apps: got.length, india: false, ok: true }, ...live.feed].slice(0, 7);
      o.progress();
    } catch (e) { ran.ai = { at: now, ok: false, jobs: 0, error: (e as Error).message }; }
  }

  useProfile(p);
  const role = p.how === 'ios' ? 'ios' : 'main';
  const keep: RoleMatch = (t, text) => match(t, text) ?? role;
  const jobs: Job[] = [];
  for (const j of wanted.values()) {
    const had = before.get(j.id);
    const { detail: _d, ats: _a, ...raw } = j;
    const c = classify({ ...raw, text: raw.text || had?.text || '' }, now, had, found.has(j.id) ? keep : match);
    if (c) jobs.push(c);
  }
  for (const old of o.before.jobs) {
    if (wanted.has(old.id) || answered.has(sourceOf(old.id)) || now - old.last >= CLOSED) continue;
    // Read again by today's rules: one they no longer call this job goes, whatever it was.
    if (old.id.startsWith('ai:') || match(old.title, old.text)) jobs.push(old);
  }
  return jobs;
}

/** The write-ups kept, with the new ones on LeetCode read and added. */
export async function runWriteUps(o: Run, have: Experience[]): Promise<Experience[]> {
  const { profile: p, now, send, ran } = o;
  if (!o.sources.leetcode) return have;
  o.live.phase = 'interviews';
  o.step('Reading interview write-ups…');
  const known = new Set(have.map(e => e.id));
  const hits: LeetcodeHit[] = [];
  try {
    for (const r of leetcodeLists(p.how === 'ios' ? undefined : p.interview)) hits.push(...readLeetcodeList((await send(r)).json));
  } catch (e) {
    ran.leetcode = { at: now, ok: false, jobs: 0, error: (e as Error).message };
    return have;
  }
  const fresh = [...new Map(hits.filter(h => isWriteUp(h.title) && !known.has(`leetcode:${h.topicId}`)).map(h => [h.topicId, h])).values()].slice(0, 20);
  const read: Experience[] = [];
  await pool(fresh.map(h => async () => {
    try {
      const { json } = await send(leetcodePost(h.topicId));
      useProfile(p);
      const e = readLeetcodePost(h, json);
      // Kept even with no question in it, so it is not fetched again on every run.
      if (e) read.push(e);
    } catch { /* the next run tries again */ }
  }), 3);
  ran.leetcode = { at: now, ok: true, jobs: read.length };
  return [...have, ...read];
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

export async function pool(tasks: (() => Promise<void>)[], n: number) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) await tasks[i++]();
  }));
}
