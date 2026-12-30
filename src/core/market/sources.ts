// Where jobs come from: what to ask each source, and how to read what it answers.
//
// Every source here is a public listing that companies publish for exactly this, read
// the way their own careers pages read it. No scraping of sites that ask not to be
// scraped, and nothing that needs an account, except the two keyed sources, which run
// only when a key of the reader's own is given.
//
//   Company boards  Greenhouse, Lever, Ashby, SmartRecruiters, Workday and Recruitee,
//                   one board per company. The list below was checked board by board.
//   Remote boards   Himalayas, Remotive, RemoteOK, Jobicy, We Work Remotely, Arbeitnow.
//   Hacker News     the month's "Who is hiring?" thread.
//   Keyed           Adzuna (India, which reaches Naukri-style listings) and JSearch
//                   (Google for Jobs: LinkedIn, Naukri, Indeed and the rest).
//
// Nothing here fetches. The view sends each request and hands back the body.

import { plain, type RawJob } from './jobs.ts';

export interface Req {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

/** A job as a list gives it; `detail` says where its description is when the list has none. */
export interface Listed extends RawJob {
  detail?: Req;
}

export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'workday' | 'recruitee';

export interface Board {
  ats: Ats;
  token: string;
  name: string;
  /** Builds in or hires in India. */
  india?: boolean;
  /** Workday only: the host's wd number and the site's name. */
  wd?: string;
  site?: string;
}

const B = (ats: Ats, token: string, name: string, india = false, more: Partial<Board> = {}): Board => ({ ats, token, name, india, ...more });

/** Company boards, each one checked to answer (December 2026). India first. */
export const BOARDS: Board[] = [
  // India
  B('smartrecruiters', 'Swiggy', 'Swiggy', true),
  B('smartrecruiters', 'Freshworks', 'Freshworks', true),
  B('smartrecruiters', 'Mindtickle', 'Mindtickle', true),
  B('lever', 'paytm', 'Paytm', true),
  B('lever', 'meesho', 'Meesho', true),
  B('lever', 'cred', 'CRED', true),
  B('lever', 'zeta', 'Zeta', true),
  B('lever', 'fampay', 'FamPay', true),
  B('lever', 'pocketfm', 'Pocket FM', true),
  B('lever', 'fi', 'Fi Money', true),
  B('greenhouse', 'groww', 'Groww', true),
  B('greenhouse', 'inmobi', 'InMobi', true),
  B('greenhouse', 'glance', 'Glance', true),
  B('greenhouse', 'slice', 'slice', true),
  B('greenhouse', 'druva', 'Druva', true),
  B('greenhouse', 'porter', 'Porter', true),
  B('ashby', 'sarvam', 'Sarvam AI', true),
  B('ashby', 'atlan', 'Atlan', true),
  B('ashby', 'composio', 'Composio', true),
  B('workday', 'paypal', 'PayPal', true, { wd: 'wd1', site: 'jobs' }),
  B('workday', 'salesforce', 'Salesforce', true, { wd: 'wd12', site: 'External_Career_Site' }),
  B('workday', 'adobe', 'Adobe', true, { wd: 'wd5', site: 'external_experienced' }),
  B('workday', 'nvidia', 'NVIDIA', true, { wd: 'wd5', site: 'NVIDIAExternalCareerSite' }),
  B('workday', 'mastercard', 'Mastercard', true, { wd: 'wd1', site: 'CorporateCareers' }),
  B('greenhouse', 'agoda', 'Agoda', false),
  B('smartrecruiters', 'Grab', 'Grab', false),
  B('lever', 'ninjavan', 'Ninja Van', false),
  // Everywhere else: companies known for their iOS apps.
  B('greenhouse', 'airbnb', 'Airbnb'), B('greenhouse', 'stripe', 'Stripe'), B('greenhouse', 'duolingo', 'Duolingo'),
  B('greenhouse', 'pinterest', 'Pinterest'), B('greenhouse', 'reddit', 'Reddit'), B('greenhouse', 'robinhood', 'Robinhood'),
  B('greenhouse', 'coinbase', 'Coinbase'), B('greenhouse', 'lyft', 'Lyft'), B('greenhouse', 'instacart', 'Instacart'),
  B('greenhouse', 'discord', 'Discord'), B('greenhouse', 'figma', 'Figma'), B('greenhouse', 'dropbox', 'Dropbox'),
  B('greenhouse', 'monzo', 'Monzo'), B('greenhouse', 'n26', 'N26'), B('greenhouse', 'wise', 'Wise'),
  B('greenhouse', 'chime', 'Chime'), B('greenhouse', 'affirm', 'Affirm'), B('greenhouse', 'brex', 'Brex'),
  B('greenhouse', 'toast', 'Toast'), B('greenhouse', 'peloton', 'Peloton'), B('greenhouse', 'roblox', 'Roblox'),
  B('greenhouse', 'squarespace', 'Squarespace'), B('greenhouse', 'nextdoor', 'Nextdoor'),
  B('greenhouse', 'truecaller', 'Truecaller'), B('greenhouse', 'deliveroo', 'Deliveroo'), B('greenhouse', 'wolt', 'Wolt'),
  B('greenhouse', 'life360', 'Life360'), B('greenhouse', 'oura', 'Oura'), B('greenhouse', 'proton', 'Proton'),
  B('greenhouse', 'block', 'Block'), B('greenhouse', 'okx', 'OKX'), B('greenhouse', 'binance', 'Binance'),
  B('lever', 'spotify', 'Spotify'), B('lever', 'matchgroup', 'Match Group'), B('lever', 'wealthfront', 'Wealthfront'),
  B('ashby', 'notion', 'Notion'), B('ashby', 'linear', 'Linear'), B('ashby', 'ramp', 'Ramp'), B('ashby', 'whoop', 'WHOOP'),
  B('ashby', 'openai', 'OpenAI'), B('ashby', 'perplexity', 'Perplexity'), B('ashby', 'airwallex', 'Airwallex'),
  B('ashby', 'elevenlabs', 'ElevenLabs'), B('ashby', 'nubank', 'Nubank'), B('ashby', 'plaid', 'Plaid'),
  B('ashby', 'supabase', 'Supabase'), B('ashby', 'headway', 'Headway'), B('ashby', 'granola', 'Granola'),
  B('ashby', 'clickup', 'ClickUp'), B('ashby', 'replit', 'Replit'),
  B('smartrecruiters', 'Wise', 'Wise'), B('smartrecruiters', 'DeliveryHero', 'Delivery Hero'), B('smartrecruiters', 'Canva', 'Canva'),
  B('recruitee', 'bunq', 'bunq'),
];

/** A board's own name for itself in a job's id. */
const idOf = (b: Board, id: string | number) => `${b.ats}:${b.token}:${id}`;
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v ? Date.parse(v) || 0 : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const isRemote = (...parts: unknown[]) => parts.some(p => /\bremote\b/i.test(str(p)));

// ── company boards ───────────────────────────────────────────────────────

/** The requests that list a board's jobs. Big boards are asked only for the job's own
 *  words: iOS and mobile, unless another job is studied for. */
export function boardLists(b: Board, q: string[] = ['iOS', 'mobile']): Req[] {
  switch (b.ats) {
    case 'greenhouse': return [{ url: `https://boards-api.greenhouse.io/v1/boards/${b.token}/jobs` }];
    case 'lever': return [{ url: `https://api.lever.co/v0/postings/${b.token}?mode=json` }];
    case 'ashby': return [{ url: `https://api.ashbyhq.com/posting-api/job-board/${b.token}` }];
    case 'recruitee': return [{ url: `https://${b.token}.recruitee.com/api/offers/` }];
    case 'smartrecruiters': return q.slice(0, 2).map(w => ({ url: `https://api.smartrecruiters.com/v1/companies/${b.token}/postings?limit=100&q=${encodeURIComponent(w)}` }));
    case 'workday': return (q[0] === 'iOS' ? ['iOS', 'mobile developer'] : q.slice(0, 2)).map(w => ({
      url: `https://${b.token}.${b.wd}.myworkdayjobs.com/wday/cxs/${b.token}/${b.site}/jobs`,
      method: 'POST' as const,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: w }),
    }));
  }
}

