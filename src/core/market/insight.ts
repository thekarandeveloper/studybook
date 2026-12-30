// What the jobs and the interviews mean for this vault: how much each skill is wanted,
// which notes and headings teach it, which of those to read today, and what is wanted
// that the vault does not teach at all.
//
// "Wanted" is weighed for the reader's own target. A job at their level, in a place they
// can work, counts in full; any other iOS job counts a fifth, so the market still shows
// through when the target is narrow. Interview questions weigh in beside the jobs, since
// a job lists a skill and an interview tests it.

import { SKILL, SKILLS, labelOf, skillsGeneration, wordsOf, type Group } from './skills.ts';
import type { Experience } from './interviews.ts';
import type { Job, Level, Region, Role } from './jobs.ts';

export interface Target {
  roles: Role[];
  levels: Level[];
  regions: Region[];
}

export const TARGET_DEFAULT: Target = { roles: ['ios', 'mobile'], levels: ['junior', 'mid'], regions: ['india', 'remote'] };

/** A note, or one heading of it, as the topics are matched against. */
export interface Note {
  path: string;
  title: string;
  headings: { text: string; level: number; key: string }[];
}

export interface TopicRef {
  path: string;
  /** The heading's index in the note, or none for the note as a whole. */
  heading?: number;
  /** The heading's key, which its tick is kept under. */
  key?: string;
  text: string;
  done: boolean;
}

export interface SkillStat {
  id: string;
  label: string;
  group: Group;
  /** Weighted share of the jobs that ask for it, 0 to 1. */
  share: number;
  /** Jobs on target that ask for it, and iOS jobs anywhere that do. */
  onTarget: number;
  anywhere: number;
  /** Interview questions that test it. */
  asked: number;
  /** Jobs and interviews together, 0 to 1: what the stars and the plan go by. */
  score: number;
  tier: 0 | 1 | 2 | 3;
  /** Change in share since about a week ago, when there is a week of history. */
  trend?: number;
  topics: TopicRef[];
  /** Share of its topics ticked, 0 to 1. */
  done: number;
  baseline: boolean;
  soft: boolean;
  side: boolean;
}

export function weightOf(job: Job, t: Target): number {
  if (!t.roles.includes(job.role)) return 0;
  return t.levels.includes(job.level) && t.regions.includes(job.region) ? 1 : 0.2;
}

export function onTarget(job: Job, t: Target): boolean {
  return weightOf(job, t) === 1;
}

/** Stars by score: three for what most of the market wants, one for what some of it does. */
export function tierOf(score: number): 0 | 1 | 2 | 3 {
  return score >= 0.3 ? 3 : score >= 0.15 ? 2 : score >= 0.06 ? 1 : 0;
}

/** Words that would match half the vault on their own: they count only beside another. */
const LOOSE = new Set(['state', 'tree', 'stack', 'queue', 'heap', 'graph', 'array', 'process', 'token', 'api', 'apis', 'module', 'modules',
  'thread', 'threads', 'release', 'index', 'player', 'video', 'audio', 'camera', 'login', 'server', 'record', 'binding', 'environment',
  'extension', 'widget', 'notification', 'location', 'maps', 'cache', 'sync', 'offline', 'security', 'privacy', 'animation', 'transition',
  'navigation', 'router', 'routing', 'performance', 'rendering', 'crash', 'crashes', 'logging', 'monitoring', 'debugging', 'analytics',
  'experiment', 'reactive', 'publisher', 'publishers', 'subscriber', 'delegate', 'observer', 'factory', 'singleton', 'closure', 'closures',
  'weak', 'unowned', 'payment', 'payments', 'subscription', 'protocol', 'protocols', 'generic', 'mock',
  'recursion', 'sorting', 'hashing', 'transaction', 'kernel', 'scheduling', 'https', 'pipeline', 'ci', 'cd', 'di', 'ai', 'ble', 'startup',
  'constraints', 'environment', 'video', 'abstraction', 'inheritance', 'polymorphism', 'encapsulation', 'distributed', 'scalability']);

