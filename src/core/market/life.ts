// The job set in Life (Karan's planner, ~/Documents/Life), followed here. Life connects a
// purpose to a job, reads the job market for it, and files the applying and the studying as its
// own goals and tasks. StudyBook reads two things of Life's and writes nothing there:
//
//   Life/studying.json        each purpose with a job: the job, the level and places, its feed
//   Life/market/<feed>.json   what was read for that job, in this engine's own shape (run.ts)
//
// While one is there, it is the job the stars, the plan and the recommended books are for, and
// StudyBook reads no job board itself. docs/API.md, "The job in Life", is the contract.

import { TARGET_DEFAULT, type Target } from './insight.ts';
import { EMPTY, type FeedFile } from './run.ts';
import { rolesOf, savedProfile, type RoleProfile } from './roles.ts';

export interface LifeSettings {
  /** Off, StudyBook keeps to the job set here, whatever Life says. */
  follow: boolean;
  /** The purpose followed when Life has more than one with a job; none is the first. */
  purpose: string;
}
export const LIFE_DEFAULTS: LifeSettings = { follow: true, purpose: '' };

export function lifeSettings(raw: Partial<LifeSettings> | undefined): LifeSettings {
  return { follow: raw?.follow !== false, purpose: typeof raw?.purpose === 'string' ? raw.purpose : '' };
}

export interface Aim { purpose: string; name: string; job: RoleProfile; target: Target; feed: string; last: number }

/** Life's studying.json, or null when it is not there or caught half written. */
export function readAims(text: string | null): Aim[] | null {
  if (!text) return null;
  let b: unknown;
  try { b = JSON.parse(text); } catch { return null; }
  const list = (b as { studying?: unknown } | null)?.studying;
  if (!Array.isArray(list)) return null;
  const out: Aim[] = [];
  for (const x of list as (Partial<Aim> | null)[]) {
    const job = savedProfile(x?.job);
    // The feed is a name beside the file, never a way out of Life's folder.
    if (!x || !job || typeof x.purpose !== 'string' || typeof x.feed !== 'string' || !/^[\w-]+\.json$/.test(x.feed)) continue;
    const roles = rolesOf(job);
    const t = { ...TARGET_DEFAULT, ...(x.target || {}) };
    t.roles = t.roles.filter(r => roles.includes(r));
    if (!t.roles.length) t.roles = roles;
    out.push({ purpose: x.purpose, name: typeof x.name === 'string' ? x.name : '', job, target: t, feed: x.feed, last: typeof x.last === 'number' ? x.last : 0 });
  }
  return out;
}

export function aimOf(aims: Aim[] | null, s: LifeSettings): Aim | null {
  if (!s.follow || !aims?.length) return null;
  return aims.find(a => a.purpose === s.purpose) || aims[0];
}

/** A feed Life wrote, with its history; null when it cannot be read yet. */
export function readFeed(text: string | null): Required<FeedFile> | null {
  if (!text) return null;
  try {
    const f = JSON.parse(text) as Partial<FeedFile> | null;
    if (f?.version !== 2 || !Array.isArray(f.jobs)) return null;
    return { ...EMPTY, ...f, history: Array.isArray(f.history) ? f.history : [] };
  } catch { return null; }
}
