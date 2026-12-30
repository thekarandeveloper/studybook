import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatten, outline, sketch } from '../src/core/sketch.ts';

const nums = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
const shape = (o: Record<string, string>) => (a: string) => o[a] ?? null;
const box = (d: string) => { const n = nums(d), x = n.filter((_, i) => i % 2 === 0), y = n.filter((_, i) => i % 2 === 1); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };

test('a box is bent a little and stays closed, the same each time', () => {
  const d = outline('rect', shape({ x: '10', y: '20', width: '100', height: '40' }))!;
  const s = sketch(d, 3)!;
  assert.equal(s, sketch(d, 3));
  assert.notEqual(s, sketch(d, 4));
  assert.match(s, /^M[^MZ]+Z$/);
  box(s).forEach((v, i) => assert.ok(Math.abs(v - [10, 20, 110, 60][i]) <= 1.2));
});

test('an arrow ends exactly where it did', () => {
  const s = nums(sketch('M5,5C40,5,60,80,120,80', 1)!);
  assert.deepEqual(s.slice(0, 2), [5, 5]);
  assert.deepEqual(s.slice(-2), [120, 80]);
});

test('every way a path is written is read', () => {
  const end = (d: string) => { const l = flatten(d)!; return l[l.length - 1].pts.at(-1)!.map(Math.round); };
  assert.deepEqual(end('M0 0l10 0 0 10'), [10, 10]);
  assert.deepEqual(end('m5 5h10v10H0V0z'), [5, 5]);
  assert.deepEqual(end('M0 0Q10 0 10 10T20 20S30 30 40 40'), [40, 40]);
  assert.deepEqual(end('M0-5a5 5 0 01.5 10'), [1, 5]);
  assert.equal(flatten('M0 0L10 0M20 0L30 0')!.length, 2);
  // a circle stays round and its own size
  const c = flatten(outline('circle', shape({ cx: '50', cy: '50', r: '20' }))!)![0];
  for (const [x, y] of c.pts) assert.ok(Math.abs(Math.hypot(x - 50, y - 50) - 20) < 0.01);
});

test('what cannot be read is left alone', () => {
  for (const d of ['', 'none', 'L5 5', 'M0 0L', 'M0 0Z 5 5']) assert.equal(sketch(d), null);
  assert.equal(outline('rect', shape({ width: '100%', height: '100%' })), null);
  assert.equal(outline('text', shape({})), null);
});
