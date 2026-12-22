// The parts of StudyBook that decide what is in a book, in what order, and what is done.
// Pure functions over plain data, so they run under `node --test` with no Obsidian.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { naturalCompare, parseName } from '../src/core/names.ts';
import { parseHeadings, keyHeadings, baseKey, ancestors, descendants, headingState, titleEcho } from '../src/core/headings.ts';
import { buildBook, readingOrder, isExcluded, moveInOrder, resetOrder, type BookConfig } from '../src/core/book.ts';
import { setHeading, setFile, fileStats, renamePath, reconcileHeadings, reconcileOrphans, renameInList, type Progress } from '../src/core/progress.ts';
import { PageMap, estimatePages } from '../src/core/pages.ts';

const cfg = (over: Partial<BookConfig> = {}): BookConfig => ({ root: '', exclude: [], alwaysSkip: ['CLAUDE.md', 'AGENTS.md'], order: [], ...over });
const keyed = (md: string) => keyHeadings(parseHeadings(md));

// ── names ──────────────────────────────────────────────────────────────────

test('numbers sort as numbers, not as text', () => {
  const names = ['10. Machine Coding', '2. Networking', '0. Language', '1. Concurrency'];
  assert.deepEqual(names.sort(naturalCompare), ['0. Language', '1. Concurrency', '2. Networking', '10. Machine Coding']);
  assert.ok(naturalCompare('5.1.2 Object State.md', '5.1.10 Later.md') < 0);
  assert.ok(naturalCompare('5. SwiftUI.md', '5.1.1 Local State.md') < 0, 'the index note comes before its numbered parts');
  assert.ok(naturalCompare('5.6.3 Meeting UIKit.md', '501.state.md') < 0);
});

test('a name splits into its number and a readable title', () => {
  assert.deepEqual(parseName('5. SwiftUI'), { num: '5', title: 'SwiftUI' });
  assert.deepEqual(parseName('5.1.1 Local State.md'), { num: '5.1.1', title: 'Local State' });
  assert.deepEqual(parseName('001-Let vs Var.md'), { num: '001', title: 'Let vs Var' });
  assert.deepEqual(parseName('501.state-property-wrapper.md'), { num: '501', title: 'State property wrapper' });
  assert.deepEqual(parseName('Tonight-Memorize.md'), { num: '', title: 'Tonight Memorize' });
  assert.deepEqual(parseName('Note & Canvas Rules.md'), { num: '', title: 'Note & Canvas Rules' });
});

// ── headings ───────────────────────────────────────────────────────────────

test('headings are found the way Obsidian draws them', () => {
  const md = [
    '---', 'title: x', '# not a heading, frontmatter', '---',
    '#### Local State — Does This View Own It?',
    '---',
    '## 5. SwiftUI',
    '### 501. **@State**',
    '```swift', '# not a heading, code', '```',
    '> ## not a heading, quote',
    'Setext title', '===',
    'A paragraph', '---',
    '- list item', '---',
    '~~~', '## fenced with tildes', '~~~',
    '### 502. [@Binding](x.md) ###',
  ].join('\n');
  const hs = parseHeadings(md);
  assert.deepEqual(hs.map(h => [h.level, h.text]), [
    [4, 'Local State — Does This View Own It?'],
    [2, '5. SwiftUI'],
    [3, '501. @State'],
    [1, 'Setext title'],
    [2, 'A paragraph'],
    [3, '502. @Binding'],
  ]);
});

test('heading keys ignore numbering, case and punctuation, and number repeats', () => {
  assert.equal(baseKey('501. @State'), '@state');
  assert.equal(baseKey('505. @State'), '@state');
  assert.equal(baseKey('5.1.1 Local State'), 'local state');
  assert.equal(baseKey('Async/Await!'), 'async await');
  const ks = keyed('## Intro\n## Example\n## Example\n## Example').map(h => h.key);
  assert.deepEqual(ks, ['intro', 'example', 'example~2', 'example~3']);
});

