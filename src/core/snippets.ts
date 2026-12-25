// A snippet you write yourself: the steps on the page, the code behind a button.
//
// Reading code teaches nothing. Writing it does. So a code block in this vault is read as
// two halves: a short list of what each part of it has to do, which is on the page, and
// the code itself, which is hidden until the reader asks for it. They write it from the
// steps, then open the code and compare.
//
// The format is one steps callout directly above a fenced block:
//
//     > [!steps] Write it yourself
//     > **Struct**
//     > - A value type for one saved login, identified by its own id
//     > - Holds only what a row shows
//     >
//     > **Body**
//     > - A list over the items, one small view a row
//
//     ```swift
//     …
//     ```
//
// Two rules make it work. The callout must be the block directly above the fence, with
// nothing but blank lines between them, because that is what pairs the two. And a bullet
// says WHAT is needed, never how it is written: no identifiers, no types, no syntax, or
// the reader copies it instead of thinking it out.
//
// Nothing here touches Obsidian or the DOM: this finds the fences in a note's text, reads
// and writes the callout, and builds the prompt. ui/snippets.ts draws it.

import { FIGURE_RULES } from './figure.ts';

/** The callout type that pairs with the fence under it. */
export const STEPS = 'steps';

/** What the callout is headed when StudyBook writes one. */
export const STEPS_TITLE = 'Write it yourself';

/**
 * The languages a snippet is hidden for: the ones somebody learns by typing them out.
 *
 * A shell line, a JSON payload or a log is read, not written from a plan, and hiding it
 * behind a button would only put a click in front of something the eye wants at once.
 */
export const SNIPPET_LANGS = new Set([
  'swift', 'swiftui', 'objc', 'objective-c', 'kotlin', 'kt', 'java', 'dart',
  'c', 'cpp', 'c++', 'cs', 'csharp', 'go', 'rust', 'rs', 'php', 'ruby', 'rb',
  'python', 'py', 'js', 'javascript', 'jsx', 'ts', 'typescript', 'tsx', 'sql',
]);

/** Shorter than this and there is nothing to plan: the code is read at a glance. */
export const MIN_LINES = 4;

