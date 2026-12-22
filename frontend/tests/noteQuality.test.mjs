import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProseLoop } from '../src/utils/noteQuality.ts';

test('collapse a runaway paragraph without hiding normal technical repetition', () => {
  assert.equal(hasProseLoop('LLD helps. ' + 'one phrase repeated across the paragraph '.repeat(50)), true);
  assert.equal(hasProseLoop('Cache hits reuse an entry. Cache misses load the data. ' +
    'A write can change the original data. Invalidate the cached copy to avoid serving stale values. ' +
    'After invalidation the next read is a cache miss.'), false);
});
