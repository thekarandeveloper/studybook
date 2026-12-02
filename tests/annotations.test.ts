// Highlights and sticky notes find their words again after the note changes; canvases
// land next to the chapter they map.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe, locate, renameAnnotations, toMarkdown, type Annotation } from '../src/core/anchors.ts';
import { assignMaps, parseCanvas, edgePath, anchorPoint, cardTitle, bounds } from '../src/core/maps.ts';
import { buildBook, readingOrder } from '../src/core/book.ts';

const text = 'A view is a function of state. The state lives outside the view. The view is cheap.';
const ann = (start: number, end: number): Annotation => ({ id: 'a', ...describe(text, start, end), color: 'yellow', note: '', created: 1, updated: 1 });

test('a highlight finds its own words', () => {
  const i = text.indexOf('lives outside');
  assert.deepEqual(locate(text, ann(i, i + 13)), { start: i, end: i + 13 });
});

test('the same words twice: the surroundings pick the right one', () => {
  const second = text.indexOf('The view');
  const a = ann(second, second + 8);
  assert.equal(a.quote, 'The view');
  assert.deepEqual(locate(text, a), { start: second, end: second + 8 });
  const first = text.indexOf('view');
  assert.deepEqual(locate(text, ann(first, first + 4)), { start: first, end: first + 4 });
});

test('editing above a highlight does not lose it', () => {
  const i = text.indexOf('lives outside');
  const a = ann(i, i + 13);
  const edited = 'New first line.\n\n' + text;
  const at = locate(edited, a)!;
  assert.equal(edited.slice(at.start, at.end), 'lives outside');
});

test('rewrapped words still match, and removed words do not', () => {
  const a = { quote: 'function of state', prefix: '', suffix: '' };
  const at = locate('A view is a function\n  of   state.', a)!;
  assert.equal('A view is a function\n  of   state.'.slice(at.start, at.end), 'function\n  of   state');
  assert.equal(locate('Something else entirely.', a), null);
});

test('annotations follow a rename and export as Markdown', () => {
  const all = { 'a/x.md': [ann(0, 6)] };
  renameAnnotations(all, 'a', 'b');
  assert.ok(all['b/x.md' as keyof typeof all]);
  const md = toMarkdown([{ title: 'X', annotations: [{ ...ann(0, 6), note: 'remember this' }] }]);
  assert.equal(md, '## X\n\n> A view\n\nremember this\n');
});

const vault = ['1. Concurrency/101-GCD.md', '1. Concurrency/102-Sync.md', '2. Networking/201-URLSession.md'];
const book = buildBook(vault, { root: '', exclude: [], alwaysSkip: [], order: [] }, 'Study');
const canvas = (path: string, files: string[]) =>
  parseCanvas(path, JSON.stringify({ nodes: files.map((f, i) => ({ id: 'n' + i, type: 'file', file: f, x: 0, y: i * 500, width: 400, height: 400 })), edges: [] }))!;

test('a canvas is placed with the chapter its cards point into', () => {
  const maps = assignMaps([
    canvas('Concurrency.canvas', ['1. Concurrency/101-GCD.md', '1. Concurrency/102-Sync.md']),
    canvas('Everything.canvas', ['1. Concurrency/101-GCD.md', '2. Networking/201-URLSession.md']),
    canvas('Elsewhere.canvas', ['Other/x.md']),
    parseCanvas('Networking.canvas', JSON.stringify({ nodes: [{ id: 't', type: 'text', text: '# Networking', x: 0, y: 0, width: 10, height: 10 }] }))!,
  ], book);
  assert.deepEqual(maps.get('1. Concurrency'), ['Concurrency.canvas']);
  assert.deepEqual(maps.get(''), ['Everything.canvas']);
  assert.deepEqual(maps.get('2. Networking'), ['Networking.canvas'], 'a canvas without note cards goes by its name');
  const ids = readingOrder(book, maps).map(e => e.id);
  assert.deepEqual(ids, ['cover', 'contents', 'map:Everything.canvas', 'folder:1. Concurrency', 'map:Concurrency.canvas', '1. Concurrency/101-GCD.md', '1. Concurrency/102-Sync.md', 'folder:2. Networking', 'map:Networking.canvas', '2. Networking/201-URLSession.md', 'back']);
});

test('canvas geometry: bounds, edge anchors and card titles', () => {
  const c = canvas('C.canvas', ['1. Concurrency/101-GCD.md', '1. Concurrency/102-Sync.md']);
  assert.deepEqual(bounds(c), { x: 0, y: 0, w: 400, h: 900 });
  const a = anchorPoint(c.nodes[0], undefined, c.nodes[1]);
  assert.deepEqual(a, { x: 200, y: 400, side: 'bottom' });
  assert.match(edgePath(a, anchorPoint(c.nodes[1], 'top', c.nodes[0])), /^M200,400 C200,[\d.]+ 200,[\d.]+ 200,500$/);
  assert.equal(parseCanvas('bad.canvas', '{not json'), null);
  assert.deepEqual(cardTitle('# §1 · The Machinery\n\n**8 topics**\n---'), { title: '§1 · The Machinery', sub: '8 topics' });
});

test('a highlight is carried out to whole words', async () => {
  const { snapToWords } = await import('../src/core/anchors.ts');
  const t = 'founding engineer at Swipe (YC S21), a B2B invoice tool';
  const at = (q: string) => [t.indexOf(q), t.indexOf(q) + q.length] as const;
  const cut = (r: { start: number; end: number }) => t.slice(r.start, r.end);
  assert.equal(cut(snapToWords(t, ...at('ipe (YC S2'))), 'Swipe (YC S21');
  assert.equal(cut(snapToWords(t, ...at(' invoi'))), 'invoice');
  assert.equal(cut(snapToWords(t, ...at('engineer at '))), 'engineer at');
  assert.equal(cut(snapToWords(t, ...at('B2B'))), 'B2B');
});
