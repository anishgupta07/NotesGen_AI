import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAsciiTree, splitExampleContent } from '../src/utils/asciiTree.ts';

test('parses exact screenshot compacted binary tree wrapped in single backticks with prose hint', () => {
  const raw = [
    'Tree layout:',
    '`',
    '3',
    '/ \\',
    '5 1',
    '/ \\ \\',
    '6 2 8',
    '/ \\',
    '7 4',
    '`',
    'Find LCA of nodes `7` and `4`:',
    '`LCA(2,7,4)` recurses to children `7` and `4`.',
    'At node `2`, `left = 7`, `right = 4` -> return `2`.',
  ].join('\n');

  const segments = splitExampleContent(raw);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].kind, 'text');
  assert.deepEqual(segments[0].lines, ['Tree layout:']);

  assert.equal(segments[1].kind, 'tree');
  const root = segments[1].root;
  assert.equal(root.label, '3');
  assert.equal(root.left?.label, '5');
  assert.equal(root.right?.label, '1');
  assert.equal(root.left?.left?.label, '6');
  assert.equal(root.left?.right?.label, '2');
  assert.equal(root.right?.right?.label, '8');
  assert.equal(root.right?.left, undefined);
  assert.equal(root.left?.right?.left?.label, '7');
  assert.equal(root.left?.right?.right?.label, '4');

  assert.equal(segments[2].kind, 'text');
  assert.equal(segments[2].lines[0], 'Find LCA of nodes `7` and `4`:');
});

test('parses properly indented ASCII slash tree without needing prose hints', () => {
  const lines = [
    '      3',
    '     / \\',
    '    5   1',
    '   / \\   \\',
    '  6   2   8',
    '     / \\',
    '    7   4',
  ];
  const root = parseAsciiTree(lines);
  assert.ok(root);
  assert.equal(root.label, '3');
  assert.equal(root.left?.right?.left?.label, '7');
  assert.equal(root.left?.right?.right?.label, '4');
  assert.equal(root.right?.right?.label, '8');
});

test('falls back cleanly to pre for ambiguous compacted tree with no prose hint', () => {
  const raw = '`\n3\n/ \\\n5 1\n/ \\ \\\n6 2 8\n/ \\\n7 4\n`';
  const segments = splitExampleContent(raw);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].kind, 'pre');
  assert.match(segments[0].text, /3\n\/ \\\n5 1/);
});

test('parses box-drawing tree', () => {
  const raw = [
    'root',
    '├── left',
    '│   ├── leafA',
    '│   └── leafB',
    '└── right',
  ].join('\n');
  const root = parseAsciiTree(raw.split('\n'));
  assert.ok(root);
  assert.equal(root.label, 'root');
  assert.equal(root.children?.length, 2);
  assert.equal(root.children?.[0].children?.map((c) => c.label).join(','), 'leafA,leafB');
});

test('keeps prose walkthrough beats wrapped in backtick fences as formatted text instead of clipped pre', () => {
  const raw = [
    '`',
    '**Node 6:** left=0, right=0, self=0 → total=0 (return 0)',
    '**Node 2:** left=1 (from 7), right=1 (from 4), self=0 → total=2 → first total==2, record node 2;',
    '**Root 3:** left=2, right=0, self=0 → total=2 (answer stays node 2)',
    'Result: LCA = 2',
    '`',
  ].join('\n');
  const segments = splitExampleContent(raw);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].kind, 'text');
  assert.equal(segments[0].lines.length, 4);
  assert.equal(segments[0].lines[3], 'Result: LCA = 2');

  const textFenced = ['```text', '**Node 6:** left=0, right=0, self=0 → total=0', 'Result: LCA = 2', '```'].join('\n');
  const seg2 = splitExampleContent(textFenced);
  assert.equal(seg2.length, 1);
  assert.equal(seg2[0].kind, 'text');
});
