import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineDiagram } from '../src/utils/webDiagrams.ts';

test('only the bundled queue illustration is suggested', () => {
  assert.equal(inlineDiagram('Motivation Queues Synchronous vs Asynchronous').image, '/examples/queue-messaging.svg');
  for (const topic of ['TCP handshake', 'WebSocket', 'Hash maps']) {
    assert.equal(inlineDiagram(topic), undefined);
  }
});
