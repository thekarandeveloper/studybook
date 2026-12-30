// The job market: reading jobs from each source, what is read off a job, the skills in
// it, interview write-ups, and what it all means for the vault.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, dedupe, levelOf, plain, regionOf, roleOf, yearsOf, type Job, type RawJob } from '../src/core/market/jobs.ts';
import { evidence, skillsIn } from '../src/core/market/skills.ts';
import { BOARDS, boardLists, hnThread, readAggregator, readBoard, readDetail, readHn, readRss, workdayPosted } from '../src/core/market/sources.ts';
import { aimOf, lifeSettings, readAims, readFeed } from '../src/core/market/life.ts';
import { IOS_PROFILE, typedProfile } from '../src/core/market/roles.ts';
import { chapterFiles } from '../src/core/newbook.ts';
import { companyOf, isWriteUp, questionsIn, readLeetcodeList, readLeetcodePost, readResearch } from '../src/core/market/interviews.ts';
import { gapsIn, gapsOf, keepHistory, topicKey, planFor, readiness, readMarket, skillsOfTopic, starsOf, tierOf, today, topicsBySkill, TARGET_DEFAULT, weightOf, type Note } from '../src/core/market/insight.ts';

const NOW = Date.parse('2026-12-08T10:00:00Z');
const raw = (over: Partial<RawJob> = {}): RawJob => ({
  id: 'greenhouse:x:1', via: 'Greenhouse', company: 'Acme', title: 'iOS Engineer', place: 'Bengaluru, India',
  remote: false, url: 'https://x', posted: NOW, text: '', ...over,
});
const job = (over: Partial<RawJob> = {}): Job => classify(raw(over), NOW)!;

// ── a job read ───────────────────────────────────────────────────────────

test('a role is iOS, mobile, or not an app role at all', () => {
  assert.equal(roleOf('Senior iOS Engineer'), 'ios');
  assert.equal(roleOf('Software Engineer (Swift)'), 'ios');
  assert.equal(roleOf('Mobile Engineer'), 'mobile');
  assert.equal(roleOf('Mobile Engineer', 'You will build our app in Swift and SwiftUI'), 'ios');
  assert.equal(roleOf('Android Engineer'), null);
  assert.equal(roleOf('SDE II (Android/iOS)'), 'ios');
  assert.equal(roleOf('Mobile QA Engineer'), null);
  assert.equal(roleOf('IT Systems Engineer, Mobile Client Platform'), null);
  assert.equal(roleOf('Backend Engineer'), null);
});

test('the level comes from the title, else from the years asked for', () => {
  assert.equal(levelOf('iOS Developer Intern'), 'intern');
  assert.equal(levelOf('SDE-1 iOS'), 'junior');
  assert.equal(levelOf('Software Engineer II, iOS'), 'mid');
  assert.equal(levelOf('Sr. iOS Engineer'), 'senior');
  assert.equal(levelOf('Staff Software Engineer, iOS'), 'staff');
  assert.equal(levelOf('Engineering Manager, Mobile'), 'staff');
  assert.equal(levelOf('iOS Developer', 'You have 0-1 years of experience'), 'junior');
  assert.equal(levelOf('iOS Developer', 'You have 3+ years of experience'), 'mid');
  assert.equal(levelOf('iOS Developer', 'At least 6 years building apps'), 'senior');
  assert.equal(levelOf('iOS Developer'), 'mid');
  assert.equal(yearsOf('2-4 years of iOS, 5+ years overall'), 2);
});

test('where a job can be done from, for someone in India', () => {
  assert.equal(regionOf('Bengaluru, Karnataka', false), 'india');
  assert.equal(regionOf('Gurugram, Haryana, IND', false), 'india');
  assert.equal(regionOf('Remote', true), 'remote');
  assert.equal(regionOf('Remote (Anywhere)', true), 'remote');
  assert.equal(regionOf('Remote - US only', true), 'abroad');
  assert.equal(regionOf('United States', true), 'abroad');
  assert.equal(regionOf('London, UK', false), 'abroad');
});

