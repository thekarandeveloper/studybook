import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_LINES, STEPS, aboutFence, fencesOf, langFromClasses, formatSteps, hasSteps, insertSteps, isSnippet, langOf,
  codeAskPrompt, looksLikeCode, parseSteps, readSteps, snippetsOf, stepsAbove, stepsPrompt,
} from '../src/core/snippets.ts';

const fence = (lang: string, body: string) => '```' + lang + '\n' + body + '\n```';

test('a fence is found with its language, its body and where it is', () => {
  const text = `Before\n\n${fence('swift', 'struct A {\n  let id = 1\n}')}\n\nAfter\n`;
  const [f] = fencesOf(text);
  assert.equal(f.lang, 'swift');
  assert.equal(f.body, 'struct A {\n  let id = 1\n}');
  assert.equal(text.slice(f.from, f.from + 3), '```');
  assert.equal(text.slice(f.to), '\nAfter\n');
});

test('a fence inside a longer fence is part of it, not a fence of its own', () => {
  const text = '````markdown\n```swift\nlet a = 1\n```\n````\n';
  const found = fencesOf(text);
  assert.equal(found.length, 1);
  assert.equal(found[0].lang, 'markdown');
});

test('a fence in a blockquote is quoted, so it is an example and not a snippet', () => {
  const text = '> ```swift\n> let a = 1\n> ```\n';
  assert.equal(fencesOf(text)[0].quoted, true);
  assert.equal(snippetsOf(text).length, 0);
});

test('a fence with no closing fence still ends, at the end of the note', () => {
  const text = 'Words\n\n```swift\nlet a = 1\n';
  const [f] = fencesOf(text);
  assert.equal(f.body, 'let a = 1\n');
  assert.equal(f.to, text.length);
});

test('only the languages somebody types out, and only when there is something to plan', () => {
  assert.equal(langOf('swift title="A.swift"'), 'swift');
  const long = Array.from({ length: MIN_LINES }, (_, i) => `line ${i}`).join('\n');
  assert.equal(isSnippet('swift', long), true);
  assert.equal(isSnippet('bash', long), false);
  assert.equal(isSnippet('mermaid', long), false);
  assert.equal(isSnippet('swift', 'let a = 1\nlet b = 2'), false);
  // Blank lines do not count towards the length.
  assert.equal(isSnippet('swift', 'let a = 1\n\n\n\n\nlet b = 2'), false);
});

test('the language of a rendered fence comes off its own class', () => {
  assert.equal(langFromClasses(['is-loaded', 'language-swift']), 'swift');
  assert.equal(langFromClasses(['language-sb-anim']), 'sb-anim');
  assert.equal(langFromClasses(['hljs']), '');
});

test('a steps callout pairs with the fence directly under it, blank lines allowed', () => {
  const steps = `> [!${STEPS}] Write it yourself\n> **Struct**\n> - A value type for one row\n`;
  const text = `## Heading\n\n${steps}\n${fence('swift', 'struct A {\n  let id = 1\n  let n = 2\n  let m = 3\n}')}\n`;
  const [f] = snippetsOf(text);
  assert.equal(hasSteps(text, f.from), true);
  assert.equal(text.slice(stepsAbove(text, f.from)).startsWith(`> [!${STEPS}]`), true);
});

test('a callout of another kind, or one with a paragraph between, does not pair', () => {
  const body = 'struct A {\n  let a = 1\n  let b = 2\n  let c = 3\n}';
  const note = `> [!tip] Careful\n> Mind the gap\n\n${fence('swift', body)}\n`;
  assert.equal(hasSteps(note, snippetsOf(note)[0].from), false);
  const far = `> [!${STEPS}] Plan\n> - Something\n\nA sentence in between.\n\n${fence('swift', body)}\n`;
  assert.equal(hasSteps(far, snippetsOf(far)[0].from), false);
});

test('steps are written in and read back out the same', () => {
  const sections = [
    { title: 'Struct', bullets: ['A value type for one saved login', 'Holds only what a row shows'] },
    { title: 'Body', bullets: ['A list over the items, one small view a row'] },
  ];
  const out = formatSteps(sections);
  assert.equal(out.split('\n')[0], `> [!${STEPS}] Write it yourself`);
  assert.deepEqual(parseSteps(out), sections);
});

test('a snippet inside a list keeps its indent', () => {
  const out = formatSteps([{ title: 'Body', bullets: ['One row a login'] }], '  ');
  assert.equal(out, '  > [!steps] Write it yourself\n  > **Body**\n  > - One row a login');
});

