// Bookmarks: kept by what they are on, let go by the same press, and carried along when
// their note is renamed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookmarkId, isMarked, labelOf, pageKey, renameBookmarks, sortBookmarks, thumbAt, toggleBookmark, type Bookmark } from '../src/core/bookmarks.ts';

test('the same press keeps a line and then lets it go', () => {
  const list: Bookmark[] = [];
  assert.equal(toggleBookmark(list, { kind: 'line', path: 'n.md', key: 'blk:cess', label: 'cess' }), true);
  assert.equal(isMarked(list, 'n.md', 'blk:cess'), true);
  assert.equal(toggleBookmark(list, { kind: 'line', path: 'n.md', key: 'blk:cess', label: 'cess' }), false);
  assert.equal(list.length, 0);
});

test('a page is kept by where it is in its note', () => {
  const list: Bookmark[] = [];
  toggleBookmark(list, { kind: 'page', path: 'n.md', key: pageKey(3), label: 'Page 7', local: 3 });
  assert.equal(list[0].id, bookmarkId('n.md', 'page:3'));
  assert.equal(isMarked(list, 'n.md', pageKey(4)), false);
});

test('a bookmark goes with its note when the note is renamed', () => {
  const list: Bookmark[] = [];
  toggleBookmark(list, { kind: 'image', path: 'old.md', key: 'dia:x', label: 'Diagram' });
  assert.equal(renameBookmarks(list, 'old.md', 'new.md'), true);
  assert.equal(list[0].path, 'new.md');
  assert.equal(list[0].id, 'new.md::dia:x');
});

test('the label is the start of the line, without its spacing', () => {
  assert.equal(labelOf('  The phone asks\n only for   what changed  '), 'The phone asks only for what changed');
  assert.equal(labelOf('x'.repeat(100), 10).length, 10);
});

test('the list reads in the book\'s own order, and only of this book', () => {
  const mk = (path: string, key: string, local: number, created: number): Bookmark =>
    ({ id: bookmarkId(path, key), kind: 'page', path, key, label: key, local, created });
  const order = new Map([['b.md', 0], ['a.md', 1]]);
  const list = [mk('a.md', 'p3', 3, 10), mk('gone.md', 'p1', 1, 1), mk('b.md', 'p2', 2, 20), mk('a.md', 'p1', 1, 30)];
  assert.deepEqual(sortBookmarks(list, order).map(b => b.key), ['p2', 'p1', 'p3']);
  assert.deepEqual(sortBookmarks(list, order, 'P3').map(b => b.key), ['p3']);
});

test('a row\'s picture is cropped rather than shrunk away to nothing', () => {
  // A whole page in a 60x46 box would be eight hundredths of its size: hairlines and
  // dust. It is shown at a size its own lines survive, from the top left.
  const page = thumbAt({ w: 744, h: 900, kind: 'page' }, 60, 46);
  assert.ok(page.k >= 0.22, `page at ${page.k}`);
  assert.deepEqual([page.x, page.y], [0, 0]);
  // A drawing is looked at from its middle.
  const dia = thumbAt({ w: 640, h: 400, kind: 'image' }, 60, 46);
  assert.ok(dia.k >= 0.34);
  assert.ok(dia.x < 0 && dia.y < 0);
  // Something small enough to fit is shown whole, and nothing is blown up past half
  // size, which would be a row of two letters.
  const small = thumbAt({ w: 150, h: 115, kind: 'image' }, 60, 46);
  assert.equal(small.k, 0.4);
  assert.deepEqual([small.x, small.y], [0, 0]);
  assert.equal(thumbAt({ w: 10, h: 10, kind: 'line' }, 60, 46).k, 0.46);
});

test('a page or a drawing in a later part of a long note names its part', async () => {
  const { pageKey, inPart, keyPart } = await import('../src/core/bookmarks.ts');
  assert.equal(pageKey(3), 'page:3');
  assert.equal(pageKey(3, 0), 'page:3');
  assert.equal(pageKey(3, 2), 'page:3@2');
  assert.equal(inPart('dia:1', 4), 'dia:1@4');
  assert.deepEqual(keyPart('page:3@2'), { key: 'page:3', part: 2 });
  assert.deepEqual(keyPart('dia:1'), { key: 'dia:1', part: 0 });
  assert.deepEqual(keyPart('h:what is an actor'), { key: 'h:what is an actor', part: 0 });
});
