// Version history: every change to a note kept as a commit of its own.
//
// Obsidian keeps no history of its own that a plugin can read — Sync's is Sync's — so the
// vault is a git repository and StudyBook does the committing. It is set up the first
// time the plugin loads on a desktop: `git init`, a `.gitignore` for the things a vault
// should never keep, and one commit holding the vault as it stood that day.
//
// After that, a note that is written to and then left alone for a moment is committed by
// itself, with a message saying what changed in words rather than in lines: "3 words in,
// 1 out". A single word is a version, which is the point — going back should cost no more
// than the change did.
//
// Everything that talks to git is at the bottom, in one place; everything above it is
// plain text work on what git printed, so it can be read and tested without a repository.

/** One version: a commit, as the panel shows it. */
export interface Version {
  hash: string;
  /** Seconds since the epoch, as git keeps it. */
  at: number;
  subject: string;
  /** Words in and out, from the subject, when it carries them. */
  added?: number;
  removed?: number;
}

/** A line of a change, as the panel draws it. */
export interface DiffLine {
  kind: 'in' | 'out' | 'same' | 'gap';
  text: string;
}

const UNIT = '\u001f';
const ROW = '\u001e';

/** What `git log` is asked to print, so one line is one version. */
export const LOG_FORMAT = `--pretty=format:%H${UNIT}%at${UNIT}%s${ROW}`;

export function parseLog(out: string): Version[] {
  const list: Version[] = [];
  for (const row of out.split(ROW)) {
    const [hash, at, subject] = row.replace(/^\s+/, '').split(UNIT);
    if (!hash || !/^[0-9a-f]{7,40}$/.test(hash)) continue;
    const v: Version = { hash, at: Number(at) || 0, subject: (subject || '').trim() };
    // The counts are read back out of the message, each on its own: a version may be
    // words in, words out, or both, and the message says only what happened.
    const came = /(\d+) words? in\b/.exec(v.subject);
    const went = /(\d+) words? out\b/.exec(v.subject);
    if (came) v.added = Number(came[1]);
    if (went) v.removed = Number(went[1]);
    list.push(v);
  }
  return list;
}

/** The words of a piece of text, for counting what changed. Punctuation is not a word,
 *  and case is kept: "Note" becoming "note" is a change somebody made on purpose. */
export function wordsOf(text: string): string[] {
  return text.split(/[^\p{L}\p{N}_'-]+/u).filter(Boolean);
}

/**
 * How many words came and went between two versions of a note, counted as bags of words
 * rather than by lines: moving a paragraph is not forty words in and forty out, and
 * changing one word in a line is one in and one out, which is what the message should say.
 */
export function wordChange(before: string, after: string): { added: number; removed: number } {
  const count = (text: string) => {
    const m = new Map<string, number>();
    for (const w of wordsOf(text)) m.set(w, (m.get(w) || 0) + 1);
    return m;
  };
  const a = count(before), b = count(after);
  let added = 0, removed = 0;
  for (const [w, n] of b) added += Math.max(0, n - (a.get(w) || 0));
  for (const [w, n] of a) removed += Math.max(0, n - (b.get(w) || 0));
  return { added, removed };
}

/** What a note is called in a message: its file name, without the number a book puts in
 *  front of it and without the extension. */
export function noteName(path: string): string {
  const file = path.split('/').pop() || path;
  return file.replace(/\.md$/i, '').replace(/^\d+[-.\s]+/, '');
}

/** The one line that says what this version is. Short, and true of this note only. */
export function messageFor(path: string, before: string, after: string): string {
  const name = noteName(path);
  if (!before && after) return `${name}: written`;
  if (before && !after) return `${name}: deleted`;
  const { added, removed } = wordChange(before, after);
  if (!added && !removed) {
    // Spacing, a heading level, a line moved: words unchanged, the note is not.
    return `${name}: tidied`;
  }
  const parts: string[] = [];
  if (added) parts.push(`${added} word${added === 1 ? '' : 's'} in`);
  if (removed) parts.push(`${removed} word${removed === 1 ? '' : 's'} out`);
  return `${name}: ${parts.join(', ')}`;
}

/** A unified diff from git, as lines the panel can draw. Context is kept, so a change is
 *  read where it happened rather than on its own. */
export function parseDiff(out: string): DiffLine[] {
  const lines: DiffLine[] = [];
  let started = false;
  for (const raw of out.split('\n')) {
    // A change to several files: the next file's header is not a line of the note.
    if (raw.startsWith('diff --git ')) { started = false; continue; }
    if (raw.startsWith('@@')) {
      started = true;
      if (lines.length) lines.push({ kind: 'gap', text: '' });
      continue;
    }
    if (!started) continue;
    if (raw.startsWith('+++') || raw.startsWith('---')) continue;
    if (raw.startsWith('+')) lines.push({ kind: 'in', text: raw.slice(1) });
    else if (raw.startsWith('-')) lines.push({ kind: 'out', text: raw.slice(1) });
    else if (raw.startsWith('\\')) continue;
    else lines.push({ kind: 'same', text: raw.replace(/^ /, '') });
  }
  // A diff that ends on context nobody needs is cut back to where the change is.
  while (lines.length && lines[lines.length - 1].kind === 'same') lines.pop();
  while (lines.length && lines[0].kind === 'gap') lines.shift();
  return lines;
}

/** When a version was made, as the panel says it: today by the clock, this week by the
 *  day, older by the date. */
export function whenSaid(at: number, now = Date.now()): string {
  const d = new Date(at * 1000);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })} ${time}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
}