test('writing steps in touches nothing else, and never writes them twice', () => {
  const code = fence('swift', 'struct A {\n  let a = 1\n  let b = 2\n  let c = 3\n}');
  const text = `## Heading\n\nSome words.\n\n${code}\n\nAfter.\n`;
  const [f] = snippetsOf(text);
  const once = insertSteps(text, f.from, [{ title: 'Struct', bullets: ['A value type for one row'] }]);
  assert.equal(once.includes(code), true);
  assert.equal(once.includes('Some words.'), true);
  assert.equal(once.includes('After.'), true);
  assert.equal(once.indexOf('> [!steps]') < once.indexOf('```swift'), true);
  const again = insertSteps(once, snippetsOf(once)[0].from, [{ title: 'Body', bullets: ['Another' ] }]);
  assert.equal(again, once);
});

test("the answer is read as sections, and code in it is dropped", () => {
  const answer = [
    'Struct',
    '- A value type standing for one saved login',
    '- struct VaultItem: Identifiable {',
    '',
    'Body',
    '- A list over the items, one row each, built on iOS 17 and later',
  ].join('\n');
  assert.deepEqual(readSteps(answer), [
    { title: 'Struct', bullets: ['A value type standing for one saved login'] },
    { title: 'Body', bullets: ['A list over the items, one row each, built on iOS 17 and later'] },
  ]);
  // A name in backticks is kept; anything more than a name loses its backticks and is
  // judged as words, so a line of code is still dropped.
  assert.deepEqual(readSteps('Init\n- Takes the `rows` it shows'), [{ title: 'Init', bullets: ['Takes the `rows` it shows'] }]);
  assert.deepEqual(readSteps('Init\n- Write `let rows: [Row]` first'), []);
  assert.deepEqual(readSteps('nothing to say'), []);
});

test('a sentence is not code, a line of code is', () => {
  assert.equal(looksLikeCode('Holds the id the list identifies a row by'), false);
  assert.equal(looksLikeCode('Shown only on iOS and macOS'), false);
  assert.equal(looksLikeCode('let id: UUID'), true);
  assert.equal(looksLikeCode('A stored property called itemCount'), true);
  assert.equal(looksLikeCode('func load() -> [Item]'), true);
});

test('the prompt carries the snippet and what the note says about it', () => {
  const p = stepsPrompt({ lang: 'swift', code: 'let a = 1', note: '001-Proton Clone', heading: 'S06', lead: 'The row view.' });
  assert.match(p, /Note: 001-Proton Clone/);
  assert.match(p, /Section: S06/);
  assert.match(p, /The row view\./);
  assert.match(p, /let a = 1/);
});

test('what the note says around a fence is read from the note, not from the page', () => {
  const text = [
    '## S06 The row view',
    '',
    'Each row shows one saved login.',
    'It is tapped to open the item.',
    '',
    '```swift',
    'struct Row: View {',
    '  var body: some View { Text("a") }',
    '  let a = 1',
    '  let b = 2',
    '}',
    '```',
    '',
  ].join('\n');
  const [f] = snippetsOf(text);
  assert.deepEqual(aboutFence(text, f.from), {
    heading: 'S06 The row view',
    lead: 'Each row shows one saved login. It is tapped to open the item.',
  });
  // A fence with a heading and nothing else above it has no lead.
  const bare = '# Title\n\n```swift\nlet a = 1\nlet b = 2\nlet c = 3\nlet d = 4\n```\n';
  assert.deepEqual(aboutFence(bare, snippetsOf(bare)[0].from), { heading: 'Title', lead: '' });
});

test('a figure set over the steps is not read as a step', () => {
  const sections = parseSteps('> [!steps] Write it yourself\n> ![[icon.svg]]\n>\n> **Body**\n> - A round badge');
  assert.deepEqual(sections, [{ title: 'Body', bullets: ['A round badge'] }]);
});

test('a question about a snippet carries the steps and the code, and says when to hint', () => {
  const q = { lang: 'swift', code: 'let a = 1\n', steps: 'Body\nA constant', heading: 'Step 1', question: 'Why let?', practising: true };
  const p = codeAskPrompt(q);
  assert.match(p, /```swift\nlet a = 1\n```/);
  assert.match(p, /A constant/);
  assert.match(p, /Hint, do not show it/);
  assert.match(codeAskPrompt({ ...q, practising: false }), /can see the code/);
});

test('a question about selected code carries those lines as code', async () => {
  const { askLine } = await import('../src/core/snippets.ts');
  assert.equal(askLine({ question: 'why?', about: 'let a = 1\nlet b = 2', aboutCode: true }),
    'About these lines of the code:\n```\nlet a = 1\nlet b = 2\n```\nQuestion: why?');
  assert.equal(askLine({ question: 'why?', about: 'some  words' }), 'About these words in the steps: "some words"\nQuestion: why?');
});

