import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newFolds, isFolded, toggleFold, setRevise, reachOf, anyFolded, clearFolds, foldTag } from '../src/core/folds.ts';

test('nothing is folded to begin with', () => {
  const f = newFolds();
  assert.equal(isFolded(f, 'a.md', 'what'), false);
  assert.equal(anyFolded(f), false);
  assert.equal(reachOf(f), 'section');
});

test('the chevron folds and unfolds one heading', () => {
  const f = newFolds();
  assert.equal(toggleFold(f, 'a.md', 'what'), true);
  assert.equal(isFolded(f, 'a.md', 'what'), true);
  assert.equal(isFolded(f, 'a.md', 'trap'), false, 'its neighbour is untouched');
  assert.equal(isFolded(f, 'b.md', 'what'), false, 'the same heading in another note is untouched');
  assert.equal(toggleFold(f, 'a.md', 'what'), false);
  assert.equal(isFolded(f, 'a.md', 'what'), false);
});

test('revise mode folds everything, and the chevron then opens one', () => {
  const f = newFolds();
  setRevise(f, true, 'all');
  assert.equal(isFolded(f, 'a.md', 'anything at all'), true);
  assert.equal(reachOf(f), 'own', 'a fold stops at the next heading, so every question stays in view');
  assert.equal(toggleFold(f, 'a.md', 'what'), false);
  assert.equal(isFolded(f, 'a.md', 'what'), false);
  assert.equal(isFolded(f, 'a.md', 'trap'), true);
});

test('leaving revise mode gives back the folds made by hand', () => {
  const f = newFolds();
  toggleFold(f, 'a.md', 'trap');
  setRevise(f, true);
  toggleFold(f, 'a.md', 'what');            // opened while revising
  setRevise(f, false);
  assert.equal(isFolded(f, 'a.md', 'trap'), true, 'the hand fold is still there');
  assert.equal(isFolded(f, 'a.md', 'what'), false);
});

test('revise mode starts folded again each time it is turned on', () => {
  const f = newFolds();
  setRevise(f, true, 'all');
  toggleFold(f, 'a.md', 'what');
  setRevise(f, false);
  setRevise(f, true, 'all');
  assert.equal(isFolded(f, 'a.md', 'what'), true);
});

test('the revising most reached for closes what is ticked and leaves the rest open', () => {
  const f = newFolds();
  setRevise(f, true);                          // 'done' is where it starts
  assert.equal(isFolded(f, 'a.md', 'learnt', true), true);
  assert.equal(isFolded(f, 'a.md', 'still to learn', false), false, 'what is left to learn stays in front of you');
  // The chevron still works both ways while revising, and neither way leaks out of it.
  assert.equal(toggleFold(f, 'a.md', 'still to learn'), true);
  assert.equal(isFolded(f, 'a.md', 'still to learn', false), true);
  assert.equal(toggleFold(f, 'a.md', 'learnt', true), false);
  assert.equal(isFolded(f, 'a.md', 'learnt', true), false);
  setRevise(f, false);
  assert.equal(anyFolded(f), false, 'nothing was folded by hand outside revise mode');
});

test('a note is counted again when revising hides something different', () => {
  const f = newFolds();
  const keys = ['one', 'two'];
  const done = (k: string) => k === 'one';
  const plain = foldTag(f, 'a.md', keys, done);
  setRevise(f, true);
  const ticked = foldTag(f, 'a.md', keys, done);
  setRevise(f, true, 'all');
  const every = foldTag(f, 'a.md', keys, done);
  assert.notEqual(plain, ticked);
  assert.notEqual(ticked, every);
});

test('clearing folds, one note or all of them', () => {
  const f = newFolds();
  toggleFold(f, 'a.md', 'what');
  toggleFold(f, 'b.md', 'what');
  clearFolds(f, 'a.md');
  assert.equal(isFolded(f, 'a.md', 'what'), false);
  assert.equal(isFolded(f, 'b.md', 'what'), true);
  clearFolds(f);
  assert.equal(anyFolded(f), false);
});

test('the page-count tag tells folded notes apart from unfolded ones', () => {
  const f = newFolds();
  const keys = ['what', 'when', 'trap'];
  assert.equal(foldTag(f, 'a.md', keys), '', 'unfolded notes keep the page count they had');

  toggleFold(f, 'a.md', 'what');
  const one = foldTag(f, 'a.md', keys);
  assert.notEqual(one, '');
  assert.equal(foldTag(f, 'b.md', keys), '', 'another note is not affected');

  toggleFold(f, 'a.md', 'trap');
  assert.notEqual(foldTag(f, 'a.md', keys), one, 'a second fold is a different count again');

  setRevise(f, true);
  assert.notEqual(foldTag(f, 'a.md', keys), '', 'revise mode is never the unfolded count');
  assert.notEqual(foldTag(f, 'a.md', keys), one);
});

test('a heading that no longer exists is left out of the tag', () => {
  const f = newFolds();
  toggleFold(f, 'a.md', 'gone');
  assert.equal(foldTag(f, 'a.md', ['what']), '', 'the fold is for a heading this note does not have');
});
