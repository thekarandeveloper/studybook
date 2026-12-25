// Asking about a whole book: the agent is told where things are, not handed the notes, and
// what it changes in its copy comes back as changes StudyBook can write or take back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentArgs, agentMap, agentSystem, changesBetween, lineDiff, safeToWrite, threadKey } from '../src/core/agent.ts';

test('the map names the chapters relative to the book, and never their text', () => {
  const map = agentMap({
    scope: 'book', root: '1. Swift', knowledge: 'Knowledge', edit: false,
    chapters: ['1. Swift/01-Basics.md', '1. Swift/02-Closures.md'],
    open: { path: '1. Swift/02-Closures.md', heading: 'Capture lists' },
  });
  assert.match(map, /01-Basics\.md\n02-Closures\.md/);
  assert.doesNotMatch(map, /1\. Swift\/01/);
  assert.match(map, /Open in front of them: `02-Closures\.md` › Capture lists/);
  assert.match(map, /Editing: OFF/);
});

test('the map of the shelf lists books with their size, and stops listing past a point', () => {
  const books = Array.from({ length: 160 }, (_, i) => ({ path: `Book ${i}`, notes: i }));
  const map = agentMap({ scope: 'all', root: '', knowledge: 'Knowledge', edit: true, books });
  assert.match(map, /Book 3\/ \(3 notes\)/);
  assert.match(map, /…and 10 more/);
  assert.match(map, /Editing: ON/);
  assert.ok(map.length < 4000, 'the map stays small');
});

test('the instructions say whether it may write, and stay short', () => {
  assert.match(agentSystem(true), /Editing is ON/);
  assert.match(agentSystem(false), /never change a file/);
  assert.ok(agentSystem(true).length < 2000);
});

test('editing adds the write tools and lets them through inside the folders only', () => {
  const read = agentArgs({ prompt: 'p', model: 'haiku', session: 's', resume: false, system: 'x', edit: false });
  assert.equal(read[read.indexOf('--tools') + 1], 'Read,Glob,Grep');
  assert.ok(read.includes('--restricted'));
  assert.ok(!read.includes('--permission-mode'));
  const write = agentArgs({ prompt: 'p', model: 'haiku', session: 's', resume: true, system: 'x', edit: true, dirs: ['/k'] });
  assert.equal(write[write.indexOf('--tools') + 1], 'Read,Glob,Grep,Edit,Write');
  assert.equal(write[write.indexOf('--permission-mode') + 1], 'acceptEdits');
  assert.equal(write[write.indexOf('--permission-prompts') + 1], 'none');
  assert.equal(write[write.indexOf('--add-dir') + 1], '/k');
  assert.ok(write.includes('--resume'));
});

test('a change is every note that differs and every note it made, and nothing else', () => {
  const got = changesBetween(
    { 'B/01-a.md': 'one', 'B/02-b.md': 'two' },
    { 'B/01-a.md': 'one', 'B/02-b.md': 'TWO', 'B/03-c.md': 'three', 'B/x.txt': 'no' },
  );
  assert.deepEqual(got, [
    { path: 'B/02-b.md', before: 'two', after: 'TWO' },
    { path: 'B/03-c.md', before: null, after: 'three' },
  ]);
});

test('only a plain .md path inside the vault may be written back', () => {
  assert.ok(safeToWrite('1. Swift/01-Basics.md'));
  assert.ok(!safeToWrite('../outside.md'));
  assert.ok(!safeToWrite('/etc/x.md'));
  assert.ok(!safeToWrite('.obsidian/app.md'));
  assert.ok(!safeToWrite('B/.attached/1-shot.md'));
  assert.ok(!safeToWrite('B/notes.txt'));
});

test('a line diff keeps a little around each change and marks the gap between', () => {
  const a = ['h', '1', '2', '3', '4', '5', '6', '7', '8', 'x', 'end'].join('\n');
  const b = ['h', '1', 'TWO', '3', '4', '5', '6', '7', '8', 'y', 'end'].join('\n');
  const d = lineDiff(a, b, 1);
  assert.deepEqual(d.filter(l => l.kind === 'out').map(l => l.text), ['2', 'x']);
  assert.deepEqual(d.filter(l => l.kind === 'in').map(l => l.text), ['TWO', 'y']);
  assert.ok(d.some(l => l.kind === 'gap'));
});

test('a book thread and the shelf thread are kept apart from every note', () => {
  assert.equal(threadKey('book', '1. Swift'), '@book:1. Swift');
  assert.equal(threadKey('all', 'ignored'), '@all');
});