test('a plan may say it in a table, and the table survives the round trip', async () => {
  const { formatSteps, parseSteps, readSteps } = await import('../src/core/snippets.ts');
  const answer = [
    'Body',
    '| Element | What it carries |',
    '|---|---|',
    '| Lock symbol | sixty-four points across, the accent colour |',
    '| App title | the title text style, the normal text colour |',
  ].join('\n');
  const sections = readSteps(answer);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, 'Body');
  assert.equal(sections[0].bullets.length, 4);
  const written = formatSteps(sections);
  // A row goes in as a row, never as a bullet: a dash in front of it is a broken table.
  assert.ok(written.includes('> | Lock symbol | sixty-four points across, the accent colour |'));
  assert.ok(!written.includes('> - |'));
  assert.deepEqual(parseSteps(written), sections);
});

test('a plan keeps every bullet it was given, not the first three', async () => {
  const { readSteps } = await import('../src/core/snippets.ts');
  const answer = ['Body', ...Array.from({ length: 7 }, (_, i) => `- the ${i + 1}th thing it has to do`)].join('\n');
  assert.equal(readSteps(answer)[0].bullets.length, 7);
});

test('rewriting a plan keeps the figures that were set inside it', async () => {
  const { replaceSteps } = await import('../src/core/snippets.ts');
  const note = [
    '> [!steps] Write it yourself',
    '> **Init**',
    '> - the old line',
    '>',
    '> ![[one.svg]]',
    '>',
    '> **Body**',
    '> - another old line',
    '>',
    '> ![[two.svg]]',
    '',
    '```swift',
    'let a = 1',
    'let b = 2',
    'let c = 3',
    'let d = 4',
    '```',
    '',
  ].join('\n');
  const at = note.indexOf('```swift');
  const out = replaceSteps(note, at, [
    { title: 'Init', bullets: ['a new line'] },
    { title: 'Body', bullets: ['| Element | What it carries |', '|---|---|', '| A thing | a setting |'] },
  ]);
  assert.ok(out.includes('> ![[one.svg]]'), 'the first figure is kept');
  assert.ok(out.includes('> ![[two.svg]]'), 'the second figure is kept');
  assert.ok(out.includes('> - a new line'), 'the new plan is in');
  assert.ok(!out.includes('the old line'), 'the old plan is gone');
  // The figure stays with the part it was drawn for, after that part's own lines.
  assert.ok(out.indexOf('![[one.svg]]') < out.indexOf('**Body**'), 'the first figure stays under Init');
  assert.ok(out.indexOf('| A thing | a setting |') < out.indexOf('![[two.svg]]'), 'the table comes before its figure');
  assert.ok(out.includes('```swift'), 'the code is untouched');
});

test('a table in a plan has a blank line in front of it, or it is drawn as text', () => {
  const out = formatSteps([{ title: 'Body', bullets: ['| Element | What it carries |', '|---|---|', '| Stack | wide spacing |'] }]);
  assert.match(out, /> \*\*Body\*\*\n>\n> \| Element/);
  assert.deepEqual(parseSteps(out)[0].bullets.length, 3);
});

test('a table under a line of words in a callout is drawn as a table, whoever wrote it', async () => {
  const { spaceTables } = await import('../src/core/snippets.ts');
  const note = ['> **Body**', '> | A | B |', '> |---|---|', '> | x | y |', '', '```md', '> **No**', '> | a | b |', '```'].join('\n');
  const out = spaceTables(note);
  assert.match(out, /> \*\*Body\*\*\n>\n> \| A \| B \|\n> \|---\|---\|/);
  assert.ok(out.includes('> **No**\n> | a | b |'), 'a fence is left exactly as it is');
  assert.equal(spaceTables(out), out, 'a table that has its blank line already is left alone');
});

