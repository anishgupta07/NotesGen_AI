import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineDiagram, topicKeywords, selectDiagrams, searchDiagrams } from '../src/utils/webDiagrams.ts';

const page = (title, url) => ({
  title: 'File:' + title + '.svg', index: 1,
  imageinfo: [{ mime: 'image/svg+xml', thumburl: url,
    extmetadata: { Artist: { value: '<a href="#">Example</a>' }, LicenseShortName: {value: 'CC0'} } }],
});
const image = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Test.svg/960px-Test.svg.png';

test('extracts focused topic keywords', () => {
  assert.equal(topicKeywords('TCP vs UDP and the 3-Way Handshake'), 'TCP handshake');
  assert.equal(topicKeywords('Persistent Bidirectional WebSockets'), 'WebSocket');
  assert.equal(topicKeywords('Introduction to Binary Search'), 'Binary Search');
});

test('only displays relevant Wikimedia images and plain credits', () => {
  const results = selectDiagrams([page('Network logo', image), page('Trees', image),
    page('Network diagram', 'https://example.org/network.svg'), page('Network flowchart', image)], 'Network');
  assert.equal(results.length, 1);
  assert.equal(results[0].author, 'Example');
  assert.equal(results[0].license, 'CC0');
});

test('sends anonymous search terms, retries broader search and caches results', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(new URL(url).searchParams.get('gsrsearch'), calls === 1 ? 'trees diagram' : 'trees');
    return Response.json({query:{pages:calls === 1 ? [] : [page('Trees diagram', image)]}});
  });
  const signal = new AbortController().signal;
  assert.equal((await searchDiagrams('Trees', signal))[0].image, image);
  assert.equal((await searchDiagrams('Trees', signal)).length, 1);
  assert.equal(calls, 2);
});

test('known topics keep a direct image when the API fails', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  for (const topic of ['TCP handshake', 'WebSocket', 'content delivery network']) {
    const [item] = await searchDiagrams(topic, new AbortController().signal);
    assert.ok(item.image.startsWith('https://upload.wikimedia.org/'));
    assert.ok(item.source.startsWith('https://commons.wikimedia.org/wiki/File:'));
  }
});

test('the queue comparison from lecture notes works without network access', () => {
  const heading = 'Motivation Queues Synchronous vs Asynchronous';
  assert.equal(topicKeywords(heading), 'message queue');
  assert.equal(inlineDiagram(heading).image, '/queue-messaging.svg');
  assert.equal(inlineDiagram('Hash maps'), undefined);
});
