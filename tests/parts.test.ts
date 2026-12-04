import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHeadings } from '../src/core/headings.ts';
import { splitNote, partSource, partOfHeading, partId, parsePartId, type PartLimits } from '../src/core/parts.ts';

const small: PartLimits = { above: 400, target: 200, least: 60 };

// A section: a heading and a paragraph of about `n` characters.
const section = (level: number, title: string, n = 90) => `${'#'.repeat(level)} ${title}\n\n${'word '.repeat(Math.ceil(n / 5)).trim()}\n\n`;

function check(text: string, limits = small) {
  const hs = parseHeadings(text);
  const parts = splitNote(text, hs, limits);
  // The parts tile the note exactly, in order, and say how many there are.
  assert.equal(parts[0].from, 0);
  assert.equal(parts[parts.length - 1].to, text.length);
  parts.forEach((p, k) => {
    assert.equal(p.index, k);
    assert.equal(p.count, parts.length);
    if (k) assert.equal(p.from, parts[k - 1].to);
    if (k) assert.equal(p.headFrom, parts[k - 1].headTo);
  });
  assert.equal(parts[0].headFrom, 0);
  assert.equal(parts[parts.length - 1].headTo, hs.length);
  return { hs, parts };
}

test('a note up to the limit is read whole', () => {
  const text = section(1, 'One') + section(2, 'Two');
  const { parts } = check(text);
  assert.equal(parts.length, 1);
  assert.deepEqual([parts[0].from, parts[0].to], [0, text.length]);
});

