// What the reader wants from the job market: the role, the level and the places, the
// sources to read, and how often.

import { TARGET_DEFAULT, type Target } from './insight.ts';
import type { Keys } from './sources.ts';
import { LIFE_DEFAULTS, lifeSettings, type LifeSettings } from './life.ts';
import { IOS_PROFILE, profileById, rolesOf, type RoleProfile } from './roles.ts';

export interface MarketSettings {
  /** Off until turned on: it is the one part of StudyBook that reads the web by itself. */
  enabled: boolean;
  /** The job studied for: what the boards are searched for and postings are read with. */
  job: RoleProfile;
  /** Normal runs on its own; AI also has the Claude CLI write the job's profile from real
   *  postings, search the web for openings, and find interview write-ups. */
  search: 'normal' | 'ai';
  /** The profile the CLI wrote, for the job whose id it carries. */
  aiJob?: RoleProfile;
  /** When the reader agreed to AI search using the Claude account signed in on this
   *  machine. Until then AI search does not run, whatever `search` says. */
  aiAgreed?: number;
  /** Recommended books the reader crossed off, by skill id: not shown again. */
  dismissed?: string[];
  target: Target;
  /** Read again by itself once a day, when StudyBook is open. */
  daily: boolean;
  sources: {
    boards: boolean;
    employers: boolean;
    remote: boolean;
    hn: boolean;
    leetcode: boolean;
  };
  /** A few times a week, the Claude CLI searches the web for interview experiences. Needs Ask. */
  research: boolean;
  /** A folder of the reader's own interview notes, read for their questions. */
  notesFolder: string;
  keys: Keys;
  /** The jobs for you kept as tasks in a goal of Life's. */
  life: LifeSettings;
}

export const MARKET_DEFAULTS: MarketSettings = {
  enabled: false,
  job: IOS_PROFILE,
  search: 'normal',
  target: { ...TARGET_DEFAULT },
  daily: true,
  sources: { boards: true, employers: true, remote: true, hn: true, leetcode: true },
  research: false,
  notesFolder: '',
  keys: {},
  life: { ...LIFE_DEFAULTS },
};

/** Settings as saved, with anything an older version did not have filled in. */
export function marketSettings(raw: Partial<MarketSettings> | undefined): MarketSettings {
  // Todoist sync was here before Life took its place: what it kept is dropped
  const { todoist: _gone, ...r } = (raw || {}) as Partial<MarketSettings> & { todoist?: unknown };
  const job = jobOf(r.job);
  const target = { ...TARGET_DEFAULT, ...(r.target || {}) };
  const roles = rolesOf(job);
  target.roles = target.roles.filter(x => roles.includes(x));
  if (!target.roles.length) target.roles = roles;
  return {
    ...MARKET_DEFAULTS,
    ...r,
    job,
    search: r.search === 'ai' ? 'ai' : 'normal',
    aiJob: r.aiJob && r.aiJob.id === job.id ? r.aiJob : undefined,
    target,
    sources: { ...MARKET_DEFAULTS.sources, ...(r.sources || {}) },
    keys: { ...(r.keys || {}) },
    life: lifeSettings(r.life),
  };
}

/** A saved job: the hand-made ones as this version writes them, any other as it was kept. */
function jobOf(j: RoleProfile | undefined): RoleProfile {
  if (!j || typeof j.id !== 'string' || !Array.isArray(j.titles)) return IOS_PROFILE;
  if (j.how === 'ios' || j.how === 'built-in') return profileById(j.id) || IOS_PROFILE;
  return { ...j, skills: Array.isArray(j.skills) ? j.skills : [], queries: Array.isArray(j.queries) && j.queries.length ? j.queries : [j.title], interview: Array.isArray(j.interview) ? j.interview : [] };
}

/** Whether a run is due: never run, or the last one is twenty hours old. */
export function due(last: number, now: number): boolean {
  return !last || now - last > 20 * 3_600_000;
}
