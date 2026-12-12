// The knowledge base in the vault: the records themselves, held in memory and kept fresh.
//
// `src/core/knowledge.ts` does the text, and knows nothing about Obsidian. This is the part
// that reads the files, resolves `![[…]]` the way Obsidian would, caches what it worked
// out, and answers the two questions the reader asks:
//
//   text(file)   the note as it is read, with every record's words in it
//   owner(…)     which record a section's words came from, so a change goes where they live
//
// A record is never written to from here. The one thing that writes is a change the reader
// asked for and pressed the button on, and it goes through `applyToNote` like any other.

import { TFile, type App } from 'obsidian';
import {
  KB_FOLDER, LAID_OUT, expandRecords, fieldsUsed, idOfPath, isRecordFile, isRecordPath,
  nameIndex, ownerOf, parseRecord, recordRefs, type Expansion, type KnowledgeRecord, type Owner,
} from '../core/knowledge.ts';

interface Held {
  tag: string;
  out: Expansion;
}

export class Knowledge {
  private records = new Map<string, KnowledgeRecord>();
  private names = new Map<string, KnowledgeRecord>();
  private stamps = new Map<string, number>();
  private notes = new Map<string, Held>();
  private loading: Promise<void> | null = null;
  private loaded = false;
  /** Bumped whenever any record changes, so everything built on one is built again. */
  private generation = 0;

  constructor(private app: App, private folder: string = KB_FOLDER) {}

  /** Whether there is a knowledge base at all. Empty folder name turns the whole thing off. */
  get on(): boolean {
    return !!this.folder;
  }

  where(): string {
    return this.folder;
  }

  /** Point at another folder: the setting changed, or a book was moved. */
  moveTo(folder: string) {
    if (folder === this.folder) return;
    this.folder = folder;
    this.forgetAll();
  }

  holds(path: string): boolean {
    return this.on && isRecordPath(path, this.folder);
  }

  /** Whether a file is one of the records: the base's own front page is not. */
  isRecord(path: string): boolean {
    return this.on && isRecordFile(path, this.folder);
  }

  /** Whether a folder is the knowledge base, or part of it. */
  holdsFolder(path: string): boolean {
    return this.on && (path === this.folder || path.startsWith(this.folder + '/'));
  }

  private files(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter(f => this.isRecord(f.path));
  }

