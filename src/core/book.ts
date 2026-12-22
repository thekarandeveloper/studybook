// A book: which notes are in it, in what order, and what each one is called.
//
// A book is any folder (or the whole vault). Its folders are the structure and its notes
// are the text, by depth below the book's root:
//
//   depth 1 folder  Chapter    "5. SwiftUI"
//   depth 2 folder  Section    (and deeper folders are sections inside it)
//   note            a section of its chapter, read as pages
//   heading         a topic inside the note, each with its own checkbox
//
// Nothing here touches the vault. It takes the list of Markdown paths Obsidian already
// holds, so it is pure and is what the tests exercise.

import { isRecordPath } from './knowledge.ts';
import { basename, naturalCompare, parseName, stripExtension } from './names.ts';
import { partId, type NotePart } from './parts.ts';

export interface BookConfig {
  /** Vault-relative folder, or "" for the whole vault. */
  root: string;
  /** Paths (files or folders) left out of the book. A "*" matches within one name. */
  exclude: string[];
  /** Basenames skipped in every book, such as agent instruction files. */
  alwaysSkip: string[];
  /** The knowledge base's folder. It is a database, not reading matter, so no book holds
   *  it: its records are read where a book lays them into a page of its own. */
  knowledge?: string;
  /** Paths in the order the reader chose. Within each folder, listed children come first. */
  order: string[];
}

export interface BookNode {
  kind: 'folder' | 'file';
  path: string;
  name: string;
  num: string;
  title: string;
  /** 1 for a chapter, 2 and deeper for sections. */
  depth: number;
  children: BookNode[];
  /** Index of the depth-1 folder this sits in, -1 for a note at the book's root. */
  chapter: number;
}

export interface Book {
  root: string;
  title: string;
  nodes: BookNode[];
  /** Every note, in reading order. */
  files: BookNode[];
  /** Depth-1 folders, in order. */
  chapters: BookNode[];
}

export function globToRegExp(pattern: string): RegExp {
  const esc = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
  return new RegExp('^' + esc + '(?:/.*)?$');
}

export function isExcluded(path: string, config: Pick<BookConfig, 'exclude' | 'alwaysSkip' | 'knowledge'>): boolean {
  if (path.split('/').some(seg => seg.startsWith('.'))) return true;
  if (config.knowledge && isRecordPath(path, config.knowledge)) return true;
  const name = basename(path);
  if (config.alwaysSkip.some(s => s.toLowerCase() === name.toLowerCase())) return true;
  return config.exclude.some(p => p && globToRegExp(p.replace(/\/+$/, '')).test(path));
}

export function inBook(path: string, root: string): boolean {
  return root === '' || path.startsWith(root + '/');
}

export function buildBook(paths: string[], config: BookConfig, title: string): Book {
  const root = config.root.replace(/\/+$/, '');
  const top: BookNode = { kind: 'folder', path: root, name: '', num: '', title, depth: 0, children: [], chapter: -1 };
  const folders = new Map<string, BookNode>([[root, top]]);

  // Parents are always made first: the loop below walks a path from the root down.
  const folderFor = (path: string, depth: number, parent: BookNode): BookNode => {
    const found = folders.get(path);
    if (found) return found;
    const name = basename(path);
    const { num, title: t } = parseName(name);
    const node: BookNode = { kind: 'folder', path, name, num, title: t, depth, children: [], chapter: -1 };
    parent.children.push(node);
    folders.set(path, node);
    return node;
  };

  for (const path of paths) {
    if (!/\.md$/i.test(path) || !inBook(path, root) || isExcluded(path, config)) continue;
    const rel = root ? path.slice(root.length + 1) : path;
    const parts = rel.split('/');
    let parent = top;
    let acc = root;
    for (let d = 0; d < parts.length - 1; d++) {
      acc = acc ? `${acc}/${parts[d]}` : parts[d];
      parent = folderFor(acc, d + 1, parent);
    }
    const name = parts[parts.length - 1];
    const { num, title: t } = parseName(name);
    parent.children.push({ kind: 'file', path, name, num, title: t, depth: parts.length, children: [], chapter: -1 });
  }

  const rank = new Map(config.order.map((p, i) => [p, i] as const));
  const sortTree = (node: BookNode) => {
    const folderNote = (n: BookNode) =>
      n.kind === 'file' && node.depth > 0 &&
      (stripExtension(n.name).toLowerCase() === node.name.toLowerCase() || /^(index|readme)$/i.test(stripExtension(n.name)));
    node.children.sort((a, b) => {
      const ra = rank.get(a.path) ?? Infinity;
      const rb = rank.get(b.path) ?? Infinity;
      if (ra !== rb) return ra - rb;
      const fa = folderNote(a), fb = folderNote(b);
      if (fa !== fb) return fa ? -1 : 1;
      return naturalCompare(a.name, b.name);
    });
    node.children.forEach(sortTree);
  };
  sortTree(top);

  const chapters: BookNode[] = [];
  const files: BookNode[] = [];
  const walk = (node: BookNode, chapter: number) => {
    for (const child of node.children) {
      let c = chapter;
      if (child.kind === 'folder' && child.depth === 1) { c = chapters.length; chapters.push(child); }
      child.chapter = c;
      if (child.kind === 'file') files.push(child);
      else walk(child, c);
    }
  };
  walk(top, -1);

  return { root, title, nodes: top.children, files, chapters };
}

