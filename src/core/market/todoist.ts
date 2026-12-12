// The jobs for you, kept as tasks in a Todoist project of the reader's, each with a date
// to apply by, so applying is not left to memory.
//
// Only tasks this plugin made are ever touched, and none is deleted. Sync off closes them,
// so they leave the list; sync on reopens them. A task the reader completed or deleted
// themselves is taken as applied (or not wanted) and is never brought back. A job that
// is no longer open, or no longer for the reader's goal, has its task closed.
//
// Todoist's API v1, with the reader's own token.

import type { Job } from './jobs.ts';
import type { Req } from './sources.ts';

const API = 'https://api.todoist.com/api/v1';
/** More tasks than this at once would bury the reader's own. */
export const TODOIST_MAX = 60;

/** One job's task, and where it stands. */
export interface TodoistLink {
  task: string;
  /** open: in the list · paused: closed by sync off · gone: closed, the job left · done: the reader's. */
  state: 'open' | 'paused' | 'gone' | 'done';
}

export interface TodoistSettings {
  token: string;
  project: string;
  projectName: string;
  on: boolean;
  /** By job id. */
  links: Record<string, TodoistLink>;
  /** When it last synced, and what went wrong if it did not. */
  last: number;
  error: string;
}

export const TODOIST_DEFAULTS: TodoistSettings = { token: '', project: '', projectName: '', on: false, links: {}, last: 0, error: '' };

export function todoistSettings(raw: Partial<TodoistSettings> | undefined): TodoistSettings {
  const r = raw || {};
  return { ...TODOIST_DEFAULTS, ...r, links: { ...(r.links || {}) } };
}

export interface SyncPlan {
  /** Jobs with no task yet. */
  create: Job[];
  /** Jobs whose closed task comes back. */
  reopen: string[];
  /** Jobs whose task is closed: sync is off, or the job left. */
  close: string[];
  /** Jobs whose task the reader completed or deleted. */
  finished: string[];
}

/**
 * What one sync does. `active` is every open task in the project now, by id: a task this
 * plugin left open that is not among them was completed or deleted by the reader.
 */
export function planSync(jobs: Job[], links: Record<string, TodoistLink>, active: Set<string>, on: boolean): SyncPlan {
  const plan: SyncPlan = { create: [], reopen: [], close: [], finished: [] };
  for (const [id, l] of Object.entries(links)) if (l.state === 'open' && !active.has(l.task)) plan.finished.push(id);
  const finished = new Set(plan.finished);
  const wanted = new Set(on ? jobs.slice(0, TODOIST_MAX).map(j => j.id) : []);
  for (const [id, l] of Object.entries(links)) {
    if (finished.has(id) || l.state === 'done') continue;
    if (l.state === 'open' && !wanted.has(id)) plan.close.push(id);
    if ((l.state === 'paused' || l.state === 'gone') && wanted.has(id)) plan.reopen.push(id);
  }
  if (on) for (const j of jobs.slice(0, TODOIST_MAX)) if (!links[j.id]) plan.create.push(j);
  return plan;
}

/** The day to apply by: three days on, one for a posting already three weeks old. */
export function applyBy(job: Job, now: number): string {
  const posted = job.posted || job.seen;
  const days = now - posted > 21 * 86_400_000 ? 1 : 3;
  const d = new Date(now + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The task for a job: its title a link to the posting, the rest in its description. */
export function taskFor(job: Job, ready: { ready: number; of: number; missing: string[] }, now: number, labelOf: (id: string) => string): { content: string; description: string; due_date: string } {
  const where = job.place.split(' · ')[0];
  const lines = [
    [job.company, where, job.level[0].toUpperCase() + job.level.slice(1), job.years !== undefined ? `${job.years}+ years` : ''].filter(Boolean).join(' · '),
    ready.of ? `Ready for ${ready.ready} of ${ready.of} skills it asks for.` : '',
    ready.missing.length ? `To study: ${ready.missing.slice(0, 6).map(labelOf).join(', ')}.` : '',
    'Added by StudyBook.',
  ];
  return {
    content: `Apply: [${job.title.replace(/[[\]]/g, '')} at ${job.company}](${job.url})`,
    description: lines.filter(Boolean).join('\n'),
    due_date: applyBy(job, now),
  };
}

// ── requests ──────────────────────────────────────────────────────────────

const auth = (token: string) => ({ Authorization: `Bearer ${token.trim()}`, 'Content-Type': 'application/json' });

export function projectsReq(token: string, cursor?: string): Req {
  return { url: `${API}/projects?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, headers: auth(token) };
}

export function tasksReq(token: string, project: string, cursor?: string): Req {
  return { url: `${API}/tasks?project_id=${encodeURIComponent(project)}&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, headers: auth(token) };
}

export function createReq(token: string, project: string, task: { content: string; description: string; due_date: string }): Req {
  return { url: `${API}/tasks`, method: 'POST', headers: auth(token), body: JSON.stringify({ ...task, project_id: project }) };
}

export function closeReq(token: string, task: string): Req {
  return { url: `${API}/tasks/${encodeURIComponent(task)}/close`, method: 'POST', headers: auth(token) };
}

export function reopenReq(token: string, task: string): Req {
  return { url: `${API}/tasks/${encodeURIComponent(task)}/reopen`, method: 'POST', headers: auth(token) };
}

export interface TodoistProject { id: string; name: string; inbox: boolean }

/** One page of a list: what is on it, and the cursor of the next page, if there is one. */
export function readPage(body: unknown): { items: Record<string, unknown>[]; next: string | null } {
  const b = body as { results?: Record<string, unknown>[]; next_cursor?: string | null } | Record<string, unknown>[] | null;
  if (Array.isArray(b)) return { items: b, next: null };
  return { items: b?.results || [], next: b?.next_cursor || null };
}

export function readProjects(items: Record<string, unknown>[]): TodoistProject[] {
  return items
    .filter(p => typeof p.id === 'string' && typeof p.name === 'string' && !p.is_archived && !p.is_deleted)
    .map(p => ({ id: p.id as string, name: p.name as string, inbox: !!p.inbox_project }))
    .sort((a, b) => Number(b.inbox) - Number(a.inbox));
}
