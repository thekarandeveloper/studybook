// Follows the job set in Life: reads Life's studying.json every few seconds, and the feed it
// names when that is new. What the files mean is in core/market/life.ts. Desktop only: a
// phone's vault has no way to Life's folder, and keeps its own job.

import type StudyBookPlugin from '../main.ts';
import { aimOf, readAims, readFeed, type Aim, type LifeSettings } from '../core/market/life.ts';

const EVERY = 4000;

type Fs = { readFileSync(p: string, e: string): string };

/** Life's own folder: in iCloud Drive, or on this Mac alone when Life's settings say so. */
function lifeFolder(fs: Fs, library: string): string {
  const here = `${library}/Application Support/Rachna Labs`;
  try {
    if ((JSON.parse(fs.readFileSync(`${here}/places.json`, 'utf8')) as Record<string, string>).Life === 'mac') return `${here}/Life`;
  } catch { /* nothing chosen: iCloud Drive */ }
  return `${library}/Mobile Documents/com~apple~CloudDocs/Life`;
}

/** A file in Life's folder. A test keeps one somewhere else. */
function lifeText(name: string): string | null {
  const req = (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    const fs = req('fs') as Fs;
    const os = req('os') as { homedir(): string };
    const at = (req('process') as { env: Record<string, string | undefined> }).env.STUDYBOOK_LIFE;
    return fs.readFileSync(`${at || lifeFolder(fs, `${os.homedir()}/Library`)}/${name}`, 'utf8');
  } catch {
    return null;
  }
}

export class LifeLink {
  aims: Aim[] | null = null;
  private text: string | null = null;

  constructor(private plugin: StudyBookPlugin) {}

  get s(): LifeSettings { return this.plugin.data.settings.market.life; }
  /** The job followed, or null when there is none and StudyBook keeps its own. */
  get aim(): Aim | null { return aimOf(this.aims, this.s); }

  watch() {
    this.look();
    this.plugin.registerInterval(window.setInterval(() => { if (this.look()) void this.plugin.market.jobChanged(); }, EVERY));
  }

  /** Reads Life's file; whether it says something new. */
  private look(): boolean {
    const text = lifeText('studying.json');
    // Not there for a moment while iCloud replaces it, or half written: what was read stands.
    if (text === this.text || (this.aims && !readAims(text))) return false;
    this.text = text;
    this.aims = readAims(text);
    return true;
  }

  feed(a: Aim) { return readFeed(lifeText(`market/${a.feed}`)); }
}
