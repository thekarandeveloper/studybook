// Searching the book: the right places, in the order a reader wants them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, search, snip, type FindDoc } from '../src/core/find.ts';

const doc = (path: string, title: string, md: string): FindDoc => {
  const lines = md.split('\n');
  const headings: Array<{ text: string; line: number }> = [];
  lines.forEach((l, i) => { const m = /^(#+)\s+(.*)$/.exec(l); if (m) headings.push({ text: m[2], line: i }); });
  return { path, title, headings, lines };
};

const BOOK = [
  doc('b/001-State.md', '@State & @Binding', [
    '> [!summary] 2-line answer',
    '> `@State` is storage SwiftUI owns.',
    '',
    '### Q1. What does @State do?',
    'It keeps the value outside the view struct.',
    '',
    '```swift',
    '@State private var count = 0',
    '```',
    '',
    '### Q2. When is a binding wrong?',
    'A binding writes into someone else\'s storage.',
  ].join('\n')),
  doc('b/002-Animations.md', 'Animations', [
    '### Q1. withAnimation',
    'withAnimation animates every change that follows.',
    '- A spring is the default curve.',
  ].join('\n')),
];

test('a note title beats a line of its text', () => {
  const hits = search(BOOK, 'binding');
  assert.equal(hits[0].kind, 'title');
  assert.equal(hits[0].path, 'b/001-State.md');
});

test('a hit says which topic it falls under', () => {
  const hit = search(BOOK, 'someone')[0];
  assert.equal(hit.heading, 'Q2. When is a binding wrong?');
  assert.equal(hit.headIndex, 1);
  assert.equal(hit.kind, 'body');
});

test('a heading of its own is a heading hit', () => {
  const hit = search(BOOK, 'withAnimation')[0];
  assert.equal(hit.kind, 'heading');
  assert.equal(hit.text, 'Q1. withAnimation');
});

test('code is found, and says it is code', () => {
  const hits = search(BOOK, 'private var count');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'code');
  assert.equal(hits[0].text, '@State private var count = 0');
});

test('every word has to be there, in any order', () => {
  assert.equal(search(BOOK, 'spring curve').length, 1);
  assert.equal(search(BOOK, 'spring trampoline').length, 0);
});

test('nothing is searched for nothing', () => {
  assert.deepEqual(search(BOOK, '   '), []);
});

test('one note cannot fill the list', () => {
  const same = doc('b/003.md', 'Lots', Array.from({ length: 20 }, (_, i) => `line ${i} about state`).join('\n'));
  const hits = search([same], 'state');
  assert.equal(hits.length, 4);
});

test('a line reads as the page shows it', () => {
  assert.equal(plain('> [!summary] 2-line answer'), '2-line answer');
  assert.equal(plain('### Q1. What does `@State` do?<sup>★</sup>'), 'Q1. What does @State do?');
  assert.equal(plain('- **Never** put a token in it'), 'Never put a token in it');
  assert.equal(plain('| `@State` | owns it |'), '@State owns it');
  // Swift is full of underscores and asterisks: inside code they are not Markdown.
  assert.equal(plain('`.cornerRadius(_:)` is deprecated'), '.cornerRadius(_:) is deprecated');
  assert.equal(plain('- `ForEach(items) { _ in }` *runs* once'), 'ForEach(items) { _ in } runs once');
});

test('a long line is cut around the words, on whole words', () => {
  const line = 'alpha '.repeat(40) + 'needle ' + 'omega '.repeat(40);
  const cut = snip(line.trim(), ['needle']);
  assert.ok(cut.includes('needle'));
  assert.ok(cut.length < 170);
  assert.ok(cut.startsWith('…'));
});
