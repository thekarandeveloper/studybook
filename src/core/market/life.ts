// The jobs for you, kept as tasks in Life (Karan's planner, ~/Documents/Life), in a goal the
// reader picks from Life's own purposes and goals.
//
// Two files, one writer each. StudyBook writes `.studybook/jobs.json` in the vault: the jobs,
// the purpose and goal they go to, how many to apply to a day. Life writes `places.json` in its
// own folder: every purpose with its goals, and how many job tasks are open and applied. Life
// makes, dates and puts away the tasks; StudyBook never writes into Life. docs/API.md, "The
// jobs file", is the contract.

import type { Job } from './jobs.ts';

/** More jobs than this at once would bury the reader's own tasks. */
export const LIFE_MAX = 60;
export const PER_DAY = [3, 5, 8, 10];

export interface LifeSettings {
  on: boolean;
  /** Life's purpose id, and its name as last seen, for when Life's list cannot be read. */
  purpose: string;
  purposeName: string;
  /** The goal (a section of the purpose): one of its own, or a new name Life makes. */
  goal: string;
  perDay: number;
  /** When the jobs were last written for Life. */
  last: number;
}

export const LIFE_DEFAULTS: LifeSettings = { on: false, purpose: '', purposeName: '', goal: 'Job Applications', perDay: 5, last: 0 };

export function lifeSettings(raw: Partial<LifeSettings> | undefined): LifeSettings {
  const r = raw || {};
  return { ...LIFE_DEFAULTS, ...r, perDay: PER_DAY.includes(r.perDay as number) ? r.perDay as number : LIFE_DEFAULTS.perDay };
}

export interface LifePurpose { id: string; name: string; group: string; goals: string[] }
export interface LifePlaces { purposes: LifePurpose[]; jobs: { open: number; applied: number } }

/** Life's places.json, or null when it is not there or not readable yet. */
export function readPlaces(text: string | null): LifePlaces | null {
  if (!text) return null;
  let b: unknown;
  try { b = JSON.parse(text); } catch { return null; }
  const o = b as { purposes?: unknown; jobs?: { open?: unknown; applied?: unknown } };
  if (!o || !Array.isArray(o.purposes)) return null;
  const purposes = (o.purposes as Record<string, unknown>[])
    .filter(p => typeof p.id === 'string' && typeof p.name === 'string')
    .map(p => ({
      id: p.id as string,
      name: p.name as string,
      group: typeof p.group === 'string' ? p.group : '',
      goals: Array.isArray(p.goals) ? (p.goals as unknown[]).filter((g): g is string => typeof g === 'string' && !!g) : [],
    }));
  const n = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : 0);
  return { purposes, jobs: { open: n(o.jobs?.open), applied: n(o.jobs?.applied) } };
}

export interface SentJob { id: string; title: string; company: string; url: string; note: string }
export interface JobsFile {
  version: 1;
  written: string;
  on: boolean;
  to?: { purpose: string; goal: string };
  perDay: number;
  jobs: SentJob[];
}

/** The task's notes: where and what level, how ready, what to study for it. */
export function noteFor(job: Job, ready: { ready: number; of: number; missing: string[] }, labelOf: (id: string) => string): string {
  const where = job.place.split(' · ')[0];
  return [
    [job.company, where, job.level[0].toUpperCase() + job.level.slice(1), job.years !== undefined ? `${job.years}+ years` : ''].filter(Boolean).join(' · '),
    ready.of ? `Ready for ${ready.ready} of ${ready.of} skills it asks for.` : '',
    ready.missing.length ? `To study: ${ready.missing.slice(0, 6).map(labelOf).join(', ')}.` : '',
    'Added by StudyBook.',
  ].filter(Boolean).join('\n');
}

/** What Life is told: the jobs in the order they should be applied to, newest first. Off, or with
 *  no goal, it is told to put the job tasks away, and no jobs go with that. */
export function jobsFile(jobs: Job[], s: LifeSettings, note: (j: Job) => string, now: number): JobsFile {
  const on = s.on && !!s.purpose && !!s.goal.trim();
  return {
    version: 1,
    written: new Date(now).toISOString(),
    on,
    ...(on ? { to: { purpose: s.purpose, goal: s.goal.trim() } } : {}),
    perDay: s.perDay,
    jobs: on ? jobs.slice(0, LIFE_MAX).map(j => ({ id: j.id, title: j.title, company: j.company, url: j.url, note: note(j) })) : [],
  };
}
