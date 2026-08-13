import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeRhubarbCues} from '../src/avatar.js';

test('Rhubarb cues are normalized to validated millisecond ranges', () => {
  assert.deepEqual(normalizeRhubarbCues([
    {start: 0, end: 0.12, value: 'X'},
    {start: 0.12, end: 0.4, value: 'D'},
  ]), [
    {startMs: 0, endMs: 120, value: 'X'},
    {startMs: 120, endMs: 400, value: 'D'},
  ]);
  assert.throws(() => normalizeRhubarbCues([{start: 1, end: 0, value: 'Z'}]), /Invalid Rhubarb cue/);
});
