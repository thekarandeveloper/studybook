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

test('a note holds several recordings, oldest first, and an older single one is kept', async () => {
  const { voicesOf, withVoice, withoutVoice, voiceName } = await import('../src/core/audio.ts');
  const one = { file: 'a/x.webm', seconds: 3, made: 100 };
  const two = { file: 'a/x-2.webm', seconds: 5, made: 200 };
  const three = { file: 'a/x-3.webm', seconds: 1, made: 300 };
  assert.deepEqual(voicesOf({}), []);
  // A note from before: its one recording under `audio`.
  assert.deepEqual(voicesOf({ audio: one }), [one]);
  // Adding folds the old one into the list and empties the old field.
  const added = withVoice({ audio: one }, two);
  assert.deepEqual(added, { voices: [one, two], audio: undefined });
  assert.deepEqual(voicesOf(withVoice(added, three)), [one, two, three]);
  // The same file twice is one recording.
  assert.deepEqual(voicesOf({ voices: [one], audio: one }), [one]);
  // Letting one go keeps the rest, and the old field stays empty.
  assert.deepEqual(withoutVoice({ voices: [one, two, three] }, two.file), { voices: [one, three], audio: undefined });
  assert.deepEqual(withoutVoice({ audio: one }, one.file), { voices: [], audio: undefined });
  // Every recording gets its own name.
  assert.notEqual(voiceName('n1', 1000), voiceName('n1', 1001));
  assert.match(spokenPath(voiceName('mx8k', 1796363562485), 'webm'), /^\.studybook\/audio\/mx8k-[a-z0-9]+\.webm$/);
});

test('a recording is drawn as bars, the loudest full height, silence on the floor', async () => {
  const { peaks } = await import('../src/core/audio.ts');
  const quiet = new Float32Array(1000);
  const loud = new Float32Array(1000).map((_, i) => (i >= 500 ? (i % 2 ? 0.5 : -0.5) : 0.05));
  assert.deepEqual(peaks(quiet, 4), [0.12, 0.12, 0.12, 0.12]);
  const p = peaks(loud, 4);
  assert.equal(p.length, 4);
  assert.equal(Math.max(...p), 1);
  assert.ok(p[0] < p[3]);
  assert.ok(p.every(v => v >= 0.12 && v <= 1));
  assert.deepEqual(peaks([], 3), [0.12, 0.12, 0.12]);
  assert.deepEqual(peaks([1, 1], 0), []);
  // More bars than samples still gives one value a bar.
  assert.equal(peaks([0.2, 0.4], 5).length, 5);
});