export type Entry =
  | { kind: 'cover'; id: 'cover' }
  | { kind: 'contents'; id: 'contents' }
  | { kind: 'back'; id: 'back' }
  | { kind: 'opener'; id: string; node: BookNode }
  | { kind: 'map'; id: string; canvas: string; node: BookNode | null }
  | { kind: 'file'; id: string; node: BookNode; part?: NotePart };

// What is read, page after page: a cover, the contents, then for every folder an opening page, its map
// when a canvas maps it, and its contents, and every note in turn. Each entry starts on a
// fresh page. `maps` comes from assignMaps(): folder path, or "" for the book, to canvases.
export function readingOrder(book: Book, maps: Map<string, string[]> = new Map()): Entry[] {
  const out: Entry[] = [{ kind: 'cover', id: 'cover' }, { kind: 'contents', id: 'contents' }];
  for (const c of maps.get('') || []) out.push({ kind: 'map', id: 'map:' + c, canvas: c, node: null });
  const walk = (nodes: BookNode[]) => {
    for (const n of nodes) {
      if (n.kind === 'file') { out.push({ kind: 'file', id: n.path, node: n }); continue; }
      out.push({ kind: 'opener', id: 'folder:' + n.path, node: n });
      for (const c of maps.get(n.path) || []) out.push({ kind: 'map', id: 'map:' + c, canvas: c, node: n });
      walk(n.children);
    }
  };
  walk(book.nodes);
  // The back cover, last: closed, the book shows it on its own.
  out.push({ kind: 'back', id: 'back' });
  return out;
}

/** The reading order with each very long note read as its parts (see parts.ts): one entry
 *  per part, the first under the note's own id. A note `partsOf` has no parts for, or only
 *  one, stays a single entry. */
export function withParts(entries: Entry[], partsOf: (path: string) => readonly NotePart[] | undefined): Entry[] {
  const out: Entry[] = [];
  for (const e of entries) {
    const parts = e.kind === 'file' ? partsOf(e.node.path) : undefined;
    if (e.kind !== 'file' || !parts || parts.length < 2) { out.push(e); continue; }
    for (const part of parts) out.push({ kind: 'file', id: partId(e.node.path, part.index), node: e.node, part });
  }
  return out;
}

// Every note under a node, the node itself if it is one.
export function filesUnder(node: BookNode): BookNode[] {
  if (node.kind === 'file') return [node];
  return node.children.flatMap(filesUnder);
}

// The order of one folder's children after moving `path` by `delta` places, written as the
// list of paths that `order` keeps. Only that folder's entries are replaced.
export function moveInOrder(order: string[], siblings: string[], path: string, delta: number): string[] {
  const list = siblings.slice();
  const from = list.indexOf(path);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(list.length - 1, from + delta));
  list.splice(from, 1);
  list.splice(to, 0, path);
  const set = new Set(siblings);
  return [...order.filter(p => !set.has(p)), ...list];
}

export function resetOrder(order: string[], siblings: string[]): string[] {
  const set = new Set(siblings);
  return order.filter(p => !set.has(p));
}

/**
 * Which of a folder's notes a new chapter goes after, from the name the model gave: the file
 * name exactly, else the same name in any case or without its extension, else the one whose
 * number it gave. Null when it names none of them.
 */
export function findAfter(siblings: string[], after: string): string | null {
  const name = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  const bare = (s: string) => s.replace(/\.md$/i, '').trim().toLowerCase();
  const want = bare(name(after));
  if (!want) return null;
  const exact = siblings.find(p => name(p) === after.trim());
  if (exact) return exact;
  const same = siblings.find(p => bare(name(p)) === want);
  if (same) return same;
  const num = /^(\d{1,3})(?=[-_. ]|$)/.exec(want)?.[1];
  return num ? siblings.find(p => /^(\d{1,3})/.exec(name(p))?.[1] === num) ?? null : null;
}

/** The order with `path` moved to sit right after `after` among its siblings. */
export function placeAfter(order: string[], siblings: string[], path: string, after: string): string[] {
  const from = siblings.indexOf(path);
  const to = siblings.indexOf(after);
  if (from < 0 || to < 0 || path === after) return order;
  const target = from > to ? to + 1 : to;
  return moveInOrder(order, siblings, path, target - from);
}
