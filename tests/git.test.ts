// Version history: what git printed, read back as versions, changes and messages.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageFor, noteName, parseDiff, parseLog, wordChange, wordsOf, whenSaid } from '../src/core/git.ts';

const row = (hash: string, at: number, subject: string) => `${hash}\u001f${at}\u001f${subject}\u001e`;

test('a log is read back as versions, newest first and counts and all', () => {
  const out = [
    row('a'.repeat(40), 1_765_000_000, 'Proton Clone: 3 words in, 1 word out'),
    row('b'.repeat(40), 1_764_900_000, 'Proton Clone: written'),
  ].join('\n');
  const list = parseLog(out);
  assert.equal(list.length, 2);
  assert.equal(list[0].hash, 'a'.repeat(40));
  assert.equal(list[0].at, 1_765_000_000);
  assert.equal(list[0].added, 3);
  assert.equal(list[0].removed, 1);
  assert.equal(list[1].subject, 'Proton Clone: written');
  assert.equal(list[1].added, undefined);
});

test('nothing in, nothing out: an empty log is an empty list', () => {
  assert.deepEqual(parseLog(''), []);
  assert.deepEqual(parseLog('fatal: your current branch does not have any commits yet'), []);
});

test('words are counted as words, not as lines', () => {
  assert.deepEqual(wordsOf('Don\'t use `UIKit` here, use SwiftUI.'), ["Don't", 'use', 'UIKit', 'here', 'use', 'SwiftUI']);
  // One word changed in a line is one in and one out, whatever the line's length.
  const a = 'The container builds the objects and hands them out.';
  const b = 'The container builds the objects and gives them out.';
  assert.deepEqual(wordChange(a, b), { added: 1, removed: 1 });
  // A paragraph moved is not forty words rewritten.
  assert.deepEqual(wordChange('one two\n\nthree four', 'three four\n\none two'), { added: 0, removed: 0 });
});

test('the message says what changed, in the note\'s own name', () => {
  assert.equal(noteName('12. Projects/001-Proton Clone.md'), 'Proton Clone');
  assert.equal(messageFor('a/001-Proton Clone.md', '', 'hello there'), 'Proton Clone: written');
  assert.equal(messageFor('a/001-Proton Clone.md', 'hello there', ''), 'Proton Clone: deleted');
  assert.equal(messageFor('a/b.md', 'one two three', 'one two three four'), 'b: 1 word in');
  assert.equal(messageFor('a/b.md', 'one two three', 'one two'), 'b: 1 word out');
  assert.equal(messageFor('a/b.md', 'one two', 'one  two'), 'b: tidied');
});

test('a diff is read as lines, with the context and without the header', () => {
  const out = [
    'diff --git a/n.md b/n.md',
    'index 111..222 100644',
    '--- a/n.md',
    '+++ b/n.md',
    '@@ -1,4 +1,4 @@',
    ' # Title',
    ' ',
    '-the old line',
    '+the new line',
    ' kept',
  ].join('\n');
  const lines = parseDiff(out);
  assert.deepEqual(lines.map(l => l.kind), ['same', 'same', 'out', 'in']);
  assert.equal(lines[2].text, 'the old line');
  assert.equal(lines[3].text, 'the new line');
});

test('two pieces of one diff are kept apart', () => {
  const out = ['@@ -1 +1 @@', '-a', '+b', '@@ -9 +9 @@', '-c', '+d'].join('\n');
  assert.deepEqual(parseDiff(out).map(l => l.kind), ['out', 'in', 'gap', 'out', 'in']);
});

test('when a version was made is said by the clock today and by the day this week', () => {
  const now = new Date('2026-12-10T18:00:00').getTime();
  const at = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
  assert.ok(!whenSaid(at('2026-12-10T09:30:00'), now).includes('Dec'));
  assert.match(whenSaid(at('2026-12-09T09:30:00'), now), /^Yesterday /);
  assert.match(whenSaid(at('2026-11-02T09:30:00'), now), /Nov/);
});
