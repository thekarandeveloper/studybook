// Reading a folder that is not in the vault.
//
// Importing a book means taking notes from somewhere on this machine: a repo with a README,
// a docs folder, notes written somewhere else. Obsidian on the desktop is Electron, so the
// folder can be chosen with the system's own dialogue and read with Node; on a phone there
// is neither, and every function here says no rather than guessing.
//
// Nothing is ever written outside the vault. This file only reads.

import { readable, skipDir, type FoundFile } from './import.ts';

function node<T>(mod: string): T | null {
  const req = (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    return req(mod) as T;
  } catch {
    return null;
  }
}

/** Whether a folder can be chosen and read at all here. */
export function canImport(): boolean {
  return !!node('fs');
}

type Dialog = { showOpenDialogSync(o: Record<string, unknown>): string[] | undefined };

/**
 * The system's own folder dialogue, by whichever name this Electron answers to. Nothing
 * when it cannot be reached, which is why the window also takes a path typed in.
 */
export function chooseFolder(): string | null {
  const opts = { properties: ['openDirectory'], title: 'The folder to make a book from' };
  const tries: Array<() => string[] | undefined> = [
    () => node<{ remote?: { dialog: Dialog } }>('electron')?.remote?.dialog.showOpenDialogSync(opts),
    () => node<{ dialog?: Dialog }>('@electron/remote')?.dialog?.showOpenDialogSync(opts),
  ];
  for (const open of tries) {
    try {
      const got = open();
      if (got && got.length) return got[0];
    } catch {
      // The next way of asking, or none.
    }
  }
  return null;
}

type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean };
type Fs = {
  readdirSync(p: string, o: { withFileTypes: true }): Dirent[];
  statSync(p: string): { size: number; isDirectory(): boolean };
  readFileSync(p: string, enc: 'utf8'): string;
  existsSync(p: string): boolean;
};

export interface Scan {
  /** The notes found, in no particular order; arrange() puts them in the book's. */
  files: FoundFile[];
  /** Files passed over because they are not notes, so the count can be explained. */
  skipped: number;
  /** True when the folder holds more notes than one book should take. */
  capped: boolean;
}

/** One book's worth. Past this it is a library, not a book, and the reader is told. */
const CAP = 400;
/** A note nobody wrote: a dump, a log, a generated file. */
const TOO_BIG = 400_000;

/** Every note under a folder, with its path inside that folder. Reads nothing else. */
export function scanFolder(root: string): Scan {
  const fs = node<Fs>('fs');
  const files: FoundFile[] = [];
  let skipped = 0;
  let capped = false;
  if (!fs || !root) return { files, skipped, capped };
  const walk = (dir: string, rel: string) => {
    if (capped) return;
    let entries: Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (capped) return;
      const here = `${dir}/${e.name}`;
      const under = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!skipDir(e.name)) walk(here, under);
        continue;
      }
      if (!e.isFile()) continue;
      if (!readable(e.name)) { skipped++; continue; }
      let size = 0;
      try {
        size = fs.statSync(here).size;
      } catch {
        continue;
      }
      if (size > TOO_BIG || size === 0) { skipped++; continue; }
      files.push({ rel: under, bytes: size });
      if (files.length >= CAP) capped = true;
    }
  };
  walk(root.replace(/\/+$/, ''), '');
  return { files, skipped, capped };
}

/** One note's text, as it is on the disk. */
export function readText(abs: string): string | null {
  const fs = node<Fs>('fs');
  if (!fs) return null;
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

export function isFolder(path: string): boolean {
  const fs = node<Fs>('fs');
  if (!fs || !path) return false;
  try {
    return fs.existsSync(path) && fs.statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The last part of a path: what the folder is called. */
export function baseName(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || path;
}