test('the headings under a heading are its descendants', () => {
  const hs = keyed('# A\n## A1\n### A1a\n## A2\n# B\n## B1');
  assert.deepEqual(descendants(hs, 0), [1, 2, 3]);
  assert.deepEqual(descendants(hs, 1), [2]);
  assert.deepEqual(descendants(hs, 4), [5]);
  assert.deepEqual(descendants(hs, 5), []);
});

test('the headings over a heading are its ancestors, nearest first', () => {
  const hs = keyed('# A\n## A1\n### A1a\n## A2\n#### A2deep\n# B');
  assert.deepEqual(ancestors(hs, 2), [1, 0]);
  assert.deepEqual(ancestors(hs, 4), [3, 0]);
  assert.deepEqual(ancestors(hs, 0), []);
  assert.deepEqual(ancestors(hs, 5), []);
});

test('a heading with some of the headings under it ticked is half done', () => {
  const hs = keyed('# A\n## A1\n### A1a\n## A2\n# B');
  const ticked = (...on: number[]) => (i: number) => on.includes(i);
  assert.equal(headingState(hs, 0, ticked(2)), 'partial');
  assert.equal(headingState(hs, 1, ticked(2)), 'partial');
  assert.equal(headingState(hs, 0, ticked(0)), 'done');
  assert.equal(headingState(hs, 0, ticked(4)), 'none');
  assert.equal(headingState(hs, 3, ticked(2)), 'none');
});

// ── discovery and order ────────────────────────────────────────────────────

const vault = [
  'CLAUDE.md', 'AGENTS.md', 'Note & Canvas Rules.md',
  '10. Machine Coding/129.machine-coding-nsrange.md',
  '2. Networking/201-URLSession.md',
  '5. SwiftUI/5.1.2 Object State.md',
  '5. SwiftUI/5.1.1 Local State.md',
  '5. SwiftUI/5. SwiftUI.md',
  '5. SwiftUI/Deep/Layout/a.md',
  '5. SwiftUI/image.png',
  '.trash/old.md',
  'Clippings/.hidden/x.md',
  'Other/z.md',
];

test('a book is every note under its root, in natural order, folder note first', () => {
  const book = buildBook(vault, cfg(), 'Study');
  assert.deepEqual(book.files.map(f => f.path), [
    '2. Networking/201-URLSession.md',
    '5. SwiftUI/5. SwiftUI.md',
    '5. SwiftUI/5.1.1 Local State.md',
    '5. SwiftUI/5.1.2 Object State.md',
    '5. SwiftUI/Deep/Layout/a.md',
    '10. Machine Coding/129.machine-coding-nsrange.md',
    'Note & Canvas Rules.md',
    'Other/z.md',
  ]);
  assert.deepEqual(book.chapters.map(c => c.title), ['Networking', 'SwiftUI', 'Machine Coding', 'Other']);
});

test('folders become chapters and sections by depth', () => {
  const book = buildBook(vault, cfg(), 'Study');
  const swift = book.chapters[1];
  assert.equal(swift.depth, 1);
  const deep = swift.children.find(n => n.name === 'Deep')!;
  assert.equal(deep.kind, 'folder');
  assert.equal(deep.depth, 2);
  assert.equal(deep.children[0].depth, 3);
  assert.equal(book.files.find(f => f.name === 'a.md')!.chapter, 1);
  assert.equal(book.files.find(f => f.name === 'Note & Canvas Rules.md')!.chapter, -1);
});

test('a folder can be its own book, and exclusions leave notes out', () => {
  const book = buildBook(vault, cfg({ root: '5. SwiftUI', exclude: ['5. SwiftUI/Deep', '*/5.1.2*'] }), 'SwiftUI');
  assert.deepEqual(book.files.map(f => f.name), ['5. SwiftUI.md', '5.1.1 Local State.md']);
  assert.equal(book.files[0].depth, 1);
  assert.ok(isExcluded('.trash/old.md', cfg()));
  assert.ok(isExcluded('a/.obsidian/b.md', cfg()));
  assert.ok(!isExcluded('Other/z.md', cfg()));
});

