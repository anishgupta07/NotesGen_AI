import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boardStorageKey,
  createPinnedStickyElement,
  createStencilElement,
  exportBoardToSvg,
  importFlowDiagramToElements,
  legacyBoardStorageKey,
  loadAndMigrateBoard,
} from '../src/utils/whiteboard.ts';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    _map: map,
  };
}

test('safely migrates legacy single-lecture board into full scope without deleting backup', () => {
  const legacyKey = legacyBoardStorageKey('lec-1');
  const fullKey = boardStorageKey('lec-1', 'full');
  const store = memoryStorage({
    [legacyKey]: JSON.stringify({
      elements: [createStencilElement('cache', 120, 80, 'dark')],
      bg: 'dots',
      boardTheme: 'dark',
    }),
  });

  const { board, migratedFromLegacy } = loadAndMigrateBoard(store, 'lec-1', 'full', undefined, 'dark');
  assert.equal(migratedFromLegacy, true);
  assert.equal(board.elements.length, 1);
  assert.ok(store.getItem(fullKey));
  assert.ok(store.getItem(legacyKey)); // backup preserved!

  // Chapter scope stays isolated
  const ch = loadAndMigrateBoard(store, 'lec-1', 'chapter', 'ch-2', 'dark');
  assert.equal(ch.board.elements.length, 0);
});

test('importFlowDiagramToElements places imported nodes beside existing drawings without overwriting', () => {
  const existing = [createStencilElement('client', 100, 100, 'dark')];
  const imported = importFlowDiagramToElements(
    {
      children: [{ id: 'n1', x: 0, y: 0, width: 180, height: 70, title: ['App Server'], detail: ['API'], role: 'server', badge: 'Node' }],
      edges: [],
      groups: [{ label: 'Backend', x: -12, y: -20, width: 204, height: 100 }],
    },
    existing,
    'dark'
  );
  const stencil = imported.find((el) => el.kind === 'stencil');
  assert.ok(stencil);
  assert.ok(stencil.x > 188, 'should place diagram to the right of existing elements');
});

test('createPinnedStickyElement strips raw inline markup cleanly', () => {
  const sticky = createPinnedStickyElement(
    '**Problem Context**',
    'Cache holds `Dancer` while DB holds ==`Singer`==.',
    [],
    'dark'
  );
  assert.equal(sticky.title, 'Problem Context');
  assert.equal(sticky.text, 'Cache holds Dancer while DB holds Singer.');
});

test('exportBoardToSvg emits valid SVG with semantic stencil and sticky elements', () => {
  const svg = exportBoardToSvg(
    [createStencilElement('database', 80, 80, 'light'), createPinnedStickyElement('TTL', 'Expire in 5s', [], 'light')],
    'dots',
    'light'
  );
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /PostgreSQL/);
  assert.match(svg, /Expire in 5s/);
});