/** A board's list read into jobs. Those without a description say where to find it. */
export function readBoard(b: Board, body: unknown): Listed[] {
  const d = obj(body);
  switch (b.ats) {
    case 'greenhouse': return arr(d.jobs).map(j => ({
      id: idOf(b, str(j.id)), via: 'Greenhouse', company: b.name, title: str(j.title).trim(),
      place: str(obj(j.location).name), remote: isRemote(obj(j.location).name), url: str(j.absolute_url),
      posted: num(j.first_published) || num(j.updated_at), text: plain(str(j.content)),
      detail: j.content ? undefined : { url: `https://boards-api.greenhouse.io/v1/boards/${b.token}/jobs/${str(j.id)}` },
    }));
    case 'lever': return arr(body).map(j => {
      const c = obj(j.categories);
      const lists = arr(j.lists).map(l => `${str(l.text)}\n${plain(str(l.content))}`).join('\n');
      return {
        id: idOf(b, str(j.id)), via: 'Lever', company: b.name, title: str(j.text).trim(),
        place: [str(c.location), ...((c.allLocations as string[] | undefined) || [])].filter(Boolean).join(' · '),
        remote: str(j.workplaceType) === 'remote' || isRemote(c.location), url: str(j.hostedUrl),
        posted: num(j.createdAt), text: [str(j.descriptionPlain), lists, str(j.additionalPlain)].filter(Boolean).join('\n'),
      };
    });
    case 'ashby': return arr(d.jobs).map(j => ({
      id: idOf(b, str(j.id)), via: 'Ashby', company: b.name, title: str(j.title).trim(),
      place: [str(j.location), ...arr(j.secondaryLocations).map(l => str(l.location))].filter(Boolean).join(' · '),
      remote: j.isRemote === true || str(j.workplaceType) === 'Remote', url: str(j.jobUrl),
      posted: num(j.publishedAt), text: str(j.descriptionPlain) || plain(str(j.descriptionHtml)),
    }));
    case 'recruitee': return arr(d.offers).map(j => ({
      id: idOf(b, str(j.id)), via: 'Recruitee', company: str(j.company_name) || b.name, title: str(j.title).trim(),
      place: str(j.location), remote: j.remote === true, url: str(j.careers_url),
      posted: num(j.published_at), text: plain(`${str(j.description)}\n${str(j.requirements)}`),
    }));
    case 'smartrecruiters': return arr(d.content).map(j => {
      const l = obj(j.location);
      return {
        id: idOf(b, str(j.id)), via: 'SmartRecruiters', company: str(obj(j.company).name) || b.name, title: str(j.name).trim(),
        place: [str(l.city), str(l.country).toUpperCase() === 'IN' ? 'India' : str(l.country)].filter(Boolean).join(', '),
        remote: l.remote === true, url: `https://jobs.smartrecruiters.com/${b.token}/${str(j.id)}`,
        posted: num(j.releasedDate), text: '',
        detail: { url: `https://api.smartrecruiters.com/v1/companies/${b.token}/postings/${str(j.id)}` },
      };
    });
    case 'workday': return arr(d.jobPostings).map(j => {
      const path = str(j.externalPath);
      return {
        id: idOf(b, path.split('_').pop() || path), via: 'Workday', company: b.name, title: str(j.title).trim(),
        place: str(j.locationsText), remote: isRemote(j.locationsText, j.remoteType),
        url: `https://${b.token}.${b.wd}.myworkdayjobs.com/${b.site}${path}`,
        posted: workdayPosted(str(j.postedOn), Date.now()), text: '',
        detail: { url: `https://${b.token}.${b.wd}.myworkdayjobs.com/wday/cxs/${b.token}/${b.site}${path}`, headers: { Accept: 'application/json' } },
      };
    });
  }
}