test('the reading order is a cover, the contents, then an opener before each folder', () => {
  const book = buildBook(vault, cfg({ root: '5. SwiftUI' }), 'SwiftUI');
  assert.deepEqual(readingOrder(book).map(e => e.id), [
    'cover',
    'contents',
    '5. SwiftUI/5. SwiftUI.md',
    '5. SwiftUI/5.1.1 Local State.md',
    '5. SwiftUI/5.1.2 Object State.md',
    'folder:5. SwiftUI/Deep',
    'folder:5. SwiftUI/Deep/Layout',
    '5. SwiftUI/Deep/Layout/a.md',
    'back',
  ]);
});

test('a custom order puts listed notes first in their folder, the rest follow naturally', () => {
  const siblings = ['5. SwiftUI/5. SwiftUI.md', '5. SwiftUI/5.1.1 Local State.md', '5. SwiftUI/5.1.2 Object State.md', '5. SwiftUI/Deep'];
  const order = moveInOrder([], siblings, '5. SwiftUI/5.1.2 Object State.md', -1);
  const book = buildBook(vault, cfg({ root: '5. SwiftUI', order }), 'SwiftUI');
  assert.deepEqual(book.files.map(f => f.name), ['5. SwiftUI.md', '5.1.2 Object State.md', '5.1.1 Local State.md', 'a.md']);
  assert.deepEqual(resetOrder(order, siblings), []);
  // A new note nobody placed lands in its natural place after the placed ones.
  const withNew = buildBook([...vault, '5. SwiftUI/5.0 Intro.md'], cfg({ root: '5. SwiftUI', order }), 'SwiftUI');
  assert.equal(withNew.files.map(f => f.name).indexOf('5.0 Intro.md'), 4);
});

// ── progress ───────────────────────────────────────────────────────────────

const NOTE = '5. SwiftUI/5.1.1 Local State.md';
const md = '#### Local State\n## 5. SwiftUI\n### 501. @State\n### 502. @Binding\n### 518. @FocusState';

test('ticking a heading ticks the headings under it', () => {
  const hs = keyed(md);
  const p: Progress = {};
  setHeading(p, NOTE, hs, 1, true, 1);
  assert.deepEqual(Object.keys(p[NOTE]).sort(), ['swiftui', '@binding', '@focusstate', '@state'].sort());
  assert.deepEqual(fileStats(p, NOTE, hs), { done: 4, total: 5 });
  setHeading(p, NOTE, hs, 3, false, 2);
  assert.deepEqual(fileStats(p, NOTE, hs), { done: 3, total: 5 });
  setFile(p, NOTE, hs, false);
  assert.equal(p[NOTE], undefined, 'nothing done leaves nothing stored');
});

test('a note without headings is one topic', () => {
  const p: Progress = {};
  setFile(p, 'a.md', [], true, 1);
  assert.deepEqual(fileStats(p, 'a.md', []), { done: 1, total: 1 });
});

test('renaming a note or its folder inside Obsidian carries its progress', () => {
  const hs = keyed(md);
  const p: Progress = {};
  setHeading(p, NOTE, hs, 2, true, 1);
  renamePath(p, NOTE, '5. SwiftUI/5.1.1 State.md');
  assert.ok(p['5. SwiftUI/5.1.1 State.md']['@state']);
  renamePath(p, '5. SwiftUI', '05 SwiftUI');
  assert.ok(p['05 SwiftUI/5.1.1 State.md']['@state']);
  assert.equal(Object.keys(p).length, 1);
  assert.deepEqual(renameInList(['5. SwiftUI/a.md', 'b.md'], '5. SwiftUI', 'X'), ['X/a.md', 'b.md']);
});

