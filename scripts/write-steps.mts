#!/usr/bin/env node --experimental-strip-types
/**
 * Steps for every snippet in a note, written by Claude, in batches you can stop.
 *
 *     node --experimental-strip-types scripts/write-steps.mts "<note>" --dry 5
 *     node --experimental-strip-types scripts/write-steps.mts "<note>"
 *
 * It reads the same core as the plugin (src/core/snippets.ts), so the format here and the
 * format on the page can never drift apart. For each snippet that has no steps yet it asks
 * the Claude CLI this machine is signed in to, then writes the callout in above the fence.
 *
 * What it will not do:
 *   - touch a line of code: the only change is a callout put in front of a fence
 *   - write over steps a snippet already has, so stopping it and running it again carries
 *     on from where it stopped rather than doing the lot twice
 *   - go anywhere near a fence in a blockquote, a short fence, or a language nobody writes
 *     out by hand (see SNIPPET_LANGS and MIN_LINES)
 *
 * Flags:
 *   --dry N     ask for N snippets and print them, write nothing
 *   --batch N   snippets per write and commit (default 20)
 *   --limit N   stop after N snippets in all
 *   --section S only the snippets under the heading whose text holds this (e.g. S07)
 *   --jobs N    how many runs of the CLI at once (default 4)
 *   --model M   opus (the default), sonnet, haiku
 *   --redo      rewrite plans that are already there, keeping their figures
 *   --no-commit leave the committing to StudyBook's own version history
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  aboutFence, coverAsk, hasSteps, formatSteps, readSteps, replaceSteps, snippetsOf, STEPS_SYSTEM, uncovered,
  stepsPrompt, type Fence, type StepSection,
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

// The one argument that is not a flag and not a flag's value.
const TAKES_VALUE = new Set(['--dry', '--batch', '--limit', '--jobs', '--model', '--section']);
const note = argv.find((a, i) => !a.startsWith('--') && !TAKES_VALUE.has(argv[i - 1] ?? ''));
if (!note) {
  console.error('which note? pass its path');
  process.exit(2);
}
const dry = argv.includes('--dry') ? flag('dry', 5) : 0;
const batchSize = flag('batch', 20);
const limit = flag('limit', Infinity);
const jobs = Math.max(1, flag('jobs', 4));
const model = word('model', 'opus');
const committing = !argv.includes('--no-commit');
const section = word('section', '');
// Plans already written are replaced rather than skipped: for when the way a plan is
// written has changed and the note has to catch up. The figures in them are kept.
const redo = argv.includes('--redo');
const path = note.replace(/^~/, process.env.HOME || '~');

/** One run of the CLI: the plan for one snippet. */
async function plan(text: string, f: Fence): Promise<StepSection[]> {
  const prompt = stepsPrompt({
    lang: f.lang,
    code: f.body,
    note: basename(path).replace(/\.md$/i, ''),
    ...aboutFence(text, f.from),
  });
  // Planned, and if any line of the code went unmentioned, planned once more with those
  // lines named: a line the plan never mentions is a line the reader was never told to write.
  let sections = await once(prompt);
  const missing = uncovered(f.body, sections);
  if (missing.length) {
    const again = await once(prompt + coverAsk(f.body, missing)).catch(() => sections);
    if (uncovered(f.body, again).length < missing.length) sections = again;
  }
  return sections;
}

async function once(prompt: string): Promise<StepSection[]> {
  const out = await run('claude', [
    '-p', prompt,
    '--model', model,
    '--output-format', 'json',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--system-prompt', STEPS_SYSTEM,
    '--restricted',
  ]);
  const d = JSON.parse(out.slice(out.indexOf('{'))) as { result?: string; is_error?: boolean };
  if (d.is_error || typeof d.result !== 'string') throw new Error(d.result || 'the CLI returned an error');
  const sections = readSteps(d.result);
  if (!sections.length) throw new Error('no steps in the answer');
  return sections;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: dirname(path), env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'studybook' } });
    let out = '', err = '';
    child.stdout.on('data', b => { out += String(b); });
    child.stderr.on('data', b => { err += String(b); });
    child.on('error', e => reject(e));
    child.on('close', code => (code === 0 || out.includes('"session_id"') ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `exit ${code}`))));
  });
}

/**
 * The part of the note one heading covers: from that heading to the next one at the same
 * level or above it. The whole note when no section was asked for.
 */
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

/** The snippets of the note that still need steps, inside the part asked for. */
function todo(text: string): Fence[] {
  const { from, to } = range(text);
  return snippetsOf(text).filter(f => f.from >= from && f.from < to && (redo || !hasSteps(text, f.from)));
}

/** N at a time, in order, with whatever each one gave back. */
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
      process.stderr.write(`\r${out.filter(Boolean).length}/${items.length} planned   `);
    }
  }));
  return out;
}

function git(args: string[]): Promise<string> {
  return run('git', ['-C', dirname(path), ...args]).catch((e: Error) => `! ${e.message}`);
}

async function main() {
  const first = readFileSync(path, 'utf8');
  const all = todo(first);
  console.log(`${basename(path)}: ${snippetsOf(first).length} snippets, ${all.length} without steps${section ? ` under "${section}"` : ''}`);
  if (!all.length) return;

  if (dry) {
    const got = await pool(all.slice(0, dry), Math.min(jobs, dry), f => plan(first, f));
    process.stderr.write('\n');
    for (const g of got) {
      const { heading } = aboutFence(first, g.item.from);
      console.log(`\n${'─'.repeat(72)}\n${heading || '(no heading)'} · ${g.item.lang} · ${g.item.body.split('\n').length} lines`);
      console.log(g.error ? `  FAILED: ${g.error.message}` : `\n${formatSteps(g.value!)}`);
    }
    console.log(`\n${'─'.repeat(72)}\nDry run: nothing was written.`);
    return;
  }

  let written = 0;
  for (;;) {
    const text = readFileSync(path, 'utf8');
    const left = todo(text).slice(redo ? written : 0, (redo ? written : 0) + Math.max(0, Math.min(batchSize, limit - written)));
    if (!left.length) break;

    const got = await pool(left, jobs, f => plan(text, f));
    process.stderr.write('\n');

    // Written from the end of the note backwards, so every offset still points at the
    // fence it was measured against.
    let out = text;
    let n = 0;
    for (const g of [...got].reverse()) {
      if (!g.value) { console.log(`  skipped (${g.error?.message ?? 'no plan'}): ${g.item.body.slice(0, 50).replace(/\n/g, ' ')}…`); continue; }
      const before = out;
      out = hasSteps(out, g.item.from)
        ? replaceSteps(out, g.item.from, g.value, g.item.indent)
        : out.slice(0, g.item.from) + `${formatSteps(g.value, g.item.indent)}\n\n` + out.slice(g.item.from);
      if (out !== before) n++;
    }
    if (!n) { console.log('nothing written in this batch; stopping'); break; }

    writeFileSync(path, out);
    written += n;
    console.log(`wrote ${n} (${written} in all)`);
    if (committing) {
      await git(['add', '--', path]);
      const said = await git(['commit', '--no-verify', '-m', `Steps for ${n} snippets in ${basename(path)}${section ? ` (${section})` : ''}`, '--', path]);
      if (said.startsWith('!')) console.log(`  (not committed: ${said.slice(2)})`);
    }
    if (written >= limit) break;
  }
  console.log(`done: ${written} snippets now have steps`);
}

void main().catch((e: Error) => { console.error(e.message); process.exit(1); });
