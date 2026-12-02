// Undo and redo: every step comes back exactly, in order, and typing is one step.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History, type Data } from '../src/core/history.ts';

const fresh = (): Data => ({ annotations: {}, ink: {}, tasks: {}, progress: {} });

// One change made the way the plugin makes it: snapshot, change, record.
function act(h: History, data: Data, store: keyof Data, path: string, fn: () => void, label = 'x', key?: string, now?: number) {
  const changes = h.snapshot(data, store, [path]);
  fn();
  h.record(data, label, changes, key, now);
}

test('undo takes back a highlight, redo puts it back', () => {
  const h = new History(), d = fresh();
  act(h, d, 'annotations', 'a.md', () => { d.annotations['a.md'] = [{ id: '1' }]; }, 'highlight');
  assert.deepEqual(d.annotations['a.md'], [{ id: '1' }]);
  assert.equal(h.undo(d)?.label, 'highlight');
  assert.equal(d.annotations['a.md'], undefined);
  h.redo(d);
  assert.deepEqual(d.annotations['a.md'], [{ id: '1' }]);
});

test('steps come back in order, and a new step ends the redo', () => {
  const h = new History(), d = fresh();
  act(h, d, 'ink', 'a.md', () => { d.ink['a.md'] = ['p1']; });
  act(h, d, 'ink', 'a.md', () => { d.ink['a.md'] = ['p1', 'p2']; });
  act(h, d, 'ink', 'a.md', () => { d.ink['a.md'] = ['p2']; }); // an erase
  h.undo(d);
  assert.deepEqual(d.ink['a.md'], ['p1', 'p2']);
  h.undo(d);
  assert.deepEqual(d.ink['a.md'], ['p1']);
  h.redo(d);
  assert.deepEqual(d.ink['a.md'], ['p1', 'p2']);
  act(h, d, 'ink', 'a.md', () => { d.ink['a.md'] = []; });
  assert.equal(h.canRedo(), false);
});

test('a step that touches several notes comes back as one', () => {
  const h = new History(), d = fresh();
  const changes = h.snapshot(d, 'progress', ['a.md', 'b.md']);
  d.progress['a.md'] = { done: ['x'] };
  d.progress['b.md'] = { done: ['y'] };
  h.record(d, 'ticks', changes);
  h.undo(d);
  assert.deepEqual(d.progress, {});
});

test('typing into one note, saved as it goes, undoes in one step', () => {
  const h = new History(), d = fresh();
  d.annotations['a.md'] = [{ id: '1', note: '' }];
  let t = 1000;
  for (const text of ['h', 'he', 'hel', 'hello']) {
    act(h, d, 'annotations', 'a.md', () => { (d.annotations['a.md'] as any)[0].note = text; }, 'note', 'note:1', (t += 300));
  }
  h.undo(d);
  assert.equal((d.annotations['a.md'] as any)[0].note, '');
  assert.equal(h.canUndo(), false);
});

test('a change that changed nothing is not a step; the change is a copy, not a reference', () => {
  const h = new History(), d = fresh();
  act(h, d, 'tasks', 'a.md', () => {});
  assert.equal(h.canUndo(), false);
  const list = [{ id: '1' }];
  act(h, d, 'annotations', 'a.md', () => { d.annotations['a.md'] = list; });
  list.push({ id: '2' }); // a later change made in place
  h.undo(d);
  h.redo(d);
  assert.deepEqual(d.annotations['a.md'], [{ id: '1' }]);
});

test('each step keeps where it was made; a look ahead does not take it', () => {
  const h = new History(), d = fresh();
  const at = (where: unknown) => { const c = h.snapshot(d, 'ink', ['a.md']); d.ink['a.md'] = [...((d.ink['a.md'] as string[]) || []), 'x']; h.record(d, 'Drawing', c, undefined, Date.now(), where); };
  at({ id: 'a.md', local: 0 });
  at({ id: 'a.md', local: 3 });
  assert.deepEqual(h.nextUndo()?.where, { id: 'a.md', local: 3 });
  assert.equal(h.canUndo(), true);
  h.undo(d);
  assert.deepEqual(h.nextUndo()?.where, { id: 'a.md', local: 0 });
  assert.deepEqual(h.nextRedo()?.where, { id: 'a.md', local: 3 });
});
