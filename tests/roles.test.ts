// The job studied for: the profiles the engine reads postings with, the hand-made ones,
// ESCO's, the CLI's, and the swap of the skill list between them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN, IOS_PROFILE, OFFERED, feedName, matcherOf, phrases, profileById, profileFromEsco, readEscoHits, readJobs, readProfile,
  rolesOf, skillsOf, typedProfile, wordsOfJob,
} from '../src/core/market/roles.ts';
import { IOS_SKILLS, SKILLS, skillsIn, useSkills, skillsGeneration, labelOf } from '../src/core/market/skills.ts';
import { classify, roleOf } from '../src/core/market/jobs.ts';
import { marketSettings } from '../src/core/market/settings.ts';
import { aggregatorLists, boardLists, readHn, BOARDS } from '../src/core/market/sources.ts';
import { leetcodeLists } from '../src/core/market/interviews.ts';
import { skillsOfTopic } from '../src/core/market/insight.ts';

const NOW = Date.parse('2026-12-08T10:00:00Z');

test('phrases match whole words, symbols included', () => {
  const re = phrases(['c++', 'node.js', 'go'])!;
  assert.ok(re.test('Strong C++ skills'));
  assert.ok(re.test('node.js and React'));
  assert.ok(!re.test('google cloud'));
  assert.ok(!re.test('c++x'));
  assert.equal(phrases([]), null);
});

test('iOS keeps its own engine', () => {
  assert.equal(matcherOf(IOS_PROFILE), roleOf);
  assert.equal(skillsOf(IOS_PROFILE), IOS_SKILLS);
  assert.deepEqual(rolesOf(IOS_PROFILE), ['ios', 'mobile']);
  assert.equal(feedName(IOS_PROFILE), '');
  assert.equal(wordsOfJob(IOS_PROFILE), undefined);
});

test('a hand-made job matches its titles and not lookalikes', () => {
  const fe = matcherOf(profileById('frontend')!);
  assert.equal(fe('Senior Frontend Engineer', ''), 'main');
  assert.equal(fe('React Developer', ''), 'main');
  assert.equal(fe('React Native Developer', ''), null);
  assert.equal(fe('Product Designer', ''), null);
  assert.equal(fe('Technical Recruiter, Frontend', ''), null);
  const be = matcherOf(profileById('backend')!);
  assert.equal(be('Backend Engineer (Go)', ''), 'main');
  assert.equal(be('iOS Engineer', ''), null);
});

test('every hand-made job has skills, search words and an id of its own', () => {
  const ids = new Set<string>();
  for (const p of BUILT_IN) {
    assert.ok(!ids.has(p.id), p.id);
    ids.add(p.id);
    assert.ok(p.queries.length && p.titles.length && p.interview.length, p.id);
    const list = skillsOf(p);
    assert.ok(list.length >= 12, `${p.id} has ${list.length}`);
    assert.equal(new Set(list.map(k => k.id)).size, list.length, `${p.id} repeats a skill`);
  }
  assert.equal(OFFERED[0], IOS_PROFILE);
});

test('a job gets the skills its posting asks for, through the list in use', () => {
  const p = profileById('data-scientist')!;
  useSkills(skillsOf(p));
  try {
    const found = skillsIn('We want Python, SQL, PyTorch and A/B testing, plus strong statistics.');
    for (const id of ['python', 'sql', 'deep-learning', 'experiments', 'statistics']) assert.ok(found.includes(id), id);
    assert.equal(labelOf('deep-learning'), 'Deep learning');
    // Notes are matched by the same list.
    assert.ok(skillsOfTopic('Hypothesis testing').includes('statistics'));
  } finally {
    useSkills(IOS_SKILLS);
  }
  assert.equal(SKILLS.length, IOS_SKILLS.length);
});

test('swapping to the same list changes nothing', () => {
  const g = skillsGeneration();
  useSkills(IOS_SKILLS);
  assert.equal(skillsGeneration(), g);
});

