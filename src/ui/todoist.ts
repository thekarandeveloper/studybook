// Keeps the jobs for you as tasks in a Todoist project: after every read of the market,
// when sync is turned on or off, and when the project changes. What it does is decided in
// core/market/todoist.ts; this sends it.

import { requestUrl } from 'obsidian';
import type StudyBookPlugin from '../main.ts';
import { readiness } from '../core/market/insight.ts';
import { labelOf } from '../core/market/skills.ts';
import type { Req } from '../core/market/sources.ts';
import {
  closeReq, createReq, planSync, projectsReq, readPage, readProjects, reopenReq, taskFor, tasksReq,
  type TodoistProject, type TodoistSettings,
} from '../core/market/todoist.ts';

export class TodoistSync {
  running = false;
  /** The reader's projects, once asked for. */
  projects: TodoistProject[] | null = null;
  private listeners = new Set<() => void>();

  constructor(private plugin: StudyBookPlugin) {}

  get s(): TodoistSettings { return this.plugin.data.settings.market.todoist; }
  get connected(): boolean { return !!this.s.token; }
  /** Tasks in the list now. */
  get open(): number { return Object.values(this.s.links).filter(l => l.state === 'open').length; }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private changed() {
    for (const f of this.listeners) f();
  }

  /** Checks a token by listing the projects it can see; keeps it only if that works. */
  async connect(token: string) {
    this.s.token = token.trim();
    this.s.error = '';
    try {
      await this.loadProjects();
    } catch (e) {
      this.s.token = '';
      this.s.error = said(e);
    }
    this.plugin.save();
    this.changed();
  }

  /** Closes the tasks it made, then forgets the token. */
  async disconnect() {
    if (this.s.on) await this.setOn(false);
    Object.assign(this.s, { token: '', project: '', projectName: '', on: false, links: {}, error: '', last: 0 });
    this.projects = null;
    this.plugin.save();
    this.changed();
  }

  async loadProjects() {
    const all: Record<string, unknown>[] = [];
    let cursor: string | undefined;
    do {
      const page = readPage(await send(projectsReq(this.s.token, cursor)));
      all.push(...page.items);
      cursor = page.next || undefined;
    } while (cursor);
    this.projects = readProjects(all);
    this.changed();
  }

  /** Another project: the tasks in the old one are closed, and the jobs go to the new one. */
  async setProject(id: string, name: string) {
    if (id === this.s.project) return;
    if (this.s.project && this.s.on) {
      this.s.on = false;
      await this.sync();
      this.s.on = true;
    }
    this.s.links = {};
    this.s.project = id;
    this.s.projectName = name;
    this.plugin.save();
    await this.sync();
  }

  async setOn(on: boolean) {
    this.s.on = on;
    this.plugin.save();
    await this.sync();
  }

  /** Brings the project in step with the jobs for you, or, with sync off, clears it. */
  async sync() {
    const s = this.s;
    const m = this.plugin.market;
    if (this.running || !s.token || !s.project) return;
    // Nothing read yet is not "no jobs": the tasks there stay until there is a list.
    if (s.on && (!m.on || !m.last)) return;
    this.running = true;
    this.changed();
    try {
      const { market } = m.read();
      const active = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = readPage(await send(tasksReq(s.token, s.project, cursor)));
        for (const t of page.items) if (typeof t.id === 'string') active.add(t.id);
        cursor = page.next || undefined;
      } while (cursor);
      const plan = planSync(market.jobs, s.links, active, s.on);
      for (const id of plan.finished) s.links[id].state = 'done';
      for (const id of plan.close) {
        await send(closeReq(s.token, s.links[id].task)).catch(() => null);
        s.links[id].state = s.on ? 'gone' : 'paused';
      }
      const byId = new Map(market.jobs.map(j => [j.id, j]));
      const create = [...plan.create];
      for (const id of plan.reopen) {
        try {
          await send(reopenReq(s.token, s.links[id].task));
          s.links[id].state = 'open';
        } catch {
          // Deleted in Todoist since: made again.
          delete s.links[id];
          const j = byId.get(id);
          if (j) create.push(j);
        }
      }
      const now = Date.now();
      for (const j of create) {
        const made = await send(createReq(s.token, s.project, taskFor(j, readiness(j, market), now, labelOf))) as { id?: unknown };
        if (typeof made?.id === 'string') s.links[j.id] = { task: made.id, state: 'open' };
      }
      s.last = now;
      s.error = '';
    } catch (e) {
      s.error = said(e);
    } finally {
      this.running = false;
      this.plugin.save();
      this.changed();
    }
  }
}

function said(e: unknown): string {
  const m = (e as Error).message || String(e);
  if (/HTTP 401|HTTP 403/.test(m)) return 'Todoist did not accept the token.';
  if (/HTTP 404/.test(m)) return 'That project is not there any more. Pick another.';
  return `Todoist: ${m}`;
}

async function send(r: Req): Promise<unknown> {
  const go = requestUrl({ url: r.url, method: r.method || 'GET', headers: r.headers, body: r.body, throw: false });
  const res = await Promise.race([go, new Promise<never>((_, no) => window.setTimeout(() => no(new Error('timed out')), 20_000))]);
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  try { return JSON.parse(res.text) as unknown; } catch { return null; }
}
