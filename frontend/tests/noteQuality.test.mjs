import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProseLoop, normalizeTextKey, stripListPrefix } from '../src/utils/noteQuality.ts';

test('collapse a runaway paragraph without hiding normal technical repetition', () => {
  assert.equal(hasProseLoop('LLD helps. ' + 'one phrase repeated across the paragraph '.repeat(50)), true);
  assert.equal(hasProseLoop('Cache hits reuse an entry. Cache misses load the data. ' +
    'A write can change the original data. Invalidate the cached copy to avoid serving stale values. ' +
    'After invalidation the next read is a cache miss.'), false);
});

test('stripListPrefix removes numbering and bullets without hurting negative numbers', () => {
  assert.equal(stripListPrefix('1. Client sends request'), 'Client sends request');
  assert.equal(stripListPrefix('2) Cache lookup happens'), 'Cache lookup happens');
  assert.equal(stripListPrefix('• Check TTL expiry'), 'Check TTL expiry');
  assert.equal(stripListPrefix('- Fallback to database'), 'Fallback to database');
  assert.equal(stripListPrefix('-1 is returned on miss'), '-1 is returned on miss');
  assert.equal(normalizeTextKey('Key Takeaway: Cache in RAM!'), 'key takeaway cache in ram');
});