/** "Posted 3 Days Ago", "Posted Today", "Posted 30+ Days Ago" as a time. */
export function workdayPosted(s: string, now: number): number {
  if (/today/i.test(s)) return now;
  if (/yesterday/i.test(s)) return now - 86_400_000;
  const m = s.match(/(\d+)\+?\s*days?/i);
  return m ? now - Number(m[1]) * 86_400_000 : 0;
}

/** The description out of a job's own page, for the boards whose lists leave it out. */
export function readDetail(ats: Ats, body: unknown): { text: string; place?: string; url?: string } {
  const d = obj(body);
  switch (ats) {
    case 'greenhouse': return { text: plain(str(d.content)) };
    case 'smartrecruiters': {
      const sec = obj(obj(d.jobAd).sections);
      return { text: plain(['jobDescription', 'qualifications', 'additionalInformation'].map(k => str(obj(sec[k]).text)).join('\n')) };
    }
    case 'workday': {
      const i = obj(d.jobPostingInfo);
      return { text: plain(str(i.jobDescription)), place: str(i.location) || undefined, url: str(i.externalUrl) || undefined };
    }
    default: return { text: '' };
  }
}

// ── remote boards and Hacker News ────────────────────────────────────────

export type Aggregator = 'amazon' | 'atlassian' | 'himalayas' | 'remotive' | 'remoteok' | 'jobicy' | 'wwr' | 'arbeitnow' | 'hn';

