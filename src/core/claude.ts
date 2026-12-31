// Running the Claude CLI, the one the machine is already signed in to.
//
// No API key and no account of our own: the plugin spawns `claude` exactly as a terminal
// would, so whatever that CLI is signed in to is what answers. Desktop only, because a
// phone has no process to spawn; everything here asks first and gives up quietly.

const TIMEOUT = 180_000;

type Spawn = (cmd: string, args: string[], opts: Record<string, unknown>) => {
  stdout: { on(e: 'data', f: (b: unknown) => void): void; setEncoding?(e: string): void };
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

export function onDesktop(): boolean {
  return !!node('child_process');
}

export function tempDir(): string | null {
  const os = node<{ tmpdir(): string }>('os');
  return os ? os.tmpdir() : null;
}

export function writeFile(path: string, data: Uint8Array): boolean {
  const fs = node<{ writeFileSync(p: string, d: Uint8Array): void; mkdirSync(p: string, o: object): void }>('fs');
  const pathMod = node<{ dirname(p: string): string }>('path');
  if (!fs || !pathMod) return false;
  try {
    fs.mkdirSync(pathMod.dirname(path), { recursive: true });
    fs.writeFileSync(path, data);
    return true;
  } catch {
    return false;
  }
}

export function joinPath(...parts: string[]): string {
  const p = node<{ join(...a: string[]): string }>('path');
  return p ? p.join(...parts) : parts.join('/');
}

/** Where the CLI is: what the settings say, else the usual places, else the PATH. */
export function cliPath(setting: string): string {
  if (setting.trim()) return setting.trim();
  const fs = node<{ existsSync(p: string): boolean }>('fs');
  const env = node<{ env: Record<string, string | undefined> }>('process')?.env || {};
  const home = env.HOME || env.USERPROFILE || '';
  if (fs && home) {
    for (const p of [`${home}/.local/bin/claude`, `${home}/.claude/local/claude`, '/opt/homebrew/bin/claude', '/usr/local/bin/claude']) {
      if (fs.existsSync(p)) return p;
    }
  }
  return 'claude';
}

export class ClaudeError extends Error {}

/** The message of the error a stopped run throws, so callers can tell it from a failure. */
export const STOPPED = 'stopped';

/** Whether this is a run somebody stopped rather than one that went wrong. */
export function wasStopped(e: unknown): boolean {
  return e instanceof ClaudeError && e.message === STOPPED;
}

/**
 * Runs the CLI and gives back everything it printed. Given a signal, stopping it kills
 * the process: a book being written is a run every few seconds for several minutes, and
 * somebody who closes the window means that one too, not only the ones after it.
 */
export function runClaude(cmd: string, args: string[], cwd: string, stop?: AbortSignal, timeout = TIMEOUT, heard?: (chunk: string) => void): Promise<string> {
  const spawn = node<{ spawn: Spawn }>('child_process')?.spawn;
  if (!spawn) return Promise.reject(new ClaudeError('this only works in the desktop app'));
  if (stop?.aborted) return Promise.reject(new ClaudeError(STOPPED));
  return new Promise((resolve, reject) => {
    let out = '', err = '', done = false;
    const env = node<{ env: Record<string, string | undefined> }>('process')?.env || {};
    let child: ReturnType<Spawn>;
    try {
      child = spawn(cmd, args, { cwd, env: { ...env, CLAUDE_CODE_ENTRYPOINT: 'studybook' } });
    } catch (e) {
      reject(new ClaudeError(`could not start ${cmd}: ${(e as Error).message}`));
      return;
    }
    const over = (why: string) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      stop?.removeEventListener('abort', halt);
      try { child.kill(); } catch { /* already gone */ }
      reject(new ClaudeError(why));
    };
    const halt = () => over(STOPPED);
    const timer = window.setTimeout(() => over('the CLI took too long to answer'), timeout);
    stop?.addEventListener('abort', halt);
    // Decoded by the stream, so a letter cut in two between chunks is still one letter.
    child.stdout.setEncoding?.('utf8');
    child.stdout.on('data', b => { out += String(b); if (!done) heard?.(String(b)); });
    child.stderr.on('data', b => { err += String(b); });
    child.on('error', e => {
      const m = (e as Error).message || String(e);
      over(m.includes('ENOENT') ? `no Claude CLI at ${cmd}` : m);
    });
    child.on('close', code => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      stop?.removeEventListener('abort', halt);
      if (code === 0 || out.includes('"session_id"')) resolve(out);
      else reject(new ClaudeError(err.trim().split('\n').pop() || `the CLI stopped with code ${String(code)}`));
    });
  });
}

// ── a staged copy of some notes ─────────────────────────────────────────────
//
// What an agent asked about a whole book works on: the notes copied into a folder of their
// own, outside the vault, so whatever it does there is only a proposal until StudyBook
// writes it back.

type Fs = {
  rmSync(p: string, o: object): void;
  mkdirSync(p: string, o: object): void;
  writeFileSync(p: string, d: string, enc: string): void;
  readFileSync(p: string, enc: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
};

/** The notes, written into `dir` by their vault-relative paths, after emptying it. */
export function stageNotes(dir: string, files: Record<string, string>): boolean {
  const fs = node<Fs>('fs');
  const pathMod = node<{ dirname(p: string): string; join(...a: string[]): string }>('path');
  if (!fs || !pathMod) return false;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [rel, text] of Object.entries(files)) {
      const at = pathMod.join(dir, rel);
      fs.mkdirSync(pathMod.dirname(at), { recursive: true });
      fs.writeFileSync(at, text, 'utf8');
    }
    return true;
  } catch {
    return false;
  }
}

/** Every .md file under `dir`, by its path relative to it, skipping dot folders. */
export function readNotes(dir: string): Record<string, string> {
  const fs = node<Fs>('fs');
  const pathMod = node<{ join(...a: string[]): string }>('path');
  const out: Record<string, string> = {};
  if (!fs || !pathMod) return out;
  const walk = (abs: string, rel: string) => {
    let list: ReturnType<Fs['readdirSync']> = [];
    try { list = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(pathMod.join(abs, e.name), r);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
        try { out[r] = fs.readFileSync(pathMod.join(abs, e.name), 'utf8'); } catch { /* gone */ }
      }
    }
  };
  walk(dir, '');
  return out;
}

/** Files copied into `dir`, by name, so an agent confined to its folder can read them
 *  without being given the folders they came from. Gives back where each one is now. */
export function copyInto(dir: string, files: string[]): string[] {
  const fs = node<{ mkdirSync(p: string, o: object): void; copyFileSync(a: string, b: string): void }>('fs');
  const pathMod = node<{ join(...a: string[]): string; basename(p: string): string }>('path');
  if (!fs || !pathMod || !files.length) return [];
  const out: string[] = [];
  try { fs.mkdirSync(dir, { recursive: true }); } catch { return []; }
  files.forEach((f, i) => {
    const to = pathMod.join(dir, `${i + 1}-${pathMod.basename(f)}`);
    try { fs.copyFileSync(f, to); out.push(to); } catch { /* not readable: left out */ }
  });
  return out;
}

/** A folder made if it is not there. */
export function ensureDir(dir: string): boolean {
  const fs = node<{ mkdirSync(p: string, o: object): void }>('fs');
  if (!fs) return false;
  try { fs.mkdirSync(dir, { recursive: true }); return true; } catch { return false; }
}