function wordRe(w: string): RegExp {
  return new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:$|[^a-z0-9])`);
}

type Matcher = { w: string; re: RegExp; loose: boolean };
let matchers: { gen: number; map: Map<string, Matcher[]> } | null = null;
/** The words of each skill in the list in use, made again when the list is swapped. */
function MATCHERS_(): Map<string, Matcher[]> {
  if (matchers?.gen !== skillsGeneration()) {
    matchers = { gen: skillsGeneration(), map: new Map(SKILLS.filter(k => !k.soft).map(k => [k.id, wordsOf(k).map(w => ({ w, re: wordRe(w), loose: LOOSE.has(w) }))])) };
  }
  return matchers.map;
}

/** Which skills a note's name or a heading is about. A loose word alone ("state") does not
 *  count; with a second word of the same skill, or in a note about it or about something
 *  of its kind ("Delegate" in a note on design patterns), it does. */
export function skillsOfTopic(text: string, inNote: string[] = []): string[] {
  const t = ` ${text.toLowerCase()} `;
  const groups = new Set(inNote.map(id => SKILL.get(id)?.group));
  const out: string[] = [];
  for (const [id, ms] of MATCHERS_()) {
    // A plain search first: thousands of headings against hundreds of words, and nearly
    // every pair misses.
    const hits = ms.filter(m => t.includes(m.w) && m.re.test(t));
    if (!hits.length) continue;
    if (hits.some(h => !h.loose) || hits.length > 1 || inNote.includes(id) || groups.has(SKILL.get(id)?.group)) out.push(id);
  }
  return out;
}

/** The skill a note is named for outright: "02 Debugging" is about debugging, loose word or not. */
function namedFor(title: string): string[] {
  const t = title.toLowerCase().replace(/^[\d.\s)_-]+/, '').trim();
  return SKILLS.filter(k => !k.soft && k.label.toLowerCase() === t).map(k => k.id);
}

/** Every note and heading that teaches each skill. */
export function topicsBySkill(notes: Note[], done: (path: string, key?: string) => boolean): Map<string, TopicRef[]> {
  const out = new Map<string, TopicRef[]>();
  const add = (id: string, r: TopicRef) => { const l = out.get(id); if (l) l.push(r); else out.set(id, [r]); };
  // An index or a contents page names every topic and teaches none.
  const listing = (t: string) => /\bindex\b|\bcontents\b|\boverview of\b|\broadmap\b/i.test(t);
  for (const n of notes) {
    if (listing(n.title)) continue;
    const own = [...new Set([...skillsOfTopic(`${n.title} ${n.path.split('/').slice(-2, -1)[0] || ''}`), ...namedFor(n.title)])];
    for (const id of own) add(id, { path: n.path, text: n.title, done: done(n.path) });
    n.headings.forEach((h, i) => {
      if (listing(h.text)) return;
      for (const id of skillsOfTopic(h.text, own)) add(id, { path: n.path, heading: i, key: h.key, text: h.text, done: done(n.path, h.key) });
    });
  }
  return out;
}

/** The same topics with their ticks read again: the matching is kept, the ticks change. */
export function withDone(topics: Map<string, TopicRef[]>, done: (path: string, key?: string) => boolean): Map<string, TopicRef[]> {
  return new Map([...topics].map(([id, list]) => [id, list.map(r => ({ ...r, done: done(r.path, r.key) }))]));
}

/** One past day of the market, as history keeps it. */
export interface Day { day: string; jobs: number; shares: Record<string, number> }

export interface Market {
  skills: SkillStat[];
  /** Jobs on target, newest first. */
  jobs: Job[];
  /** All iOS jobs counted. */
  counted: number;
  questions: number;
}

/** The market read for a target: every skill with its share, stars and topics. */
export function readMarket(jobs: Job[], experiences: Experience[], t: Target, topics: Map<string, TopicRef[]>, history: Day[] = [], now = Date.now()): Market {
  const weights = jobs.map(j => weightOf(j, t));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const share = new Map<string, number>(), on = new Map<string, number>(), any = new Map<string, number>();
  jobs.forEach((j, i) => {
    const w = weights[i];
    if (!w) return;
    for (const id of j.skills) {
      share.set(id, (share.get(id) || 0) + w);
      any.set(id, (any.get(id) || 0) + 1);
      if (w === 1) on.set(id, (on.get(id) || 0) + 1);
    }
  });
  // Questions from interviews at the levels wanted count in full, others by half.
  const asked = new Map<string, number>();
  let qTotal = 0;
  for (const e of experiences) {
    const w = !e.level || t.levels.includes(e.level) ? 1 : 0.5;
    for (const q of e.questions) {
      qTotal += w;
      for (const id of q.skills) asked.set(id, (asked.get(id) || 0) + w);
    }
  }
  const weekAgo = pastDay(history, now, 7);
  const skills: SkillStat[] = SKILLS.map(k => {
    const sh = (share.get(k.id) || 0) / total;
    const q = qTotal ? (asked.get(k.id) || 0) / qTotal : 0;
    // A question is rarer than a line in a job ad: one in five questions on a skill is a
    // lot, so its share is stretched before it is weighed in.
    const score = qTotal ? Math.min(1, 0.7 * sh + 0.3 * Math.min(1, q * 4)) : sh;
    const tp = topics.get(k.id) || [];
    return {
      id: k.id, label: k.label, group: k.group, share: sh,
      onTarget: on.get(k.id) || 0, anywhere: any.get(k.id) || 0, asked: Math.round(asked.get(k.id) || 0),
      score, tier: k.baseline || k.soft || k.side ? 0 : tierOf(score),
      trend: weekAgo ? sh - (weekAgo.shares[k.id] || 0) : undefined,
      topics: tp, done: tp.length ? tp.filter(x => x.done).length / tp.length : 0,
      baseline: !!k.baseline, soft: !!k.soft, side: !!k.side,
    };
  }).filter(k => k.anywhere > 0 || k.asked > 0).sort((a, b) => b.score - a.score);
  const mine = jobs.filter(j => weightOf(j, t) === 1).sort((a, b) => (b.posted || b.seen) - (a.posted || a.seen));
  return { skills, jobs: mine, counted: jobs.filter((_, i) => weights[i] > 0).length, questions: Math.round(qTotal) };
}

/** The day in history closest to `days` ago, and at least that old. */
function pastDay(history: Day[], now: number, days: number): Day | undefined {
  const want = now - days * 86_400_000;
  let best: Day | undefined;
  for (const d of history) {
    const at = Date.parse(d.day);
    if (at <= want && (!best || at > Date.parse(best.day))) best = d;
  }
  return best;
}

/** Today's history line: the shares on target, once a day. */
export function today(m: Market, now: number): Day {
  return { day: new Date(now).toISOString().slice(0, 10), jobs: m.counted, shares: Object.fromEntries(m.skills.map(k => [k.id, Number(k.share.toFixed(4))])) };
}

export function keepHistory(history: Day[], day: Day, max = 400): Day[] {
  return [...history.filter(d => d.day !== day.day), day].sort((a, b) => a.day.localeCompare(b.day)).slice(-max);
}

/** Stars for the contents and the page, by `path` and `path#index`. A heading has the
 *  stars of the most wanted skill it teaches; a note those of its own name, or of its
 *  most wanted heading when that one has three. */
