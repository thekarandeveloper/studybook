import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remapMoved } from '../src/core/remap.ts';

test('a note moved to another folder is found again by its name', () => {
  const moves = remapMoved(['1. Language and Memory/014-Optionals.md'], ['1. Swift/014-Optionals.md']);
  assert.deepEqual(moves, [{ from: '1. Language and Memory/014-Optionals.md', to: '1. Swift/014-Optionals.md' }]);
});

test('notes that did not move are left alone', () => {
  assert.deepEqual(remapMoved(['1. Swift/014-Optionals.md'], ['1. Swift/014-Optionals.md', '1. Swift/other.md']), []);
});

test('a name in two places is too risky to guess', () => {
  assert.deepEqual(remapMoved(['old/README.md'], ['a/README.md', 'b/README.md']), []);
});

test('a renumbered note is recognised by the rest of its name', () => {
  const moves = remapMoved(['1. Language and Memory/014-Optionals.md'], ['1. Swift/012-Optionals.md']);
  assert.deepEqual(moves, [{ from: '1. Language and Memory/014-Optionals.md', to: '1. Swift/012-Optionals.md' }]);
});

test('the name itself wins over the renumbered match', () => {
  const moves = remapMoved(['old/014-Optionals.md'], ['a/014-Optionals.md', 'b/012-Optionals.md']);
  assert.deepEqual(moves, [{ from: 'old/014-Optionals.md', to: 'a/014-Optionals.md' }]);
});

test('two notes that differ only by number are too risky to guess', () => {
  assert.deepEqual(remapMoved(['old/014-Optionals.md'], ['a/012-Optionals.md', 'b/099-Optionals.md']), []);
});

test('a note that is really gone stays gone', () => {
  assert.deepEqual(remapMoved(['old/deleted.md'], ['a/something-else.md']), []);
});

test('a note already marked at its new path is still offered the stranded marks', () => {
  // Whether they fit is settled per store by the caller: ticks at the new path do not stop
  // highlights stranded at the old one from coming back.
  const saved = ['old/014-Optionals.md', 'new/014-Optionals.md'];
  assert.deepEqual(remapMoved(saved, ['new/014-Optionals.md']), [
    { from: 'old/014-Optionals.md', to: 'new/014-Optionals.md' },
  ]);
});

test('two stranded notes of the same name claim one target each, never the same one', () => {
  const moves = remapMoved(['a/x.md', 'b/x.md'], ['c/x.md']);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].to, 'c/x.md');
});

test('a whole folder rename comes back together', () => {
  const saved = ['0. Resume/0.1 Introduction.md', '0. Resume/0.4 Infosys.md'];
  const vault = ['0. About Karan/0.1 Introduction.md', '0. About Karan/0.4 Infosys.md'];
  assert.deepEqual(remapMoved(saved, vault).map(m => m.to), vault);
});

import { mergeLists, mergeMaps } from '../src/core/remap.ts';

test('two sets of highlights join, and the ones already there come first', () => {
  const keep = [{ id: 'a' }, { id: 'b' }];
  const add = [{ id: 'b' }, { id: 'c' }];
  assert.deepEqual(mergeLists(keep, add), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
});

test('a merge never changes an item that is already there', () => {
  const keep = [{ id: 'a', note: 'mine' }];
  const add = [{ id: 'a', note: 'stranded' }];
  assert.deepEqual(mergeLists(keep, add), [{ id: 'a', note: 'mine' }]);
});

test('ticks join by heading, and the newer path wins a clash', () => {
  assert.deepEqual(
    mergeMaps({ what: { t: 2, o: 0 } }, { what: { t: 1, o: 0 }, trap: { t: 1, o: 1 } }),
    { what: { t: 2, o: 0 }, trap: { t: 1, o: 1 } },
  );
});

test('merging with nothing gives back what was there', () => {
  assert.deepEqual(mergeMaps({ a: 1 }, {}), { a: 1 });
  assert.deepEqual(mergeLists([{ id: 'a' }], []), [{ id: 'a' }]);
});