test('the skills a job asks for, and not the boilerplate around them', () => {
  const ids = skillsIn('You know Swift, SwiftUI and Combine, async/await, MVVM and Core Data. Experience with CI/CD and XCTest.');
  for (const id of ['swift', 'swiftui', 'combine', 'async-await', 'mvvm', 'coredata', 'ci', 'unit-tests']) assert.ok(ids.includes(id), id);
  assert.ok(!skillsIn('Read our privacy policy. We are a high-performance team.').some(id => id === 'privacy' || id === 'performance'));
  assert.ok(!skillsIn('SwiftUI').includes('swift'), 'SwiftUI is not Swift');
  assert.equal(evidence('We ship fast. You will own our SwiftUI design system. Apply now.', 'swiftui'), 'You will own our SwiftUI design system.');
});

test('a job not building apps is left out, and one that is keeps when it was first seen', () => {
  assert.equal(classify(raw({ title: 'Data Engineer' }), NOW), null);
  const before = job({ text: 'SwiftUI' });
  const again = classify(raw({ text: 'SwiftUI' }), NOW + 86_400_000, { ...before, seen: NOW - 5 })!;
  assert.equal(again.seen, NOW - 5);
  assert.equal(again.last, NOW + 86_400_000);
  assert.deepEqual(job({ text: 'SwiftUI' }).skills.includes('swiftui'), true);
});

test('one opening listed for many countries is one job, with India kept', () => {
  const a = job({ id: 'h:1', place: 'Remote (Sweden)', remote: true });
  const b = job({ id: 'h:2', place: 'Remote (India)', remote: true });
  const out = dedupe([a, { ...a, region: 'abroad' as const, place: 'Berlin' }, b]);
  assert.equal(out.length, 1);
  assert.equal(out[0].region, 'india');
  assert.match(out[0].place, /^Remote \(India\)/);
});

test('HTML, and HTML escaped twice, is made plain', () => {
  assert.equal(plain('<p>Build <b>apps</b></p><ul><li>Swift</li></ul>'), 'Build apps\n• Swift');
  assert.equal(plain('&lt;p&gt;Swift &amp;amp; UIKit&lt;/p&gt;'), 'Swift & UIKit');
});

// ── the sources ──────────────────────────────────────────────────────────

test('every company board has a request, and big ones ask for iOS only', () => {
  assert.ok(BOARDS.length > 50);
  for (const b of BOARDS) assert.ok(boardLists(b).length > 0, b.token);
  const sr = boardLists(BOARDS.find(b => b.ats === 'smartrecruiters')!);
  assert.ok(sr.some(r => r.url.includes('q=iOS')));
  const wd = boardLists(BOARDS.find(b => b.ats === 'workday')!);
  assert.equal(wd[0].method, 'POST');
  assert.match(wd[0].body!, /"searchText":"iOS"/);
});

test('each board is read into jobs', () => {
  const gh = BOARDS.find(b => b.ats === 'greenhouse')!;
  const [g] = readBoard(gh, { jobs: [{ id: 7, title: 'iOS Engineer ', absolute_url: 'https://g/7', location: { name: 'Remote' }, first_published: '2026-12-01T00:00:00Z' }] });
  assert.equal(g.id, `greenhouse:${gh.token}:7`);
  assert.equal(g.title, 'iOS Engineer');
  assert.ok(g.remote);
  assert.ok(g.detail?.url.endsWith('/jobs/7'), 'a list without content says where the description is');
  assert.equal(readDetail('greenhouse', { content: '&lt;p&gt;SwiftUI&lt;/p&gt;' }).text, 'SwiftUI');

  const lv = BOARDS.find(b => b.ats === 'lever')!;
  const [l] = readBoard(lv, [{ id: 'a', text: 'iOS Developer', hostedUrl: 'https://l', categories: { location: 'Bengaluru' }, createdAt: NOW, descriptionPlain: 'Swift', lists: [{ text: 'You have', content: '<li>Combine</li>' }] }]);
  assert.match(l.text, /Swift[\s\S]*Combine/);

  const sr = BOARDS.find(b => b.ats === 'smartrecruiters')!;
  const [s] = readBoard(sr, { content: [{ id: '9', name: 'iOS Dev', location: { city: 'Bangalore', country: 'in' }, releasedDate: '2026-12-01' }] });
  assert.equal(s.place, 'Bangalore, India');
  assert.equal(readDetail('smartrecruiters', { jobAd: { sections: { jobDescription: { text: '<p>UIKit</p>' } } } }).text, 'UIKit');

  const wd = BOARDS.find(b => b.ats === 'workday')!;
  const [w] = readBoard(wd, { jobPostings: [{ title: 'iOS Engineer', externalPath: '/job/Bangalore/iOS-Engineer_R123', locationsText: 'Bangalore, India', postedOn: 'Posted 3 Days Ago' }] });
  assert.ok(w.id.endsWith(':R123'));
  assert.equal(workdayPosted('Posted Today', NOW), NOW);
  assert.equal(workdayPosted('Posted 30+ Days Ago', NOW), NOW - 30 * 86_400_000);
});