/** What a vault should never keep versions of: what Obsidian rewrites as you move around
 *  in it, what other tools leave behind, and StudyBook's own copies. The settings folder
 *  is whatever this vault calls it, which is not always `.obsidian`. */
export function ignoreFor(configDir: string): string {
  // The caller passes Vault#configDir; the fallback is only for a call that has none.
  const dir = (configDir || `.${'obsidian'}`).replace(/\/+$/, '');
  return [
    '# StudyBook keeps this vault\'s history. These change as you move around in it,',
    '# or are written again from something else, so they are not kept.',
    `${dir}/workspace.json`,
    `${dir}/workspace-mobile.json`,
    `${dir}/cache`,
    '.trash/',
    '.DS_Store',
    'Thumbs.db',
    '.studybook/',
    '',
  ].join('\n');
}

// ── talking to git ──────────────────────────────────────────────────────────

type Spawn = (cmd: string, args: string[], opts: Record<string, unknown>) => {
  stdout: { on(e: 'data', f: (b: unknown) => void): void };
  stderr: { on(e: 'data', f: (b: unknown) => void): void };
  on(e: 'error' | 'close', f: (a: unknown) => void): void;
  kill(): void;
};

function node<T>(mod: string): T | null {
  const req = (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    return req(mod) as T;
  } catch {
    return null;
  }
}

export interface Ran {
  ok: boolean;
  out: string;
  err: string;
}

const GIT_TIMEOUT = 60_000;

/** One git command, run in the vault. It never throws: a repository that is not there,
 *  a git that is not installed and a command that failed all come back the same way, and
 *  the caller decides whether that matters. */
export function git(cwd: string, args: string[]): Promise<Ran> {
  const spawn = node<{ spawn: Spawn }>('child_process')?.spawn;
  if (!spawn || !cwd) return Promise.resolve({ ok: false, out: '', err: 'no git here' });
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    const env = node<{ env: Record<string, string | undefined> }>('process')?.env || {};
    let child: ReturnType<Spawn>;
    try {
      child = spawn('git', args, {
        cwd,
        // An editor would hang a commit for ever, and a pager would never be read.
        env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_PAGER: 'cat' },
      });
    } catch (e) {
      resolve({ ok: false, out: '', err: (e as Error).message });
      return;
    }
    const over = (why: string) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      try { child.kill(); } catch { /* already gone */ }
      resolve({ ok: false, out, err: why });
    };
    const timer = window.setTimeout(() => over('git took too long'), GIT_TIMEOUT);
    child.stdout.on('data', b => { out += String(b); });
    child.stderr.on('data', b => { err += String(b); });
    child.on('error', e => over((e as Error).message || String(e)));
    child.on('close', code => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve({ ok: code === 0, out, err });
    });
  });
}

export function haveNode(): boolean {
  return !!node('child_process');
}

export function readFileAt(path: string): string | null {
  const fs = node<{ readFileSync(p: string, enc: string): string; existsSync(p: string): boolean }>('fs');
  if (!fs) return null;
  try {
    return fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

export function writeFileAt(path: string, text: string): boolean {
  const fs = node<{ writeFileSync(p: string, d: string, enc: string): void }>('fs');
  if (!fs) return false;
  try {
    fs.writeFileSync(path, text, 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function joinPath(...parts: string[]): string {
  const p = node<{ join(...a: string[]): string }>('path');
  return p ? p.join(...parts) : parts.join('/');
}
