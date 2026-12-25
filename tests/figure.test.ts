// Pictures in answers: a small JSON description in, an SVG in the vault's style out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureSvg, parseFigure, wantsPicture } from '../src/core/figure.ts';

test('a figure block is read, and anything that is not one is refused', () => {
  const f = parseFigure('{"kind":"cells","title":"Int8","items":[{"label":"-128"},{"label":"127","on":true}],"arrow":{"from":1,"to":0,"label":"wraps"}}');
  assert.equal(f?.kind, 'cells');
  assert.equal(f?.items[1].on, true);
  assert.deepEqual(f?.arrow, { from: 1, to: 0, label: 'wraps' });
  assert.equal(parseFigure('not json'), null);
  assert.equal(parseFigure('{"kind":"pie","items":[1,2]}'), null);
  assert.equal(parseFigure('{"kind":"steps","items":[{"label":"one"}]}'), null, 'one item is not a figure');
  assert.equal(parseFigure('{"kind":"compare","good":{"label":"a"}}'), null, 'compare needs both sides');
});

test('every shape draws, escapes its words, and cuts a label too long for its room', () => {
  const kinds = ['chain', 'steps', 'layers', 'grid', 'timeline', 'cells', 'tree'];
  for (const kind of kinds) {
    const svg = figureSvg(parseFigure(JSON.stringify({ kind, title: 'A <b> & c', items: [{ label: 'x'.repeat(60), note: 'n' }, { label: 'y', on: true }], foot: 'f' }))!, kind);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 300 \d+/, kind);
    assert.match(svg, /A &lt;b&gt; &amp; c/, kind);
    assert.doesNotMatch(svg, /x{60}/, kind);
  }
  const cmp = figureSvg(parseFigure('{"kind":"compare","title":"t","good":{"label":"ok","code":"a &+ 1"},"bad":{"label":"no"}}')!);
  assert.match(cmp, /a &amp;\+ 1/);
});

test('two figures on one page keep their arrowheads apart', () => {
  const f = parseFigure('{"kind":"chain","title":"t","items":["a","b"]}')!;
  assert.match(figureSvg(f, 'one'), /id="one-ar"/);
  assert.match(figureSvg(f, 'two'), /url\(#two-ar\)/);
});

test('asking to be shown is told apart from asking', () => {
  assert.ok(wantsPicture('mujhe visual graph wagera baakar dikhao'));
  assert.ok(wantsPicture('draw it'));
  assert.ok(!wantsPicture('nahi smjha'));
  assert.ok(!wantsPicture('what does this print?'));
});