test('the remote boards, the big employers and Hacker News are read too', () => {
  const [a] = readAggregator('amazon', { jobs: [{ id_icims: '1', title: 'SDE II (iOS)', normalized_location: 'Gurugram, Haryana, IND', job_path: '/en/jobs/1', posted_date: 'December 1, 2026', description: 'Swift', basic_qualifications: 'UIKit' }] });
  assert.equal(a.url, 'https://www.amazon.jobs/en/jobs/1');
  assert.match(a.text, /UIKit/);
  const [h] = readAggregator('himalayas', { jobs: [{ guid: 'g1', title: 'iOS Developer', companyName: 'Bjak', locationRestrictions: ['India'], pubDate: 1796000000, description: '<p>Swift</p>' }] });
  assert.equal(h.place, 'Remote (India)');
  assert.equal(h.posted, 1796000000 * 1000);
  const rss = readRss('<rss><item><title>Acme: Senior iOS Engineer</title><link>https://wwr/x-1</link><region>Anywhere</region><pubDate>Mon, 07 Dec 2026 10:00:00 +0000</pubDate><description><![CDATA[<p>SwiftUI</p>]]></description></item></rss>');
  assert.equal(rss[0].company, 'Acme');
  assert.equal(rss[0].title, 'Senior iOS Engineer');
  assert.equal(hnThread({ hits: [{ title: 'Ask HN: Who is hiring? (December 2026)', objectID: '50716606' }] })?.url, 'https://hn.algolia.com/api/v1/items/50716606');
  const hn = readHn({ children: [
    { id: 1, text: 'Acme | Senior iOS Engineer | Remote (US) | <a href="x">apply</a><p>We use SwiftUI', created_at_i: 1796000000 },
    { id: 2, text: 'Other | Backend Engineer | NYC<p>Go and Postgres' },
  ] });
  assert.equal(hn.length, 1);
  assert.equal(hn[0].company, 'Acme');
  assert.equal(hn[0].title, 'Senior IOS Engineer');
});

// ── interviews ───────────────────────────────────────────────────────────

test('a write-up of an interview is told from a request for one', () => {
  assert.ok(isWriteUp('Flipkart SDE 2 iOS Machine Coding Round Experience'));
  assert.ok(isWriteUp('Booking.com iOS SDE-1 Interview Experience'));
  assert.ok(!isWriteUp('Looking for Google L4 iOS interview experience'));
  assert.ok(!isWriteUp('Gokiwi iOS intern interview, 2026: what to expect?'));
  assert.ok(!isWriteUp('How to get interview calls for iOS roles?'));
  assert.equal(companyOf('Flipkart SDE 2 iOS Machine Coding Round Experience'), 'Flipkart');
  assert.equal(companyOf('Deliveroo | SDE 2 | iOS'), 'Deliveroo');
});

test('the questions are found in a write-up, under the round they came from', () => {
  const qs = questionsIn([
    'Round 1: DSA',
    '1. Find the longest substring without repeating characters',
    '2. Merge k sorted lists',
    'Round 2 - iOS',
    '- What is the difference between weak and unowned?',
    '- Explain how GCD differs from OperationQueue',
    'Anyone know what comes next?',
    'Overall it went well.',
  ].join('\n'));
  assert.deepEqual(qs.map(q => q.round), ['Round 1: DSA', 'Round 1: DSA', 'Round 2 - iOS', 'Round 2 - iOS']);
  assert.ok(qs[2].skills.includes('memory') || qs[2].text.includes('weak'));
  assert.ok(qs[3].skills.includes('gcd'));
});

test('a task told rather than asked is read as a question', () => {
  const qs = questionsIn('Recently I appeared for a machine coding round. The task was to build a small iOS application that simulates a cricket match. It went fine.');
  assert.equal(qs.length, 1);
  assert.match(qs[0].text, /^The task was to build a small iOS application/);
  assert.equal(questionsIn('For those who have been: what rounds come next?').length, 0);
});

