// Asking Claude about a passage: the arguments the CLI is given, the prompt it reads,
// and what comes back from it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrompt, carryOn, cleanGloss, earlierTurns, fingerprint, followUp, switching, cliArgs, contextFor, dropAsk, putAsk, readResult, trailOf, type Ask, type Asks, uuid, wantsEdit } from '../src/core/ask.ts';

const ask = (over: Partial<Ask> = {}): Ask => ({
  id: 'k1', quote: 'marginal relief', prefix: 'about ', suffix: ' here',
  heading: '2. The rebate', session: '11111111-2222-4333-8444-555555555555',
  turns: [], created: 1, updated: 1, ...over,
});

test('a first question starts the session, the next one carries it on', () => {
  const first = cliArgs({ prompt: 'q', model: 'haiku', session: 's', resume: false, withImage: false });
  const next = cliArgs({ prompt: 'q', model: 'haiku', session: 's', resume: true, withImage: false });
  assert.ok(first.includes('--session-id'));
  assert.ok(!first.includes('--resume'));
  assert.ok(next.includes('--resume'));
  assert.ok(!next.includes('--session-id'));
});

test('nothing of the machine comes along: no MCP servers, no settings, no tools', () => {
  const args = cliArgs({ prompt: 'q', model: 'opus', session: 's', resume: false, withImage: false });
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--setting-sources') + 1], '');
  assert.ok(args.includes('--restricted'));
  assert.equal(args[args.indexOf('--model') + 1], 'opus');
});

test('a picture is read, and only read', () => {
  const args = cliArgs({ prompt: 'q', model: 'haiku', session: 's', resume: false, withImage: true });
  assert.equal(args[args.indexOf('--allowed-tools') + 1], 'Read');
  assert.ok(!args.includes('--restricted'));
});

test('the prompt says where the passage is, and asks something when nothing was typed', () => {
  const p = buildPrompt({ note: '13. Finance/Income Tax.md', heading: '2. The rebate', quote: 'marginal relief', around: 'Without it, earning one rupee more would cost sixty thousand.' }, '');
  assert.match(p, /Note: 13\. Finance\/Income Tax\.md/);
  assert.match(p, /Section: 2\. The rebate/);
  assert.match(p, /marginal relief/);
  assert.match(p, /Question: What does this mean here/);
});

test('a picture is named in the prompt, and only when there is one', () => {
  const withPic = buildPrompt({ note: 'n.md', quote: 'q', image: '/tmp/x.png' }, 'why?');
  assert.match(withPic, /\/tmp\/x\.png/);
  assert.ok(!buildPrompt({ note: 'n.md', quote: 'q' }, 'why?').includes('picture'));
});

test('the passage is not repeated when it is the whole block', () => {
  const p = buildPrompt({ note: 'n.md', quote: 'the same words', around: 'the same words' }, 'why?');
  assert.equal(p.match(/the same words/g)?.length, 1);
});

test('what the CLI printed: the answer, and the session it ran as', () => {
  const out = 'some chatter\n{"result":"  Cess is a tax on the tax.  ","session_id":"abc","total_cost_usd":0.005}';
  assert.deepEqual(readResult(out), { text: 'Cess is a tax on the tax.', session: 'abc', cost: 0.005 });
});

test('an error from the CLI is an error here, not an empty answer', () => {
  assert.throws(() => readResult('{"is_error":true,"result":"not signed in"}'), /not signed in/);
  assert.throws(() => readResult('{"result":"   "}'), /empty/);
  assert.throws(() => readResult('command not found: claude'), /command not found/);
});

test('the gloss that goes into the note has no brackets or quotes of its own', () => {
  assert.equal(cleanGloss('  ("the tax on the tax").  '), 'the tax on the tax');
  assert.equal(cleanGloss('a tax\non the tax'), 'a tax on the tax');
});

