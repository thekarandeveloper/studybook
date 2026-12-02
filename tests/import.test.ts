import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrange, importCount, importFiles, readable, skipDir, titleOf, type FoundFile,
} from '../src/core/import.ts';

const files = (...rel: string[]): FoundFile[] => rel.map(r => ({ rel: r, bytes: 100 }));

test('notes are taken, machinery is not', () => {
  assert.ok(readable('Intro.md'));
  assert.ok(readable('notes.markdown'));
  assert.ok(readable('README.MD'));
  assert.ok(!readable('main.ts'));
  assert.ok(!readable('.hidden.md'));
  assert.ok(skipDir('node_modules'));
  assert.ok(skipDir('.git'));
  assert.ok(!skipDir('docs'));
});

test('a file name becomes the title it was meant to be', () => {
  assert.equal(titleOf('01-state-and-binding.md'), 'State and binding');
  assert.equal(titleOf('README.md'), 'Start here');
  assert.equal(titleOf('Memory Mapped Files.md'), 'Memory Mapped Files');
  assert.equal(titleOf('GETTING_STARTED.md'), 'Getting started');
  // Nothing but a number in front: the name itself is still the name.
  assert.equal(titleOf('02.md'), '02');
});

test('the folders it was in become the chapters, in the order they were numbered', () => {
  const plan = arrange(files(
    '02-advanced/queues.md',
    'README.md',
    '01-basics/threads.md',
    '01-basics/README.md',
    'overview.md',
  ), 'swift-concurrency');
  assert.equal(plan.title, 'Swift concurrency');
  assert.deepEqual(plan.chapters.map(c => c.title), ['Swift concurrency', 'Basics', 'Advanced']);
  // What the folder meant to be read first is read first.
  assert.deepEqual(plan.chapters[0].notes.map(n => n.title), ['Start here', 'Overview']);
  assert.deepEqual(plan.chapters[1].notes.map(n => n.title), ['Start here', 'Threads']);
  assert.equal(importCount(plan), 5);
});

test('a flat folder is one chapter, and its notes sit at the top of the book', () => {
  const plan = arrange(files('b.md', 'a.md'), 'Notes');
  assert.equal(plan.chapters.length, 1);
  assert.deepEqual(importFiles(plan, 'Study/Notes').map(f => f.to), [
    'Study/Notes/01-A.md',
    'Study/Notes/02-B.md',
  ]);
});

test('every file lands on a path of its own, whatever it was called', () => {
  const plan = arrange(files('docs/a.md', 'docs/a.markdown', 'docs/A.txt'), 'Repo');
  const made = importFiles(plan, 'Book');
  assert.equal(new Set(made.map(f => f.to.toLowerCase())).size, 3);
  assert.ok(made.every(f => f.to.startsWith('Book/01-Docs/')));
  // Case is not what orders them: the names are compared as a reader would read them.
  assert.deepEqual(made.map(f => f.from), ['docs/a.markdown', 'docs/a.md', 'docs/A.txt']);
});

test('a name a vault would refuse is cleaned, not passed on', () => {
  const plan = arrange(files('a/b/what: why?.md'), 'Repo');
  assert.equal(importFiles(plan, 'Book')[0].to, 'Book/01-A · B/01-What why.md');
});
