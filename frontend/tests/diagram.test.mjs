import assert from 'node:assert/strict';
import test from 'node:test';
import { conceptOutline, diagramLabel, diagramSource, isDiagram } from '../src/utils/diagram.ts';

test('recovers a flowchart from an empty diagram and adjacent steps', () => {
  const empty = { type: 'diagram', diagramType: 'flowchart TD', content: null };
  assert.equal(diagramSource(empty), '');
  const result = conceptOutline({ title: 'Upload', blocks: [
    empty, { type: 'step_list', items: ['Send metadata', 'Upload file'] }
  ] });
  assert.equal(result.kind, 'steps');
  assert.deepEqual(result.nodes.map(n => n.detail), ['Send metadata', 'Upload file']);
});

test('does not invent an order for a comparison', () => {
  const result = conceptOutline({ title: 'CDNs', blocks: [
    { type: 'comparison', headers: ['Feature', 'Push', 'Pull'], rows: [['Timing', 'Ahead', 'On demand']] }
  ] });
  assert.equal(result.kind, 'map');
  assert.deepEqual(result.nodes.map(n => n.label), ['Push', 'Pull']);
  assert.match(result.nodes[1].detail, /On demand/);
});

test('accepts fenced Mermaid, code blocks and split headers', () => {
  assert.ok(isDiagram({ type: 'code', language: 'Mermaid' }));
  const body = 'A --> B';
  const expected = 'flowchart TD\n' + body;
  assert.equal(diagramSource({ content: '```mermaid\nflowchart TD\\nA --> B\n```' }), expected);
  assert.equal(diagramSource({ diagramType: 'flowchart TD', content: body }), expected);
});

test('keeps UML, state, relationship, sequence, chart and graph notation', () => {
  for (const [kind, body] of [
    ['classDiagram', 'Payment <|.. UPI'],
    ['stateDiagram-v2', '[*] --> Created'],
    ['sequenceDiagram', 'Client->>API: Request\nAPI-->>Client: Result'],
    ['erDiagram', 'USER ||--o{ NOTE : writes'],
    ['xychart-beta', 'x-axis [A, B]\nline [1, 2]'],
    ['graph LR', 'A((Start)) --- B{Check}\nB -.-> C[(Store)]'],
    ['architecture-beta', 'service api(server)[API]\nservice db(database)[DB]\napi:R -- L:db'],
  ]) {
    const source = diagramSource({ diagramType: kind, content: body });
    assert.equal(source, kind + '\n' + body);
    assert.ok(diagramLabel(source));
  }
  assert.equal(diagramLabel('architecture-beta\nservice api(server)[API]'), 'Architecture diagram');
});

test('bullet fallback keeps the facts without inventing a sequence', () => {
  const outline = conceptOutline({title: 'LLD', blocks: [
    {type: 'bullet_list', items: ['Classes', 'Interfaces']},
  ]});
  assert.equal(outline.kind, 'map');
  assert.deepEqual(outline.nodes.map(node => node.label), ['Classes', 'Interfaces']);
});