test('a plan opens with its flow, drawn as a tree and kept line for line', () => {
  const answer = [
    'Flow',
    '```text',
    'SceneDelegate',
    '   └─ AppCoordinator(window).start()',
    '          ├─ isOnboarded == true  → Home',
    '```',
    '',
    'Methods',
    '- Write `start`, which picks the first screen. Why: the scene should not decide it.',
  ].join('\n');
  const got = readSteps(answer);
  assert.equal(got[0].title, 'Flow');
  assert.deepEqual(got[0].tree, ['SceneDelegate', '   └─ AppCoordinator(window).start()', '          ├─ isOnboarded == true  → Home']);
  assert.match(got[1].bullets[0], /`start`/);
  const md = formatSteps(got);
  assert.match(md, /> \*\*Flow\*\*\n>\n> ```text\n> SceneDelegate\n>    └─ AppCoordinator/);
  assert.deepEqual(parseSteps(md), got, 'what is written reads back the same');
  // The fence inside the plan is not a snippet, and the code under the plan still is.
  const note = `${md}\n\n\`\`\`swift\nlet a = 1\nlet b = 2\nlet c = 3\nlet d = 4\n\`\`\`\n`;
  const snips = snippetsOf(note);
  assert.equal(snips.length, 1);
  assert.ok(hasSteps(note, snips[0].from));
});

test('a part name written as a heading is read as the name, and a long bullet is not cut mid-word', () => {
  const long = 'Write the method. Why: ' + 'word '.repeat(150);
  const got = readSteps(`## Flow\n\`\`\`text\nA\n  └─ B\n\`\`\`\n\nMethods\n- ${long}`);
  assert.equal(got[0].title, 'Flow');
  assert.ok(!/wor$/.test(got[1].bullets[0]) && got[1].bullets[0].endsWith('.'));
});

test('a tree that came with no name is the flow', () => {
  assert.equal(readSteps('```text\nA\n  └─ B\n```\n\nMethods\n- Write `start`. Why: it begins.')[0].title, 'Flow');
});

test('a bullet says which lines it covers, and the tag survives being read and written', async () => {
  const { lineTag, linesOf, untagged } = await import('../src/core/snippets.ts');
  assert.deepEqual(lineTag('Keep the window. Why: it is reused. (lines 6-7)'), { text: 'Keep the window. Why: it is reused.', from: 6, to: 7 });
  assert.deepEqual(lineTag('Import UIKit. (line 1).'), { text: 'Import UIKit.', from: 1, to: 1 });
  assert.equal(lineTag('No tag here'), null);
  assert.equal(untagged('Body (lines 8-20)'), 'Body');
  assert.equal(linesOf('a\n\nb\nc\n', 2, 3), 'b');
  const long = 'Write it. Why: ' + 'word '.repeat(150) + '(lines 3-4)';
  const got = readSteps(`Methods\n- ${long}`);
  assert.match(got[0].bullets[0], /\(lines 3-4\)$/);
  assert.match(stepsPrompt({ lang: 'swift', code: 'import UIKit\nlet a = 1\n' }), /1\| import UIKit\n2\| let a = 1/);
});

test('a long plain line is a sentence of the story, not the name of a new part', () => {
  const got = readSteps('Methods\n- We write start. (line 3)\nOnce onboarding is done, we swap the root to Home with a fade (lines 5-9)');
  assert.equal(got.length, 1);
  assert.equal(got[0].bullets.length, 2);
  assert.deepEqual(readSteps('Body (lines 8-20)\n| A | B |\n|---|---|\n| x | y |')[0].title, 'Body (lines 8-20)');
});

test('a line of code no step points at is found from the tags', async () => {
  const { uncovered } = await import('../src/core/snippets.ts');
  const code = 'import UIKit\n\nfinal class A {\n    // a note\n    let x = 1\n    var y: Int { 2 }\n}\n';
  assert.deepEqual(uncovered(code, [{ title: 'Class', bullets: ['We write the class. (line 3)', 'We keep x. (line 5)'] }]), [1, 6]);
  assert.deepEqual(uncovered(code, [{ title: 'All', bullets: ['Everything. (lines 1-7)'] }]), []);
  assert.deepEqual(uncovered(code, [{ title: 'Old', bullets: ['A plan from before tags'] }]), [], 'an untagged plan is not judged');
});

test('a key in quotes is a value the plan gives, not code', () => {
  assert.equal(looksLikeCode('Reading it returns the flag saved under the key "isOnboarded". (line 10)'), false);
  assert.equal(looksLikeCode('A stored property called itemCount'), true);
});

test('step ranges join up, so the line numbers run on from one step to the next', async () => {
  const { continuousRanges } = await import('../src/core/snippets.ts');
  assert.deepEqual(continuousRanges([{ from: 1, to: 1 }, { from: 4, to: 6 }, { from: 9, to: 9 }], 12),
    [{ from: 1, to: 1 }, { from: 2, to: 6 }, { from: 7, to: 12 }]);
  assert.deepEqual(continuousRanges([{ from: 3, to: 3 }, { from: 3, to: 5 }], 5), [{ from: 1, to: 3 }, { from: 1, to: 5 }]);
});
