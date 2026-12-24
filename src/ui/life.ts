// Keeps the jobs for you as tasks in Life: writes .studybook/jobs.json after every read of the
// market and whenever the switch, the goal or the number a day changes, and reads Life's
// places.json for the purposes and goals to offer. What goes in the file is decided in
// core/market/life.ts; Life does the rest.

import type StudyBookPlugin from '../main.ts';
import { readiness } from '../core/market/insight.ts';
import { labelOf } from '../core/market/skills.ts';
import { jobsFile, noteFor, readPlaces, type LifePlaces, type LifeSettings } from '../core/market/life.ts';

export const JOBS_FILE = '.studybook/jobs.json';

/** Life's own file: iCloud Drive/Life/places.json, beside its save. Desktop only. */
function placesText(): string | null {
  const req = (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    const fs = req('fs') as { readFileSync(p: string, e: string): string };
    const os = req('os') as { homedir(): string };
    return fs.readFileSync(`${os.homedir()}/Library/Mobile Documents/com~apple~CloudDocs/Life/places.json`, 'utf8');
  } catch {
    return null;
  }
}

export class LifeSync {
  /** Life's purposes and goals, as it last said. */
  places: LifePlaces | null = null;
  private listeners = new Set<() => void>();
  private lastBody = '';

  constructor(private plugin: StudyBookPlugin) {}

  get s(): LifeSettings { return this.plugin.data.settings.market.life; }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private changed() {
    for (const f of this.listeners) f();
  }

  loadPlaces() {
    this.places = readPlaces(placesText());
    // the purpose was renamed in Life: its new name is the one shown
    const p = this.places?.purposes.find(x => x.id === this.s.purpose);
    if (p && p.name !== this.s.purposeName) { this.s.purposeName = p.name; this.plugin.save(); }
  }

  async set(patch: Partial<LifeSettings>) {
    Object.assign(this.s, patch);
    this.plugin.save();
    await this.sync();
  }

  /** Writes the file Life reads. With nothing read yet it waits: no list is not "no jobs". */
  async sync() {
    const m = this.plugin.market;
    if (this.s.on && (!m.on || !m.last)) return;
    // never asked for: no file, nothing in Life to put away
    if (!this.s.on && !this.s.last) return;
    try {
      const market = this.s.on ? m.read().market : null;
      const f = jobsFile(market?.jobs || [], this.s, j => noteFor(j, readiness(j, market!), labelOf), Date.now());
      const body = JSON.stringify({ ...f, written: '' });
      if (body !== this.lastBody) {
        const a = this.plugin.app.vault.adapter;
        if (!(await a.exists('.studybook'))) await a.mkdir('.studybook');
        await a.write(JOBS_FILE, JSON.stringify(f, null, 1));
        this.lastBody = body;
      }
      this.s.last = Date.now();
      this.plugin.save();
    } catch (e) {
      console.warn('StudyBook: could not write .studybook/jobs.json', e);
    }
    this.changed();
  }
}