  /** Read every record whose file is new or has changed. Cheap to call often. */
  async refresh(): Promise<void> {
    if (!this.on) { this.records.clear(); this.names.clear(); return; }
    const seen = new Set<string>();
    let changed = false;
    // Read side by side, not one after another: a record iCloud has kept only in the cloud
    // is downloaded before it can be read, and a hundred of those in a row hold the book,
    // and Obsidian's start with it, for minutes.
    const due: TFile[] = [];
    for (const file of this.files()) {
      seen.add(file.path);
      if (this.stamps.get(file.path) === file.stat.mtime && this.records.has(idOfPath(file.path))) continue;
      due.push(file);
    }
    const readOne = async (file: TFile) => {
      try {
        const record = parseRecord(file.path, await this.app.vault.cachedRead(file));
        // The file's own name is the key, whatever the frontmatter says: two records cannot
        // share a file, and a mistyped `id:` should not hide a record or shadow another.
        const id = idOfPath(file.path);
        this.records.set(id, { ...record, id });
        this.stamps.set(file.path, file.stat.mtime);
        changed = true;
      } catch {
        // A record that cannot be read is left as it was. Nothing is dropped on a bad parse.
      }
    };
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(24, due.length) }, async () => {
      while (next < due.length) await readOne(due[next++]);
    }));
    for (const [path] of [...this.stamps]) {
      if (seen.has(path)) continue;
      this.stamps.delete(path);
      this.records.delete(idOfPath(path));
      changed = true;
    }
    if (changed) {
      this.names = nameIndex(this.records.values());
      this.notes.clear();
      this.generation++;
    }
    this.loaded = true;
  }

  private ready(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (!this.loading) this.loading = this.refresh().finally(() => { this.loading = null; });
    return this.loading;
  }

  /** A record file changed, was made or went: whatever was built on it is built again. */
  forget(path: string) {
    this.stamps.delete(path);
    this.records.delete(idOfPath(path));
    this.names = nameIndex(this.records.values());
    this.notes.clear();
    this.generation++;
    this.loaded = false;
  }

  forgetAll() {
    this.records.clear();
    this.names.clear();
    this.stamps.clear();
    this.notes.clear();
    this.generation++;
    this.loaded = false;
  }

  all(): KnowledgeRecord[] {
    return [...this.records.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  get(id: string): KnowledgeRecord | undefined {
    return this.records.get(id) || this.names.get(id.trim().toLowerCase());
  }

  /**
   * How a note's reading depends on the records: part of the version a page is kept under,
   * beside the note's own mtime. A note that uses no record tags as '', so nothing about it
   * changes when a record it has never heard of is edited.
   */
  stamp(path: string): string {
    if (!this.on) return '';
    const held = this.notes.get(path);
    // A note nobody has laid out yet tags as '', the same as one that uses no record. If it
    // turns out to use one, its tag changes once, when it is first laid out, and settles. A
    // generation number here instead would change the tag of every note in the vault the
    // first time each was read, and count every page twice for nothing.
    if (!held || !held.out.used.length) return '';
    return 'k' + held.out.used.map(id => `${id}@${this.stamps.get(this.records.get(id)?.path || '') || 0}`).join(',');
  }

  /** What Obsidian would resolve `![[target]]` to, when that is a record. */
  private lookupFor(source: string) {
    return (target: string): KnowledgeRecord | undefined => {
      const dest = this.app.metadataCache.getFirstLinkpathDest(target, source);
      if (dest && this.isRecord(dest.path)) return this.records.get(idOfPath(dest.path));
      // A record named by its title or one of its aliases, which a vault without the
      // record's own name on a link still has to find.
      return this.names.get(target.trim().toLowerCase());
    };
  }

  /** The note as it is read: every record embed replaced by the record's own words. */
  async text(file: TFile): Promise<string> {
    const raw = await this.app.vault.cachedRead(file);
    if (!this.on) return raw;
    return (await this.expand(file.path, raw, file.stat.mtime)).text;
  }

  /** The same, for text already in hand. */
  async expansion(path: string, raw: string, mtime: number): Promise<Expansion> {
    if (!this.on) return { text: raw, spans: [], missing: [], used: [] };
    return this.expand(path, raw, mtime);
  }

  private async expand(path: string, raw: string, mtime: number): Promise<Expansion> {
    await this.ready();
    const tag = `${mtime}/${this.generation}`;
    const held = this.notes.get(path);
    if (held && held.tag === tag) return held.out;
    const out = this.records.size
      ? expandRecords(raw, this.lookupFor(path))
      : { text: raw, spans: [], missing: [], used: [] };
    this.notes.set(path, { tag, out });
    return out;
  }

  /** What was worked out for this note already, without reading anything. */
  peek(path: string): Expansion | undefined {
    return this.notes.get(path)?.out;
  }

  /** Which record a heading's words came from, for a note already expanded. */
  owner(path: string, headings: Array<{ line: number }>, index: number): Owner | null {
    const out = this.notes.get(path)?.out;
    if (!out || !out.spans.length) return null;
    return ownerOf(out.spans, headings, index, out.text.split('\n'));
  }

  /** Which records a note's words come from, each with the fields it takes. */
  usesIn(path: string): Map<string, string[]> {
    const out = this.notes.get(path)?.out;
    return out ? fieldsUsed(out.spans) : new Map<string, string[]>();
  }

  /** The notes that embed a record, by path. Records themselves are not counted. */
  usedBy(id: string): string[] {
    const record = this.records.get(id);
    return record ? this.usersOf(record.path) : [];
  }

  /** The same by path, so a record just made or just deleted can still say who wanted it. */
  usersOf(path: string): string[] {
    const links = this.app.metadataCache.resolvedLinks;
    const out: string[] = [];
    for (const from of Object.keys(links)) {
      if (this.holds(from)) continue;

      if (links[from][path]) out.push(from);
    }
    return out.sort();
  }

  /**
   * What a note's `![[…]]` lines hold, written out for a prompt: the record, the field, and
   * the words themselves. A chapter cannot be answered about without them, because they are
   * most of what is on the page; and they are quoted as the record's, so a change is never
   * written into a book that only reads them.
   */
  async shared(path: string, raw: string): Promise<string> {
    if (!this.on) return '';
    await this.ready();
    if (!this.records.size) return '';
    const look = this.lookupFor(path);
    const out: string[] = [];
    const seen = new Set<string>();
    const fence = '"""';
    for (const ref of recordRefs(raw, look)) {
      const record = look(ref.target);
      if (!record || !ref.alone) continue;
      const fields = ref.field
        ? record.fields.filter(f => f.name.toLowerCase() === ref.field.toLowerCase())
        : record.fields.filter(f => LAID_OUT.includes(f.name));
      for (const field of fields) {
        if (!field.body.trim()) continue;
        const key = `${record.id}#${field.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(`${ref.raw} is record \`${record.id}\`, field "${field.name}":\n${fence}\n${field.body}\n${fence}`);
      }
    }
    return out.join('\n\n');
  }

  /** The record a field heading names, for a change that has to be written where it lives. */
  fileOf(id: string): TFile | null {
    const record = this.records.get(id);
    const file = record ? this.app.vault.getAbstractFileByPath(record.path) : null;
    return file instanceof TFile ? file : null;
  }
}
