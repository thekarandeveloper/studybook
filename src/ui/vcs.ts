// The history keeper: the vault as a git repository, one commit for every change.
//
// It sets itself up the first time StudyBook loads on a desktop and then stays out of the
// way: a note written to and left alone for a breath is committed on its own, with a
// message saying how many words came and went. Nothing is pushed anywhere, nothing is
// pulled, and no branch is ever changed: this is a drawer of versions, not a workflow.
//
// Three rules it keeps, because losing somebody's work is the one failure that matters:
//   1. It only ever adds. Commit, and commit again; never reset, never checkout, never
//      clean, never touch the working tree except to put a version back on request.
//   2. Putting a version back is itself a change, so the version that was replaced is
//      still in the history a moment later.
//   3. A repository somebody else made in their vault is used as it is: their .gitignore,
//      their branch, their remotes. StudyBook adds commits and nothing else.

import { Notice, TFile, type App } from 'obsidian';
import { git, haveNode, ignoreFor, joinPath, LOG_FORMAT, messageFor, noteName, parseDiff, parseLog, readFileAt, writeFileAt, type DiffLine, type Version } from '../core/git.ts';
import type StudyBookPlugin from '../main.ts';

/** How long a note must be left alone before its change is a version. Long enough that
 *  typing a sentence is one commit, short enough that a version is there when it is
 *  looked for. */
const SETTLE = 2_500;

export interface HistoryState {
  /** Whether a repository is there and usable. */
  ready: boolean;
  /** Why it is not, when it is not. */
  why: string;
  /** A commit is being made right now. */
  busy: boolean;
}

export class VersionStore {
  private app: App;
  private root = '';
  private state: HistoryState = { ready: false, why: 'not set up yet', busy: false };
  /** Notes waiting to be committed, and the timer that will do it. */
  private waiting = new Set<string>();
  private timer = 0;
  /** Git has one index: commits are made one after another, never side by side. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Paths StudyBook is putting back right now, so restoring does not commit twice. */
  private restoring = new Set<string>();

  constructor(private plugin: StudyBookPlugin) {
    this.app = plugin.app;
  }

  get ready(): boolean {
    return this.state.ready;
  }

  get status(): HistoryState {
    return { ...this.state };
  }

  private get on(): boolean {
    return this.plugin.data.settings.history?.enabled !== false;
  }

  /**
   * Sets the repository up, or finds the one already there. Safe to call again: it does
   * nothing when the vault is already a repository with a commit in it.
   */
  async setup(announce = false): Promise<HistoryState> {
    this.root = this.plugin.vaultPath();
    if (!haveNode() || !this.root) return this.said(false, 'history is kept on the desktop only');
    if (!this.on) return this.said(false, 'turned off in settings');

    const version = await git(this.root, ['--version']);
    if (!version.ok) return this.said(false, 'git is not installed on this machine');

    const inside = await git(this.root, ['rev-parse', '--is-inside-work-tree']);
    const fresh = !inside.ok || inside.out.trim() !== 'true';
    if (fresh) {
      const made = await git(this.root, ['init']);
      if (!made.ok) return this.said(false, made.err.trim() || 'the vault could not be made a repository');
    }

    // A name on the commits, only if this machine has none: somebody's own git identity
    // is never written over.
    const who = await git(this.root, ['config', 'user.email']);
    if (!who.out.trim()) {
      await git(this.root, ['config', 'user.email', 'studybook@local']);
      await git(this.root, ['config', 'user.name', 'StudyBook']);
    }

    // The ignore list is written once, when StudyBook made the repository. A vault that
    // was already a repository keeps whatever its owner put there.
    if (fresh) {
      const file = joinPath(this.root, '.gitignore');
      if (readFileAt(file) === null) writeFileAt(file, ignoreFor(this.app.vault.configDir));
    }

    const head = await git(this.root, ['rev-parse', '--verify', 'HEAD']);
    if (!head.ok) {
      await git(this.root, ['add', '-A']);
      const first = await git(this.root, ['commit', '--no-verify', '-m', 'The vault as it stands today']);
      if (!first.ok && !first.err.includes('nothing to commit')) {
        return this.said(false, first.err.trim().split('\n')[0] || 'the first version could not be made');
      }
      if (announce || fresh) new Notice('StudyBook: version history is on. Every change to a note is kept.');
    }
    return this.said(true, '');
  }

  private said(ready: boolean, why: string): HistoryState {
    this.state = { ...this.state, ready, why };
    return this.status;
  }

  // ── keeping up ──────────────────────────────────────────────────────────

