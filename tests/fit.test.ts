// Opening a picture full screen: fit means all of it, unless all of it would be too
// small to read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitPicture } from '../src/core/fit.ts';

const room = { w: 756, h: 1013 };

test('a tall flowchart opens whole, not filling the width', () => {
  const at = fitPicture({ w: 155, h: 700 }, room);
  // Every box of it is on screen.
  assert.ok(700 * at.scale <= room.h - 80, `${700 * at.scale} tall in ${room.h}`);
  assert.ok(at.scale > 1 && at.scale < 1.3, `scale ${at.scale}`);
});

test('a map too long to fit fills the width and starts at the top', () => {
  const at = fitPicture({ w: 800, h: 6000 }, room);
  assert.equal(at.y, 24);
  assert.ok(Math.abs(at.scale - (room.w - 96) / 800) < 1e-9);
});

test('a short wide chart does not sit as a sliver in an empty room', () => {
  const at = fitPicture({ w: 2000, h: 200 }, room);
  assert.equal(at.y, 24);
});

test('nothing opens larger than the cap, and a photo has its own', () => {
  assert.equal(fitPicture({ w: 100, h: 80 }, room).scale, 2);
  assert.equal(fitPicture({ w: 100, h: 80 }, room, 1.5).scale, 1.5);
});
