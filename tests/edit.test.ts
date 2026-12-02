// Changing a note from the book: what comes back is read, checked and applied, or it is
// refused. Nothing is applied on a guess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, chapterOf, namedHeadings, noteForPrompt, outline, parseEdits, shapeOf } from '../src/core/edit.ts';

const note = [
  '# Income Tax',
  '',
  '## 1. The buckets',
  '',
  'Add 4% cess on top.',
  '',
  '## 2. The rebate',
  '',
  'Taxable income at or below 12L pays nothing.',
].join('\n');

test('a json block is read as changes, whatever is said around it', () => {
  const plan = parseEdits('Here you go:\n```json\n{"why":"shorter","edits":[{"find":"Add 4% cess on top.","replace":"Add 4% cess."}]}\n```\n');
  assert.equal(plan?.why, 'shorter');
  assert.equal(plan?.edits.length, 1);
});

test('an ordinary answer is an answer, not a change', () => {
  assert.equal(parseEdits('- A cess is a tax on the tax.\n- It is 4%.'), null);
  assert.equal(parseEdits('```swift\nlet a = 1\n```'), null);
});

test('an edit without both halves is dropped, and a plan with none still says why', () => {
  const plan = parseEdits('{"why":"No Plan section here","edits":[{"find":"","replace":"x"},{"replace":"y"}]}');
  assert.equal(plan?.edits.length, 0);
  assert.equal(plan?.why, 'No Plan section here');
});

test('a request names the section it means, and a long note sends that section', () => {
  const long = ['# Proton', '', '## Interview question', 'x'.repeat(50), '', '## Plan', '', '### 1. What ships', 'Build it all.', '', '## Backend', 'y'].join('\n');
  assert.deepEqual(namedHeadings(long, 'Plan section ko simplify kardo'), ['Plan']);
  const sent = noteForPrompt(long, 'Interview question', 60, 'Plan section ko simplify kardo');
  assert.equal(sent.whole, false);
  assert.ok(sent.text.startsWith('## Plan'));
  assert.ok(sent.text.includes('What ships'));
  assert.ok(!sent.text.includes('Interview question'));
});

test('the outline is every heading, and none inside a code block', () => {
  const t = ['# A', '```', '# not a heading', '```', '## B'].join('\n');
  assert.deepEqual(outline(t).map(h => h.text), ['A', 'B']);
});

test('words that appear once are changed', () => {
  const r = applyEdits(note, [{ find: 'Add 4% cess on top.', replace: 'Add 4% cess (a tax on the tax).' }]);
  assert.equal(r.done.length, 1);
  assert.ok(r.text.includes('a tax on the tax'));
});

test('words that are not there, or are there twice, are refused rather than guessed', () => {
  const twice = note + '\n\nAdd 4% cess on top.';
  assert.equal(applyEdits(twice, [{ find: 'Add 4% cess on top.', replace: 'x' }]).missed.length, 1);
  assert.equal(applyEdits(note, [{ find: 'Add 5% cess', replace: 'x' }]).done.length, 0);
  assert.equal(applyEdits(note, [{ find: 'Add 5% cess', replace: 'x' }]).text, note);
});

test('a replacement with $ in it goes in as written', () => {
  const r = applyEdits('cost is X', [{ find: 'X', replace: '$1 and $&' }]);
  assert.equal(r.text, 'cost is $1 and $&');
});

test('the chapter in front of the reader is the heading and what is under it', () => {
  const c = chapterOf(note, '2. The rebate');
  assert.ok(c.startsWith('## 2. The rebate'));
  assert.ok(c.includes('pays nothing'));
  assert.ok(!c.includes('buckets'));
});

test('a short note goes whole; a long one goes a chapter at a time', () => {
  assert.equal(noteForPrompt(note, '2. The rebate').whole, true);
  const long = noteForPrompt(note, '2. The rebate', 50);
  assert.equal(long.whole, false);
  assert.ok(long.text.startsWith('## 2. The rebate'));
});

test('the card says how much it would change', () => {
  assert.equal(shapeOf([{ find: 'a', replace: 'a\nb\nc' }]), '1 change · 2 lines in');
  assert.equal(shapeOf([{ find: 'a\nb', replace: '' }]), '1 change · 2 lines out');
});

test('parseEdits: a ``` fence inside find does not cut the json short', () => {
  const inner = ['### 6. How one session works', '', '```mermaid', 'flowchart LR', '    A["Learn"] --> B["Build"]', '```', '', '| Part | What it is |', ''].join('\n');
  const out = '```json\n' + JSON.stringify({ why: 'Removed section 6.', edits: [{ find: inner, replace: '' }] }) + '\n```';
  const plan = parseEdits(out);
  assert.ok(plan);
  assert.equal(plan.edits.length, 1);
  assert.ok(plan.edits[0].find.includes('```mermaid'));
  assert.equal(plan.edits[0].replace, '');
});

test('parseEdits: bare newlines inside a string are mended', () => {
  const plan = parseEdits('{"why":"two lines","edits":[{"find":"one\ntwo","replace":"one"}]}');
  assert.ok(plan);
  assert.deepEqual(plan.edits, [{ find: 'one\ntwo', replace: 'one' }]);
});

test('parseEdits: the other names a model reaches for', () => {
  const plan = parseEdits('{"why":"x","edits":[{"old_str":"a","new_str":"b"}]}');
  assert.deepEqual(plan?.edits, [{ find: 'a', replace: 'b' }]);
});

test('parseEdits: prose with a brace in it is still prose', () => {
  assert.equal(parseEdits('- A set is written { a, b }.'), null);
});