test('LeetCode posts are read into experiences', () => {
  const [hit] = readLeetcodeList({ data: { ugcArticleDiscussionArticles: { edges: [{ node: { title: 'Swiggy SDE 1 iOS Interview Experience', createdAt: '2026-11-01T00:00:00Z', topicId: 42, slug: 'swiggy' } }] } } });
  const e = readLeetcodePost(hit, { data: { ugcArticleDiscussionArticle: { content: 'Round 1\n- What is ARC?\n- Explain async/await vs GCD' } } })!;
  assert.equal(e.company, 'Swiggy');
  assert.equal(e.level, 'junior');
  assert.equal(e.questions.length, 2);
  assert.match(e.url, /leetcode\.com\/discuss\/post\/42\//);
});

test('a web search answer is kept only where it has a link and questions', () => {
  const out = readResearch('Here you go:\n[{"company":"Swiggy","title":"Swiggy iOS SDE-1","level":"junior","url":"https://x.dev/a","date":"2026-10","rounds":[{"name":"iOS","questions":["What is a retain cycle?"]}]},{"company":"Made up","url":"not a link","rounds":[]}]', NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0].level, 'junior');
  assert.equal(out[0].date, Date.parse('2026-10-01'));
  assert.deepEqual(readResearch('no json here', NOW), []);
});

// ── what it means for the vault ──────────────────────────────────────────

const notes: Note[] = [
  { path: '4. SwiftUI/001-State.md', title: '@State & @Binding', headings: [{ text: 'SwiftUI state', level: 1, key: 'a' }, { text: 'Why the rest of it re-renders', level: 2, key: 'b' }] },
  { path: '1. Swift/Concurrency.md', title: 'Concurrency', headings: [{ text: 'Actors', level: 2, key: 'c' }, { text: 'GCD and DispatchQueue', level: 2, key: 'd' }] },
  { path: '8. System Design/8. System Design.md', title: 'System Design — Index', headings: [{ text: 'System design', level: 1, key: 'e' }] },
];

test('a heading is matched to the skills it teaches, a loose word only with company', () => {
  assert.deepEqual(skillsOfTopic('GCD and DispatchQueue'), ['gcd']);
  assert.ok(!skillsOfTopic('The state of things').includes('state'));
  assert.ok(skillsOfTopic('The state of things', ['state']).includes('state'));
  assert.ok(!skillsOfTopic('Why the rest of it re-renders').includes('rest'));
  const topics = topicsBySkill(notes, (p, k) => k === 'c');
  assert.equal(topics.get('gcd')?.[0].heading, 1);
  assert.equal(topics.get('actors')?.[0].done, true);
  assert.ok(!topics.get('system-design'), 'an index teaches nothing');
});

test('the market for a target: shares, stars, the plan, gaps and readiness', () => {
  const jobs = [
    job({ id: '1', title: 'iOS Engineer', place: 'Bengaluru', text: 'SwiftUI, GCD and system design. 2+ years.' }),
    job({ id: '2', title: 'iOS Developer', place: 'Pune', text: 'SwiftUI and actors. 3 years.' }),
    job({ id: '3', title: 'Staff iOS Engineer', place: 'Seattle', text: 'GraphQL and SwiftUI' }),
  ];
  assert.equal(weightOf(jobs[0], TARGET_DEFAULT), 1);
  assert.equal(weightOf(jobs[2], TARGET_DEFAULT), 0.2);
  const m = readMarket(jobs, [], TARGET_DEFAULT, topicsBySkill(notes, (p, k) => k === 'c'), [], NOW);
  const swiftui = m.skills.find(k => k.id === 'swiftui')!;
  assert.equal(Math.round(swiftui.share * 100), 100);
  assert.equal(swiftui.tier, 3);
  assert.equal(m.jobs.length, 2, 'only jobs on target are listed');
  const stars = starsOf(m);
  assert.equal(stars.get('4. SwiftUI/001-State.md#0')?.tier, 3);
  const plan = planFor(m);
  assert.ok(plan.length >= 2);
  assert.ok(!plan.some(p => p.topic.done), 'nothing already ticked is planned');
  assert.ok(gapsOf(m).some(k => k.id === 'system-design'), 'an index does not count as teaching it');
  // One book's gaps: SwiftUI is taught in the SwiftUI book, so a book without it lacks it.
  const swiftuiPaths = new Set(swiftui.topics.map(t => t.path));
  assert.ok(gapsIn(m, new Set(['elsewhere.md'])).some(g => g.skill.id === 'swiftui' && g.elsewhere.length > 0));
  assert.ok(!gapsIn(m, swiftuiPaths).some(g => g.skill.id === 'swiftui'));
  assert.equal(topicKey({ path: 'a.md', heading: 2, text: 'x', done: false }), 'a.md#2');
  const r = readiness(jobs[1], m);
  assert.equal(r.of, 2);
  assert.equal(r.ready, 1, 'actors is ticked');
  assert.equal(tierOf(0.31), 3);
  assert.equal(tierOf(0.01), 0);
});