/** The language name a fence carries, lower case, without any attributes after it. */
export function langOf(info: string): string {
  return (info.trim().split(/[\s,{]/)[0] || '').toLowerCase();
}

/**
 * The language a rendered fence carries: Obsidian puts `language-swift` on its code
 * element, and a fence that names none gets no such class at all.
 */
export function langFromClasses(classes: Iterable<string>): string {
  for (const c of classes) if (c.startsWith('language-')) return langOf(c.slice(9));
  return '';
}

/** Whether a fence of this language, this long, is a snippet with steps. */
export function isSnippet(lang: string, body: string): boolean {
  if (!SNIPPET_LANGS.has(lang)) return false;
  return body.split('\n').filter(l => l.trim()).length >= MIN_LINES;
}

export interface Fence {
  /** Language name, lower case. '' for a fence that names none. */
  lang: string;
  /** Offset of the start of the opening fence's line. */
  from: number;
  /** Offset just past the closing fence's line, the newline included where there is one. */
  to: number;
  /** The code between the fences, without the fence lines. */
  body: string;
  /** The spaces the fence is indented by. */
  indent: string;
  /** Whether it sits inside a blockquote or a callout, where it is an example of the
   *  format rather than a snippet of its own. */
  quoted: boolean;
}

const OPEN = /^(\s*)(?:>[ \t]?)*(`{3,}|~{3,})[ \t]*([^\n]*)$/;

/**
 * Every fenced block in a note's text, in the order they are written.
 *
 * Written as a line scan rather than one regular expression because a fence can be opened
 * with three backticks and closed with four, and because a nested fence inside a longer
 * one (the way this file's own examples are written) must not be read as a fence of its
 * own: a block ends only at a fence of its own character, at least as long as the one that
 * opened it.
 */
export function fencesOf(text: string): Fence[] {
  const out: Fence[] = [];
  const lines = text.split('\n');
  const at: number[] = [];
  let n = 0;
  for (const line of lines) { at.push(n); n += line.length + 1; }

  for (let i = 0; i < lines.length; i++) {
    const m = OPEN.exec(lines[i]);
    if (!m) continue;
    const [, indent, mark, info] = m;
    const quoted = /^\s*>/.test(lines[i]);
    let end = lines.length;
    const close = new RegExp(`^\\s*(?:>[ \\t]?)*${mark[0] === '`' ? '`' : '~'}{${mark.length},}[ \\t]*$`);
    for (let j = i + 1; j < lines.length; j++) {
      if (close.test(lines[j])) { end = j; break; }
    }
    const body = lines.slice(i + 1, Math.min(end, lines.length)).join('\n');
    const last = Math.min(end, lines.length - 1);
    out.push({
      lang: langOf(info),
      from: at[i],
      to: at[last] + lines[last].length + (last < lines.length - 1 ? 1 : 0),
      body,
      indent,
      quoted,
    });
    i = end;
  }
  return out;
}

/** The snippets of a note: the fences a reader is meant to write out. */
export function snippetsOf(text: string): Fence[] {
  return fencesOf(text).filter(f => !f.quoted && isSnippet(f.lang, f.body));
}

/**
 * Where the steps callout above a fence begins, or -1 when the fence has none.
 *
 * Only blank lines may sit between the two. The callout's own lines are every `>` line
 * running back from there, so a callout of any length is found whole.
 */
export function stepsAbove(text: string, fenceFrom: number): number {
  const before = text.slice(0, fenceFrom);
  const lines = before.split('\n');
  // The slice ends at the start of the fence's line, so the last element is empty.
  let i = lines.length - 2;
  while (i >= 0 && !lines[i].trim()) i--;
  if (i < 0 || !/^\s*>/.test(lines[i])) return -1;
  let first = i;
  while (first > 0 && /^\s*>/.test(lines[first - 1])) first--;
  if (!new RegExp(`^\\s*>\\s*\\[!${STEPS}\\]`, 'i').test(lines[first])) return -1;
  let at = 0;
  for (let k = 0; k < first; k++) at += lines[k].length + 1;
  return at;
}

/** Whether this fence already has its steps. */
export function hasSteps(text: string, fenceFrom: number): boolean {
  return stepsAbove(text, fenceFrom) >= 0;
}

export interface StepSection {
  /** What part of the code it is: Struct, Properties, Init, Body. */
  title: string;
  /** What each part has to do, in words, never in code. */
  bullets: string[];
  /** A drawing of how control moves through the snippet, kept line for line: the Flow part. */
  tree?: string[];
}

/** Whether this line of a plan is a row of a table rather than a bullet. */
export function isRow(line: string): boolean {
  return line.trimStart().startsWith('|');
}

/** The sections of a steps callout, read back out of a note. */
export function parseSteps(callout: string): StepSection[] {
  const out: StepSection[] = [];
  let tree: string[] | null = null;
  for (const raw of callout.split('\n')) {
    const kept = raw.replace(/^\s*>\s?/, '');
    const line = kept.trim();
    // The flow is a small drawing in a fence of its own, kept exactly, spaces and all.
    if (/^(`{3,}|~{3,})/.test(line)) {
      if (tree) tree = null;
      else {
        if (!out.length) out.push({ title: '', bullets: [] });
        tree = out[out.length - 1].tree = [];
      }
      continue;
    }
    if (tree) { tree.push(kept.replace(/\s+$/, '')); continue; }
    // The callout's own title line, and a figure set over the steps, are not steps.
    if (!line || /^\[!/.test(line) || /^!\[\[/.test(line)) continue;
    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!out.length) out.push({ title: '', bullets: [] });
      out[out.length - 1].bullets.push(bullet[1].trim());
      continue;
    }
    // A table says what a bullet cannot: one row per thing, so nothing is left out by
    // running out of room. Its rows are kept exactly as they are.
    if (line.startsWith('|')) {
      if (!out.length) out.push({ title: '', bullets: [] });
      out[out.length - 1].bullets.push(line);
      continue;
    }
    out.push({ title: line.replace(/\*\*/g, '').replace(/^#+\s*/, '').replace(/:$/, '').trim(), bullets: [] });
  }
  return out.filter(s => s.title || s.bullets.length || s.tree?.length);
}

/**
 * A steps callout, as the lines that go into the note.
 *
 * Indented to sit with the fence it belongs to, so a snippet inside a list keeps its
 * place. Sections are separated by a `>` line, which is the blank line of a callout.
 */
export function formatSteps(sections: StepSection[], indent = '', title = STEPS_TITLE): string {
  const lines: string[] = [`${indent}> [!${STEPS}] ${title}`];
  sections.forEach((s, i) => {
    if (i) lines.push(`${indent}>`);
    if (s.title) lines.push(`${indent}> **${s.title}**`);
    if (s.tree?.length) {
      lines.push(`${indent}>`, `${indent}> \`\`\`text`);
      for (const t of s.tree) lines.push(`${indent}> ${t}`.replace(/\s+$/, ''));
      lines.push(`${indent}> \`\`\``);
    }
    let prev: 'title' | 'row' | 'bullet' | null = s.title ? 'title' : null;
    for (const b of s.bullets) {
      const row = isRow(b);
      // A table straight under a line of words is read as more of those words: Obsidian
      // draws its pipes as text. It needs a blank line of the callout in front of it, and
      // a bullet after a table needs one too.
      if (prev && (row ? prev !== 'row' : prev === 'row')) lines.push(`${indent}>`);
      lines.push(row ? `${indent}> ${b}` : `${indent}> - ${b}`);
      prev = row ? 'row' : 'bullet';
    }
  });
  return lines.join('\n');
}

/**
 * The note with a steps callout written in above the fence at `fenceFrom`.
 *
 * Nothing in the code is touched, and nothing is removed: the callout and one blank line
 * are put in front of the fence's own line. A fence that already has steps is left alone,
 * so running this twice over a note cannot stack two callouts on one snippet.
 */
export function insertSteps(text: string, fenceFrom: number, sections: StepSection[], indent = '', title = STEPS_TITLE): string {
  if (!sections.length || hasSteps(text, fenceFrom)) return text;
  const block = `${formatSteps(sections, indent, title)}\n\n`;
  return text.slice(0, fenceFrom) + block + text.slice(fenceFrom);
}

/**
 * What the note says around a fence: the heading it sits under and the words in front of
 * it. Read from the note's own text rather than from the page, so the plugin and the
 * batch script hand Claude exactly the same thing.
 */
/** Where a fence's steps callout begins and ends in the note. */
export function planRange(text: string, fenceFrom: number): { at: number; end: number } | null {
  const at = stepsAbove(text, fenceFrom);
  if (at < 0) return null;
  let end = at;
  for (const l of text.slice(at, fenceFrom).split('\n')) {
    if (!/^\s*>/.test(l)) break;
    end += l.length + 1;
  }
  return { at, end };
}

/** A figure set inside a plan, and the part of the plan it follows. */
export interface PlanFigure { file: string; after: string }

/**
 * The figures inside a steps callout, with the part each one follows.
 *
 * A plan is rewritten whole rather than patched, so without this the drawings in it would
 * be thrown out along with the words they were drawn for.
 */
export function figuresIn(callout: string): PlanFigure[] {
  const out: PlanFigure[] = [];
  let after = '';
  for (const raw of callout.split('\n')) {
    const line = raw.replace(/^\s*>\s?/, '').trim();
    const fig = /^!\[\[([^\]]+)\]\]$/.exec(line);
    if (fig) { out.push({ file: fig[1], after }); continue; }
    if (/^\*\*.+\*\*$/.test(line)) after = untagged(line.replace(/\*\*/g, '').trim());
  }
  return out;
}

/**
 * The lines of the snippet a bullet covers, written at its end as "(line 6)" or
 * "(lines 9-12)", or at the end of a part's name for a table part. The page opens just
 * those lines under the bullet, so the plan and the code are read one statement at a time.
 */
const LINE_TAG = /\s*\((?:lines?|L)\s*(\d+)(?:\s*[-\u2013]\s*(\d+))?\)\s*\.?\s*$/i;

export function lineTag(text: string): { text: string; from: number; to: number } | null {
  const m = LINE_TAG.exec(text);
  if (!m) return null;
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  if (!from || to < from) return null;
  return { text: text.slice(0, m.index).replace(/\s+$/, ''), from, to };
}

/** The text with its line tag taken off, if it has one. */
export function untagged(text: string): string {
  return lineTag(text)?.text ?? text;
}

/**
 * The tagged ranges of a plan stretched so that, read one after another, they are the
 * whole listing with no line missing: each one starts right after the range before it ends,
 * so the blank lines, comments and closing braces between two steps go with the step after
 * them, the first starts at line 1 and the last runs to the end. The line numbers then run
 * on without a gap from one step's code to the next. A range that overlaps the one before
 * it is left where it was.
 */
export function continuousRanges(ranges: Array<{ from: number; to: number }>, total: number): Array<{ from: number; to: number }> {
  return ranges.map(r => {
    const before = ranges.filter(o => o !== r && o.to < r.from).reduce((m, o) => Math.max(m, o.to), 0);
    const after = ranges.some(o => o !== r && o.to > r.to);
    return { from: Math.min(r.from, before + 1), to: after ? r.to : Math.max(r.to, total) };
  });
}

/** Lines `from` to `to` of a snippet, counted from 1, with no blank lines at either end. */
export function linesOf(code: string, from: number, to: number): string {
  const all = code.replace(/\n$/, '').split('\n');
  const got = all.slice(Math.max(0, from - 1), Math.min(all.length, to));
  while (got.length && !got[0].trim()) got.shift();
  while (got.length && !got[got.length - 1].trim()) got.pop();
  return got.join('\n');
}

/**
 * The lines of a snippet no part of the plan points at: not blank, not a comment, not a
 * lone closing brace or bracket. Each one is a line the reader opens the code to find and
 * was never told to write, which is the fault that matters, so the writer sends a plan
 * with any of these back with them listed. Empty when the plan has no tags at all.
 */
export function uncovered(code: string, sections: StepSection[]): number[] {
  const seen = new Set<number>();
  let tagged = false;
  for (const s of sections) {
    for (const t of [s.title, ...s.bullets].map(lineTag)) {
      if (!t) continue;
      tagged = true;
      for (let i = t.from; i <= t.to; i++) seen.add(i);
    }
  }
  if (!tagged) return [];
  const out: number[] = [];
  code.replace(/\n$/, '').split('\n').forEach((line, i) => {
    const t = line.trim();
    if (!t || /^(\/\/|#(?!if|else|endif)|\/\*|\*|--)/.test(t) || /^[)}\]]+[;,)]*$/.test(t)) return;
    if (!seen.has(i + 1)) out.push(i + 1);
  });
  return out;
}

/** What the writer adds to its request when a plan left lines out. */
export function coverAsk(code: string, missing: number[]): string {
  const lines = code.replace(/\n$/, '').split('\n');
  return [
    '',
    'An earlier plan for this snippet never covered these lines. Your plan must cover them,',
    'each in a bullet that says what the line does and why, with its line tag, as well as',
    'everything else:',
    ...missing.map(n => `${n}| ${lines[n - 1]}`),
  ].join('\n');
}

/** A freshly written plan with those figures put back where they were. */
export function withFigures(plan: string, figures: PlanFigure[], indent = ''): string {
  if (!figures.length) return plan;
  const lines = plan.split('\n');
  for (const f of [...figures].reverse()) {
    let at = lines.length;
    if (f.after) {
      const start = lines.findIndex(l => untagged(l.replace(/^\s*>\s?/, '').trim().replace(/\*\*/g, '')) === f.after);
      if (start >= 0) {
        // To the end of the part: up to the next part's name, then back over the blank
        // lines in front of it. Not to the first blank line, since a table has one above it.
        at = start + 1;
        while (at < lines.length && !/^\s*>\s*\*\*/.test(lines[at])) at++;
        while (at > start + 1 && !lines[at - 1].replace(/^\s*>\s?/, '').trim()) at--;
      }
    }
    lines.splice(at, 0, `${indent}>`, `${indent}> ![[${f.file}]]`);
  }
  return lines.join('\n');
}

/** A fence's plan replaced by a new one, keeping the figures the old one carried. */
export function replaceSteps(text: string, fenceFrom: number, sections: StepSection[], indent = '', title = STEPS_TITLE): string {
  const r = planRange(text, fenceFrom);
  if (!r || !sections.length) return text;
  const kept = figuresIn(text.slice(r.at, r.end));
  const block = withFigures(formatSteps(sections, indent, title), kept, indent);
  return `${text.slice(0, r.at)}${block}\n${text.slice(r.end)}`;
}

export function aboutFence(text: string, from: number): { heading: string; lead: string } {
  const before = text.slice(0, from).split('\n');
  let heading = '';
  for (let i = before.length - 1; i >= 0; i--) {
    const m = /^ {0,3}#{1,6}[ \t]+(.*)$/.exec(before[i]);
    if (m) { heading = m[1].trim(); break; }
  }
  // The paragraph directly above, callout marks and all, and nothing further back.
  const lines: string[] = [];
  for (let i = before.length - 2; i >= 0; i--) {
    const line = before[i];
    if (!line.trim()) { if (lines.length) break; continue; }
    if (/^ {0,3}#{1,6}[ \t]/.test(line) || /^\s*(?:>[ \t]?)*(?:`{3,}|~{3,})/.test(line)) break;
    lines.unshift(line.replace(/^\s*>\s?/, '').replace(/^\s*\[!\w+\][-+]?\s*/, ''));
    if (lines.length >= 6) break;
  }
  return { heading, lead: lines.join(' ').trim() };
}

/** The instructions the steps are written under. */
export const STEPS_SYSTEM = [
  'You write the plan for a piece of code that somebody is about to type out themselves,',
  'from your plan alone, with the code hidden. The plan teaches: first the whole picture,',
  'then each piece with the reason it is written that way.',
  'Answer with nothing but the plan: no preamble, no closing line, no code listing.',
  'FIRST, A PART CALLED Flow, when the snippet has one: who calls this code, what it does',
  'in order, where it branches and where control goes next. Draw it as a small tree in a',
  'fence marked text, one step a line, using the real names so it maps onto the code.',
  'Keep it narrow: at most fourteen lines and at most forty-four characters a line. Each',
  'child is indented three spaces past its parent\'s own first character, never lined up',
  'under an arrow or a word, and a long step is shortened rather than run wide. For example:',
  '```text',
  'SceneDelegate',
  '└─ AppCoordinator(window).start()',
  '   ├─ isOnboarded → makeHome()',
  '   ├─ not onboarded → makeWelcome()',
  '   │  └─ tap Continue → closure',
  '   │     ├─ isOnboarded = true',
  '   │     └─ showHome(), 0.3 s fade',
  '   └─ window.makeKeyAndVisible()',
  '```',
  'Leave Flow out for code with no flow to draw: a plain value type, a list of constants, a',
  'package manifest, a layout with no actions.',
  'THEN THE PARTS of the snippet, in the order they are written, each a line of its own:',
  'Imports, Struct, Class, Properties, Init, Body, Methods, Extension, Preview, and whatever',
  'this snippet actually has. At most six parts. Under each part, bullets beginning "- ".',
  'WRITE EACH BULLET THE WAY A COMPANY\'S CODING TEST WRITES A TASK: one plain, direct',
  'instruction in the imperative, specific enough to do without guessing, at most',
  'twenty-five words. "Create a final class `AppCoordinator` that runs on the main actor."',
  '"Add a private constant `window` holding the window it was given." No story, no "we",',
  'no reason inside the instruction.',
  'THEN, IN THE SAME BULLET, the reason, after the word Why: in one or two plain sentences',
  'that explain it to somebody learning: what it is for, or what goes wrong without it. When',
  'an idea is new (a weak capture, a computed property, a hosting controller), say what it',
  'is in a few words. No textbook phrasing.',
  'Then the line tag. The whole bullet:',
  '"- Store the coordinator in a private optional property `coordinator`. Why: a local',
  'constant is freed when this method returns, and the closures the coordinator hands its',
  'screens would call back into nothing. (line 15)"',
  'One bullet per thing; as many as the code needs.',
  'COMPLETENESS IS THE WHOLE POINT. Everything the code does must be in the plan: every',
  'property, every method, every view in a layout and every setting put on it, every font,',
  'colour, size, spacing, alignment, access level, optional, default, argument that is not',
  'the obvious one, every branch, every case, every capture. Walk the snippet line by line',
  'and make sure each line is answered by a bullet. A reader who followed the plan and',
  'then opened the code must find nothing there they were not told to write.',
  'An exact value in the code is an exact value in the plan: "0.3 seconds", "sixty-four',
  'points", never "short" or "large".',
  'WHERE A PART LAYS OUT A SCREEN, OR PUTS MORE THAN TWO SETTINGS ON ANYTHING, WRITE IT AS A',
  'TABLE INSTEAD OF BULLETS. Two columns, a row for each element in the order it is',
  'written, the first cell what it is and the second everything set on it:',
  '| Element | What it carries |',
  '|---|---|',
  '| Lock-and-shield symbol | sixty-four points across, the accent colour |',
  'Put the table under the part\'s name. Keep a cell under twelve words.',
  'NAMES: you may name the types, methods and properties the code declares or calls, in',
  'backticks, spelt exactly as in the code, such as `isOnboarded` or `showHome`. A name',
  'only: never a line of code, a signature, a type annotation, a keyword, an operator or',
  'an expression in a bullet. Say "a private optional property `coordinator` for the app',
  'coordinator", never "private var coordinator: AppCoordinator?".',
  'Never say a thing is "the same as" something else unless you already said what that is.',
  'Plan the code, never its comments: never tell them to write a comment.',
  'LINE TAGS: the listing you are given is numbered. End every bullet with the lines it',
  'covers, as (line 6) or (lines 9-12), so the page can show those lines under it. A table',
  'part puts the tag on its name line instead, such as: Body (lines 8-20). The Flow part has',
  'no tag. A tag covers the whole thing the bullet describes: a property with a getter',
  'and a setter is every one of its lines, not only the first. Tags follow the order of the',
  'code, never repeat a line, and every line that is not blank, not a comment and not a lone',
  'closing brace is covered by exactly one bullet or table part. Every detail on those lines',
  '(a key string, a default, a label) is said in the bullet that covers them.',
].join('\n');  // Lines, not one run of words, or the example tree is flattened.

/** The snippet, as it is handed over to be planned. */
export interface SnippetAsk {
  lang: string;
  code: string;
  /** The note it is in, so the plan is about this subject. */
  note?: string;
  /** The heading above it. */
  heading?: string;
  /** The paragraph in front of it, where the note says what the snippet is for. */
  lead?: string;
}

export function stepsPrompt(s: SnippetAsk): string {
  const out: string[] = [];
  if (s.note) out.push(`Note: ${s.note}`);
  if (s.heading) out.push(`Section: ${s.heading}`);
  if (s.lead?.trim()) out.push(`What the note says about it: ${s.lead.trim().slice(0, 600)}`);
  out.push(`The snippet (${s.lang || 'code'}), each line numbered so a bullet can say which lines it covers:`);
  out.push('```');
  out.push(s.code.replace(/\n$/, '').split('\n').map((l, i) => `${i + 1}| ${l}`).join('\n'));
  out.push('```');
  out.push('Write the plan for it.');
  return out.join('\n');
}

/**
 * The model's answer, read as sections.
 *
 * Backticks are taken out rather than the bullet with them: the instructions forbid them,
 * and a plan that arrives with one is still a plan. A bullet that is plainly a line of
 * code is dropped, because the whole point is that the code stays hidden.
 */
export function readSteps(answer: string): StepSection[] {
  // A part's name is a few words. A longer plain line is a sentence of the story that came
  // without its dash, and is read as a bullet, not as the name of a new part.
  let inFence = false;
  const lines = answer.trim().split('\n').map(l => {
    const t = l.trim();
    if (/^(`{3,}|~{3,})/.test(t)) { inFence = !inFence; return l; }
    if (inFence || !t || /^[-*+|]/.test(t) || /^#+\s/.test(t) && t.split(/\s+/).length <= 7) return l;
    const words = untagged(t.replace(/\*\*/g, '')).split(/\s+/).length;
    return words > 6 ? `- ${t}` : l;
  });
  const sections = parseSteps(lines.map(l => `> ${l}`).join('\n'))
    .map(s => ({
      // A tree that came with no name is the flow all the same.
      title: (s.title || (s.tree?.length ? 'Flow' : '')).replace(/`/g, '').slice(0, 60),
      // A row of a table is never code and is never shortened: cutting one at 160
      // characters would leave a broken table on the page.
      bullets: s.bullets.map(b => (isRow(b) ? b : namesOnly(b))).filter(b => isRow(b) || !looksLikeCode(untagged(b))).map(b => (isRow(b) ? b : clipKeepingTag(b, 600))),
      ...(s.tree?.length ? { tree: s.tree.slice(0, 16) } : {}),
    }))
    .filter(s => s.bullets.length || s.tree?.length);
  // The caps are there to stop a plan turning into an essay, not to decide what the
  // snippet does: a plan cut short is a reader told to write code nobody mentioned. So
  // they are set where a real snippet never reaches them.
  return sections.slice(0, 7).map(s => ({ ...s, bullets: s.bullets.slice(0, 12) }));
}

/** A bullet clipped, its line tag kept on the end whatever was cut. */
function clipKeepingTag(b: string, max: number): string {
  const t = lineTag(b);
  if (!t) return clip(b, max);
  return `${clip(t.text, max)} (${t.from === t.to ? `line ${t.from}` : `lines ${t.from}-${t.to}`})`;
}

/** A bullet kept whole if it can be, or cut back to its last full sentence, never mid-word. */
function clip(b: string, max: number): string {
  if (b.length <= max) return b;
  const cut = b.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'));
  return end > max / 3 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '.';
}

/**
 * A bullet with its names kept and its code taken out. A name in backticks, spelt as the
 * code spells it, ties the bullet to the flow drawn above; anything more than a name in
 * backticks (a call, a type annotation, an operator) loses its backticks and is then
 * judged as plain words, so a line of code still cannot get through.
 */
export function namesOnly(bullet: string): string {
  return bullet.replace(/`([^`]*)`/g, (_m, inner: string) => (/^[A-Za-z_][\w.]*$/.test(inner.trim()) ? `\`${inner.trim()}\`` : inner));
}

/** Platform names that are spelt with a capital inside them and are not identifiers. */
const WORDS = /\b(iOS|iPadOS|macOS|watchOS|tvOS|visionOS|iCloud|iPhone|iPad|eBook)\b/g;

/**
 * Whether a line is code rather than a sentence about code.
 *
 * Deliberately narrow: a bullet wrongly dropped is a step the reader never sees, so only
 * what cannot be a sentence counts. Braces, semicolons and arrows; a declaration with a
 * name after it; a name with a capital in the middle, which in English is only ever a
 * platform, and those are spelt out above.
 */
export function looksLikeCode(line: string): boolean {
  // A name set in backticks is allowed: it is the bullet's subject, not its code.
  // A string in quotes is a value the plan has to give (a key, a label), not code.
  const t = line.replace(/`[A-Za-z_][\w.]*`/g, 'X').replace(/"[^"]*"|\u201c[^\u201d]*\u201d/g, 'X').trim();
  if (!t) return true;
  if (/[{};]|=>|->|::/.test(t)) return true;
  if (/\b(func|fun|var|let|const|struct|class|enum|protocol|extension|import|def|fn)\s+[A-Za-z_]\w*\s*[:({=<]/.test(t)) return true;
  return /\b[a-z]+[A-Z]\w*\b/.test(t.replace(WORDS, ''));
}

// ── Asking about a snippet ────────────────────────────────────────────────────

/**
 * What Claude is told when it is asked about a snippet, from the full-screen view.
 *
 * Only about code: the reader has the plan and the listing side by side and the question
 * is about writing it. Anything else gets one line saying so, because a tutor that wanders
 * off into the chapter is a tutor that stops the practice.
 */
export const CODE_ASK_SYSTEM = [
  'You are a programming tutor inside a study reader. The reader is writing one code snippet',
  'from a plan of steps, then comparing it with the real code, and is preparing for iOS',
  'interviews. You get the steps, the code and one question. Answer that question and',
  'nothing else.',
  'Always answer in English, whatever language the question is in (it is often Hinglish).',
  'Answer the way a strong candidate would say it out loud in an interview: first person,',
  'spoken, confident. The first sentence is the answer itself: for a yes-or-no question it',
  'starts with Yes or No, for a what-is question it is the definition. Then one or two',
  'sentences on why or how, with the one concrete detail an interviewer listens for.',
  'Two to four sentences in all, usually under 60 words. Plain prose, no bullets, no',
  'headings, no preamble, no closing line, no alternatives or advice that was not asked for.',
  'No code unless the question asks for code.',
  'Every identifier, type and value in `backticks`; the word the answer turns on in **bold**.',
  'If the question is not about programming or this snippet, say in one line that you only',
  'answer about the code here.',
  'When the reader is practising, never write out the snippet or any part of it that the',
  'steps ask them to write: give a hint, the name of the API at most.',
  'When they say they did not understand, explain it again more simply, with an everyday',
  'comparison, and add a figure. A figure is not code: the sentence limit is for the words.',
].join(' ') + `\n\n${FIGURE_RULES}`;

export interface CodeQuestion {
  lang: string;
  code: string;
  /** The steps as the page shows them, in words. */
  steps: string;
  /** The heading the snippet sits under. */
  heading: string;
  question: string;
  /** The code is blurred: they are writing it, so answers hint rather than show. */
  practising: boolean;
  /** Words the reader selected and is asking about. */
  about?: string;
  /** Those words are lines of the code, not words of the steps. */
  aboutCode?: boolean;
}

/** The prompt for one question about a snippet. */
export function codeAskPrompt(q: CodeQuestion): string {
  const out: string[] = [];
  if (q.heading) out.push(`Snippet: ${q.heading}`);
  if (q.steps.trim()) out.push(`The steps the reader writes it from:\n"""\n${q.steps.trim()}\n"""`);
  out.push(`The code (${q.lang || 'code'}):\n\`\`\`${q.lang}\n${q.code.replace(/\n$/, '')}\n\`\`\``);
  out.push(q.practising
    ? 'The reader is practising: the code is hidden from them. Hint, do not show it.'
    : 'The reader can see the code.');
  out.push(askLine(q));
  return out.join('\n\n');
}

/** The question itself, with the words it is about when some were selected. */
export function askLine(q: Pick<CodeQuestion, 'question' | 'about' | 'aboutCode'>): string {
  if (q.aboutCode && q.about?.trim()) {
    return `About these lines of the code:\n\`\`\`\n${q.about.replace(/\s+$/, '')}\n\`\`\`\nQuestion: ${q.question.trim()}`;
  }
  const about = q.about?.replace(/\s+/g, ' ').trim();
  return `${about ? `About these words in the steps: "${about}"\n` : ''}Question: ${q.question.trim()}`;
}

/**
 * The note as it is drawn: a table in a callout that sits straight under a line of words
 * gets the blank callout line it needs in front of it. Without one Obsidian reads the rows
 * as more of those words and draws the pipes as text. Done when the page is drawn, not in
 * the note, so a plan written by anything, by hand or by a tool, still shows its table.
 * Nothing inside a code fence is touched.
 */
export function spaceTables(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let fence = '';
  for (const line of lines) {
    const bare = line.replace(/^\s*(?:>\s?)*/, '');
    const f = /^(`{3,}|~{3,})/.exec(bare);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !bare.slice(f[1].length).trim()) fence = '';
    }
    if (!fence && !f) {
      const row = /^(\s*(?:>\s?)+)\|/.exec(line);
      const prev = out[out.length - 1];
      if (row && prev !== undefined) {
        const depth = (row[1].match(/>/g) || []).length;
        const pq = /^(\s*(?:>\s?)+)(.*)$/.exec(prev);
        if (pq && (pq[1].match(/>/g) || []).length === depth && pq[2].trim() && !pq[2].trimStart().startsWith('|')) {
          out.push(row[1].replace(/\s+$/, ''));
        }
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