  /** A note changed. It is committed once it has been left alone for a breath, so a
   *  sentence being typed is one version and not twenty. */
  noteChanged(path: string) {
    if (!this.state.ready || !this.on || this.restoring.has(path)) return;
    this.waiting.add(path);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.commitWaiting(), SETTLE);
  }

  /** A note was renamed or moved. Both paths go into one version, so the history reads
   *  as the move it was rather than as a deletion and an arrival. */
  noteRenamed(from: string, to: string) {
    if (!this.state.ready || !this.on) return;
    void this.inTurn(async () => {
      await git(this.root, ['add', '--', from]);
      await git(this.root, ['add', '--', to]);
      await git(this.root, ['commit', '--no-verify', '-m', `${noteName(from)}: moved to ${to}`, '--', from, to]);
    });
  }

  /** Everything waiting, committed now rather than when it settles: the book is closing,
   *  or somebody asked to see the history. */
  async flush(): Promise<void> {
    window.clearTimeout(this.timer);
    if (this.waiting.size) await this.commitWaiting();
    await this.queue;
  }

  private commitWaiting(): Promise<void> {
    const paths = [...this.waiting];
    this.waiting.clear();
    return this.inTurn(async () => {
      for (const path of paths) await this.commitOne(path);
    });
  }

  /** One job at a time, whatever order they were asked in: two gits writing one index is
   *  how a repository ends up locked. */
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async commitOne(path: string): Promise<void> {
    if (!this.state.ready) return;
    const file = this.app.vault.getAbstractFileByPath(path);
    const after = file instanceof TFile ? await this.app.vault.cachedRead(file) : '';
    const was = await git(this.root, ['show', `HEAD:${path}`]);
    const before = was.ok ? was.out : '';
    // Nothing of the file itself changed: Obsidian rewrites a note on its own now and
    // then, and a version that holds no change is noise in the list.
    if (before === after) return;
    const added = await git(this.root, ['add', '--', path]);
    if (!added.ok) return;
    const staged = await git(this.root, ['diff', '--cached', '--quiet', '--', path]);
    // Exit code 0 from --quiet means nothing is staged for this path.
    if (staged.ok) return;
    this.state.busy = true;
    // Every flag before the `--`: anything after it is a path, and git says so.
    const done = await git(this.root, ['commit', '--no-verify', '--only', '-m', messageFor(path, before, after), '--', path]);
    this.state.busy = false;
    if (!done.ok && !done.err.includes('nothing to commit')) this.state.why = done.err.trim().split('\n')[0];
  }

  // ── reading it back ─────────────────────────────────────────────────────

  /** The versions of one note, newest first. */
  async versions(path: string, most = 120): Promise<Version[]> {
    if (!this.state.ready) return [];
    const out = await git(this.root, ['log', LOG_FORMAT, `-${most}`, '--follow', '--', path]);
    return out.ok ? parseLog(out.out) : [];
  }

  /** The versions of the whole vault, newest first. */
  async allVersions(most = 120): Promise<Version[]> {
    if (!this.state.ready) return [];
    const out = await git(this.root, ['log', LOG_FORMAT, `-${most}`]);
    return out.ok ? parseLog(out.out) : [];
  }

  /** What changed in that version, for that note. */
  async changeIn(hash: string, path: string): Promise<DiffLine[]> {
    if (!this.state.ready) return [];
    const out = await git(this.root, ['show', hash, '--unified=2', '--no-color', '--format=', '--', path]);
    return out.ok ? parseDiff(out.out) : [];
  }

  /** What the note said at that version. Null when it did not exist yet. */
  async noteAt(hash: string, path: string): Promise<string | null> {
    if (!this.state.ready) return null;
    const out = await git(this.root, ['show', `${hash}:${path}`]);
    return out.ok ? out.out : null;
  }

  /** How many versions are kept in all, for the settings line. */
  async count(): Promise<number> {
    if (!this.state.ready) return 0;
    const out = await git(this.root, ['rev-list', '--count', 'HEAD']);
    return out.ok ? Number(out.out.trim()) || 0 : 0;
  }

  /**
   * Puts a note back as it was at that version, and keeps that as a version of its own.
   * The work being replaced is in the history a moment later, so this can always be
   * undone by going back to the version above it.
   */
  async restore(hash: string, path: string): Promise<boolean> {
    if (!this.state.ready) return false;
    const text = await this.noteAt(hash, path);
    if (text === null) return false;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    const now = await this.app.vault.cachedRead(file);
    if (now === text) return true;
    this.restoring.add(path);
    try {
      // Written through Obsidian, so every view of the note hears about it.
      await this.app.vault.process(file, () => text);
      await this.inTurn(async () => {
        await git(this.root, ['add', '--', path]);
        await git(this.root, ['commit', '--no-verify', '--only', '-m', `${messageFor(path, now, text)} (back to ${hash.slice(0, 7)})`, '--', path]);
      });
      return true;
    } finally {
      this.restoring.delete(path);
    }
  }

  /** Where the repository is, for the settings line and for opening it. */
  get where(): string {
    return this.root;
  }
}
