import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, pickFormat, spokenPath, tooShort } from '../src/core/audio.ts';

test('the best format this machine can record is the one taken', () => {
  assert.deepEqual(pickFormat(() => true), { mime: 'audio/webm;codecs=opus', ext: 'webm' });
  // An Apple machine records AAC in an mp4 container and nothing else.
  assert.deepEqual(pickFormat(m => m.startsWith('audio/mp4')), { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' });
  assert.equal(pickFormat(() => false), null);
});

test('a recording is filed under the plugin, named after its note', () => {
  assert.equal(spokenPath('a1b2c3', 'webm'), '.studybook/audio/a1b2c3.webm');
  // An id is never allowed to walk out of that folder.
  assert.equal(spokenPath('../../etc/passwd', 'm4a'), '.studybook/audio/etcpasswd.m4a');
  assert.equal(spokenPath('', 'webm'), '.studybook/audio/note.webm');
});

test('the clock reads as a clock', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(7.4), '0:07');
  assert.equal(clock(90), '1:30');
  assert.equal(clock(725), '12:05');
  assert.equal(clock(-3), '0:00');
});

test('a tap is not a recording', () => {
  assert.ok(tooShort(0.2));
  assert.ok(!tooShort(1));
});
