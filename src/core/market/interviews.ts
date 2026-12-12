// Interview experiences: what people were actually asked, read into questions, each with
// the skills it tests.
//
// Three places. LeetCode's discussion board, where people write up their rounds, read
// through the same public query its own pages use. A note of the reader's own, in a
// folder they name, for the interviews they sat. And, when Ask is on, a search the
// Claude CLI makes of the web for the companies the jobs are at, a few times a week.

import { levelOf, plain, type Level } from './jobs.ts';
import { skillsIn } from './skills.ts';
import type { Req } from './sources.ts';

export interface Question {
  text: string;
  skills: string[];
  /** The round it was asked in, when the write-up says. */
  round?: string;
}

export interface Experience {
  /** `leetcode:<topic id>`, `note:<path>` or `web:<url>`. */
  id: string;
  source: 'leetcode' | 'note' | 'web';
  title: string;
  company: string;
  level?: Level;
  url: string;
  /** When it was written, in ms. */
  date: number;
  questions: Question[];
  /** Skills the whole write-up touches, questions or not. */
  skills: string[];
}

const LEETCODE = 'https://leetcode.com/graphql';
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const HEADERS = { 'Content-Type': 'application/json', Referer: 'https://leetcode.com/discuss/' };

/**
 * The searches made of LeetCode's discussions: the newest iOS write-ups, and the ones
 * most read. Few are written in a month, so the newest alone leave most of them out.
 */
/** The searches for write-ups: iOS's by default, or a job's own words, newest and best. */
export function leetcodeLists(words?: string[]): Req[] {
  const q = (order: string) => `query($q:String!){ugcArticleDiscussionArticles(orderBy:${order}, keywords:[$q], tagSlugs:["interview"], first:30){edges{node{title createdAt topicId slug}}}}`;
  const asks: [string, string][] = words?.length
    ? words.slice(0, 4).flatMap(w => [[w, 'MOST_RECENT'], [w, 'MOST_RELEVANT']] as [string, string][])
    : [
      ['iOS', 'MOST_RECENT'], ['iOS interview experience', 'MOST_RECENT'], ['Swift', 'MOST_RECENT'],
      ['iOS', 'MOST_RELEVANT'], ['iOS developer', 'MOST_RELEVANT'], ['iOS machine coding', 'MOST_RELEVANT'], ['mobile developer interview', 'MOST_RELEVANT'],
    ];
  return asks.map(([k, order]) => ({
    url: LEETCODE, method: 'POST', headers: HEADERS, body: JSON.stringify({ query: q(order), variables: { q: k } }),
  }));
}

export interface LeetcodeHit { topicId: string; title: string; date: number; slug: string }

export function readLeetcodeList(body: unknown): LeetcodeHit[] {
  const edges = (body as { data?: { ugcArticleDiscussionArticles?: { edges?: { node?: Record<string, unknown> }[] } } })
    ?.data?.ugcArticleDiscussionArticles?.edges || [];
  return edges.map(e => e.node || {}).filter(n => n.topicId).map(n => ({
    topicId: text(n.topicId), title: text(n.title), date: Date.parse(text(n.createdAt)) || 0, slug: text(n.slug),
  }));
}

/** Only write-ups of interviews: a request for one ("looking for…") is not one. */
export function isWriteUp(title: string): boolean {
  return /\bexperience|\brounds?\b|\boffer\b|\bonsite|\bmachine coding|\bphone screen|\bquestions asked|\binterviewed\b|\b(?:sde|l\d|e\d)\b.*\binterview/i.test(title)
    && !/\?\s*$|\blooking for\b|\bany(?:one| leads)\b|\bneed (?:help|advice|interview)\b|\bhow to\b|\bwhat to expect\b|\bupcoming\b|\btips\b|\bprepar(?:e|ation)\b|\bresources?\b|\bcall\b/i.test(title);
}

export function leetcodePost(topicId: string): Req {
  const q = 'query($t:ID!){ugcArticleDiscussionArticle(topicId:$t){title content createdAt}}';
  return { url: LEETCODE, method: 'POST', headers: HEADERS, body: JSON.stringify({ query: q, variables: { t: topicId } }) };
}

