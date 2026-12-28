import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVideoParts,
  extractYouTubeVideoId,
  findChatForVideo,
  formatClockTime,
} from '../src/utils/studyQueue.ts';

test('buildVideoParts splits a 75-minute lecture cleanly into 15-minute slices', () => {
  const parts = buildVideoParts('abc123def45', 75 * 60, 15);
  assert.equal(parts.length, 5);
  assert.equal(parts[0].startTime, '00:00');
  assert.equal(parts[0].endTime, '15:00');
  assert.equal(parts[4].startTime, '1:00:00');
  assert.equal(parts[4].endTime, '1:15:00');
  assert.equal(parts[4].key, 'abc123def45:3600-4500');
});

test('buildVideoParts merges tiny trailing remainder (<60s) into previous slice', () => {
  const parts = buildVideoParts('xyz987uvw12', 20 * 60 + 30, 10);
  assert.equal(parts.length, 2);
  assert.equal(parts[1].startTime, '10:00');
  assert.equal(parts[1].endTime, '20:30');
});

test('extractYouTubeVideoId and findChatForVideo match watched videos reliably', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=8hly31xKli0'), '8hly31xKli0');
  assert.equal(extractYouTubeVideoId('https://youtu.be/8hly31xKli0?t=45'), '8hly31xKli0');
  assert.equal(formatClockTime(3665), '1:01:05');

  const hit = findChatForVideo(
    [{ id: 'chat-1', video_url: 'https://www.youtube.com/watch?v=8hly31xKli0' }],
    '8hly31xKli0'
  );
  assert.equal(hit?.id, 'chat-1');
});
