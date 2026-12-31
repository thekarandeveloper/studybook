import test from 'node:test';
import assert from 'node:assert/strict';
import { keyHeadings, parseHeadings } from '../src/core/headings.ts';
import { setHeading, type Progress } from '../src/core/progress.ts';
import { isFresh, isTwice, known, look, revise, since, toRevise } from '../src/core/revise.ts';

const DAY = 86_400_000, HOUR = 3_600_000;
const NOW = 100 * DAY;
const hs = keyHeadings(parseHeadings('# Swift\n## Types\n### Structs\n### Enums\n## Actors\n'));
const P = 'Swift/01.md';
const at = (key: string) => hs.findIndex(h => h.key === key);

test('what is known fades with days, falls with every look, and rises when revised', () => {
  const m = { t: NOW, o: 0 };
  const fresh = known(m, NOW);
  assert.ok(known(m, NOW + 7 * DAY) < fresh && known(m, NOW + 30 * DAY) < known(m, NOW + 7 * DAY));
  const once = known({ ...m, l: [NOW] }, NOW), twice = known({ ...m, l: [NOW, NOW + 1] }, NOW + 1);
  assert.ok(once < fresh && twice < once);
  const later = NOW + 10 * DAY;
  const byHeart = known({ ...m, r: [later] }, later), looked = known({ ...m, l: [later - 1], r: [later] }, later);
  assert.ok(byHeart > known(m, later) && looked > known({ ...m, l: [later - 1] }, later));
  assert.ok(byHeart > looked, 'known without looking counts for more');
  // Revised, it also lasts longer.
  assert.ok(known({ ...m, r: [NOW] }, NOW + 14 * DAY) / known({ ...m, r: [NOW] }, NOW) > known(m, NOW + 14 * DAY) / fresh);
  assert.ok(known({ ...m, l: Array(20).fill(NOW) }, NOW + 900 * DAY) > 0);
});

test('two presses in a moment are one look, and only a ticked topic can be looked up', () => {
  const p: Progress = { [P]: { actors: { t: NOW, o: 4 } } };
  look(p, P, 'actors', NOW); look(p, P, 'actors', NOW + 500); look(p, P, 'actors', NOW + 60_000);
  assert.equal(p[P].actors.l?.length, 2);
  look(p, P, 'types', NOW);
  assert.equal(p[P].types, undefined);
});

test('a session ends at a long pause, and the last two are counted', () => {
  const t = [NOW, NOW - HOUR, NOW - 9 * HOUR, NOW - 10 * HOUR, NOW - 3 * DAY];
  assert.equal(since('sessions', t, NOW), NOW - 10 * HOUR);
  assert.equal(since('sessions', [NOW, NOW - HOUR], NOW), NOW - HOUR);
  assert.equal(since('sessions', [], NOW), 0);
  assert.equal(since('week', t, NOW), NOW - 7 * DAY);
});

test('the list holds the topics, not the headings that only hold them', () => {
  const p: Progress = {};
  setHeading(p, P, hs, at('types'), true, NOW);
  setHeading(p, P, hs, at('actors'), true, NOW - 5 * DAY);
  setHeading(p, P, hs, at('swift'), true, NOW - 90 * DAY);
  const names = (span: 'sessions' | 'week' | 'month') => toRevise(p, [{ path: P, headings: hs }], span, NOW).flatMap(g => g.topics.map(t => t.text));
  assert.deepEqual(names('week'), ['Structs', 'Enums', 'Actors']);
  // A note with no headings is one topic of its own.
  const whole = toRevise({ 'a.md': { '': { t: NOW, o: 0 } } }, [{ path: 'a.md', headings: [] }], 'week', NOW);
  assert.deepEqual(whole[0].topics.map(t => [t.key, t.index]), [['', -1]]);
});

test('ticking a heading again does not make what is under it new', () => {
  const p: Progress = {};
  setHeading(p, P, hs, at('structs'), true, NOW - 9 * DAY);
  revise(p, P, hs, 'structs', true, NOW - 8 * DAY);
  setHeading(p, P, hs, at('types'), true, NOW);
  assert.equal(p[P].structs.t, NOW - 9 * DAY);
  assert.equal(p[P].structs.r?.length, 1);
});

test('the heading over topics is revised with the last of them, and taken back with any', () => {
  const p: Progress = {};
  setHeading(p, P, hs, at('types'), true, NOW);
  revise(p, P, hs, 'structs', true, NOW + 1);
  assert.equal(isTwice(p[P].types), false);
  revise(p, P, hs, 'enums', true, NOW + 2);
  assert.equal(isTwice(p[P].types), true);
  revise(p, P, hs, 'structs', false, NOW + 3);
  assert.deepEqual([isTwice(p[P].structs), isTwice(p[P].enums), isTwice(p[P].types)], [false, true, false]);
  assert.deepEqual(p[P].structs, { t: NOW, o: at('structs') });
});

test('a revision holds for longer each time, and then the topic is asked for again', () => {
  const m = { t: NOW, o: 0, r: [NOW] };
  assert.equal(isFresh(m, NOW + 2 * DAY), true);
  assert.equal(isFresh(m, NOW + 4 * DAY), false);
  assert.equal(isTwice(m), true);
  assert.equal(isFresh({ ...m, r: [NOW - 9 * DAY, NOW] }, NOW + 4 * DAY), true);
});
