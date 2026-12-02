// Chapter maps: the vault's canvases, placed in the book next to the chapter they map.
//
// A canvas belongs where its cards point. One whose note cards are mostly inside one
// chapter folder is that chapter's map and is read right after the chapter opens; one that
// spans several chapters is the book's map and follows the cover. A canvas with no note
// cards at all goes with the chapter it is named after, or nowhere.
//
// Canvases are read, never written: the reader draws its own picture of one.

import type { Book } from './book.ts';
import { basename, parseName } from './names.ts';

export interface CanvasNode {
  id: string;
  /** 'text', 'file', 'link' or 'group' in the canvases Obsidian writes, but its own. */
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  url?: string;
  label?: string;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: 'top' | 'right' | 'bottom' | 'left';
  toSide?: 'top' | 'right' | 'bottom' | 'left';
  label?: string;
  color?: string;
  toEnd?: 'none' | 'arrow';
  fromEnd?: 'none' | 'arrow';
}

export interface Canvas {
  path: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export function parseCanvas(path: string, json: string): Canvas | null {
  try {
    const data = JSON.parse(json) as { nodes?: CanvasNode[]; edges?: CanvasEdge[] };
    const nodes = (data.nodes || []).filter(n => n && typeof n.x === 'number' && typeof n.y === 'number');
    if (nodes.length === 0) return null;
    return { path, nodes, edges: data.edges || [] };
  } catch {
    return null;
  }
}

/** Where each canvas goes: a chapter folder's path, or "" for the book's own map. */
export function assignMaps(canvases: Canvas[], book: Book): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (key: string, path: string) => out.set(key, [...(out.get(key) || []), path]);
  const chapterOf = (file: string) => book.chapters.find(c => file.startsWith(c.path + '/'));
  const inBook = new Set(book.files.map(f => f.path));

  for (const c of canvases) {
    const files = c.nodes.filter(n => n.type === 'file' && n.file && /\.md$/i.test(n.file)).map(n => n.file!);
    const ours = files.filter(f => inBook.has(f));
    if (files.length > 0) {
      if (ours.length === 0) continue;
      const counts = new Map<string, number>();
      for (const f of ours) {
        const ch = chapterOf(f);
        counts.set(ch ? ch.path : '', (counts.get(ch ? ch.path : '') || 0) + 1);
      }
      const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
      add(n / ours.length >= 0.8 ? top : '', c.path);
      continue;
    }
    const name = parseName(basename(c.path).replace(/\.canvas$/i, '')).title.toLowerCase();
    const byName = book.chapters.find(ch => ch.title.toLowerCase() === name || ch.title.toLowerCase().startsWith(name + ' '));
    if (byName) add(byName.path, c.path);
  }
  for (const list of out.values()) list.sort();
  return out;
}

export interface Box { x: number; y: number; w: number; h: number }

export function bounds(c: Canvas): Box {
  const xs = c.nodes.map(n => n.x), ys = c.nodes.map(n => n.y);
  const xe = c.nodes.map(n => n.x + n.width), ye = c.nodes.map(n => n.y + n.height);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xe) - x, h: Math.max(...ye) - y };
}

// Where an edge leaves or meets a card: the middle of the named side.
export function anchorPoint(n: CanvasNode, side: string | undefined, toward: CanvasNode): { x: number; y: number; side: string } {
  const s = side || autoSide(n, toward);
  const cx = n.x + n.width / 2, cy = n.y + n.height / 2;
  if (s === 'top') return { x: cx, y: n.y, side: s };
  if (s === 'bottom') return { x: cx, y: n.y + n.height, side: s };
  if (s === 'left') return { x: n.x, y: cy, side: s };
  return { x: n.x + n.width, y: cy, side: 'right' };
}

function autoSide(n: CanvasNode, t: CanvasNode): string {
  const dx = t.x + t.width / 2 - (n.x + n.width / 2), dy = t.y + t.height / 2 - (n.y + n.height / 2);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
}

// The curve Obsidian draws between two cards: out of each side, then towards the other.
export function edgePath(a: { x: number; y: number; side: string }, b: { x: number; y: number; side: string }): string {
  const d = Math.max(40, Math.min(240, Math.hypot(b.x - a.x, b.y - a.y) / 2.4));
  const pull = (p: { x: number; y: number; side: string }) => ({
    x: p.x + (p.side === 'left' ? -d : p.side === 'right' ? d : 0),
    y: p.y + (p.side === 'top' ? -d : p.side === 'bottom' ? d : 0),
  });
  const c1 = pull(a), c2 = pull(b);
  const r = (v: number) => Math.round(v * 10) / 10;
  return `M${r(a.x)},${r(a.y)} C${r(c1.x)},${r(c1.y)} ${r(c2.x)},${r(c2.y)} ${r(b.x)},${r(b.y)}`;
}

/** Canvas colours "1" to "6" are Obsidian's preset red, orange, yellow, green, cyan, purple. */
export function canvasColor(c: string | undefined): string | null {
  if (!c) return null;
  const preset: Record<string, string> = { '1': '#e93147', '2': '#ec7500', '3': '#e0ac00', '4': '#08b94e', '5': '#00bfbc', '6': '#7852ee' };
  return preset[c] || (/^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
}

// The first line worth showing on a small card of a text node: its first heading, or its
// first line, with Markdown removed.
export function cardTitle(text: string): { title: string; sub: string } {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !/^-{3,}$/.test(l));
  const clean = (l: string) => l.replace(/^#+\s*/, '').replace(/\*\*|__|`/g, '').replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, '$2').trim();
  return { title: clean(lines[0] || ''), sub: clean(lines[1] || '') };
}
