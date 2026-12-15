#!/usr/bin/env node --experimental-strip-types
/**
 * Does each plan actually describe its snippet? The audit, and the mend.
 *
 *     node --experimental-strip-types scripts/check-steps.mts "<note>"
 *     node --experimental-strip-types scripts/check-steps.mts "<note>" --fix
 *
 * A plan is written so somebody can type the snippet out from it alone. The fault that
 * matters, and the only one this looks for, is a plan that leaves something out: a view in
 * the layout, a size, a colour, a spacing, a branch, an argument that is not the obvious
 * one. Those are invisible when you read the plan — it reads perfectly well — and they
 * only show up when the reader opens the code and finds a line nobody told them to write.
 *
 * So each plan is read back against its own snippet by a second pass that is given one
 * job: name what the code does that the plan does not say. With --fix the plan is then
 * rewritten with those things in it, and the code is never touched.
 *
 * Flags:
 *   --fix        rewrite the plans that come back short
 *   --section S  only under the heading whose text holds this (e.g. S07)
 *   --limit N    stop after N snippets
 *   --jobs N     how many runs of the CLI at once (default 4)
 *   --model M    opus (the default), sonnet, haiku
 *   --quiet      only the count, for a run in the background
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  aboutFence, hasSteps, parseSteps, uncovered, planRange, readSteps, replaceSteps, snippetsOf,
  STEPS_SYSTEM, stepsPrompt, type Fence,
} from '../src/core/snippets.ts';

const argv = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : fallback;
};
const word = (name: string, fallback: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const TAKES_VALUE = new Set(['--limit', '--jobs', '--model', '--section', '--passes']);
const note = argv.find((a, i) => !a.startsWith('--') && !TAKES_VALUE.has(argv[i - 1] ?? ''));
if (!note) {
  console.error('which note? pass its path');
  process.exit(2);
}
const path = note.replace(/^~/, process.env.HOME || '~');
const fixing = argv.includes('--fix');
const quiet = argv.includes('--quiet');
const limit = flag('limit', Infinity);
const jobs = Math.max(1, flag('jobs', 4));
const model = word('model', 'opus');
const section = word('section', '');

/**
 * The auditor is deliberately not the planner. It is not asked whether the plan is good,
 * or well written, or short enough — only whether anything in the code went unsaid. Asking
 * it to judge quality makes it chatty and it starts inventing faults; asking it for a list
 * of missing things makes it read line by line, which is what finds them.
 */
const AUDIT_SYSTEM = [
  'You are checking whether a plan describes a piece of code completely.',
  'The plan is read by somebody who then types the code out from it, with the code hidden.',
  'It may name types, methods and properties in backticks, and may open with a Flow tree;',
  'it deliberately contains no syntax: that is correct and is never a fault. Do not ask for',
  'signatures, spellings or code in the plan. Each bullet is an instruction, then Why: and',
  'a reason; that is correct, never report its wording or a missing reason.',
  'Comments in the code are not part of it: a plan never tells anybody to write a comment,',
  'so never report a missing comment, doc comment or the wording of one. Report what the',
  'comment is about only if the code itself does it and the plan misses it.',
  'Never report a language version, a platform requirement or a reason that lives only in a',
  'comment. Never report the absence of a name, a type or a spelling.',
  'Go through the code line by line. For each line, find what in the plan tells the reader',
  'to write it. List only what you cannot find: a view or element in the layout, a font,',
  'a colour, a size, a spacing, an alignment, a shape, a count, a duration, a default, a',
  'branch, a case, a thrown error, an argument that is not the obvious one, a modifier that',
  'changes the result.',
  'An exact number in the code (a size, a count, a limit, a delay) must appear in the plan',
  'as a number: if the plan says "large" where the code says a specific value, that is',
  'missing. A plan that points at something it never stated ("the same colour as the title",',
  'where the title\'s colour was never given) is missing that thing too.',
  'Answer with one line per missing thing, each beginning with "- ", in the words the plan',
  'would use, not in code. At most eight lines.',
  'If the plan covers everything, answer with exactly: COMPLETE',
].join(' ');

function auditPrompt(code: string, plan: string, lang: string): string {
  return [
    `The plan:\n"""\n${plan.trim()}\n"""`,
    `The code (${lang || 'code'}):\n\`\`\`${lang}\n${code.trim()}\n\`\`\``,
    'What does the code do that the plan does not say?',
  ].join('\n\n');
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: dirname(path), env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'studybook' } });
    let out = '', err = '';
    child.stdout.on('data', b => { out += String(b); });
    child.stderr.on('data', b => { err += String(b); });
    child.on('error', e => reject(e));
    child.on('close', code => (code === 0 || out.includes('"session_id"')
      ? resolve(out)
      : reject(new Error(err.trim().split('\n').pop() || `exit ${code}`))));
  });
}

async function ask(prompt: string, system: string): Promise<string> {
  const out = await run('claude', [
    '-p', prompt, '--model', model, '--output-format', 'json',
    '--strict-mcp-config', '--setting-sources', '', '--system-prompt', system, '--restricted',
  ]);
  const d = JSON.parse(out.slice(out.indexOf('{'))) as { result?: string; is_error?: boolean };
  if (d.is_error || typeof d.result !== 'string') throw new Error(d.result || 'the CLI returned an error');
  return d.result;
}

