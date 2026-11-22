// Ink stays with its paragraph, and draws as a hand would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowPaths, findBlock, penPath, sample, thin } from '../src/core/ink.ts';
import { renameAnnotations } from '../src/core/anchors.ts';

test('ink finds its paragraph by its first words, nearest its old place', () => {
  const blocks = ['Intro text here', 'The state lives outside', 'Code', 'The state lives outside'];
  assert.equal(findBlock(blocks, { i: 3, q: 'The state lives outside' }), 3);
  assert.equal(findBlock(blocks, { i: 0, q: 'The state lives outside' }), 1);
  // A paragraph added above: the words are found one block lower.
  assert.equal(findBlock(['New line', ...blocks], { i: 1, q: 'The state lives outside' }), 2);
  // The words changed: the old place, while there is one.
  assert.equal(findBlock(blocks, { i: 2, q: 'gone' }), 2);
  assert.equal(findBlock(blocks, { i: 9, q: 'gone' }), -1);
  assert.equal(sample('  A   long\nparagraph  '), 'A long paragraph');
});

test('strokes are thinned and drawn as smooth curves', () => {
  const pts = [0, 0, 0.01, 0.01, 1, 1, 2, 1.5, 3, 1.5];
  const t = thin(pts);
  assert.deepEqual(t, [0, 0, 1, 1, 2, 1.5, 3, 1.5]);
  assert.match(penPath(t), /^M0,0 Q1,1 1\.5,1\.25 Q2,1\.5 2\.5,1\.5 L3,1\.5$/);
  assert.match(penPath([1, 1]), /^M1,1 L1\.01,1$/, 'a tap is a dot');
});

test('an arrow bows a little and its head points along its end', () => {
  const { shaft, head } = arrowPaths(0, 0, 10, 0);
  assert.match(shaft, /^M0,0 Q5,0\.5 10,0$/);
  const nums = head.match(/-?[\d.]+/g)!.map(Number);
  assert.equal(nums[2], 10);
  assert.ok(nums[0] < 10 && nums[4] < 10, 'both strokes of the head come back from the tip');
});

test('ink follows a renamed note like highlights do', () => {
  const all = { 'a/x.md': [{ id: '1' }] };
  renameAnnotations(all as never, 'a', 'b');
  assert.ok((all as Record<string, unknown>)['b/x.md']);
});

import { mermaidSources, turnFlowchart } from '../src/core/diagrams.ts';

test('a cramped flowchart can be turned the other way', () => {
  assert.equal(turnFlowchart('flowchart TD\n  A --> B'), 'flowchart LR\n  A --> B');
  assert.equal(turnFlowchart('graph LR\nA-->B'), 'graph TD\nA-->B');
  assert.equal(turnFlowchart('sequenceDiagram\nA->>B: hi'), null, 'only flowcharts have a direction to turn');
  assert.deepEqual(mermaidSources('x\n```mermaid\nflowchart TD\nA-->B\n```\ny\n~~~mermaid\ngraph LR\n~~~'), ['flowchart TD\nA-->B\n', 'graph LR\n']);
});