test('history keeps one line a day, and a week of it gives a trend', () => {
  const m0 = readMarket([job({ text: 'UIKit' })], [], TARGET_DEFAULT, new Map(), [], NOW - 8 * 86_400_000);
  let h = keepHistory([], today(m0, NOW - 8 * 86_400_000));
  h = keepHistory(h, today(m0, NOW - 8 * 86_400_000));
  assert.equal(h.length, 1);
  const m1 = readMarket([job({ text: 'SwiftUI' })], [], TARGET_DEFAULT, new Map(), h, NOW);
  assert.equal(m1.skills.find(k => k.id === 'swiftui')?.trend, 1);
});

// ── Life ───────────────────────────────────────────────────────────────

const aim = (purpose: string, over: object = {}) => ({ purpose, name: purpose, job: IOS_PROFILE, target: { roles: ['ios'], levels: ['mid'], regions: ['india'] }, feed: 'feed-ios.json', last: 5, ...over });

test('the job set in Life is followed, the chosen purpose first', () => {
  const aims = readAims(JSON.stringify({ version: 1, studying: [aim('a'), aim('b', { job: typedProfile('Nurse'), feed: 'feed-nurse.json' })] }))!;
  assert.deepEqual(aims.map(a => a.job.title), ['iOS Developer', 'Nurse']);
  assert.deepEqual(aims[1].target.roles, ['main'], 'roles that are not the job\u2019s own are put right');
  assert.equal(aimOf(aims, lifeSettings(undefined))?.purpose, 'a');
  assert.equal(aimOf(aims, { follow: true, purpose: 'b' })?.purpose, 'b');
  assert.equal(aimOf(aims, { follow: true, purpose: 'gone' })?.purpose, 'a');
  assert.equal(aimOf(aims, { follow: false, purpose: 'b' }), null);
  assert.equal(aimOf([], lifeSettings({})), null);
});

test('what Life wrote is read with anything odd left out', () => {
  assert.deepEqual(readAims(JSON.stringify({ studying: [aim('a', { feed: '../../state.json' }), aim('b', { job: {} }), null, aim('c')] }))?.map(a => a.purpose), ['c']);
  assert.equal(readAims('{half'), null);
  assert.equal(readAims(null), null);
  assert.equal(readFeed('{"version":1}'), null);
  assert.deepEqual(readFeed('{"version":2,"last":3,"jobs":[]}'), { version: 2, last: 3, researched: 0, ran: {}, jobs: [], experiences: [], history: [] });
});

test('a chapter lands after the last note, the way its book keeps them', () => {
  const plan = { title: 'Production', about: '', chapters: [{ title: 'Git', notes: [{ title: 'Branches', headings: ['Merge'] }, { title: 'Rebase', headings: [] }] }] };
  assert.deepEqual(chapterFiles(plan, 'P', 'Git', ['001-A.md', '704-B.md'], []).map(f => f.path), ['P/705-Branches.md', 'P/706-Rebase.md']);
  assert.deepEqual(chapterFiles(plan, 'P', 'Git', ['00-Index.md'], ['01-A', '02-B']).map(f => f.path), ['P/03-Git/01-Branches.md', 'P/03-Git/02-Rebase.md']);
  assert.match(chapterFiles(plan, 'P', 'Git', [], [])[0].markdown, /^# Branches\n\n## Merge/);
});

test('a note named for a skill teaches it, even when the word alone is too loose', () => {
  const at = (title: string): Note => ({ path: `Production/${title}.md`, title, root: 'Production', headings: [] }) as unknown as Note;
  const t = topicsBySkill([at('02 Debugging'), at('Debugging a slow build')], () => false);
  assert.deepEqual(t.get('debugging')?.map(x => x.text), ['02 Debugging']);
});
