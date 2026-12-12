import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markLine, markWords, previewOf } from '../src/core/diffview.ts';
import { parseDiff, type DiffLine } from '../src/core/git.ts';

test('a whole line is marked inside its markdown, not around it', () => {
  assert.equal(markLine('> - Offer a library', 'del'), '> - <del>Offer a library</del>');
  assert.equal(markLine('## Steps', 'ins'), '## <ins>Steps</ins>');
  assert.equal(markLine('>', 'del'), '>');
});

test('a line changed by a word shows that word struck and the new one marked', () => {
  assert.equal(markWords('> - Offer a single library', '> - Offer one single library'),
    '> - Offer <del>a</del> <ins>one</ins> single library');
});

test('two lines with nothing in common are not read as one line changed', () => {
  assert.equal(markWords('The toolchain is six', 'Colours live in a catalog'), null);
  assert.equal(markWords('use `foo` here', 'use `bar` here'), null);
});

test('the preview keeps the lines around a change and marks only what changed', () => {
  const lines: DiffLine[] = [
    { kind: 'same', text: '> [!steps] Write it yourself' },
    { kind: 'out', text: '> ![[design-system-package.svg]]' },
    { kind: 'out', text: '>' },
    { kind: 'same', text: '> **Header**' },
    { kind: 'gap', text: '' },
    { kind: 'same', text: '> **Targets**' },
    { kind: 'in', text: '> ![[ds-chain.svg]]' },
  ];
  const [one, two] = previewOf(lines);
  assert.equal(one, '> [!steps] Write it yourself\n> <del>![[design-system-package.svg]]</del>\n>\n> **Header**');
  assert.equal(two, '> **Targets**\n> <ins>![[ds-chain.svg]]</ins>');
});

test('inside a code fence the new code is shown as it is, unmarked', () => {
  const lines: DiffLine[] = [
    { kind: 'same', text: '```swift' },
    { kind: 'out', text: 'let a = 1' },
    { kind: 'in', text: 'let a = 2' },
    { kind: 'same', text: '```' },
  ];
  assert.deepEqual(previewOf(lines), ['```swift\nlet a = 2\n```']);
});

test('a change to several files does not read the next file header as a line', () => {
  const out = ['diff --git a/x.md b/x.md', 'index 1..2', '--- a/x.md', '+++ b/x.md', '@@ -1 +1 @@', '-a', '+b',
    'diff --git a/y.md b/y.md', 'index 3..4', '--- a/y.md', '+++ b/y.md', '@@ -1 +1 @@', '-c', '+d'].join('\n');
  const lines = parseDiff(out);
  assert.ok(!lines.some(l => l.text.startsWith('diff --git') || l.text.startsWith('index ')));
  assert.equal(lines.filter(l => l.kind === 'in').length, 2);
});
