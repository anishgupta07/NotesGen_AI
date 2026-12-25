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

test('numbered siblings stay in ascending order (Server 1..3, Database 1..2)', async () => {
  const graph = await layoutFlow([
    { id: 'lb', label: 'Load Balancer', targets: ['s3', 's1', 's2'] },
    { id: 's3', label: 'Server 3', targets: ['d2', 'd1'] },
    { id: 's1', label: 'Server 1', targets: ['d2', 'd1'] },
    { id: 's2', label: 'Server 2', targets: ['d2', 'd1'] },
    { id: 'd2', label: 'Database 2', targets: [] },
    { id: 'd1', label: 'Database 1', targets: [] },
  ], s => s.length * 8);
  const byTitle = new Map(graph.children.map(n => [n.title.join(' '), n]));
  assert.ok(byTitle.get('Server 1').x < byTitle.get('Server 2').x);
  assert.ok(byTitle.get('Server 2').x < byTitle.get('Server 3').x);
  assert.ok(byTitle.get('Database 1').x < byTitle.get('Database 2').x);
});

test('infers roles for legacy nodes without role/group/badge fields', async () => {
  const graph = await layoutFlow([
    { id: 'u', label: "Riya's Phone", targets: ['s'] },
    { id: 's', label: 'App Server', targets: ['c', 'b', 'd'] },
    { id: 'c', label: 'Redis Cache', targets: [] },
    { id: 'b', label: 'S3 Bucket', targets: [] },
    { id: 'd', label: 'Photos Table DB', targets: [] },
  ], s => s.length * 8);
  const roleByTitle = new Map(graph.children.map(n => [n.title.join(' '), n.role]));
  assert.equal(roleByTitle.get("Riya's Phone"), 'mobile');
  assert.equal(roleByTitle.get('App Server'), 'server');
  assert.equal(roleByTitle.get('Redis Cache'), 'cache');
  assert.equal(roleByTitle.get('S3 Bucket'), 'object_storage');
  assert.equal(roleByTitle.get('Photos Table DB'), 'database');
  assert.equal(graph.groups.length, 0);
});

test('preserves explicit roles, badges, dashed groups, and edge labels', async () => {
  const graph = await layoutFlow([
    {
      id: 'client',
      label: 'Client App',
      role: 'browser',
      group: 'Client Side',
      badge: '2 MB',
      edgeLabels: [{ target: 'api', label: 'POST /upload' }],
      targets: ['api'],
    },
    {
      id: 'api',
      label: 'Upload API',
      role: 'server',
      group: 'Backend Layer',
      badge: '5x400KB',
      edgeLabels: [{ target: 's3', label: 'put chunk' }, { target: 'db', label: 'save meta' }],
      targets: ['s3', 'db'],
    },
    { id: 's3', label: 'Object Store', role: 'object_storage', group: 'Storage Layer', badge: 'S3', targets: [] },
    { id: 'db', label: 'Metadata DB', role: 'database', group: 'Storage Layer', badge: 'SQL', targets: [] },
  ], s => s.length * 8);
  const groups = new Set(graph.groups.map(g => g.label));
  assert.deepEqual(groups, new Set(['Client Side', 'Backend Layer', 'Storage Layer']));
  const edgeLabels = new Set(graph.edges.map(e => e.label).filter(Boolean));
  assert.deepEqual(edgeLabels, new Set(['POST /upload', 'put chunk', 'save meta']));
  const byRawId = new Map(graph.children.map(n => [n.rawId, n]));
  assert.equal(byRawId.get('client').badge, '2 MB');
  assert.equal(byRawId.get('db').role, 'database');
});
