// The stylesheet still styles every piece of the reader. A careless edit once removed the
// selection bar, the sticky card and the note dots without anything noticing; this would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Obsidian sets overflow-x on code blocks, which makes them monolithic: a long listing
// then moves to the next page whole instead of carrying on overleaf.
test('a code block can be cut across pages', () => {
  const rule = css.match(/\.sb-flow\.sb-flow pre,[\s\S]{0,200}?\}/);
  assert.ok(rule, 'no rule that lets a code block break');
  assert.match(rule[0], /break-inside: auto/);
  assert.match(rule[0], /overflow: visible/);
});

test('every part of the reader has its styles', () => {
  const needed = [
    '.sb-desk', '.sb-page', '.sb-band', '.sb-foot', '.sb-flow', '.sb-bar', '.sb-toolmenu',
    'button.sb-check', '.sb-tick', 'mark.sb-hl', '.sb-note-dot', '.sb-selbar', '.sb-sticky',
    'textarea.sb-sticky-text', '.sb-contents', '.sb-find', '.sb-find-row', 'input.sb-find-input', 'button.sb-toc-check', '.sb-cover-page', '.sb-cont-line',
    'button.sb-fold', '.sb-chev', '.sb-away',
    '.sb-map-card', '.sb-viewer-bar', '.sb-ink-line', '.sb-ink-pad', '.sb-strip', '.sb-lib-book',
    '.sb-lib-reading', '.sb-lib-archived-head', 'body.sb-fs', '@keyframes sb-blink-mark',
  ];
  const missing = needed.filter(sel => !css.includes(sel));
  assert.deepEqual(missing, [], `no styles for: ${missing.join(', ')}`);
});
