// The stylesheet still styles every piece of the reader. A careless edit once removed the
// selection bar, the sticky card and the note dots without anything noticing; this would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('every part of the reader has its styles', () => {
  const needed = [
    '.sb-desk', '.sb-page', '.sb-band', '.sb-foot', '.sb-flow', '.sb-bar', '.sb-toolmenu',
    'button.sb-check', '.sb-tick', 'mark.sb-hl', '.sb-note-dot', '.sb-selbar', '.sb-sticky',
    'textarea.sb-sticky-text', '.sb-contents', 'button.sb-toc-check', '.sb-cover-page', '.sb-cont-line',
    '.sb-map-card', '.sb-viewer-bar', '.sb-ink-line', '.sb-ink-pad', '.sb-strip', '.sb-lib-book',
    '.sb-lib-reading', '.sb-lib-archived-head', 'body.sb-fs', '@keyframes sb-blink-mark',
  ];
  const missing = needed.filter(sel => !css.includes(sel));
  assert.deepEqual(missing, [], `no styles for: ${missing.join(', ')}`);
});