test('a long note is cut before headings, and every part after the first starts on one', () => {
  let text = section(1, 'Title');
  for (let i = 0; i < 12; i++) text += section(2, `Part ${i}`) + section(3, `Detail ${i}`, 40);
  const { hs, parts } = check(text);
  assert.ok(parts.length > 2, `expected several parts, got ${parts.length}`);
  for (const p of parts.slice(1)) {
    assert.match(text.slice(p.from, p.from + 4), /^#/);
    // Its first heading is the one it was cut before.
    assert.equal(hs[p.headFrom].line, text.slice(0, p.from).split('\n').length - 1);
  }
});

test('the shallower heading is preferred as the place to cut', () => {
  let text = section(1, 'Title');
  for (let i = 0; i < 8; i++) text += section(2, `Chapter ${i}`, 20) + section(3, `a${i}`, 20) + section(3, `b${i}`, 20);
  const { hs, parts } = check(text);
  for (const p of parts.slice(1)) assert.equal(hs[p.headFrom].level, 2);
});

test('nothing is cut inside a code block, whatever it looks like', () => {
  const code = '```md\n' + Array.from({ length: 30 }, (_, i) => `## not a heading ${i}`).join('\n') + '\n```\n\n';
  const text = section(1, 'Title') + code + section(2, 'After', 300) + section(2, 'End', 300);
  const { parts } = check(text);
  const fenceFrom = text.indexOf('```md'), fenceTo = text.indexOf('```\n\n', fenceFrom + 5);
  for (const p of parts.slice(1)) assert.ok(p.from < fenceFrom || p.from > fenceTo, 'cut inside the code block');
});

test('one huge section with no heading inside stays whole', () => {
  const text = section(1, 'Title') + section(2, 'Huge', 2000) + section(2, 'Tail', 100);
  const { parts } = check(text);
  // The cut, if any, is before Huge or before Tail, never inside Huge's paragraph.
  for (const p of parts.slice(1)) assert.match(text.slice(p.from), /^## (Huge|Tail)/);
});

test('no part is left shorter than the least', () => {
  let text = section(1, 'Title');
  for (let i = 0; i < 9; i++) text += section(2, `S${i}`, 70);
  text += section(2, 'Tiny', 5);
  const { parts } = check(text);
  for (const p of parts) assert.ok(p.to - p.from >= small.least, `part ${p.index} is ${p.to - p.from} long`);
});

test('a setext heading is never cut before', () => {
  let text = section(1, 'Title');
  for (let i = 0; i < 10; i++) text += `Setext ${i}\n---------\n\n${'word '.repeat(30)}\n\n`;
  const { parts } = check(text);
  assert.equal(parts.length, 1);
});

test('the headings each part holds are the ones in its text', () => {
  let text = section(1, 'Title');
  for (let i = 0; i < 15; i++) text += section(2, `H${i}`, 70);
  const { hs, parts } = check(text);
  const lineAt = (offset: number) => text.slice(0, offset).split('\n').length - 1;
  for (const p of parts) {
    for (let i = p.headFrom; i < p.headTo; i++) {
      assert.ok(hs[i].line >= lineAt(p.from) && hs[i].line <= lineAt(p.to - 1), `heading ${i} outside part ${p.index}`);
    }
  }
  for (let i = 0; i < hs.length; i++) {
    const k = partOfHeading(parts, i);
    assert.ok(i >= parts[k].headFrom && i < parts[k].headTo);
  }
});

test('a part carries the link definitions and its own footnotes from elsewhere', () => {
  let text = section(1, 'Title') + 'See [the docs][d] and a note[^n].\n\n';
  for (let i = 0; i < 10; i++) text += section(2, `S${i}`, 70);
  text += '[d]: https://example.com\n[^n]: The note.\n[^other]: Not used here.\n';
  const { parts } = check(text);
  assert.ok(parts.length > 1);
  const first = partSource(text, parts[0]);
  assert.match(first, /\[d\]: https:\/\/example\.com/);
  assert.match(first, /\[\^n\]: The note\./);
  assert.doesNotMatch(first, /\[\^other\]/);
});

test('a note read whole is drawn from its own text, untouched', () => {
  const text = section(1, 'A') + '[d]: https://example.com\n';
  const [only] = splitNote(text, parseHeadings(text), small);
  assert.equal(partSource(text, only), text);
});

test('part ids: the first is the note itself, the rest carry their number', () => {
  assert.equal(partId('a/b.md', 0), 'a/b.md');
  assert.equal(partId('a/b.md', 3), 'a/b.md#3');
  assert.deepEqual(parsePartId('a/b.md#3'), { path: 'a/b.md', index: 3 });
  assert.deepEqual(parsePartId('a/b.md'), { path: 'a/b.md', index: 0 });
  assert.deepEqual(parsePartId('folder:x'), { path: 'folder:x', index: 0 });
});

test('the default limits leave ordinary notes alone', () => {
  let text = '';
  for (let i = 0; i < 30; i++) text += section(2, `S${i}`, 600);
  const hs = parseHeadings(text);
  assert.ok(text.length < 48_000);
  assert.equal(splitNote(text, hs).length, 1);
});

test('the reading order reads a long note as its parts, under ids that keep the first', async () => {
  const { buildBook, readingOrder, withParts } = await import('../src/core/book.ts');
  const book = buildBook(['B/a.md', 'B/long.md', 'B/z.md'], { root: 'B', exclude: [], alwaysSkip: [], order: [] }, 'B');
  const entries = readingOrder(book);
  const parts = [0, 1, 2].map(index => ({ index, count: 3, from: index * 10, to: index * 10 + 10, headFrom: index, headTo: index + 1 }));
  const out = withParts(entries, path => (path === 'B/long.md' ? parts : undefined));
  const ids = out.map(e => e.id);
  assert.deepEqual(ids.slice(ids.indexOf('B/a.md'), ids.indexOf('B/z.md') + 1), ['B/a.md', 'B/long.md', 'B/long.md#1', 'B/long.md#2', 'B/z.md']);
  const longs = out.filter(e => e.kind === 'file' && e.node.path === 'B/long.md');
  assert.equal(longs.length, 3);
  assert.deepEqual(longs.map(e => (e.kind === 'file' ? e.part?.index : -1)), [0, 1, 2]);
  // One part is no split at all.
  assert.deepEqual(withParts(entries, () => [parts[0]]).map(e => e.id), entries.map(e => e.id));
});

test('a fold over a part\'s start runs on into it, from its shallowest folded ancestor', async () => {
  const { inheritedFold } = await import('../src/core/parts.ts');
  // # A, ## B, ### C, ## D | part starts at ### E (index 4)
  const hs = [1, 2, 3, 2, 3].map(level => ({ level }));
  assert.equal(inheritedFold(hs, 4, () => false), null);
  // D is E's parent.
  assert.equal(inheritedFold(hs, 4, i => i === 3), 2);
  // B is not an ancestor of E: D closed its section.
  assert.equal(inheritedFold(hs, 4, i => i === 1), null);
  // A is, and it outranks D.
  assert.equal(inheritedFold(hs, 4, i => i === 0 || i === 3), 1);
  // A part starting on a top-level heading has nothing over it.
  assert.equal(inheritedFold([{ level: 1 }, { level: 2 }, { level: 1 }], 2, () => true), null);
});
