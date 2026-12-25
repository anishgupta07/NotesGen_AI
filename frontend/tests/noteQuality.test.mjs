import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProseLoop, normalizeTextKey, stripInlineMarkup, stripListPrefix } from '../src/utils/noteQuality.ts';

test('collapse a runaway paragraph without hiding normal technical repetition', () => {
  assert.equal(hasProseLoop('LLD helps. ' + 'one phrase repeated across the paragraph '.repeat(50)), true);
  assert.equal(hasProseLoop('Cache hits reuse an entry. Cache misses load the data. ' +
    'A write can change the original data. Invalidate the cached copy to avoid serving stale values. ' +
    'After invalidation the next read is a cache miss.'), false);
});

test('stripListPrefix removes numbering and bullets without hurting negative numbers', () => {
  assert.equal(stripListPrefix('1. Client sends request'), 'Client sends request');
  assert.equal(stripListPrefix('1. Step 1: Ingestion starts'), 'Ingestion starts');
  assert.equal(stripListPrefix('Step 2 - Store in S3'), 'Store in S3');
  assert.equal(stripListPrefix('2) Cache lookup happens'), 'Cache lookup happens');
  assert.equal(stripListPrefix('• Check TTL expiry'), 'Check TTL expiry');
  assert.equal(stripListPrefix('- Fallback to database'), 'Fallback to database');
  assert.equal(stripListPrefix('- **Upload:** Send chunk'), '**Upload:** Send chunk');
  assert.equal(stripListPrefix('-1 is returned on miss'), '-1 is returned on miss');
  assert.equal(normalizeTextKey('Key Takeaway: Cache in RAM!'), 'key takeaway cache in ram');
});

test('stripInlineMarkup cleanly removes bold, code token, and highlight markers', () => {
  assert.equal(
    stripInlineMarkup('**Upload starts:** Sends `2 MB` to `S3`. ==Result: `400 KB` x 5 chunks!=='),
    'Upload starts: Sends 2 MB to S3. Result: 400 KB x 5 chunks!'
  );
  assert.equal(
    stripInlineMarkup('If `` `Samosa` `` and `` `Patties` `` were queried recently, `` `Chai` `` is removed.'),
    'If Samosa and Patties were queried recently, Chai is removed.'
  );
  assert.equal(stripInlineMarkup('x == y and 2 * 3 === 6'), 'x == y and 2 * 3 === 6');
  assert.equal(normalizeTextKey('**Result:** `2 MB` saved'), 'result 2 mb saved');
});