test('renumbering keeps progress; a reworded heading keeps it when the place is certain', () => {
  const p: Progress = {};
  setHeading(p, NOTE, keyed(md), 2, true, 1);
  const renumbered = keyed(md.replace('501. @State', '505. @State'));
  assert.equal(reconcileHeadings(p, NOTE, renumbered), false, 'numbering is not part of the key');
  assert.ok(p[NOTE]['@state']);

  const reworded = keyed(md.replace('501. @State', '501. The State wrapper'));
  assert.equal(reconcileHeadings(p, NOTE, reworded), true);
  assert.ok(p[NOTE]['the state wrapper']);
  assert.equal(p[NOTE]['@state'], undefined);
});

test('a reworded heading with no certain place keeps its old tick untouched', () => {
  const p: Progress = {};
  setHeading(p, NOTE, keyed(md), 2, true, 1);
  const shuffled = keyed('#### Local State\n## 5. SwiftUI\n### New one\n### 502. @Binding\n### Another new');
  // The heading at its old place (ordinal 2) is "New one" and is free, so it moves there.
  reconcileHeadings(p, NOTE, shuffled);
  assert.ok(p[NOTE]['new one']);
  const p2: Progress = { [NOTE]: { gone: { t: 1, o: 9 } } };
  assert.equal(reconcileHeadings(p2, NOTE, keyed(md)), false);
  assert.ok(p2[NOTE].gone);
});

test('progress of a note renamed outside Obsidian finds the note again', () => {
  const hs = keyed(md);
  const p: Progress = {};
  setFile(p, NOTE, hs, true, 1);
  setFile(p, 'Old/Unrelated.md', keyed('# Alpha\n# Beta'), true, 1);
  setFile(p, 'Gone/Deleted.md', keyed('# Nothing\n# Like it'), true, 1);

  const existing = new Map([
    ['5. SwiftUI/5.2.0 Local State Renamed.md', hs],   // same headings, new name
    ['New/Unrelated.md', keyed('# Alpha\n# Gamma')],     // same file name, moved
    ['Other/x.md', keyed('# Something else')],
  ]);
  const { moved, orphans } = reconcileOrphans(p, existing);
  assert.deepEqual(moved.sort(), [
    ['Old/Unrelated.md', 'New/Unrelated.md'],
    [NOTE, '5. SwiftUI/5.2.0 Local State Renamed.md'],
  ].sort());
  assert.deepEqual(orphans, ['Gone/Deleted.md'], 'a deleted note keeps its progress in case it comes back');
  assert.ok(p['Gone/Deleted.md']);
});

// ── pages and navigation ───────────────────────────────────────────────────

test('positions convert between (entry, page) and the global page number', () => {
  const m = new PageMap([1, 3, 2, 5]);
  assert.equal(m.total, 11);
  assert.equal(m.toGlobal({ entry: 2, local: 1 }), 5);
  assert.deepEqual(m.fromGlobal(5), { entry: 2, local: 1 });
  assert.deepEqual(m.fromGlobal(0), { entry: 0, local: 0 });
  assert.deepEqual(m.fromGlobal(99), { entry: 3, local: 4 });
  assert.deepEqual(m.clamp({ entry: 1, local: 9 }), { entry: 1, local: 2 });
});

