// Changing a note from the book: what comes back is read, checked and applied, or it is
// refused. Nothing is applied on a guess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, buildEditPrompt, chapterOf, namedHeadings, noteForPrompt, onlyOnce, outline, parseEdits, shapeOf, slicesOfNote, wholeNote } from '../src/core/edit.ts';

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

// A long note is sent a section at a time, and the reader names a section the way it is
// written in the book: "S03", not its whole title. Asked about S03 with only the title
// matched, nothing of S03 went, and the answer came back "that section is not in the note".
test('a section is found by the code it carries, not only by its whole title', () => {
  const note = [
    '# Proton Clone',
    '## Before S03, create the Xcode project from scratch',
    'xx '.repeat(400),
    '## S03 Entities package',
    'yy '.repeat(400),
    '## S04 Keychain',
    'zz '.repeat(400),
  ].join('\n\n');
  const asked = 'See before S03, localpackage is empty, but in s03 there is no steps that how files will rise';
  const named = namedHeadings(note, asked);
  assert.deepEqual(named.sort(), ['Before S03, create the Xcode project from scratch', 'S03 Entities package'].sort());
  // Not every section that happens to be numbered.
  assert.ok(!named.includes('S04 Keychain'));
  const sent = noteForPrompt(note, 'S04 Keychain', 3_000, asked);
  assert.equal(sent.whole, false);
  assert.match(sent.text, /S03 Entities package/);
  assert.match(sent.text, /Before S03/);
  // What was named comes first, and what does not fit is left out rather than crowding it.
  assert.ok(!sent.text.includes('S04 Keychain'));
  assert.deepEqual(sent.named.length, 2);
});

test('the section in front of the reader goes with the ones they named', () => {
  const note = ['# B', '## Plan', 'x '.repeat(300), '## Here', 'y '.repeat(300), '## Other', 'z '.repeat(300)].join('\n\n');
  const sent = noteForPrompt(note, 'Here', 1_500, 'rewrite the Plan');
  assert.match(sent.text, /## Plan/);
  assert.match(sent.text, /## Here/);
  assert.ok(!sent.text.includes('## Other'));
});

test('a plain number in the request does not name every numbered heading', () => {
  const note = ['# B', '## 1. One', 'x '.repeat(400), '## 2. Two', 'y '.repeat(400)].join('\n\n');
  assert.deepEqual(namedHeadings(note, 'shorten this by 2 lines'), []);
});

test('a named section longer than the limit is still the one sent, cut to fit', () => {
  const note = ['# B', '## Plan', 'x '.repeat(900), '## Other', 'y '.repeat(50)].join('\n\n');
  const sent = noteForPrompt(note, 'Other', 300, 'rewrite the Plan');
  assert.deepEqual(sent.named, ['Plan']);
  assert.ok(sent.text.startsWith('## Plan'));
  assert.ok(sent.text.length <= 300);
});

// Selected words and the thread so far go with the request, so "do it" has a subject.
test('an edit request carries the selection and what was said before', () => {
  const p = buildEditPrompt('Note', 'Ch', 'body', 'now do', [], {
    selected: 'Catch: String and Array hold a heap buffer',
    earlier: 'They: use a callout here\nYou: I would make it a warning callout.',
  });
  assert.match(p, /selected before asking[\s\S]*Catch: String and Array/);
  assert.match(p, /Earlier in this thread[\s\S]*warning callout/);
  assert.ok(p.indexOf('Earlier in this thread') < p.indexOf('They say: now do'));
  const bare = buildEditPrompt('Note', 'Ch', 'body', 'fix it');
  assert.doesNotMatch(bare, /selected before asking|Earlier in this thread/);
});

// A note the session already has is not sent again: on a long note that is most of the cost.
test('an unchanged note is not sent again', () => {
  const p = buildEditPrompt('Note', 'Ch', 'THE WHOLE NOTE', 'and the next one', ['# A', '## B'], { unchanged: true });
  assert.doesNotMatch(p, /THE WHOLE NOTE|<<<NOTE|# A/);
  assert.match(p, /not changed since/);
  assert.match(p, /They say: and the next one/);
  assert.match(buildEditPrompt('Note', 'Ch', 'THE WHOLE NOTE', 'x'), /<<<NOTE\nTHE WHOLE NOTE\nNOTE>>>/);
});

test('a change asked for across the whole note is known from one asked of a chapter', () => {
  for (const said of ['rename it in every chapter', 'poore note mein ContentView ki jagah ViewController likho',
    'har chapter mein change karo', 'replace it everywhere', 'fix the whole note', 'sab jagah badal do']) {
    assert.equal(wholeNote(said), true, said);
  }
  for (const said of ['simplify this section', 'make it shorter', 'add a line under the Plan heading',
    'is chapter ko theek karo']) {
    assert.equal(wholeNote(said), false, said);
  }
});

test('a long note is cut into pieces at its headings, each inside the limit', () => {
  const body = (n: number) => `${'word '.repeat(n)}\n`;
  const note = ['# One', body(60), '## Two', body(60), '## Three', body(60)].join('\n');
  const parts = slicesOfNote(note, 400);
  assert.ok(parts.length > 1);
  // Nothing is lost and nothing is said twice.
  assert.equal(parts.join('\n'), note);
  // Every piece after the first begins at a heading.
  for (const p of parts.slice(1)) assert.match(p.split('\n')[0], /^#{1,6}\s/);
});

test('a short note is one piece, whatever the limit', () => {
  assert.deepEqual(slicesOfNote('# One\n\nshort', 400), ['# One\n\nshort']);
});

test('an edit is only worth offering when its words are in the note exactly once', () => {
  assert.equal(onlyOnce('a b a', 'b'), true);
  assert.equal(onlyOnce('a b a', 'a'), false);
  assert.equal(onlyOnce('a b a', 'c'), false);
});

test('a reply can carry a chapter of its own and a new book, with no edits', async () => {
  const { hasChange } = await import('../src/core/edit.ts');
  const plan = parseEdits('{"why":"A chapter of its own","edits":[],"chapters":[{"title":"Actor and MainActor","after":"045-Structured Concurrency.md","text":"# Actor\\n\\nBody"}],"book":{"topic":"Combine"}}');
  assert.ok(plan);
  assert.equal(plan.edits.length, 0);
  assert.deepEqual(plan.chapters, [{ title: 'Actor and MainActor', after: '045-Structured Concurrency.md', text: '# Actor\n\nBody\n' }]);
  assert.deepEqual(plan.book, { topic: 'Combine' });
  assert.equal(hasChange(plan), true);
  // A chapter with no words, or none at all, is not a change.
  assert.equal(hasChange(parseEdits('{"why":"x","edits":[],"chapters":[{"title":"Empty","text":"  "}]}')), false);
  assert.equal(parseEdits('{"why":"x","chapters":[{"title":"T","text":"t"}]}')?.chapters?.length, 1);
});

test('the prompt lists the book\'s chapters when they are given', () => {
  const p = buildEditPrompt('a.md', 'Q1', 'text', 'add a chapter', [], { chapters: ['001-A.md', '002-B.md'] });
  assert.match(p, /chapters of this book, in reading order \(file names\):\n001-A\.md\n002-B\.md/);
});
