import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shelfPlan, whyThere, type ShelfBook } from '../src/core/market/shelf.ts';
import type { Market, SkillStat, TopicRef } from '../src/core/market/insight.ts';
import { cleanTitle, roleOf } from '../src/core/market/jobs.ts';
import { readHn } from '../src/core/market/sources.ts';

const skill = (id: string, group: string, score: number, topics: TopicRef[] = [], extra: Partial<SkillStat> = {}): SkillStat => ({
  id, label: id, group, share: score, onTarget: 1, anywhere: 1, asked: 0, score, tier: score >= 0.3 ? 3 : score >= 0.15 ? 2 : 1,
  topics, done: 0, baseline: false, soft: false, side: false, ...extra,
});
const note = (path: string): TopicRef => ({ path, text: path, done: false });
const head = (path: string, heading: number): TopicRef => ({ path, heading, key: 'k', text: `h${heading}`, done: false });
const book = (title: string, n: number, archived = false): ShelfBook => ({ root: title, title, archived, notes: Array.from({ length: n }, (_, i) => ({ path: `${title}/${i}`, title: `${i}` })) });
const market = (skills: SkillStat[]): Market => ({ skills, jobs: [], counted: 0, questions: 0 });

test('a gap goes to the book that teaches its kind, before any new book', () => {
  const p = shelfPlan(market([
    skill('Push', 'Platform', 0.2),
    skill('Widgets', 'Platform', 0.1, [note('Shipping/0'), note('Shipping/1')]),
  ]), [book('Shipping', 10), book('Maths', 4)]);
  assert.deepEqual(p.add.map(a => [a.skill.id, a.book.title, a.deepen]), [['Push', 'Shipping', false]]);
  assert.equal(whyThere(p.add[0]), 'Beside Widgets');
  assert.equal(p.fresh.length, 0);
});

test('a book named for the kind is its home, with nothing on it yet', () => {
  const p = shelfPlan(market([skill('gRPC', 'Networking', 0.2)]), [book('Networking', 5)]);
  assert.equal(p.add[0].book.title, 'Networking');
});

test('a loose word or a mixed kind is not a home', () => {
  const p = shelfPlan(market([skill('AI coding tools', 'AI', 0.2), skill('Computer networks', 'Fundamentals', 0.2), skill('Data structures', 'Fundamentals', 0.3, [note('DSA/0'), note('DSA/1')])]),
    [book('Machine Coding', 20), book('DSA', 5), book('Networking', 9)]);
  assert.deepEqual(p.add.map(a => [a.skill.id, a.book.title]), [['Computer networks', 'Networking']]);
  assert.deepEqual(p.fresh.map(f => f.title), ['AI coding tools']);
});

test('two notes in a big book are a mention, not a home', () => {
  const p = shelfPlan(market([skill('A', 'Testing', 0.2), skill('B', 'Testing', 0.1, [note('Big/0'), note('Big/1')])]), [book('Big', 100)]);
  assert.equal(p.add.length, 0);
  assert.deepEqual(p.fresh.map(f => f.title), ['A']);
});

test('gaps of one kind with no home are one new book', () => {
  const p = shelfPlan(market([skill('Unit tests', 'Testing', 0.3), skill('UI tests', 'Testing', 0.1), skill('Git', 'Tooling', 0.2)]), [book('Maths', 4)]);
  assert.deepEqual(p.fresh.map(f => [f.title, f.skills.length]), [['Testing', 2], ['Git', 1]]);
});

test('a wanted topic that is only a heading is deepened where it is', () => {
  const p = shelfPlan(market([skill('Combine', 'UI', 0.35, [head('Swift/0', 2)]), skill('Known', 'UI', 0.35, [note('Swift/1')]), skill('Rare', 'UI', 0.07, [head('Swift/0', 3)])]), [book('Swift', 5)]);
  assert.deepEqual(p.add.map(a => [a.skill.id, a.deepen]), [['Combine', true]]);
});

test('a book put away is no home, and what it teaches is not a gap', () => {
  const p = shelfPlan(market([skill('Kernel', 'OS', 0.3, [note('Old/0')]), skill('Threads', 'OS', 0.2)]), [book('Old', 5, true)]);
  assert.equal(p.add.length, 0);
  assert.deepEqual(p.fresh.map(f => f.title), ['Threads']);
});

test('titles that only mention mobile are not the job', () => {
  for (const t of ['Applied Scientist \u2013 Reinforcement Learning for Mobile Loco-Manipulation', 'Head of Compliance Advisory - Payments and Mobile']) assert.equal(roleOf(t), null);
  assert.equal(roleOf('Staff Software Engineer, Mobile (App Infrastructure)'), 'mobile');
  assert.equal(roleOf('Senior iOS Engineer, Payments'), 'ios');
});

test('an advert is not a title', () => {
  const hn = (text: string) => readHn({ children: [{ id: 1, text, created_at_i: 1 }] })[0];
  assert.equal(hn('WorkWhile | $185K (SF) + Equity I\u2019m an EM, we are hiring a mobile engineer | Remote<p>Senior Mobile Engineer wanted')?.title, 'Mobile Engineer');
  assert.equal(hn('Acme | iOS Engineer | Remote')?.title, 'IOS Engineer')
  assert.equal(cleanTitle('IOS  Developer'), 'iOS Developer');
  assert.ok(cleanTitle('x '.repeat(100)).length <= 90);
  assert.equal(cleanTitle('Two roles: Senior Mobile Engineer'), 'Senior Mobile Engineer');
});