export function readLeetcodePost(hit: LeetcodeHit, body: unknown): Experience | null {
  const a = (body as { data?: { ugcArticleDiscussionArticle?: { content?: string } } })?.data?.ugcArticleDiscussionArticle;
  if (!a?.content) return null;
  const text = plain(a.content).replace(/\\(['"])/g, '$1');
  return {
    id: `leetcode:${hit.topicId}`, source: 'leetcode', title: hit.title, company: companyOf(hit.title),
    level: levelOf(hit.title, text), url: `https://leetcode.com/discuss/post/${hit.topicId}/${hit.slug}/`,
    date: hit.date, questions: questionsIn(text), skills: skillsIn(text),
  };
}

/** The company a write-up is about, from its title: "Flipkart SDE 2 iOS…", "Booking.com | iOS". */
export function companyOf(title: string): string {
  const t = title.replace(/\[[^\]]*\]/g, ' ').trim();
  const bar = t.split(/\s[|–—-]\s|\s*\|\s*/)[0].trim();
  const before = bar.split(/\b(?:sde|ios|interview|software|senior|junior|staff|mobile|swift|engineer|developer|offer|round|experience|l\d)\b/i)[0].trim();
  const name = (before || bar).replace(/[:,(]+$/, '').trim();
  return name.length > 1 && name.length <= 40 ? name : '';
}

/**
 * The questions in a write-up: lines that ask something, or that are items of a list
 * under a round. A round's heading ("Round 2: Machine coding") names the round the
 * questions under it came from.
 */
export function questionsIn(text: string, max = 30): Question[] {
  const out: Question[] = [];
  const seen = new Set<string>();
  let round: string | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*(?:[-*•▪◦]|\d+[.)]|q\d*[:.)])\s*/i, '').replace(/\*\*/g, '').trim();
    if (!line) continue;
    const roundHead = line.match(/^(round\s*\d+|r\d|(?:phone|technical|hiring manager|hm|machine coding|dsa|system design|design|bar raiser|managerial|hr|culture|onsite|online assessment|oa)\s*(?:round|screen|interview)?)\b\s*[:\-–(]?\s*(.{0,60})$/i);
    if (roundHead && line.length < 90) {
      round = line.replace(/[:\-–]\s*$/, '').slice(0, 60);
      continue;
    }
    const listed = /^\s*(?:[-*•▪◦]|\d+[.)]|q\d*[:.)])/i.test(raw);
    // A task set, told rather than asked: "The task was to build a small iOS app that…".
    const task = line.match(/(?:^|[.!;]\s+)([^.!;]*\b(?:task was to|was asked to|were asked to|asked (?:me|us) to|had to (?:build|design|implement|write|create|make)|problem was to)\b[^.!;]*)/i);
    if (task && !/\?\s*$/.test(line)) {
      pushQ(task[1].trim());
      continue;
    }
    const asks = /\?\s*$/.test(line) || /^(?:what|why|how|explain|implement|design|build|write|difference between|tell me|when would|can you|given)\b/i.test(line);
    if (!asks && !(listed && round)) continue;
    // A line put to the readers of the post, not one the interviewer asked.
    if (/\b(?:anyone|any tips|any leads|any focus|can (?:you|someone) (?:suggest|guide|share|help)|do they|did they|does anyone|what (?:kind|all|rounds)|how deep|how many rounds|is it (?:worth|true)|are there|should i|can i|i have (?:a|an|my)\b.*\bcoming up|coming up|please|thanks|dm me)\b/i.test(line)) continue;
    pushQ(line);
    if (out.length >= max) break;
  }
  return out;

  function pushQ(line: string): void {
    if (line.length < 12 || line.length > 260 || out.length >= max) return;
    const key = line.toLowerCase().replace(/\W+/g, ' ').trim();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ text: line, skills: skillsIn(line), round });
  }
}

/** A note of the reader's own about an interview they sat. */
export function readNote(path: string, text: string, mtime: number): Experience {
  const title = path.split('/').pop()!.replace(/\.md$/, '');
  return {
    id: `note:${path}`, source: 'note', title, company: companyOf(title), level: levelOf(title, text),
    url: path, date: mtime, questions: questionsIn(text, 60), skills: skillsIn(text),
  };
}

// ── the web, searched by the Claude CLI ──────────────────────────────────

export const RESEARCH_SYSTEM = [
  'You research real interview experiences for one candidate. Search the web, read the',
  'pages, and report only what someone wrote they were actually asked. Never invent a',
  'question, a company or a link. Answer with one JSON array and nothing else.',
].join(' ');

/** What the CLI is asked: the companies that are hiring for the role, at the level wanted. */
export function researchPrompt(role: string, level: string, companies: string[], known: string[]): string {
  return [
    `Find interview experiences from the last 12 months for ${role} roles at ${level} level,`,
    `at these companies first: ${companies.slice(0, 12).join(', ')}.`,
    'Look on LeetCode Discuss, GeeksforGeeks interview experiences, Glassdoor, Blind, Reddit,',
    'Medium and personal blogs. Up to 8 write-ups, newest first.',
    known.length ? `Leave out these, already known:\n${known.slice(0, 40).join('\n')}` : '',
    'Each item: {"company": string, "title": string, "level": "intern|junior|mid|senior|staff",',
    '"url": string, "date": "YYYY-MM", "rounds": [{"name": string, "questions": [string]}]}.',
    'Questions in the words used, one per string, at most 12 per round.',
  ].filter(Boolean).join('\n');
}

/** The CLI's answer read into experiences. Anything that is not one is left out. */
export function readResearch(answer: string, now: number): Experience[] {
  const start = answer.indexOf('[');
  const end = answer.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let list: unknown;
  try { list = JSON.parse(answer.slice(start, end + 1)); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out: Experience[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    const url = typeof raw.url === 'string' ? raw.url : '';
    if (!/^https?:\/\//.test(url)) continue;
    const rounds = Array.isArray(raw.rounds) ? (raw.rounds as Record<string, unknown>[]) : [];
    const questions: Question[] = [];
    for (const r of rounds) {
      const name = typeof r.name === 'string' ? r.name.slice(0, 60) : undefined;
      for (const q of Array.isArray(r.questions) ? r.questions : []) {
        if (typeof q === 'string' && q.trim().length > 8) questions.push({ text: q.trim().slice(0, 260), skills: skillsIn(q), round: name });
      }
    }
    if (!questions.length) continue;
    const title = typeof raw.title === 'string' ? raw.title : 'Interview experience';
    const level = ['intern', 'junior', 'mid', 'senior', 'staff'].includes(String(raw.level)) ? (raw.level as Level) : levelOf(title);
    out.push({
      id: `web:${url}`, source: 'web', title, company: typeof raw.company === 'string' ? raw.company : companyOf(title), level, url,
      date: Date.parse(`${text(raw.date)}-01`) || now, questions,
      skills: [...new Set(questions.flatMap(q => q.skills))],
    });
  }
  return out;
}
