import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHeadings } from '../src/core/headings.ts';
import { isExcluded } from '../src/core/book.ts';
import { buildEditPrompt } from '../src/core/edit.ts';
import {
  cleanId, expandRecords, fieldOf, fieldsUsed, idOfPath, isRecordFile, isRecordPath,
  cssQuoted, hideRules, knowledgeFolder, layOut,
  nameIndex, namesOf, ownerOf, parseMeta, parseRecord, pathOfId, recordRefs, trimBlank,
  type KnowledgeRecord,
} from '../src/core/knowledge.ts';

const WITNESS = `---
id: swift.witness-table
title: Witness tables
aliases: [witness table, protocol witness table]
needs:
  - swift.protocol
related: [swift.some-vs-any]
verified: 2026-12-05
---

# Witness tables

## Definition

A table of function pointers, one per protocol requirement.

## How it works

The caller reads the table, then jumps.

## Example

\`\`\`swift
func a(_ x: any Identifiable) { }
\`\`\`

## Interview line

"any reads a table; some writes the call in."

## To merge

An older wording, kept until it is reconciled.
`;

const record = (over: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({
  id: 'x', title: 'X', path: 'Knowledge/records/x.md', aliases: [], needs: [], related: [],
  verified: '', fields: [{ name: 'Definition', body: 'A thing.' }], meta: {}, ...over,
});

const lookupOf = (...records: KnowledgeRecord[]) => {
  const index = nameIndex(records);
  return (target: string) => index.get(target.trim().toLowerCase());
};

// ── reading a record ───────────────────────────────────────────────────────

test('a record is read as its frontmatter and its fields', () => {
  const r = parseRecord('Knowledge/records/swift.witness-table.md', WITNESS);
  assert.equal(r.id, 'swift.witness-table');
  assert.equal(r.title, 'Witness tables');
  assert.deepEqual(r.aliases, ['witness table', 'protocol witness table']);
  assert.deepEqual(r.needs, ['swift.protocol']);
  assert.deepEqual(r.related, ['swift.some-vs-any']);
  assert.equal(r.verified, '2026-12-05');
  assert.deepEqual(r.fields.map(f => f.name), ['Definition', 'How it works', 'Example', 'Interview line', 'To merge']);
  assert.equal(fieldOf(r, 'definition')?.body, 'A table of function pointers, one per protocol requirement.');
  assert.match(fieldOf(r, 'Example')?.body || '', /^```swift\n/);
});

test('a record with no frontmatter still has an id and a title', () => {
  const r = parseRecord('Knowledge/records/swift.copy-on-write.md', '# Copy on write\n\n## Definition\n\nA buffer shared until it is written to.\n');
  assert.equal(r.id, 'swift.copy-on-write');
  assert.equal(r.title, 'Copy on write');
  assert.equal(fieldOf(r, 'Definition')?.body, 'A buffer shared until it is written to.');
});

test('a heading inside a code fence is not a field', () => {
  const r = parseRecord('Knowledge/records/a.md', '## Definition\n\n```\n## Not a field\n```\n\nstill the definition\n');
  assert.deepEqual(r.fields.map(f => f.name), ['Definition']);
  assert.match(fieldOf(r, 'Definition')?.body || '', /still the definition$/);
});

test('the frontmatter this vault writes is read', () => {
  const meta = parseMeta(['id: a.b', 'aliases: [one, two]', 'needs:', '  - x', '  - y', 'title: "A: b"']);
  assert.equal(meta.id, 'a.b');
  assert.deepEqual(meta.aliases, ['one', 'two']);
  assert.deepEqual(meta.needs, ['x', 'y']);
  assert.equal(meta.title, 'A: b');
});

test('a record answers to its id, its title and its aliases', () => {
  const r = parseRecord('Knowledge/records/swift.witness-table.md', WITNESS);
  assert.deepEqual(namesOf(r), ['swift.witness-table', 'witness tables', 'witness table', 'protocol witness table']);
  const index = nameIndex([r]);
  assert.equal(index.get('witness table')?.id, 'swift.witness-table');
  assert.equal(index.get('swift.witness-table')?.id, 'swift.witness-table');
});

test('ids and paths go back and forth', () => {
  assert.equal(idOfPath('Knowledge/records/swift.witness-table.md'), 'swift.witness-table');
  assert.equal(pathOfId('swift.witness-table'), 'Knowledge/records/swift.witness-table.md');
  assert.ok(isRecordPath('Knowledge/records/a.md'));
  assert.ok(!isRecordPath('1. Swift/016-Structs.md'));
  assert.equal(cleanId('Swift / Witness Table!'), 'swift-witness-table');
  assert.equal(trimBlank('\n\n a \n\n'), ' a ');
});

// ── finding the embeds ─────────────────────────────────────────────────────

test('only embeds that name a record are refs', () => {
  const lookup = lookupOf(record({ id: 'swift.witness-table', aliases: ['witness table'] }));
  const refs = recordRefs(
    '![[swift.witness-table#Definition]]\n\n![[any-vs-some.svg]]\n\nsee ![[witness table]] too\n',
    lookup
  );
  assert.deepEqual(refs.map(r => [r.target, r.field, r.alone]), [
    ['swift.witness-table', 'Definition', true],
    ['witness table', '', false],
  ]);
});

test('an embed inside a code fence is not a ref', () => {
  const lookup = lookupOf(record({ id: 'a' }));
  assert.equal(recordRefs('```\n![[a]]\n```\n', lookup).length, 0);
});

// ── putting the record's words in ──────────────────────────────────────────

test('a field embed puts the words on the page, with no heading of its own', () => {
  const r = parseRecord('Knowledge/records/swift.witness-table.md', WITNESS);
  const out = expandRecords('### Witness tables\n\n![[swift.witness-table#Definition]]\n\nIn this app it matters because.\n', lookupOf(r));
  assert.equal(out.text, '### Witness tables\n\nA table of function pointers, one per protocol requirement.\n\nIn this app it matters because.\n');
  assert.deepEqual(out.used, ['swift.witness-table']);
  assert.deepEqual(out.missing, []);
  assert.deepEqual(out.spans, [{ id: 'swift.witness-table', field: 'Definition', from: 2, to: 2 }]);
});

test('the note reads as one note: its headings are its own plus the record\'s', () => {
  const r = parseRecord('Knowledge/records/swift.witness-table.md', WITNESS);
  const out = expandRecords('## Dispatch\n\n![[swift.witness-table]]\n', lookupOf(r));
  // Laid out one level under the heading it sits beneath, and `To merge` is left behind.
  assert.deepEqual(parseHeadings(out.text).map(h => [h.level, h.text]), [
    [2, 'Dispatch'], [3, 'Definition'], [3, 'How it works'], [3, 'Example'], [3, 'Interview line'],
  ]);
  assert.deepEqual(fieldsUsed(out.spans).get('swift.witness-table'), ['Definition', 'How it works', 'Example', 'Interview line']);
});

test('nothing is dropped: a record or field that is not there stays on the page', () => {
  const r = parseRecord('Knowledge/records/a.md', '## Definition\n\nA thing.\n');
  const out = expandRecords('![[a#Nowhere]]\n\n![[a#Definition]]\n', lookupOf(r));
  assert.equal(out.text, '![[a#Nowhere]]\n\nA thing.\n');
  assert.deepEqual(out.missing.map(m => m.raw), ['![[a#Nowhere]]']);
});

test('an empty field is treated as not there', () => {
  const r = record({ id: 'a', fields: [{ name: 'Definition', body: '' }] });
  const out = expandRecords('![[a#Definition]]\n', lookupOf(r));
  assert.equal(out.text, '![[a#Definition]]\n');
  assert.equal(out.missing.length, 1);
});

test('an embed written inside a sentence is left as a link', () => {
  const r = record({ id: 'a' });
  const out = expandRecords('As ![[a#Definition]] says.\n', lookupOf(r));
  assert.equal(out.text, 'As ![[a#Definition]] says.\n');
  assert.deepEqual(out.spans, []);
});

test('a record inside a record is laid out too', () => {
  const inner = record({ id: 'inner', fields: [{ name: 'Definition', body: 'The inner words.' }] });
  const outer = record({ id: 'outer', fields: [{ name: 'Definition', body: 'Before.\n\n![[inner#Definition]]\n\nAfter.' }] });
  const out = expandRecords('![[outer#Definition]]\n', lookupOf(inner, outer));
  assert.equal(out.text, 'Before.\n\nThe inner words.\n\nAfter.\n');
  assert.deepEqual(out.used.sort(), ['inner', 'outer']);
});

test('a record that holds itself is written once and then left alone', () => {
  const loop = record({ id: 'loop', fields: [{ name: 'Definition', body: 'Round.\n\n![[loop#Definition]]' }] });
  const out = expandRecords('![[loop#Definition]]\n', lookupOf(loop));
  assert.equal(out.text, 'Round.\n\n![[loop#Definition]]\n');
  assert.equal(out.missing.length, 1);
});

test('an embed inside a code fence is left as written', () => {
  const r = record({ id: 'a' });
  const out = expandRecords('````\n![[a#Definition]]\n````\n', lookupOf(r));
  assert.equal(out.text, '````\n![[a#Definition]]\n````\n');
});

test('a whole record lays its fields out at a sensible level with no heading above', () => {
  const r = record({ id: 'a', fields: [{ name: 'Definition', body: 'A thing.' }] });
  assert.deepEqual(layOut(r, 3), [{ field: 'Definition', text: '### Definition\n\nA thing.' }]);
  const out = expandRecords('![[a]]\n', lookupOf(r));
  assert.equal(out.text, '## Definition\n\nA thing.\n');
});

// ── who owns what ──────────────────────────────────────────────────────────

test('a section whose words all come from a record is shared whole', () => {
  const r = parseRecord('Knowledge/records/swift.witness-table.md', WITNESS);
  const out = expandRecords('## Dispatch\n\n![[swift.witness-table#Definition]]\n\n## Next\n\nMine.\n', lookupOf(r));
  const lines = out.text.split('\n');
  const hs = parseHeadings(out.text);
  assert.deepEqual(ownerOf(out.spans, hs, 0, lines), { id: 'swift.witness-table', field: 'Definition', whole: true });
  assert.equal(ownerOf(out.spans, hs, 1, lines), null);
});

test('a section with words of its own as well is only partly shared', () => {
  const r = record({ id: 'a' });
  const out = expandRecords('## Dispatch\n\n![[a#Definition]]\n\nAnd in this app it bites here.\n', lookupOf(r));
  const owner = ownerOf(out.spans, parseHeadings(out.text), 0, out.text.split('\n'));
  assert.deepEqual(owner, { id: 'a', field: 'Definition', whole: false });
});

test('a note with no records has no owners', () => {
  const out = expandRecords('## Mine\n\nAll my own words.\n', () => undefined);
  assert.deepEqual(out.spans, []);
  assert.equal(ownerOf(out.spans, parseHeadings(out.text), 0, out.text.split('\n')), null);
  assert.equal(out.text, '## Mine\n\nAll my own words.\n');
});

// ── how the rest of the plugin sees it ─────────────────────────────────────

test('no book holds the knowledge base', () => {
  const config = { exclude: [], alwaysSkip: ['CLAUDE.md'], knowledge: 'Knowledge' };
  assert.ok(isExcluded('Knowledge/records/swift.witness-table.md', config));
  assert.ok(isExcluded('Knowledge/README.md', config));
  assert.ok(!isExcluded('1. Swift/016-Structs.md', config));
  // Off, the folder is a book like any other.
  assert.ok(!isExcluded('Knowledge/README.md', { exclude: [], alwaysSkip: [], knowledge: '' }));
});

test('a record file is a record; the base\'s own pages are not', () => {
  assert.ok(isRecordFile('Knowledge/records/a.md'));
  assert.ok(!isRecordFile('Knowledge/README.md'));
  assert.ok(!isRecordFile('Knowledge/records/a.png'));
  // Both are in the base, so neither belongs to a book.
  assert.ok(isRecordPath('Knowledge/README.md'));
});

test('the shared words go to the model as the record\'s, to read and not to rewrite', () => {
  const prompt = buildEditPrompt('1. Swift/016.md', 'Witness tables', '## Witness tables\n\n![[a#Definition]]\n', 'make it shorter', [], {
    shared: '![[a#Definition]] is record `a`, field "Definition":\n"""\nA thing.\n"""',
  });
  assert.match(prompt, /Never put them in `find`/);
  assert.match(prompt, /A thing\./);
  // Not sent again when the session already has the note as it is.
  const second = buildEditPrompt('1. Swift/016.md', 'Witness tables', '', 'now do', [], { unchanged: true });
  assert.ok(!second.includes('Never put them in `find`'));
});

test('the records folder is the new name, and an old vault keeps the one it has', () => {
  const only = (...there: string[]) => (path: string) => there.includes(path);

  // A fresh vault, and one already renamed.
  assert.equal(knowledgeFolder(undefined, only()), 'Knowledge');
  assert.equal(knowledgeFolder(undefined, only('Knowledge')), 'Knowledge');

  // A vault that never renamed: nothing is lost.
  assert.equal(knowledgeFolder(undefined, only('00. Knowledge')), '00. Knowledge');

  // Both there: the new one wins, so a half-finished rename does not read the stale copy.
  assert.equal(knowledgeFolder(undefined, only('Knowledge', '00. Knowledge')), 'Knowledge');

  // An explicit setting always wins, and an empty one turns records off.
  assert.equal(knowledgeFolder('Elsewhere', only('00. Knowledge')), 'Elsewhere');
  assert.equal(knowledgeFolder('', only('Knowledge')), '');
});

test('the records folder is hidden by name, quotes and all', () => {
  const rules = hideRules('Knowledge');
  assert.match(rules, /\.nav-folder-title\[data-path="Knowledge"\]/);
  assert.match(rules, /\.nav-file-title\[data-path="Knowledge\.md"\]/);
  assert.match(rules, /display: none/);
  // No folder, no rule: records are off, so there is nothing to hide.
  assert.equal(hideRules(''), '');
  // A name with a quote in it cannot end the selector early.
  assert.equal(cssQuoted('a"b\\c'), '"a\\"b\\\\c"');
  assert.match(hideRules('My "notes"'), /data-path="My \\"notes\\""/);
});
