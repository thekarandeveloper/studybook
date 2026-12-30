// A job, as every source is brought to it, and what is read off it: is it an iOS role,
// at what level, where, and which skills it asks for.
//
// Read off the job's own words with rules rather than asked of a model: there are a few
// hundred of them a day, the answer has to be the same every time, and the rules are
// short enough to be wrong in ways one can see and fix.

import { skillsIn } from './skills.ts';

export type Level = 'intern' | 'junior' | 'mid' | 'senior' | 'staff';
export type Region = 'india' | 'remote' | 'abroad';
/** 'ios' or 'mobile' for the iOS engine; 'main' for the job a role profile describes. */
export type Role = string;
/** Says which role a job is, or null when it is not the job studied for. */
export type RoleMatch = (title: string, text: string) => Role | null;

/** What a source gives, before anything is read off it. */
export interface RawJob {
  /** `<source>:<board>:<its own id>`, stable across runs. */
  id: string;
  /** Which source found it: a job board's name, or an aggregator's. */
  via: string;
  company: string;
  title: string;
  place: string;
  remote: boolean;
  url: string;
  /** When it was posted, in ms, or 0 when the source does not say. */
  posted: number;
  /** The description, as plain text. */
  text: string;
}

export interface Job extends RawJob {
  role: Role;
  level: Level;
  region: Region;
  /** The fewest years of experience it asks for, when it says. */
  years?: number;
  skills: string[];
  /** First and last time a run found it open. */
  seen: number;
  last: number;
}

const IOS = /\bios\b|\bswift(?:ui)?\b|\biphone\b|\bipad\b|\bapple platforms?\b|\bxcode\b/i;
const MOBILE = /\bmobile\b|\bapp developer\b|\bapps? engineer\b|\breact[- ]native\b|\bflutter\b/i;
/** Roles that say mobile but are not building apps. */
const NOT_APPS = /\b(?:qa|quality|test(?:ing)?|sdet|automation|support|sales|marketing|designer|design|product manager|program manager|recruit\w*|security analyst|it systems|client platform|device management|mdm|it admin|scientist|research(?:er)?|robot\w*|locomotion|loco-manipulation|compliance|legal|counsel|advisory|risk|audit\w*|account(?:ant|ing)|finance|fraud|operations|technician|driver|nurse|editor|writer|data analyst|business analyst|partnerships?|customer)\b/i;

