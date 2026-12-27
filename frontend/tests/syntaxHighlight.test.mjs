import assert from 'node:assert/strict';
import test from 'node:test';
import { tokenizeCode } from '../src/utils/syntaxHighlight.ts';

test('tokenizeCode preserves every single character losslessly across languages', () => {
  const samples = [
    ['cpp', '#include <iostream>\nTreeNode* lca(TreeNode* root, int p, int q) {\n  // base case\n  if (!root || root->val == p) return root;\n  return nullptr;\n}'],
    ['python', '@lru_cache(maxsize=None)\ndef fib(n: int) -> int:\n    """Compute nth fibonacci."""\n    if n <= 1:\n        return n\n    return fib(n - 1) + fib(n - 2)'],
    ['typescript', 'export const greet = async (name: string): Promise<string> => {\n  console.log(`hi ${name}`); // log\n  return "ok";\n};'],
    ['sql', '-- active users\nSELECT id, COUNT(*) FROM users WHERE active = true LIMIT 10;'],
    ['json', '{"key": "value", "count": 42, "ok": true}'],
  ];

  for (const [lang, code] of samples) {
    const tokens = tokenizeCode(code, lang);
    assert.equal(tokens.map((t) => t.value).join(''), code, `lossless mismatch for ${lang}`);
  }
});

test('tokenizeCode assigns expected IDE token categories', () => {
  const tokens = tokenizeCode('def solve(nums):\n    # fast lookup\n    return len(nums) + 42', 'python');
  const byVal = (v) => tokens.find((t) => t.value === v)?.type;
  assert.equal(byVal('def'), 'keyword');
  assert.equal(byVal('solve'), 'function');
  assert.equal(byVal('# fast lookup'), 'comment');
  assert.equal(byVal('return'), 'keyword');
  assert.equal(byVal('len'), 'builtin');
  assert.equal(byVal('42'), 'number');
});