export function starsOf(m: Market): Map<string, { tier: number; skills: string[] }> {
  const out = new Map<string, { tier: number; skills: string[] }>();
  const put = (key: string, tier: number, id: string) => {
    const have = out.get(key);
    if (!have) out.set(key, { tier, skills: [id] });
    else { have.tier = Math.max(have.tier, tier); if (!have.skills.includes(id)) have.skills.push(id); }
  };
  for (const k of m.skills) {
    if (!k.tier) continue;
    for (const r of k.topics) {
      if (r.heading === undefined) put(r.path, k.tier, k.id);
      else {
        put(`${r.path}#${r.heading}`, k.tier, k.id);
        if (k.tier === 3) put(r.path, 3, k.id);
      }
    }
  }
  return out;
}

export interface PlanItem {
  skill: string;
  topic: TopicRef;
  why: string;
}

/**
 * What to read today: the most wanted skills' first unticked topics, one a skill, five in
 * all. A skill already well studied gives way to one that is not, however wanted it is.
 */
export function planFor(m: Market, count = 5): PlanItem[] {
  const out: PlanItem[] = [];
  const ranked = m.skills
    .filter(k => k.tier > 0 && k.topics.some(t => !t.done))
    .map(k => ({ k, p: k.score * (1 - k.done * 0.8) }))
    .sort((a, b) => b.p - a.p);
  for (const { k } of ranked) {
    // A note named for the skill first, since it teaches it from the start; else the
    // first heading about it, wherever it is.
    const topic = k.topics.find(t => !t.done && t.heading === undefined) || k.topics.find(t => !t.done)!;
    out.push({ skill: k.id, topic, why: whyOf(k) });
    if (out.length >= count) break;
  }
  return out;
}