/** A title as a list can show it: one line, with what an advert puts round the job's name left off. */
export function cleanTitle(title: string): string {
  const t = title.replace(/\s+/g, ' ').replace(/^(?:hiring|now hiring|we(?:'|\u2019)?re hiring|two roles|roles?)\s*:?\s+/i, '').replace(/\b(?:IOS|Ios)\b/g, 'iOS').trim();
  return t.length <= 90 ? t : `${t.slice(0, 88).replace(/\s+\S*$/, '')}\u2026`;
}

/** Whether a job builds iOS apps, mobile apps in general, or neither. */
export function roleOf(title: string, text = ''): Role | null {
  if (NOT_APPS.test(title)) return null;
  if (/\bandroid\b/i.test(title) && !IOS.test(title)) return null;
  if (IOS.test(title)) return 'ios';
  if (MOBILE.test(title)) {
    // "Mobile engineer" with no platform in the title: iOS if the description asks for it.
    return IOS.test(text) ? 'ios' : 'mobile';
  }
  return null;
}

/** The fewest years a description asks for: "3+ years", "2-4 years", "at least 5 years". */
export function yearsOf(text: string): number | undefined {
  const found: number[] = [];
  const re = /(\d{1,2})\s*(?:\+|plus)?\s*(?:-|–|to)?\s*(?:\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b/gi;
  for (const m of text.matchAll(re)) {
    const n = Number(m[1]);
    if (n >= 0 && n <= 20) found.push(n);
  }
  return found.length ? Math.min(...found) : undefined;
}

/** The level a job is at: from its title, else from the years it asks for, else mid. */
export function levelOf(title: string, text = ''): Level {
  const t = title.toLowerCase();
  if (/\bintern(?:ship)?\b|\btrainee\b|\bapprentice\b/.test(t)) return 'intern';
  if (/\bstaff\b|\bprincipal\b|\blead\b|\bmanager\b|\bhead of\b|\bdirector\b|\barchitect\b|\bvp\b|\bdistinguished\b/.test(t)) return 'staff';
  if (/\bsenior\b|\bsr\.?\b|\bsde[- ]?(?:3|iii)\b|\bengineer\s+(?:iii|3)\b|\blevel\s*3\b|\bl5\b/.test(t)) return 'senior';
  if (/\bjunior\b|\bjr\.?\b|\bassociate\b|\bgraduate\b|\bentry[- ]level\b|\bfresher\b|\bnew grad\b|\bsde[- ]?(?:1|i)\b|\bengineer\s+(?:i|1)\b|\bl3\b/.test(t)) return 'junior';
  if (/\bsde[- ]?(?:2|ii)\b|\bengineer\s+(?:ii|2)\b|\bmid[- ]?level\b|\bl4\b/.test(t)) return 'mid';
  const y = yearsOf(text);
  if (y === undefined) return 'mid';
  if (y <= 1) return 'junior';
  if (y <= 4) return 'mid';
  if (y <= 7) return 'senior';
  return 'staff';
}

const INDIA = /\bindia\b|\bbengaluru\b|\bbangalore\b|\bgurgaon\b|\bgurugram\b|\bnoida\b|\bpune\b|\bhyderabad\b|\bmumbai\b|\bchennai\b|\bdelhi\b|\bncr\b|\bkolkata\b|\bahmedabad\b|\bjaipur\b|\bindore\b|\bkochi\b|\bchandigarh\b|\bthiruvananthapuram\b|\bcoimbatore\b/i;
/** Remote, but only for people in a country that is not India. */
const REMOTE_ELSEWHERE = /\b(?:us|usa|u\.s\.|united states|canada|uk|united kingdom|europe|eu|emea|latam|brazil|germany|mexico|americas|north america)\b[^,;|]{0,12}\b(?:only|based|remote)\b|\bremote\b[^,;|]{0,20}\b(?:us|usa|u\.s\.|united states|canada|uk|europe|eu|emea|latam|brazil|germany|americas)\b/i;

const ELSEWHERE = /\b(?:us|usa|united states|canada|mexico|brazil|argentina|uk|united kingdom|england|ireland|germany|france|spain|portugal|netherlands|belgium|poland|sweden|norway|denmark|finland|switzerland|austria|italy|greece|romania|ukraine|turkey|israel|uae|united arab emirates|saudi arabia|singapore|malaysia|indonesia|philippines|vietnam|thailand|japan|south korea|korea|china|hong kong|taiwan|australia|new zealand|south africa|nigeria|kenya|egypt|europe|emea|latam|americas|north america)\b/i;

/** Where a job can be done from, as far as someone in India is concerned. */
export function regionOf(place: string, remote: boolean): Region {
  if (INDIA.test(place)) return 'india';
  const anywhere = remote || /\bremote\b|\banywhere\b|\bworldwide\b|\bglobal\b/i.test(place);
  if (!anywhere) return 'abroad';
  if (/\banywhere\b|\bworldwide\b|\bglobal\b|\bapac\b|\basia\b/i.test(place)) return 'remote';
  // Remote, but from one named country that is not India: "Remote (Sweden)", "United States".
  if (REMOTE_ELSEWHERE.test(place) || ELSEWHERE.test(place)) return 'abroad';
  return 'remote';
}

/** Everything read off a job, or null when it is not the role studied for. */
export function classify(raw: RawJob, now: number, before?: Job, match: RoleMatch = roleOf): Job | null {
  const role = match(raw.title, raw.text);
  if (!role) return null;
  const all = `${raw.title}\n${raw.text}`;
  return {
    ...raw,
    title: cleanTitle(raw.title),
    role,
    level: levelOf(raw.title, raw.text),
    region: regionOf(raw.place, raw.remote),
    years: yearsOf(raw.text),
    skills: skillsIn(all),
    seen: before?.seen ?? now,
    last: now,
  };
}

/**
 * The same job listed more than once, as some boards list one opening for every country
 * it can be done from, or two sources list the same post: one job, its places joined, and
 * the best region of them kept (India over remote over abroad).
 */
export function dedupe(jobs: Job[]): Job[] {
  const rank: Record<Region, number> = { india: 0, remote: 1, abroad: 2 };
  const by = new Map<string, Job>();
  for (const j of jobs) {
    const key = `${j.company}|${j.title}`.toLowerCase().replace(/[^a-z0-9|]+/g, ' ').trim();
    const have = by.get(key);
    if (!have) { by.set(key, { ...j }); continue; }
    const better = rank[j.region] < rank[have.region];
    if (better) { have.region = j.region; have.url = j.url; }
    if (j.place && !have.place.includes(j.place)) have.place = (better ? `${j.place} · ${have.place}` : `${have.place} · ${j.place}`).slice(0, 300);
    have.posted = Math.max(have.posted, j.posted);
    have.seen = Math.min(have.seen, j.seen);
  }
  return [...by.values()];
}

/** HTML, or HTML escaped once more as some boards send it, made into plain text. */
export function plain(html: string): string {
  if (!html) return '';
  let t = html;
  if (/&lt;\w/.test(t)) t = decode(t);
  t = t
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*br\s*\/?>|<p(?:\s[^>]*)?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|tr|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ');
  return decode(t).replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function decode(t: string): string {
  return t
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** How long ago, said the short way: "today", "3d", "2w", "4mo". */
export function ago(ms: number, now: number): string {
  if (!ms) return '';
  const d = Math.floor((now - ms) / 86_400_000);
  if (d <= 0) return 'today';
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  return `${Math.floor(d / 30)}mo`;
}
