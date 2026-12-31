import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT, chatSystem, follow, hashAt, noteNamed, placesFor, resultLine, starters, studyBrief, studyFiles, whereLine, type Live, type Study } from '../src/core/chat.ts';
import { agentArgs } from '../src/core/agent.ts';
import { readResult } from '../src/core/ask.ts';

const turn = (q: string, a: string, t: number) => ({ q, a, t });
const ask = (turns: ReturnType<typeof turn>[]) => ({ id: 'a', quote: '', prefix: '', suffix: '', heading: '', session: '', turns, created: 0, updated: 0 });
const STUDY: Study = {
  today: 'Thu Dec 31 2026',
  books: [{ root: 'Swift', title: 'Swift', notes: [
    { path: 'Swift/01 Basics.md', done: 1, topics: [{ heading: 'Types', done: true }, { heading: 'Optionals', done: false }] },
    { path: 'Swift/02 Actors.md', done: 1, topics: [{ heading: 'Actors', done: true }] },
  ] }],
  job: { title: 'iOS Developer', skills: [{ label: 'SwiftUI', share: 0.62, studied: 0.1 }, { label: 'Git', share: 0.3, studied: 0.9 }], plan: [{ path: 'Swift/01 Basics.md', topic: 'Optionals' }], recommended: [{ title: 'Testing' }] },
  recall: [{ path: 'Swift/02 Actors.md', heading: 'Actors', known: 0.8 }, { path: 'Swift/01 Basics.md', heading: 'Types', known: 0.31 }],
  marks: [{ path: 'Swift/01 Basics.md', quote: 'a value\nor nothing', note: 'ask why' }],
  asked: { 'Swift/01 Basics.md': [ask([turn('older', 'yes', 1), turn('newer', 'no', 2)])], [CHAT]: [ask([turn('this chat', 'x', 3)])] },
};

test('the record of a reader is what they ticked, marked, asked and study for', () => {
  const f = studyFiles(STUDY);
  assert.match(f['.study/progress.md'], /# Swift: 2 of 3 topics studied/);
  assert.match(f['.study/progress.md'], /- \[ \] Swift\/01 Basics\.md \(1\/2\)\n {2}- \[x\] Types\n {2}- \[ \] Optionals/);
  assert.match(f['.study/progress.md'], /- \[x\] Swift\/02 Actors\.md \(1\/1\)/);
  assert.match(f['.study/job.md'], /SwiftUI: asked by 62%, studied 10%/);
  assert.match(f['.study/recall.md'], /^- 31% Swift\/01 Basics\.md: Types\n- 80%/);
  assert.match(f['.study/highlights.md'], /"a value or nothing" \(wrote: ask why\)/);
  assert.ok(f['.study/asked.md'].indexOf('newer') < f['.study/asked.md'].indexOf('older'));
  assert.doesNotMatch(f['.study/asked.md'], /this chat/);
  // Nothing set and nothing done still leaves a file to read, not a missing one.
  const none = studyFiles({ ...STUDY, books: [], job: null, recall: [], marks: [], asked: {} });
  assert.ok(Object.values(none).every(t => t.length > 0));
});

test('the few lines sent with a thread name the job, what is weak in it, and each book', () => {
  const b = studyBrief(STUDY);
  assert.match(b, /iOS Developer/);
  assert.match(b, /SwiftUI \(62% of jobs, 10% studied\)/);
  assert.doesNotMatch(b, /Git/);
  assert.match(b, /- Swift: 2 of 3/);
  assert.match(whereLine({ path: 'a.md', heading: 'H', book: 'x' }), /`a\.md` › H/);
  assert.match(whereLine(undefined), /No book is open/);
});

test('editing is told apart in the instructions, and openers fit the place', () => {
  assert.match(chatSystem(true), /Editing is ON/);
  assert.match(chatSystem(false), /never change a file/);
  assert.notDeepEqual(starters(true, ''), starters(false, ''));
  assert.ok(starters(false, 'iOS Developer').some(s => s.includes('iOS Developer')));
});

test('a # names a note only where a word begins', () => {
  assert.deepEqual(hashAt('see #act', 8), { frag: 'act', from: 4 });
  assert.deepEqual(hashAt('#', 1), { frag: '', from: 0 });
  assert.equal(hashAt('C# is', 5), null);
  assert.equal(hashAt('# heading', 9), null);
  const all = [{ path: 'S', title: 'Swift', book: '' }, { path: 'S/2.md', title: 'Actors', book: 'Swift' }, { path: 'S/3.md', title: 'Main actor', book: 'Swift' }];
  assert.deepEqual(placesFor('act', all).map(p => p.title), ['Actors', 'Main actor']);
  assert.equal(placesFor('', all)[0].title, 'Swift');
  assert.equal(placesFor('zzz', all).length, 0);
});

test('a path in an answer opens a note only when it is one note', () => {
  const paths = ['A/01 One.md', 'B/01 One.md', 'B/02 Two.md'];
  assert.equal(noteNamed('B/02 Two.md', paths), 'B/02 Two.md');
  assert.equal(noteNamed('./B/02 Two', paths), 'B/02 Two.md');
  assert.equal(noteNamed('02 Two.md', paths), 'B/02 Two.md');
  assert.equal(noteNamed('01 One.md', paths), null);
  assert.equal(noteNamed('let x = 1', paths), null);
});

test('the stream says what is being done, and only the last message is the answer', () => {
  const seen: Live[] = [];
  const hear = follow(l => seen.push(l));
  const ev = (o: unknown) => `${JSON.stringify(o)}\n`;
  const text = (t: string) => ev({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });
  const start = ev({ type: 'stream_event', event: { type: 'message_start' } });
  const all = start + text('Let me look.')
    + ev({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/t/Swift/01 Basics.md' } }] } })
    + start + text('Opt') + text('ionals.');
  // Cut anywhere: a line that comes in two pieces is still one line.
  for (let i = 0; i < all.length; i += 7) hear(all.slice(i, i + 7));
  assert.ok(seen.some(l => l.stage === 'reading' && l.file === '01 Basics.md' && l.text === ''));
  assert.deepEqual(seen[seen.length - 1], { stage: 'writing', text: 'Optionals.' });
});

test('the answer is read from the last line of a stream', () => {
  const out = '{"type":"system"}\nnoise\n{"type":"result","result":"Yes.","session_id":"s1"}\n';
  assert.deepEqual([readResult(resultLine(out)).text, readResult(resultLine(out)).session], ['Yes.', 's1']);
  assert.throws(() => resultLine('{"type":"system"}\n'));
});

test('the panel may search the web and streams; asking in a book does neither', () => {
  const o = { prompt: 'p', model: 'haiku' as const, session: 's', resume: false, system: 'x', edit: false };
  const plain = agentArgs(o).join(' ');
  assert.doesNotMatch(plain, /WebSearch|stream-json/);
  const panel = agentArgs({ ...o, web: true, stream: true });
  assert.equal(panel[panel.indexOf('--tools') + 1], 'Read,Glob,Grep,WebSearch');
  assert.ok(panel.includes('stream-json') && panel.includes('--include-partial-messages'));
});