test('a session id is a uuid the CLI will take', () => {
  assert.match(uuid(() => 0.5), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('a thread is kept once, and goes with its note when it is dropped', () => {
  const asks: Asks = {};
  putAsk(asks, 'n.md', ask());
  putAsk(asks, 'n.md', ask({ turns: [{ q: 'what?', a: 'this', t: 2 }] }));
  assert.equal(asks['n.md'].length, 1);
  assert.equal(asks['n.md'][0].turns.length, 1);
  dropAsk(asks, 'n.md', 'k1');
  assert.ok(!('n.md' in asks));
});

test('a box of a drawing is named as one, with the whole drawing beside it', () => {
  const p = buildPrompt({
    note: 'n.md', quote: 'Argon2id',
    around: 'Master password · Argon2id · Auth hash · Unlock key',
    image: '/tmp/d.png', diagram: true,
  }, '');
  assert.match(p, /ONE BOX of a diagram/);
  assert.match(p, /in the order they are drawn/);
  assert.match(p, /it is the diagram, and the arrows in it are the answer/);
  assert.match(p, /Question: What is this box, and where does it sit in the flow\?/);
});

test('an ordinary passage is not called a diagram', () => {
  const p = buildPrompt({ note: 'n.md', quote: 'cess', around: 'Add 4% cess on top.' }, 'why?');
  assert.ok(!p.includes('ONE BOX'));
});

test('a selected word is asked about in the line it was selected in', () => {
  const p = buildPrompt({
    note: 'n.md', quote: 'cursor', selection: true,
    around: 'The phone asks only for what changed since its cursor, so a sync is small.',
  }, '');
  assert.match(p, /selected "cursor" in this line/);
  assert.match(p, /since its cursor, so a sync is small/);
  assert.match(p, /in THIS line/);
  assert.match(p, /Question: What does this mean in this line\?/);
});

test('a question carries where it was asked, so the reader need not say it', () => {
  const p = buildPrompt({
    note: 'Backend', book: '001-Proton Clone', trail: ['Storage', 'Keys'],
    quote: 'ShareKey', around: 'A ShareKey unlocks one vault.', selection: true,
    context: '## Keys\n\nEvery vault has a key of its own.',
  }, '');
  assert.ok(p.includes('Book: 001-Proton Clone'));
  assert.ok(p.includes('Note: Backend'));
  assert.ok(p.includes('Where in it: Storage › Keys'));
  assert.ok(p.includes('Every vault has a key of its own.'));
  assert.ok(p.includes('background') || p.includes('Background'));
});

test('the headings above a passage, outermost first', () => {
  const out = [
    { level: 1, text: 'Proton' }, { level: 2, text: 'Storage' },
    { level: 3, text: 'Keys' }, { level: 2, text: 'Sync' },
  ];
  assert.deepEqual(trailOf(out, 'Keys'), ['Proton', 'Storage', 'Keys']);
  assert.deepEqual(trailOf(out, 'Sync'), ['Proton', 'Sync']);
  assert.deepEqual(trailOf(out, 'Nowhere'), ['Nowhere']);
  assert.deepEqual(trailOf(out, ''), []);
});

test('the context sent is the section while it is short, else the lines around the words', () => {
  const chapter = '## Keys\n\nShort enough.';
  assert.equal(contextFor('# N\n\n' + chapter, 'Keys', chapter), chapter);
  // A long chapter is not sent whole: what goes is the part around the words themselves.
  const long = Array.from({ length: 400 }, (_, i) => `line ${i} of the note`).join('\n') + '\nthe ShareKey line\n' + 'tail\n'.repeat(50);
  const near = contextFor(long, 'the ShareKey line', '', 600);
  assert.ok(near.includes('the ShareKey line'));
  assert.ok(near.length <= 700, `sent ${near.length}`);
  assert.ok(!near.includes('line 5 of the note'));
  assert.equal(contextFor('', 'x', ''), '');
});

test('an instruction to change the note is not a question', () => {
  for (const q of [
    'add a table of the three modes',
    'rewrite this paragraph shorter',
    'make it shorter',
    'isko chhota karo',
    'yahan ek example jod do',
    'remove the last bullet',
    'translate this section to Hindi',
    'iski jagah callout he use karlo',
    'now do',
    'replace this with a table',
  ]) assert.equal(wantsEdit(q), true, q);
});

test('a question about the note is left alone', () => {
  for (const q of [
    'what is mean by this?',
    'why does mmap beat read here',
    'how is the salt derived',
    'is this still true in iOS 17',
    'explain the diagram',
    'difference between these two',
  ]) assert.equal(wantsEdit(q), false, q);
});

// The CLI keeps a session's own instructions when it is resumed: --system-prompt is read
// when the session begins and ignored on --resume. A thread that began as questions and was
// then told to change the note answered "I can make that change as soon as you allow
// editing" with editing already on; a thread that began as a change kept rewriting the note
// after Edit was turned off. Either way the session has to be thrown away, not resumed.
test('a turn of a new kind is not resumed in the session the last kind began', () => {
  const fresh = { turns: [{ q: 'a', a: '', t: 0 }], under: undefined };
  // The first turn of a thread is never a resume, whatever it is.
  assert.equal(carryOn(fresh, 'ask'), false);
  assert.equal(carryOn(fresh, 'edit'), false);
  assert.equal(switching(fresh, 'edit'), false);

  const turns = [{ q: 'a', a: 'b', t: 0 }, { q: 'c', a: '', t: 1 }];
  // A session begun under the edit rules answers as an edit for ever: a plain question
  // starts its own.
  const editing = { turns, under: 'edit' as const };
  assert.equal(carryOn(editing, 'edit'), true);
  assert.equal(carryOn(editing, 'ask'), false);
  assert.equal(carryOn(editing, 'chapter'), false);
  assert.equal(switching(editing, 'ask'), true);

  // And the other way about: questions, then told to change the note.
  const asking = { turns, under: 'ask' as const };
  assert.equal(carryOn(asking, 'ask'), true);
  assert.equal(carryOn(asking, 'edit'), false);
  assert.equal(switching(asking, 'edit'), true);
  assert.equal(switching(asking, 'chapter'), true);

  // A thread kept before the kind was recorded was asking questions.
  assert.equal(switching({ turns, under: undefined }, 'ask'), false);
  assert.equal(carryOn({ turns, under: undefined }, 'ask'), true);
  assert.equal(carryOn({ turns, under: undefined }, 'edit'), false);
});

test('a note is known again by its fingerprint, and a change to it is not', () => {
  const note = '# A\n\nsome text';
  assert.equal(fingerprint(note), fingerprint('# A\n\nsome text'));
  assert.notEqual(fingerprint(note), fingerprint('# A\n\nsome text.'));
  assert.notEqual(fingerprint(''), fingerprint(' '));
});

test('a follow-up sends the question and only what is new', () => {
  assert.equal(followUp('and why?'), 'Question: and why?');
  const withFile = followUp('look', ['/tmp/a.png']);
  assert.match(withFile, /\/tmp\/a\.png[\s\S]*Question: look/);
});

// A turn that starts a session of its own was sent alone: "now do" arrived with nothing in
// front of it and was answered "that names no change".
test('a fresh session is told what was said before, without the turn being sent', () => {
  const turns = [
    { q: 'iski jagah callout he use karlo', a: 'I would turn the blockquote into a warning callout.', t: 1 },
    { q: 'now do', a: '', t: 2 },
  ];
  const s = earlierTurns(turns);
  assert.match(s, /They: iski jagah callout he use karlo/);
  assert.match(s, /You: I would turn the blockquote/);
  assert.doesNotMatch(s, /now do/);
  assert.equal(earlierTurns([{ q: 'only', a: '', t: 1 }]), '');
});

test('a long thread is cut to its last turns, each clipped', () => {
  const turns = Array.from({ length: 10 }, (_, i) => ({ q: `q${i}`, a: 'x'.repeat(2000), t: i }));
  const s = earlierTurns(turns, 3, 50);
  assert.doesNotMatch(s, /They: q5\b/);
  assert.match(s, /They: q6/);
  assert.match(s, /They: q8/);
  assert.doesNotMatch(s, /They: q9/);
  assert.ok(s.split('\n').every(l => l.length < 70));
});

// A session id is the CLI's for ever once it has been given it, even when that turn failed
// or was stopped. Reusing it answers "Session ID … is already in use", and the thread at
// that passage can never be asked at again, which is what happened.
test('a session that is begun is begun with an id of its own', () => {
  const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const turnIn = src.slice(src.indexOf('private async turnIn('), src.indexOf('private async turnIn(') + 2200);
  assert.match(turnIn, /if \(carry && ask\.rules !== rules\) carry = false;/, 'a session begun under other instructions is begun again');
  assert.match(turnIn, /if \(!carry\) \{\s*ask\.session = uuid\(\);/);
  assert.ok(/catch \(e\) \{[\s\S]*?if \(wasStopped\(e\)\) throw e;[\s\S]*?ask\.session = uuid\(\);/.test(turnIn),
    'and a turn whose session was refused or has gone is asked again in a new one');
});

test('asking for a chapter or a book of its own is a change', async () => {
  const { wantsEdit } = await import('../src/core/ask.ts');
  assert.equal(wantsEdit('i want a totally separate chapter'), true);
  assert.equal(wantsEdit('naya book banao on Combine'), true);
  assert.equal(wantsEdit('create a chapter on actors'), true);
});