export function whyOf(k: SkillStat): string {
  const parts = [`${Math.round(k.share * 100)}% of matching jobs`];
  if (k.asked) parts.push(`asked ${k.asked}× in interviews`);
  if (k.topics.length) parts.push(`${Math.round(k.done * 100)}% studied`);
  return parts.join(' · ');
}

/** The key a topic is starred under: the note's path, or `path#<heading index>`. */
export function topicKey(t: TopicRef): string {
  return t.heading === undefined ? t.path : `${t.path}#${t.heading}`;
}

/**
 * Wanted, and no note of one book teaches it: what that book leaves out, most wanted
 * first. The vault may teach it elsewhere; `elsewhere` says where.
 */
export function gapsIn(m: Market, paths: Set<string>): { skill: SkillStat; elsewhere: TopicRef[] }[] {
  return m.skills
    .filter(k => k.tier > 0 && !k.soft && !k.baseline && !k.side && !k.topics.some(t => paths.has(t.path)))
    .sort((a, b) => b.score - a.score)
    .map(k => ({ skill: k, elsewhere: k.topics }));
}

/** Wanted, and nothing in the vault teaches it. */
export function gapsOf(m: Market, min = 0.08): SkillStat[] {
  return m.skills.filter(k => !k.soft && !k.baseline && !k.side && k.score >= min && k.topics.length === 0);
}

/** How ready the reader is for one job: of the skills it asks for that the vault teaches,
 *  the share at least half studied. */
export function readiness(job: Job, m: Market): { ready: number; of: number; missing: string[] } {
  const by = new Map(m.skills.map(k => [k.id, k]));
  let ready = 0, of = 0;
  const missing: string[] = [];
  for (const id of job.skills) {
    const k = by.get(id);
    if (!k || k.soft || k.baseline || k.side) continue;
    of++;
    if (k.topics.length && k.done >= 0.5) ready++;
    else missing.push(id);
  }
  return { ready, of, missing };
}

/** The questions asked about a skill, newest write-up first. */
export function questionsFor(skill: string, experiences: Experience[], max = 30): { q: string; from: Experience; round?: string }[] {
  const out: { q: string; from: Experience; round?: string }[] = [];
  for (const e of [...experiences].sort((a, b) => b.date - a.date)) {
    for (const q of e.questions) {
      if (q.skills.includes(skill)) out.push({ q: q.text, from: e, round: q.round });
      if (out.length >= max) return out;
    }
  }
  return out;
}

export { labelOf, SKILL };