/** The part of the note one heading covers; the whole note when none was asked for. */
function range(text: string): { from: number; to: number } {
  if (!section) return { from: 0, to: text.length };
  const lines = text.split('\n');
  const at: number[] = [];
  let n = 0;
  for (const l of lines) { at.push(n); n += l.length + 1; }
  const head = /^( {0,3})(#{1,6})[ \t]+(.*)$/;
  let from = -1, level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = head.exec(lines[i]);
    if (!m) continue;
    if (from < 0) {
      if (!m[3].toLowerCase().includes(section.toLowerCase())) continue;
      from = at[i];
      level = m[2].length;
      continue;
    }
    if (m[2].length <= level) return { from, to: at[i] };
  }
  if (from < 0) throw new Error(`no heading holding "${section}"`);
  return { from, to: text.length };
}

/** The steps callout above a fence, as its text and where it sits. */
function planAt(text: string, f: Fence): { at: number; end: number; text: string } | null {
  const r = planRange(text, f.from);
  return r && { ...r, text: text.slice(r.at, r.end) };
}

async function pool<T, R>(items: T[], n: number, work: (item: T) => Promise<R>): Promise<Array<{ item: T; value?: R; error?: Error }>> {
  const out: Array<{ item: T; value?: R; error?: Error }> = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      try {
        out[i] = { item: items[i], value: await work(items[i]) };
      } catch (e) {
        out[i] = { item: items[i], error: e as Error };
      }
      if (!quiet) process.stderr.write(`\r${out.filter(Boolean).length}/${items.length} read   `);
    }
  }));
  return out;
}

/** One read of every plan, and the mend that follows it. Returns how many were short. */
async function pass(): Promise<number> {
  const text = readFileSync(path, 'utf8');
  const { from, to } = range(text);
  const all = snippetsOf(text)
    .filter(f => f.from >= from && f.from < to && hasSteps(text, f.from))
    .slice(0, limit === Infinity ? undefined : limit);
  console.log(`${basename(path)}: reading ${all.length} plan(s) back against their code`);
  if (!all.length) return;

  const got = await pool(all, jobs, async f => {
    const p = planAt(text, f);
    if (!p) return { short: [] as string[] };
    const plan = parseSteps(p.text).map(s => [s.title, ...(s.tree?.length ? ['```text', ...s.tree, '```'] : []), ...s.bullets.map(l => `- ${l}`)].join("\n")).join("\n\n");
    // Lines no step points at are found without asking anybody, from the line tags.
    const lines = f.body.replace(/\n$/, '').split('\n');
    const gaps = uncovered(f.body, parseSteps(p.text)).map(n => `line ${n} is never covered: ${lines[n - 1].trim()}`);
    const said = (await ask(auditPrompt(f.body, plan, f.lang), AUDIT_SYSTEM)).trim();
    if (/^COMPLETE\b/i.test(said)) return { short: gaps };
    const short = said.split('\n').map(l => l.trim()).filter(l => l.startsWith('- ')).map(l => l.slice(2));
    return { short: [...gaps, ...short] };
  });
  if (!quiet) process.stderr.write('\n');

  const bad = got.filter(g => g.value && g.value.short.length);
  const failed = got.filter(g => g.error);
  console.log(`${got.length - bad.length - failed.length} complete, ${bad.length} short, ${failed.length} could not be read`);
  if (!fixing) return bad.length;
  if (!quiet) {
    for (const g of bad) {
      const { heading } = aboutFence(text, g.item.from);
      console.log(`\n${heading || '(no heading)'}`);
      for (const s of g.value!.short) console.log(`  missing: ${s}`);
    }
  }
  for (const g of failed) console.log(`  failed: ${g.error?.message}`);
  if (!bad.length) return 0;

  // Mended by planning the snippet again, with what was missed named in the request, so
  // the new plan is a whole plan rather than the old one with lines bolted on.
  console.log(`\nrewriting ${bad.length} plan(s)`);
  const mended = await pool(bad, jobs, async g => {
    const ask0 = stepsPrompt({
      lang: g.item.lang, code: g.item.body, note: basename(path).replace(/\.md$/i, ''),
      ...aboutFence(text, g.item.from),
    });
    const also = `\n\nAn earlier plan for this snippet left these out. Your plan must cover them, and everything else the code does:\n${g.value!.short.map(s => `- ${s}`).join('\n')}`;
    const sections = readSteps(await ask(ask0 + also, STEPS_SYSTEM));
    if (!sections.length) throw new Error('no steps in the answer');
    return sections;
  });
  if (!quiet) process.stderr.write('\n');

  // From the end of the note backwards, so every offset still points where it was measured.
  let out = text;
  let n = 0;
  for (const m of [...mended].reverse()) {
    if (!m.value) { console.log(`  not rewritten: ${m.error?.message}`); continue; }
    out = replaceSteps(out, m.item.item.from, m.value, m.item.item.indent);
    n++;
  }
  if (n) {
    writeFileSync(path, out);
    console.log(`rewrote ${n} plan(s) in ${basename(path)}`);
  }
  return n;
}

/**
 * Mending one plan can cost another line: the model writes it fresh, and what it adds it
 * sometimes takes out elsewhere. So the audit runs again on what it just wrote, and keeps
 * going until a pass finds nothing or the passes run out.
 */
async function main() {
  const passes = flag('passes', fixing ? 3 : 1);
  for (let i = 1; i <= passes; i++) {
    if (passes > 1) console.log(`\n── pass ${i} of ${passes} ──`);
    const short = await pass();
    if (!short) {
      if (i > 1 || !fixing) console.log('every plan describes its snippet.');
      return;
    }
    if (i === passes && fixing) console.log(`\nstill short after ${passes} pass(es): run it again.`);
  }
}

void main().catch((e: Error) => { console.error(e.message); process.exit(1); });