export const AGGREGATORS: { id: Aggregator; name: string }[] = [
  { id: 'amazon', name: 'Amazon Jobs' },
  { id: 'atlassian', name: 'Atlassian Careers' },
  { id: 'himalayas', name: 'Himalayas' },
  { id: 'remotive', name: 'Remotive' },
  { id: 'remoteok', name: 'RemoteOK' },
  { id: 'jobicy', name: 'Jobicy' },
  { id: 'wwr', name: 'We Work Remotely' },
  { id: 'arbeitnow', name: 'Arbeitnow' },
  { id: 'hn', name: 'Hacker News' },
];

/** What to ask each aggregator; `q` is the job's search words, iOS's by default. */
export function aggregatorLists(a: Aggregator, q: string[] = ['iOS', 'mobile']): Req[] {
  const ios = q[0] === 'iOS';
  const e = encodeURIComponent;
  switch (a) {
    case 'amazon': return q.slice(0, 2).map(w => ({ url: `https://www.amazon.jobs/en/search.json?base_query=${e(w)}&loc_query=India&result_limit=100&sort=recent` }));
    case 'atlassian': return [{ url: 'https://www.atlassian.com/endpoint/careers/listings' }];
    case 'himalayas': return [1, 2, 3].map(p => ({ url: `https://himalayas.app/jobs/api/search?q=${ios ? 'ios' : e(q[0])}&page=${p}` }));
    case 'remotive': return [{ url: ios ? 'https://remotive.com/api/remote-jobs?category=software-dev&limit=300' : `https://remotive.com/api/remote-jobs?search=${e(q[0])}&limit=300` }];
    case 'remoteok': return [{ url: 'https://remoteok.com/api' }];
    case 'jobicy': return [{ url: `https://jobicy.com/api/v2/remote-jobs?count=100&tag=${ios ? 'ios' : e(q[0].toLowerCase())}` }];
    case 'wwr': return [{ url: 'https://weworkremotely.com/remote-jobs.rss', headers: { Accept: 'application/rss+xml, text/xml' } }];
    case 'arbeitnow': return [{ url: 'https://www.arbeitnow.com/api/job-board-api' }];
    // The thread is found first; its comments are a second request (`hnThread`).
    case 'hn': return [{ url: 'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=hiring&hitsPerPage=5' }];
  }
}