test('the first page stands alone on the right, then pages face each other', () => {
  const m = new PageMap([1, 3, 2]);
  // pages: [cover] [a0 a1 a2] [b0 b1]  ->  spreads: [_ cover] [a0 a1] [a2 b0] [b1 _]
  assert.deepEqual(m.spread({ entry: 0, local: 0 }, true), [
    { entry: 0, local: 0, pages: 1, side: 1, index: 0 },
  ]);
  assert.deepEqual(m.spread({ entry: 1, local: 1 }, true), [
    { entry: 1, local: 0, pages: 2, side: 0, index: 1 },
  ], 'two pages of one note share a slot');
  assert.deepEqual(m.spread({ entry: 2, local: 0 }, true), [
    { entry: 1, local: 2, pages: 1, side: 0, index: 3 },
    { entry: 2, local: 0, pages: 1, side: 1, index: 4 },
  ]);
  assert.deepEqual(m.spread({ entry: 2, local: 1 }, true), [
    { entry: 2, local: 1, pages: 1, side: 0, index: 5 },
  ], 'the last spread can have nothing on the right');
  assert.deepEqual(m.spread({ entry: 2, local: 0 }, false), [
    { entry: 2, local: 0, pages: 1, side: 0, index: 4 },
  ]);
  assert.equal(m.spreadStart({ entry: 0, local: 0 }, true), -1);
});

test('turning pages walks spread by spread and stops at the ends', () => {
  const m = new PageMap([1, 3, 2]);
  assert.deepEqual(m.step({ entry: 0, local: 0 }, 1, true), { entry: 1, local: 0 });
  assert.deepEqual(m.step({ entry: 1, local: 0 }, 1, true), { entry: 1, local: 2 });
  assert.deepEqual(m.step({ entry: 1, local: 2 }, 1, true), { entry: 2, local: 1 });
  assert.deepEqual(m.step({ entry: 2, local: 1 }, 1, true), { entry: 2, local: 1 }, 'already on the last spread');
  assert.deepEqual(m.step({ entry: 1, local: 1 }, -1, true), { entry: 0, local: 0 });
  assert.deepEqual(m.step({ entry: 0, local: 0 }, -1, true), { entry: 0, local: 0 }, 'already on the first spread');
  assert.deepEqual(m.step({ entry: 1, local: 2 }, -1, false), { entry: 1, local: 1 });
});

test('a chapter always opens a fresh spread on its left page, with at most one blank page before it', () => {
  // pages: [cover 0] [a: 1 2 3] [chapter b]
  const m = new PageMap([1, 3, 2], [false, false, true]);
  // a ends on page 3, a right-hand page, so b starts on 4, a left page... no: 4 is even, a right page.
  // So one blank page (4) goes in, and b opens on 5, the left page of a fresh spread.
  assert.deepEqual([...m.pads], [4]);
  assert.equal(m.offsets[2], 5);
  assert.equal(m.total, 7);
  const n = new PageMap([1, 2, 2], [false, false, true]);
  // a ends on page 2 (right), b would start on 3, already a left page: no blank page.
  assert.equal(n.pads.size, 0);
  assert.equal(n.offsets[2], 3);
  assert.deepEqual(m.spread({ entry: 1, local: 2 }, true), [{ entry: 1, local: 2, pages: 1, side: 0, index: 3 }], 'the blank right page has no slot');
  assert.deepEqual(m.spread({ entry: 2, local: 0 }, true), [{ entry: 2, local: 0, pages: 2, side: 0, index: 5 }], 'the chapter fills its first spread');
  assert.deepEqual(m.fromGlobal(4), { entry: 2, local: 0 }, 'a blank page reads as the chapter after it');
  assert.deepEqual(m.step({ entry: 1, local: 2 }, 1, true), { entry: 2, local: 0 });
  assert.deepEqual(m.step({ entry: 2, local: 0 }, -1, true), { entry: 1, local: 2 });
  // One page at a time, the blank page is skipped both ways.
  assert.deepEqual(m.step({ entry: 1, local: 2 }, 1, false), { entry: 2, local: 0 });
  assert.deepEqual(m.step({ entry: 2, local: 0 }, -1, false), { entry: 1, local: 2 });
  const many = new PageMap([1, 2, 3, 2, 1], [false, true, true, true, true]);
  many.offsets.slice(1).forEach(o => assert.equal(o % 2, 1, 'every chapter on an odd, left-hand page'));
  assert.ok(many.pads.size <= 4, 'never more than one blank page per chapter');
});

