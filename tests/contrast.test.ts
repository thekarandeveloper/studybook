// The book's name on its cover must read, whatever colour the book is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coverInk } from '../src/core/contrast.ts';

// Every colour on offer, read from the picker's own list (that file needs Obsidian to run).
const src = readFileSync(new URL('../src/ui/colors.ts', import.meta.url), 'utf8');
const choices = [...src.matchAll(/\['(#[0-9a-f]{6})', '([A-Za-z]+)'\]/g)].map(m => [m[2], m[1]] as const);
const palette = [...(src.match(/PALETTE = \[([\s\S]*?)\]/)?.[1].matchAll(/'(#[0-9a-f]{6})'/g) ?? [])].map(m => m[1]);

test('there are thirty colours to choose from', () => {
  assert.equal(choices.length, 30);
});

test('the name on every cover reads at 3:1 or better, large type\'s minimum', () => {
  for (const [name, hex] of [...choices, ...palette.map(h => ['palette', h] as const)]) {
    const { ratio } = coverInk(hex);
    assert.ok(ratio >= 3, `${name} ${hex}: ${ratio.toFixed(2)}`);
  }
});

test('dark covers get a light name and light covers a dark one', () => {
  const lightness = (css: string) => css.match(/\d+/g)!.map(Number).reduce((a, b) => a + b, 0);
  assert.ok(lightness(coverInk('#1e3a8a').css) > 500, 'navy: a pale name');
  assert.ok(lightness(coverInk('#ef5f00').css) < 250, 'orange: a deep name');
});