export function readAggregator(a: Aggregator, body: unknown, text = ''): Listed[] {
  const d = obj(body);
  const id = (x: unknown) => `${a}:${str(x)}`;
  switch (a) {
    case 'amazon': return arr(d.jobs).map(j => ({
      id: id(j.id_icims || j.id), via: 'Amazon Jobs', company: str(j.company_name) || 'Amazon', title: str(j.title).trim(),
      place: str(j.normalized_location) || str(j.location), remote: false, url: `https://www.amazon.jobs${str(j.job_path)}`,
      posted: num(j.posted_date), text: plain([j.description, j.basic_qualifications, j.preferred_qualifications].map(str).join('\n')),
    }));
    case 'atlassian': return arr(body).map(j => {
      const where = Array.isArray(j.locations) ? (j.locations as unknown[]).map(str) : [str(j.locations)];
      return {
        id: id(j.id), via: 'Atlassian Careers', company: 'Atlassian', title: str(j.title).trim(),
        place: where.map(w => w.replace(/\s+/g, ' ').replace(/\s*-\s*\d{6}.*$/, '').trim()).join(' · '), remote: where.some(w => /remote/i.test(w)),
        url: str(j.applyUrl).replace(/\?mode=apply$/, ''), posted: 0,
        text: plain([j.overview, j.responsibilities, j.qualifications].map(str).join('\n')),
      };
    });
    case 'himalayas': return arr(d.jobs).map(j => ({
      id: id(j.guid || j.applicationLink), via: 'Himalayas', company: str(j.companyName), title: str(j.title).trim(),
      place: himalayasPlace(j.locationRestrictions),
      remote: true, url: str(j.applicationLink) || str(j.guid),
      posted: unix(j.pubDate), text: plain(str(j.description)),
    }));
    case 'remotive': return arr(d.jobs).map(j => ({
      id: id(j.id), via: 'Remotive', company: str(j.company_name), title: str(j.title).trim(),
      place: `Remote (${str(j.candidate_required_location) || 'anywhere'})`, remote: true, url: str(j.url),
      posted: num(j.publication_date), text: plain(str(j.description)),
    }));
    case 'remoteok': return arr(body).filter(j => j.position).map(j => ({
      id: id(j.id), via: 'RemoteOK', company: str(j.company), title: str(j.position).trim(),
      place: `Remote${j.location ? ` (${str(j.location)})` : ''}`, remote: true, url: str(j.url),
      posted: unix(j.epoch), text: plain(str(j.description)),
    }));
    case 'jobicy': return arr(d.jobs).map(j => ({
      id: id(j.id), via: 'Jobicy', company: str(j.companyName), title: plain(str(j.jobTitle)),
      place: `Remote (${str(j.jobGeo) || 'anywhere'})`, remote: true, url: str(j.url),
      posted: num(j.pubDate), text: plain(str(j.jobDescription)),
    }));
    case 'arbeitnow': return arr(d.data).map(j => ({
      id: id(j.slug), via: 'Arbeitnow', company: str(j.company_name), title: str(j.title).trim(),
      place: `${str(j.location)}${j.remote ? ' (remote)' : ''}`, remote: j.remote === true, url: str(j.url),
      posted: unix(j.created_at), text: plain(str(j.description)),
    }));
    case 'wwr': return readRss(text);
    case 'hn': return [];
  }
}

/** Himalayas lists every country a remote job can be done from, often dozens: India first
 *  when it is one of them, so the place is read as India and not as somewhere else. */
function himalayasPlace(v: unknown): string {
  const list = Array.isArray(v) ? (v as unknown[]).map(str).filter(Boolean) : [];
  if (!list.length) return 'Remote (anywhere)';
  const india = list.includes('India');
  const rest = list.filter(c => c !== 'India');
  const shown = [...(india ? ['India'] : []), ...rest].slice(0, 6);
  return `Remote (${shown.join(', ')}${list.length > shown.length ? ` +${list.length - shown.length}` : ''})`;
}

/** Seconds or milliseconds or a date string, as milliseconds. */
function unix(v: unknown): number {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  return num(v);
}

