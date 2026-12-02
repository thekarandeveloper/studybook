// Animated diagrams: what a note says is read, checked, and turned into steps. A block
// that is wrong says so rather than drawing something misleading.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoSteps, blurbs, parseScene, runtime, stateAt, DEFAULT_HOLD } from '../src/core/anim.ts';

const three = JSON.stringify({
  title: 'How the tax is worked out',
  nodes: [
    { id: 'a', at: [1, 1], text: 'Gross salary' },
    { id: 'b', at: [2, 1], text: 'minus 75,000', kind: 'op' },
    { id: 'c', at: [3, 1], text: 'Taxable', kind: 'out' },
  ],
  links: [['a', 'b', 'standard deduction'], ['b', 'c']],
});

test('a scene is read: its grid, its nodes, its wires', () => {
  const { scene } = parseScene(three);
  assert.equal(scene?.cols, 3);
  assert.equal(scene?.rows, 1);
  assert.equal(scene?.nodes[1].kind, 'op');
  assert.equal(scene?.links[0].id, 'a>b');
  assert.equal(scene?.links[0].label, 'standard deduction');
});

test('no steps given: it builds itself, one thing at a time', () => {
  const { scene } = parseScene(three);
  assert.equal(scene?.steps.length, 3);
  assert.deepEqual(scene?.steps[1].on, ['a', 'a>b', 'b']);
  assert.deepEqual(scene?.steps[2].on, ['a', 'a>b', 'b', 'b>c', 'c']);
});

test('a step naming something that is not there names nothing', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 1], text: 'A' }],
    steps: [{ say: 'only a', on: ['a', 'ghost', 'a>ghost'] }],
  }));
  assert.deepEqual(scene?.steps[0].on, ['a']);
});

test('an arrow written with -> is the same arrow', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 1], text: 'A' }, { id: 'b', at: [2, 1], text: 'B' }],
    links: [['a', 'b']],
    steps: [{ say: 'both', on: ['a', 'a -> b', 'b'] }],
  }));
  assert.deepEqual(scene?.steps[0].on, ['a', 'a>b', 'b']);
});

test('what has only just arrived is known, so it can be shown arriving', () => {
  const { scene } = parseScene(three);
  const s = stateAt(scene!, 1);
  assert.deepEqual([...s.fresh].sort(), ['a>b', 'b']);
  assert.equal(s.on.has('a'), true);
});

test('a link that goes back along the row is drawn round, not through', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 1], text: 'A' }, { id: 'b', at: [2, 1], text: 'B' }],
    links: [['b', 'a']],
  }));
  assert.equal(scene?.links[0].back, true);
});

test('straight up its own column is not a link that goes back', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 2], text: 'A' }, { id: 'b', at: [1, 1], text: 'B' }],
    links: [['a', 'b']],
  }));
  assert.equal(scene?.links[0].back, false);
});

test('a block that is wrong says what is wrong with it', () => {
  assert.match(parseScene('{nope}').error, /not valid JSON/);
  assert.match(parseScene('{"nodes":[]}').error, /at least one node/);
  assert.match(parseScene('{"nodes":[{"id":"a"},{"id":"a"}]}').error, /two nodes are called/);
  assert.match(parseScene('{"nodes":[{"id":"a"}],"links":[["a","z"]]}').error, /not there/);
  const many = { nodes: Array.from({ length: 30 }, (_, i) => ({ id: `n${i}` })) };
  assert.match(parseScene(JSON.stringify(many)).error, /more than a page can hold/);
});

test('every step holds long enough to be read', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 1], text: 'A' }],
    steps: [{ say: 'x', on: ['a'], hold: 10 }],
  }));
  assert.equal(scene?.steps[0].hold, 600);
  assert.equal(runtime(parseScene(three).scene!), DEFAULT_HOLD * 3);
});

test('auto steps put the wire in before the box it reaches', () => {
  const nodes = [
    { id: 'a', col: 1, row: 1, text: 'A', kind: 'in' as const, say: '' },
    { id: 'b', col: 2, row: 1, text: 'B', kind: 'in' as const, say: '' },
  ];
  const links = [{ id: 'a>b', from: 'a', to: 'b', label: '', back: false }];
  const steps = autoSteps(nodes, links);
  assert.deepEqual(steps.map(s => s.on), [['a'], ['a', 'a>b', 'b']]);
});

test('a box says the line of the step it arrives in, unless it says its own', () => {
  const { scene } = parseScene(JSON.stringify({
    nodes: [{ id: 'a', at: [1, 1], text: 'A' }, { id: 'b', at: [2, 1], text: 'B', say: 'its own line' }],
    links: [['a', 'b']],
    steps: [{ say: 'first this', on: ['a'] }, { say: 'then that', on: ['a', 'a>b', 'b'] }],
  }));
  const said = blurbs(scene!);
  assert.equal(said.get('a'), 'first this');
  assert.equal(said.get('b'), 'its own line');
});