test('a remeasured note renumbers later pages without moving the reader', () => {
  const pos = { entry: 2, local: 1 };
  assert.equal(new PageMap([1, 3, 2]).toGlobal(pos), 5);
  assert.equal(new PageMap([1, 6, 2]).toGlobal(pos), 8);
  assert.equal(estimatePages(4000, 1500), 3);
  assert.equal(estimatePages(0, 1500), 1);
});

test('renumber: a rearranged shelf takes its numbers in its new order', async () => {
  const { renumber } = await import('../src/core/names.ts');
  assert.deepEqual(renumber(['3. Memory', '0. Swift', 'Clippings', '1. Networking']),
    ['0. Memory', '1. Swift', 'Clippings', '2. Networking']);
  assert.deepEqual(renumber(['02-B', '01-A']), ['01-B', '02-A']);
  assert.deepEqual(renumber(['10. Ten', '1. One']), ['1. Ten', '2. One']);
  assert.deepEqual(renumber(['Alpha', 'Beta']), ['Alpha', 'Beta']);
});

test('the back cover ends the book on a left page of its own', async () => {
  const { PageMap } = await import('../src/core/pages.ts');
  // cover (1), contents (1), three notes, back cover: fresh, so on an odd (left) page.
  for (const notes of [[2, 3, 1], [2, 2, 2], [1]]) {
    const counts = [1, 1, ...notes, 1];
    const fresh = counts.map((_, i) => i === counts.length - 1);
    const map = new PageMap(counts, fresh);
    const last = map.total - 1;
    assert.equal(map.fromGlobal(last).entry, counts.length - 1, 'the last page is the back cover');
    assert.equal(last % 2, 1, 'on a left page');
    assert.deepEqual(map.spread(map.fromGlobal(last), true).map(s => s.entry), [counts.length - 1], 'alone in its spread');
  }
});

test('titleEcho: a note that opens with its own name', () => {
  const hs = parseHeadings('# Proton Clone\n\n## Plan\n\n### Step\n\n## Architecture\n');
  assert.equal(titleEcho(hs, 'Proton Clone'), 0);
  assert.equal(titleEcho(hs, 'Something else'), null);
});

test('titleEcho: numbering and case do not stop it matching', () => {
  const hs = parseHeadings('# 1. Insurance\n\n## Health\n');
  assert.equal(titleEcho(hs, 'insurance'), 0);
});

test('titleEcho: not when the note has two top-level headings', () => {
  const hs = parseHeadings('# Proton Clone\n\n## Plan\n\n# Appendix\n');
  assert.equal(titleEcho(hs, 'Proton Clone'), null);
});

test('titleEcho: not when the first heading is deeper than another', () => {
  const hs = parseHeadings('## Proton Clone\n\n# Proton Clone\n');
  assert.equal(titleEcho(hs, 'Proton Clone'), null);
});

test('titleEcho: a note whose only heading is its own name still echoes', () => {
  assert.equal(titleEcho(parseHeadings('# Insurance\n\ntext\n'), 'Insurance'), 0);
  assert.equal(titleEcho([], 'Insurance'), null);
});

test('a new chapter is placed right after the one named, however it was named', async () => {
  const { findAfter, placeAfter } = await import('../src/core/book.ts');
  const sib = ['S/045-Structured Concurrency.md', 'S/046-Actors.md', 'S/047-Sendable.md', 'S/048-New.md'];
  assert.equal(findAfter(sib, '045-Structured Concurrency.md'), sib[0]);
  assert.equal(findAfter(sib, '046-actors'), sib[1]);
  assert.equal(findAfter(sib, '047'), sib[2]);
  assert.equal(findAfter(sib, 'Nothing like it'), null);
  assert.deepEqual(placeAfter([], sib, sib[3], sib[0]), [sib[0], sib[3], sib[1], sib[2]]);
  assert.deepEqual(placeAfter([], sib, sib[3], sib[2]), sib);
});