/** We Work Remotely's feed: "Company: Title" in each item's title. */
export function readRss(xml: string): Listed[] {
  const out: Listed[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (t: string) => {
      const x = m[1].match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`));
      return x ? x[1].trim() : '';
    };
    const head = plain(tag('title'));
    const at = head.indexOf(':');
    const link = tag('link') || tag('guid');
    out.push({
      id: `wwr:${link.split('/').pop() || head}`, via: 'We Work Remotely',
      company: at > 0 ? head.slice(0, at).trim() : '', title: (at > 0 ? head.slice(at + 1) : head).trim(),
      place: `Remote (${plain(tag('region')) || 'anywhere'})`, remote: true, url: link,
      posted: Date.parse(tag('pubDate')) || 0, text: plain(tag('description')),
    });
  }
  return out;
}

/** The newest "Who is hiring?" thread, and the request for its comments. */
export function hnThread(body: unknown): Req | null {
  const hit = arr(obj(body).hits).find(h => /who is hiring/i.test(str(h.title)));
  return hit ? { url: `https://hn.algolia.com/api/v1/items/${str(hit.objectID)}` } : null;
}

/** A piece of an advert's first line that is a role and not its pay, or a sentence about the company. */
const isRole = (p: string) => p.length <= 80 && !/[$\u20ac\u00a3]|\b(?:is an?|we are|i'm|on a mission)\b/i.test(p);

/** The comments of a "Who is hiring?" thread that hire for iOS or mobile. Each one opens
 *  "Company | Role | Place | Remote", give or take; the role is taken from the line, or
 *  else from the first time the text names one. */
export function readHn(body: unknown, words?: RegExp): Listed[] {
  const out: Listed[] = [];
  for (const c of arr(obj(body).children)) {
    const html = str(c.text);
    if (!html || !(words || /\b(?:ios|swift|mobile)\b/i).test(html)) continue;
    const text = plain(html);
    const first = text.split('\n')[0];
    const parts = first.split('|').map(p => p.trim()).filter(Boolean);
    let role: string | undefined;
    if (words) role = parts.slice(1).find(p => isRole(p) && words.test(p)) || text.match(new RegExp(`[^.\\n|]{0,30}(?:${words.source})[^.\\n|,]{0,30}`, 'i'))?.[0]?.trim();
    else {
      const named = text.match(/\b(?:(?:senior|staff|lead|junior|founding|principal)\s+)?(?:ios|mobile|swift)\s+(?:engineer|developer)s?\b/i);
      role = parts.slice(1).find(p => isRole(p) && /\b(?:ios|mobile|swift)\b/i.test(p) && /\b(?:engineer|developer|dev)\b/i.test(p)) || named?.[0];
    }
    if (!role) continue;
    const place = parts.filter(p => p !== parts[0] && p !== role && !/^https?:/i.test(p)).slice(0, 2).join(' · ');
    out.push({
      id: `hn:${str(c.id)}`, via: 'Hacker News', company: (parts[0] || '').slice(0, 60), title: role.replace(/\b\w/g, ch => ch.toUpperCase()),
      place, remote: /\bremote\b/i.test(first), url: `https://news.ycombinator.com/item?id=${str(c.id)}`,
      posted: unix(c.created_at_i), text,
    });
  }
  return out;
}

// ── keyed sources ────────────────────────────────────────────────────────

export interface Keys {
  adzunaId?: string;
  adzunaKey?: string;
  jsearch?: string;
}

/** Adzuna's India search: one request a page, two pages of fifty. */
export function adzunaLists(k: Keys, what = 'ios developer'): Req[] {
  if (!k.adzunaId || !k.adzunaKey) return [];
  return [1, 2].map(p => ({
    url: `https://api.adzuna.com/v1/api/jobs/in/search/${p}?app_id=${encodeURIComponent(k.adzunaId!)}&app_key=${encodeURIComponent(k.adzunaKey!)}&what=${encodeURIComponent(what)}&results_per_page=50&max_days_old=30`,
  }));
}

export function readAdzuna(body: unknown): Listed[] {
  return arr(obj(body).results).map(j => ({
    id: `adzuna:${str(j.id)}`, via: 'Adzuna', company: str(obj(j.company).display_name), title: plain(str(j.title)),
    place: str(obj(j.location).display_name) || 'India', remote: isRemote(j.title, j.description), url: str(j.redirect_url),
    posted: num(j.created), text: plain(str(j.description)),
  }));
}

/** JSearch, which reads Google for Jobs: India and remote, posted this month. */
export function jsearchLists(k: Keys, title = 'iOS developer'): Req[] {
  if (!k.jsearch) return [];
  const headers = { 'X-RapidAPI-Key': k.jsearch, 'X-RapidAPI-Host': 'jsearch.p.rapidapi.com' };
  return [`${title} in India`, `remote ${title}`].map(q => ({
    url: `https://jsearch.p.rapidapi.com/search?query=${encodeURIComponent(q)}&page=1&num_pages=2&date_posted=month`,
    headers,
  }));
}

export function readJsearch(body: unknown): Listed[] {
  return arr(obj(body).data).map(j => ({
    id: `jsearch:${str(j.job_id)}`, via: `JSearch${j.job_publisher ? ` · ${str(j.job_publisher)}` : ''}`,
    company: str(j.employer_name), title: str(j.job_title).trim(),
    place: [str(j.job_city), str(j.job_state), str(j.job_country) === 'IN' ? 'India' : str(j.job_country)].filter(Boolean).join(', '),
    remote: j.job_is_remote === true, url: str(j.job_apply_link),
    posted: unix(j.job_posted_at_timestamp), text: str(j.job_description),
  }));
}
