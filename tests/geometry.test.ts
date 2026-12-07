// The page and its type: the reader's text size sets the words larger or smaller on the
// same page, and the book is counted again for it; zoom only shows the page larger.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXT_SIZES, computeGeometry, sameGeometry } from '../src/ui/geometry.ts';

const desk = (text?: number, zoom = 1) => computeGeometry(1400, 900, { layout: 'double', justify: false, zoom, text });

test('text size changes the type, not the page', () => {
  const base = desk();
  const big = desk(22);
  assert.equal(base.font, 18);
  assert.equal(big.font, 22);
  assert.equal(big.pageW, base.pageW);
  assert.equal(big.colW, base.colW);
  assert.equal(big.colH, base.colH);
});

test('a new text size is counted again; the book size and zoom are not', () => {
  assert.notEqual(desk(22).sig, desk().sig);
  assert.equal(desk(18).sig, desk().sig);
  assert.equal(desk(undefined, 1.5).sig, desk().sig);
  assert.equal(desk(undefined, 1.5).font, 18);
});

test('a phone page of its own, when asked for, keeps its text a point smaller', () => {
  const phone = (text?: number) => computeGeometry(390, 800, { layout: 'auto', justify: false, zoom: 1, text, phone: 'reflow', onPhone: true });
  assert.equal(phone().font, 17);
  assert.equal(phone(22).font, Math.round(22 * 17 / 18));
  assert.equal(phone().double, false);
});

test('a phone shows the very same book as the desktop: same page, same count, two pages', () => {
  const book = computeGeometry(1400, 900, { layout: 'auto', justify: false, zoom: 1 });
  for (const [w, h] of [[390, 800], [844, 360], [430, 932]]) {
    const phone = computeGeometry(w, h, { layout: 'auto', justify: false, zoom: 1, phone: 'book', onPhone: true });
    assert.equal(phone.sig, book.sig, `${w}x${h} lays the book out again`);
    assert.equal(phone.pageW, book.pageW);
    assert.equal(phone.colH, book.colH);
    assert.equal(phone.font, book.font);
    assert.equal(phone.double, true);
    // and the spread fits the screen it is on
    assert.ok(phone.pageW * 2 * phone.scale <= w);
    assert.ok(phone.pageH * phone.scale <= h);
  }
});

test('the sizes on offer run from small to large around the book\'s own', () => {
  assert.ok(TEXT_SIZES.includes(18));
  assert.deepEqual([...TEXT_SIZES].sort((a, b) => a - b), TEXT_SIZES);
});

test('a small desktop window is not mistaken for a phone', () => {
  const small = computeGeometry(820, 520, { layout: 'auto', justify: false, zoom: 1, onPhone: false });
  const book = computeGeometry(1400, 900, { layout: 'auto', justify: false, zoom: 1 });
  assert.equal(small.sig, book.sig);
});

// Laying another part of a long note out runs the reader's layout again with the book at
// exactly the same size. A piece cut out of a page only goes stale when the shape really
// changed, which is what a bookmark opening in the middle of that layout depends on.
test('the same desk gives the same shape, and a wider one does not', () => {
  const opts = { layout: 'single' as const, justify: false, zoom: 1, text: 18 };
  assert.ok(sameGeometry(computeGeometry(1200, 800, opts), computeGeometry(1200, 800, opts)));
  assert.ok(!sameGeometry(computeGeometry(1200, 800, opts), computeGeometry(1400, 800, opts)));
  assert.ok(!sameGeometry(computeGeometry(1200, 800, opts), computeGeometry(1200, 800, { ...opts, zoom: 1.2 })));
  assert.ok(!sameGeometry(null, computeGeometry(1200, 800, opts)));
  assert.ok(sameGeometry(null, null));
});