test('classify takes a job\'s own matcher', () => {
  const raw = { id: 'lever:x:1', via: 'Lever', company: 'Acme', title: 'Data Scientist II', place: 'Bengaluru', remote: false, url: 'https://x', posted: NOW, text: '' };
  assert.equal(classify(raw, NOW), null);
  assert.equal(classify(raw, NOW, undefined, matcherOf(profileById('data-scientist')!))?.role, 'main');
});

test('the sources ask for the job\'s words', () => {
  const sr = BOARDS.find(b => b.ats === 'smartrecruiters')!;
  assert.match(boardLists(sr, ['data scientist'])[0].url, /q=data%20scientist/);
  assert.match(boardLists(sr)[0].url, /q=iOS/);
  assert.match(aggregatorLists('himalayas', ['data scientist'])[0].url, /q=data%20scientist/);
  assert.match(aggregatorLists('himalayas')[0].url, /q=ios/);
  assert.match(aggregatorLists('remotive', ['nurse'])[0].url, /search=nurse/);
  assert.equal(leetcodeLists(['SDET interview']).length, 2);
  assert.equal(leetcodeLists().length, 7);
});

test('Hacker News is read for another job by its words', () => {
  const body = { children: [
    { id: 1, created_at_i: 1, text: 'Acme | Senior Data Scientist | Remote<p>We use Python.' },
    { id: 2, created_at_i: 1, text: 'Beta | iOS Engineer | Remote' },
  ] };
  const got = readHn(body, wordsOfJob(profileById('data-scientist')!));
  assert.equal(got.length, 1);
  assert.equal(got[0].company, 'Acme');
  assert.match(got[0].title, /Data Scientist/);
});

test('an ESCO occupation becomes a profile of its names and short skills', () => {
  const p = profileFromEsco({
    uri: 'http://data.europa.eu/esco/occupation/abc',
    preferredLabel: { en: 'data scientist' },
    alternativeLabel: { en: ['data scientists', 'research data scientist', 'a very long other name for it'] },
    _links: {
      hasEssentialSkill: [{ title: 'statistics' }, { title: 'perform data cleansing' }, { title: 'Python (computer programming)' }, { title: 'execute analytical mathematical calculations' }],
      hasOptionalSkill: [{ title: 'LINQ' }, { title: 'statistics' }],
    },
  })!;
  assert.equal(p.id, 'esco:abc');
  assert.equal(p.title, 'Data scientist');
  assert.equal(p.how, 'esco');
  assert.ok(p.titles.includes('data scientist'));
  assert.deepEqual(p.queries, ['data scientist', 'research data scientist']);
  assert.ok(!p.titles.some(t => t.includes('very long')));
  assert.deepEqual(p.skills.map(s => s.aliases[0]), ['statistics', 'perform data cleansing', 'python', 'linq']);
  assert.equal(profileFromEsco(null), null);
});

test('ESCO search hits are read', () => {
  const hits = readEscoHits({ _embedded: { results: [{ uri: 'u1', title: 'user interface developer', searchHit: 'front end developer' }, { title: 'no uri' }] } });
  assert.deepEqual(hits, [{ uri: 'u1', title: 'user interface developer', hit: 'front end developer' }]);
  assert.deepEqual(readEscoHits(null), []);
});

test('a typed job runs on its own words', () => {
  const p = typedProfile('  Growth Hacker ');
  assert.equal(p.id, 'job:growth-hacker');
  assert.equal(p.title, 'Growth Hacker');
  assert.equal(matcherOf(p)('Senior Growth Hacker', ''), 'main');
  assert.equal(feedName(p), '-job-growth-hacker');
});

