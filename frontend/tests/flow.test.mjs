import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutFlow, wrapLabel } from '../src/utils/flow.ts';

test('fan out to four workers and merge at one shared database', async () => {
  const workers = ['1', '2', '3', '4'];
  const graph = await layoutFlow([
    { id: 'requests', label: 'Incoming requests', targets: workers },
    ...workers.map(id => ({ id, label: 'Worker ' + id, detail: 'Own memory', targets: ['db'] })),
    { id: 'db', label: 'Shared PostgreSQL / Redis', targets: [] },
  ], s => s.length * 8);
  const [root, ...others] = graph.children;
  const end = others.pop();
  assert.equal(graph.edges.length, 8);
  assert.ok(graph.edges.every(e => e.sections[0].startPoint.y < e.sections[0].endPoint.y));
  assert.equal(new Set(others.map(n => n.y)).size, 1);
  assert.equal(new Set(others.map(n => n.x)).size, 4);
  assert.ok(others.every(n => n.y > root.y && n.y < end.y && n.detail[0] === 'Own memory' && n.tone === 1));
  assert.equal(end.tone, 2);
});

test('long words stay inside cards', () => {
  assert.deepEqual(wrapLabel('abcd efghij', 4, s => s.length), ['abcd', 'efgh', 'ij']);
});
