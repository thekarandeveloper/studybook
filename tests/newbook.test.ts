import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bookFolder, buildNotePrompt, buildOutlinePrompt, KIND_LOOK, nextNumber, noteCount,
  parseOutline, planFiles, safeName, skeleton, whyNot, type BookPlan, type BookWish,
} from '../src/core/newbook.ts';

const wish: BookWish = {
  topic: 'SwiftUI state', name: '', kind: 'notes',
  length: 'short', depth: 'interview', style: 'visual', web: true, write: true,
};

const plan: BookPlan = {
  title: 'SwiftUI State',
  about: 'How state is held and passed in SwiftUI.',
  chapters: [
    { title: 'Local state', notes: [{ title: 'State', headings: ['What @State owns', 'When it resets'] }] },
    { title: 'Shared state', notes: [{ title: 'Observable', headings: ['The macro'] }, { title: 'Environment', headings: ['Reading it'] }] },
  ],
};

test('the plan asks for what was wished for', () => {
  const p = buildOutlinePrompt(wish);
  assert.match(p, /SwiftUI state/);
  assert.match(p, /4 to 6 chapters/);
  assert.match(p, /Interview preparation/);
  assert.match(p, /mermaid/);
  assert.match(p, /use the web/);
});

test('without the web it never asks for it', () => {
  assert.doesNotMatch(buildOutlinePrompt({ ...wish, web: false }), /web/);
});

test('a note is asked for with its own headings, in order', () => {
  const p = buildNotePrompt(plan, plan.chapters[0], plan.chapters[0].notes[0], wish);
  assert.match(p, /Chapter: Local state/);
  assert.match(p, /- What @State owns\n- When it resets/);
});

test('a title becomes a name a vault will take', () => {
  assert.equal(safeName('State/Binding: the pair'), 'State Binding the pair');
  assert.equal(safeName('  spaces  '), 'spaces');
  assert.equal(safeName('trailing dot.'), 'trailing dot');
  assert.equal(safeName('a'.repeat(200)).length, 80);
});

test('the answer is read as a plan', () => {
  const said = `Here it is:\n\`\`\`json\n${JSON.stringify({
    title: 'Concurrency', about: 'Threads and tasks.',
    chapters: [{ title: 'GCD', notes: [{ title: 'Queues', headings: ['## Serial', 'Concurrent', ''] }] }],
  })}\n\`\`\`\nhope that helps`;
  const got = parseOutline(said);
  assert.ok(got);
  assert.equal(got.title, 'Concurrency');
  assert.deepEqual(got.chapters[0].notes[0].headings, ['Serial', 'Concurrent']);
});

test('nonsense is not a plan', () => {
  assert.equal(parseOutline('I cannot do that'), null);
  assert.equal(parseOutline('{"title": "No chapters"}'), null);
  assert.equal(parseOutline('{ broken'), null);
});

test('a chapter with no notes is dropped rather than made as an empty folder', () => {
  const got = parseOutline(JSON.stringify({
    title: 'Book', chapters: [{ title: 'Empty', notes: [] }, { title: 'Real', notes: [{ title: 'One', headings: ['a'] }] }],
  }));
  assert.equal(got?.chapters.length, 1);
  assert.equal(got?.chapters[0].title, 'Real');
});

test('the files are numbered in the order the book reads', () => {
  const files = planFiles(plan, 'Study');
  assert.deepEqual(files.map(f => f.path), [
    'Study/SwiftUI State/01-Local state/01-State.md',
    'Study/SwiftUI State/02-Shared state/01-Observable.md',
    'Study/SwiftUI State/02-Shared state/02-Environment.md',
  ]);
  assert.deepEqual(files[2].at, { chapter: 1, note: 1 });
  assert.equal(bookFolder(plan, 'Study'), 'Study/SwiftUI State');
  assert.equal(bookFolder(plan), 'SwiftUI State');
  assert.equal(noteCount(plan), 3);
});

test('a note starts as its own headings, ready to be ticked', () => {
  assert.equal(skeleton(plan.chapters[0].notes[0]), '# State\n\n## What @State owns\n\n\n## When it resets\n\n');
});

test('the name it was given is the folder, not the planned title', () => {
  assert.equal(bookFolder(plan, 'Study', 'Interview prep'), 'Study/Interview prep');
  assert.equal(bookFolder(plan, '', 'State/Binding'), 'State Binding');
  // Blank falls back to what was planned, so the field can be left alone.
  assert.equal(bookFolder(plan, 'Study', '   '), 'Study/SwiftUI State');
  assert.equal(planFiles(plan, 'Study', 'Interview prep')[0].path, 'Study/Interview prep/01-Local state/01-State.md');
});

test('each kind of book is a paper and a face', () => {
  assert.deepEqual(KIND_LOOK.notes, { font: 'hand', binding: 'spiral' });
  assert.deepEqual(KIND_LOOK.textbook, { font: 'serif', binding: 'normal' });
  assert.deepEqual(KIND_LOOK.plain, { font: 'default', binding: 'normal' });
});

test('a note added to a book is numbered on from the ones already in it', () => {
  assert.equal(nextNumber([]), '01');
  assert.equal(nextNumber(['01-Why databases exist.md']), '02');
  // Whatever order the folder hands them back in, and whatever else is in it.
  assert.equal(nextNumber(['03-Joins.md', '01-Intro.md', 'notes.md', '02-Keys.md']), '04');
  // A chapter folder counts too: the book is read in one order, not two.
  assert.equal(nextNumber(['01-Basics', '02-Advanced']), '03');
  // Separators other than the hyphen this writes, for notes somebody numbered by hand.
  assert.equal(nextNumber(['1. First.md', '2_Second.md', '10 Tenth.md']), '11');
  // Two digits, always, so they sort as they read.
  assert.equal(nextNumber(['08-Eight.md']).length, 2);
  // A date is a date, not the 2026th note: following it would number the rest 99.
  assert.equal(nextNumber(['2026-11-22 journal.md']), '01');
  // Two digits is as far as the format goes.
  assert.equal(nextNumber(['99-Last.md']), '99');
});

test('a CLI that will not answer is explained, not just reported', () => {
  // The commonest one by far, and the one nobody guesses from "no plan came back".
  for (const said of ['Invalid API key', 'Please run /login', 'OAuth token expired', 'unauthorized']) {
    assert.match(whyNot(said), /not signed in/, said);
  }
  assert.match(whyNot('Credit balance is too low'), /cannot answer right now/);
  assert.match(whyNot('no Claude CLI at claude'), /could not be started/);
  assert.match(whyNot('the CLI took too long to answer'), /took too long/);
  // Anything else is passed on as it came, rather than guessed at.
  assert.equal(whyNot('the moon is wrong'), 'It could not be planned: the moon is wrong');
  // What it says is for a reader, so it never reads as a stack trace.
  assert.ok(!whyNot('Invalid API key').includes('API key'));
});

test('a note added by hand is numbered on, as wide as the folder numbers', async () => {
  const { numberAfter } = await import('../src/core/newbook.ts');
  assert.equal(numberAfter(['001-Let vs Var.md', '047-Sendable.md']), '048');
  assert.equal(numberAfter(['01-A.md', '09-B.md']), '10');
  assert.equal(numberAfter([]), '01');
  assert.equal(numberAfter(['2026-11-22.md', '03-C.md']), '04');
});