test('the profile the CLI writes is read, checked, and bad ones refused', () => {
  const base = typedProfile('Growth Hacker');
  const skills = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, label: `Skill ${i}`, group: 'G', aliases: [`alias ${i}`], words: ['w'] }));
  const p = readProfile(`Here: ${JSON.stringify({ queries: ['growth'], titles: ['Growth Hacker', 'growth marketer'], not: ['sales'], interview: ['growth interview'], tech: false, skills: [...skills, { label: 'no aliases' }, skills[0]] })}`, base)!;
  assert.equal(p.how, 'ai');
  assert.equal(p.id, base.id);
  assert.deepEqual(p.titles, ['growth hacker', 'growth marketer']);
  assert.equal(p.skills.length, 6);
  assert.equal(p.skills[0].id, 'ai-s0');
  assert.equal(p.common, 'any');
  assert.equal(readProfile('no json', base), null);
  assert.equal(readProfile(JSON.stringify({ titles: ['x'], skills: skills.slice(0, 2) }), base), null);
});

test('postings the CLI found are read, and ones without a link left out', () => {
  const got = readJobs(`[${JSON.stringify({ company: 'Acme', title: 'Data Scientist', place: 'Pune', remote: false, url: 'https://acme.com/jobs/1', posted: '2026-12-01', text: 'Python' })},
    {"company": "Ghost", "title": "Data Scientist", "url": "not a link"}]`);
  assert.equal(got.length, 1);
  assert.equal(got[0].posted, Date.parse('2026-12-01'));
  assert.deepEqual(readJobs('nothing'), []);
});

test('saved settings keep the job, refresh the hand-made ones, and fit the roles to it', () => {
  assert.equal(marketSettings(undefined).job, IOS_PROFILE);
  const old = { ...profileById('backend')!, skills: [] };
  const s = marketSettings({ job: old, target: { roles: ['ios'], levels: ['mid'], regions: ['india'] } });
  assert.equal(s.job, profileById('backend'));
  assert.deepEqual(s.target.roles, ['main']);
  const t = typedProfile('Growth Hacker');
  const kept = marketSettings({ job: t, search: 'ai', aiJob: { ...t, how: 'ai' } });
  assert.equal(kept.job.id, t.id);
  assert.equal(kept.search, 'ai');
  assert.equal(kept.aiJob?.how, 'ai');
  assert.equal(marketSettings({ job: t, aiJob: { ...typedProfile('Other'), how: 'ai' } }).aiJob, undefined);
});

// ── a recommended book, worked out ───────────────────────────────────────

import { seedFor } from '../src/core/market/bookseed.ts';
import type { SkillStat } from '../src/core/market/insight.ts';

const stat = (over: Partial<SkillStat>): SkillStat => ({
  id: 'objc', label: 'Objective-C', group: 'Swift', share: 0.33, onTarget: 5, anywhere: 20, asked: 0, score: 0.3, tier: 3,
  topics: [], done: 0, baseline: false, soft: false, side: false, ...over,
});

test('a recommended book is set from how wanted it is', () => {
  const a = seedFor(stat({ asked: 2 }), 'iOS Developer', ['Experience with Objective-C.'], ['Explain ARC in ObjC']);
  assert.equal(a.wish.name, 'Objective-C');
  assert.equal(a.wish.depth, 'interview');
  assert.equal(a.wish.length, 'deep');
  assert.equal(a.wish.style, 'examples');
  assert.equal(a.wish.web, true);
  assert.match(a.wish.topic!, /iOS Developer jobs ask for it/);
  assert.match(a.wish.topic!, /Experience with Objective-C/);
  assert.match(a.wish.topic!, /Explain ARC/);
  assert.match(a.why.depth!, /2 interview write-ups/);
  assert.equal(a.from, 'Asked by 33% of iOS Developer jobs');
  const b = seedFor(stat({ share: 0.22, group: 'Tooling' }), 'iOS Developer', [], []);
  assert.equal(b.wish.depth, 'practical');
  assert.equal(b.wish.length, 'normal');
  const c = seedFor(stat({ share: 0.09, group: 'Architecture' }), 'iOS Developer', [], []);
  assert.equal(c.wish.depth, 'overview');
  assert.equal(c.wish.length, 'short');
  assert.equal(c.wish.style, 'visual');
  assert.equal(seedFor(stat({ group: 'Ways of working' }), 'x', [], []).wish.style, 'plain');
});
