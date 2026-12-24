import assert from 'node:assert/strict';
import test from 'node:test';
import { recallPoints, revisionGroups } from '../src/utils/study.ts';

test('a saved quick sheet shows distinct facts and language pairs without raw diagrams', () => {
  const points = recallPoints({summary: 'Cache hit.', blocks: [
    {type: 'intuition', content: 'Data mil gaya.'},
    {type: 'paragraph', content: 'Cache hit'},
    {type: 'diagram', content: 'sequenceDiagram'},
    {type: 'bullet_list', items: ['Read the value.', 'Read the value']},
  ]});
  assert.deepEqual(points, ['Data mil gaya.', 'Cache hit', 'Read the value.']);
});

test('revision combines old summary bullets with takeaways once and retains flashcards', () => {
  const chapters = [{id: 'c1', title: 'Cache', takeaways: ['Hit.', 'Miss'], revision: []}];
  const card = {chapterId: 'c1', type: 'flashcard', front: 'Why?', back: 'Latency'};
  const [group] = revisionGroups(chapters, [
    {chapterId:'c1',type:'summary',content:'Hit. • Miss'}, card,
  ]);
  assert.deepEqual(group.points, ['Hit.', 'Miss']);
  assert.deepEqual(group.details, [card]);
});
