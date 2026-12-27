export type SyntaxTokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'keyword'
  | 'type'
  | 'builtin'
  | 'function'
  | 'number'
  | 'operator'
  | 'decorator'
  | 'tag'
  | 'attr'
  | 'variable'
  | 'punctuation';

export interface SyntaxToken {
  type: SyntaxTokenKind;
  value: string;
}

type LangFamily = 'python' | 'js' | 'c' | 'go' | 'rust' | 'sql' | 'bash' | 'json' | 'yaml' | 'html' | 'css' | 'generic';

const LANG_MAP: Record<string, LangFamily> = {
  py: 'python',
  python: 'python',
  python3: 'python',
  js: 'js',
  javascript: 'js',
  jsx: 'js',
  mjs: 'js',
  cjs: 'js',
  ts: 'js',
  typescript: 'js',
  tsx: 'js',
  c: 'c',
  h: 'c',
  cpp: 'c',
  'c++': 'c',
  cc: 'c',
  cxx: 'c',
  hpp: 'c',
  java: 'c',
  kotlin: 'c',
  kt: 'c',
  cs: 'c',
  csharp: 'c',
  swift: 'c',
  go: 'go',
  golang: 'go',
  rs: 'rust',
  rust: 'rust',
  sql: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  sh: 'bash',
  bash: 'bash',
  shell: 'bash',
  zsh: 'bash',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  html: 'html',
  xml: 'html',
  svg: 'html',
  css: 'css',
  scss: 'css',
};

const KEYWORDS: Record<LangFamily, Set<string>> = {
  python: new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else',
    'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'None',
    'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield', 'match', 'case',
  ]),
  js: new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete', 'do',
    'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'implements',
    'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'of', 'return', 'static', 'super',
    'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'yield',
  ]),
  c: new Set([
    'auto', 'bool', 'break', 'case', 'catch', 'char', 'class', 'const', 'constexpr', 'continue', 'default',
    'delete', 'do', 'double', 'else', 'enum', 'explicit', 'extends', 'extern', 'false', 'final', 'float',
    'for', 'friend', 'if', 'implements', 'import', 'inline', 'int', 'interface', 'long', 'namespace', 'new',
    'noexcept', 'null', 'nullptr', 'operator', 'override', 'package', 'private', 'protected', 'public',
    'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'super', 'switch', 'template', 'this', 'throw',
    'throws', 'true', 'try', 'typedef', 'typename', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'while',
  ]),
  go: new Set([
    'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'false', 'for',
    'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'nil', 'package', 'range', 'return', 'select',
    'struct', 'switch', 'true', 'type', 'var',
  ]),
  rust: new Set([
    'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern', 'false',
    'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return',
    'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while',
  ]),
  sql: new Set([
    'add', 'all', 'alter', 'and', 'as', 'asc', 'between', 'by', 'case', 'check', 'constraint', 'create',
    'database', 'default', 'delete', 'desc', 'distinct', 'drop', 'else', 'end', 'exists', 'false', 'foreign',
    'from', 'full', 'group', 'having', 'in', 'index', 'inner', 'insert', 'into', 'is', 'join', 'key', 'left',
    'like', 'limit', 'not', 'null', 'offset', 'on', 'or', 'order', 'outer', 'primary', 'references', 'right',
    'select', 'set', 'table', 'then', 'true', 'union', 'unique', 'update', 'values', 'view', 'when', 'where', 'with',
  ]),
  bash: new Set([
    'case', 'do', 'done', 'elif', 'else', 'esac', 'export', 'fi', 'for', 'function', 'if', 'in', 'local',
    'return', 'source', 'then', 'unset', 'until', 'while',
  ]),
  json: new Set(['true', 'false', 'null']),
  yaml: new Set(['true', 'false', 'null', 'yes', 'no']),
  html: new Set([]),
  css: new Set(['important', 'from', 'to']),
  generic: new Set([
    'if', 'else', 'elif', 'for', 'while', 'return', 'function', 'def', 'class', 'struct', 'const', 'let',
    'var', 'import', 'from', 'export', 'true', 'false', 'null', 'nullptr', 'None', 'True', 'False', 'new',
    'try', 'catch', 'except', 'switch', 'case', 'break', 'continue', 'and', 'or', 'not',
  ]),
};

const BUILTINS: Record<LangFamily, Set<string>> = {
  python: new Set([
    'abs', 'all', 'any', 'bool', 'dict', 'enumerate', 'filter', 'float', 'int', 'len', 'list', 'map', 'max',
    'min', 'print', 'range', 'reversed', 'set', 'sorted', 'str', 'sum', 'tuple', 'type', 'zip', 'self', 'cls',
  ]),
  js: new Set([
    'Array', 'Boolean', 'console', 'Date', 'Error', 'JSON', 'Map', 'Math', 'Number', 'Object', 'Promise',
    'RegExp', 'Set', 'String', 'Symbol', 'WeakMap', 'WeakSet', 'window', 'document',
  ]),
  c: new Set([
    'std', 'vector', 'string', 'unordered_map', 'unordered_set', 'map', 'set', 'queue', 'stack', 'deque',
    'priority_queue', 'pair', 'cout', 'cin', 'endl', 'printf', 'size_t', 'TreeNode', 'ListNode', 'Node',
    'List', 'ArrayList', 'HashMap', 'HashSet', 'String', 'Integer', 'System', 'Optional', 'MAX', 'MIN',
    'INT_MAX', 'INT_MIN',
  ]),
  go: new Set([
    'append', 'cap', 'copy', 'delete', 'error', 'fmt', 'int', 'int64', 'len', 'make', 'new', 'panic', 'string',
  ]),
  rust: new Set([
    'bool', 'char', 'f32', 'f64', 'i32', 'i64', 'isize', 'Option', 'Some', 'None', 'Result', 'Ok', 'Err',
    'String', 'str', 'u32', 'u64', 'usize', 'Vec', 'HashMap', 'HashSet', 'println',
  ]),
  sql: new Set([
    'avg', 'bigint', 'boolean', 'count', 'date', 'int', 'integer', 'jsonb', 'max', 'min', 'numeric', 'serial',
    'sum', 'text', 'timestamp', 'timestamptz', 'uuid', 'varchar',
  ]),
  bash: new Set([
    'cd', 'cp', 'curl', 'docker', 'echo', 'exit', 'git', 'grep', 'ls', 'mkdir', 'mv', 'npm', 'pip', 'pnpm',
    'python', 'python3', 'rm', 'sed', 'uv', 'vite',
  ]),
  json: new Set([]),
  yaml: new Set([]),
  html: new Set([]),
  css: new Set(['rgb', 'rgba', 'var', 'calc', 'min', 'max', 'clamp', 'url']),
  generic: new Set(['print', 'console', 'len', 'max', 'min', 'Node', 'TreeNode', 'ListNode', 'vector', 'string']),
};

function resolveLang(language?: string | null): LangFamily {
  if (!language) return 'generic';
  const key = language.trim().toLowerCase().split(/[\s,]+/)[0];
  return LANG_MAP[key] || 'generic';
}

function pushToken(out: SyntaxToken[], type: SyntaxTokenKind, value: string) {
  if (!value) return;
  const prev = out[out.length - 1];
  if (prev && prev.type === type) {
    prev.value += value;
  } else {
    out.push({ type, value });
  }
}

function readQuoted(code: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < code.length) {
    if (code[i] === '\\') {
      i += 2;
      continue;
    }
    if (code[i] === quote) return i + 1;
    if (quote !== '`' && code[i] === '\n') return i;
    i++;
  }
  return code.length;
}

/**
 * Pure single-pass syntax tokenizer for IDE-style code rendering.
 * Guarantee: tokens.map(t => t.value).join('') === code for every input.
 */
export function tokenizeCode(code: string, language?: string | null): SyntaxToken[] {
  const family = resolveLang(language);
  const kw = KEYWORDS[family];
  const bi = BUILTINS[family];
  const tokens: SyntaxToken[] = [];
  const len = code.length;
  let i = 0;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      let j = i + 1;
      while (j < len && (code[j] === ' ' || code[j] === '\t' || code[j] === '\r' || code[j] === '\n')) j++;
      pushToken(tokens, 'plain', code.slice(i, j));
      i = j;
      continue;
    }

    // HTML / XML comments and tags
    if (family === 'html') {
      if (code.startsWith('<!--', i)) {
        const end = code.indexOf('-->', i + 4);
        const stop = end === -1 ? len : end + 3;
        pushToken(tokens, 'comment', code.slice(i, stop));
        i = stop;
        continue;
      }
      if (ch === '<') {
        pushToken(tokens, 'punctuation', next === '/' ? '</' : '<');
        i += next === '/' ? 2 : 1;
        let j = i;
        while (j < len && /[A-Za-z0-9:_-]/.test(code[j])) j++;
        if (j > i) {
          pushToken(tokens, 'tag', code.slice(i, j));
          i = j;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        const stop = readQuoted(code, i, ch);
        pushToken(tokens, 'string', code.slice(i, stop));
        i = stop;
        continue;
      }
    }

    // Line comments
    if (
      ((family === 'python' || family === 'bash' || family === 'yaml') && ch === '#') ||
      (family === 'sql' && ch === '-' && next === '-') ||
      ((family === 'js' || family === 'c' || family === 'go' || family === 'rust' || family === 'css' || family === 'generic') &&
        ch === '/' &&
        next === '/')
    ) {
      let j = i;
      while (j < len && code[j] !== '\n') j++;
      pushToken(tokens, 'comment', code.slice(i, j));
      i = j;
      continue;
    }

    // Block comments /* ... */
    if (ch === '/' && next === '*' && family !== 'python' && family !== 'bash' && family !== 'yaml') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      pushToken(tokens, 'comment', code.slice(i, stop));
      i = stop;
      continue;
    }

    // Python triple-quoted strings
    if (family === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const q = code.slice(i, i + 3);
      const end = code.indexOf(q, i + 3);
      const stop = end === -1 ? len : end + 3;
      pushToken(tokens, 'string', code.slice(i, stop));
      i = stop;
      continue;
    }

    // Preprocessor directives (#include, #define) & Python/TS decorators (@lru_cache)
    if (family === 'c' && ch === '#' && (i === 0 || code[i - 1] === '\n' || /^\s+$/.test(code.slice(code.lastIndexOf('\n', i - 1) + 1, i)))) {
      let j = i + 1;
      while (j < len && /[A-Za-z_]/.test(code[j])) j++;
      pushToken(tokens, 'decorator', code.slice(i, j));
      i = j;
      continue;
    }
    if ((family === 'python' || family === 'js' || family === 'css') && ch === '@' && /[A-Za-z_]/.test(next || '')) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_.-]/.test(code[j])) j++;
      pushToken(tokens, 'decorator', code.slice(i, j));
      i = j;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'" || (ch === '`' && (family === 'js' || family === 'go' || family === 'sql' || family === 'bash'))) {
      const stop = readQuoted(code, i, ch);
      if (family === 'json' && ch === '"') {
        let k = stop;
        while (k < len && (code[k] === ' ' || code[k] === '\t')) k++;
        pushToken(tokens, code[k] === ':' ? 'attr' : 'string', code.slice(i, stop));
      } else {
        pushToken(tokens, 'string', code.slice(i, stop));
      }
      i = stop;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z_]/.test(code[i - 1]))) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXbBoO._]/.test(code[j])) j++;
      pushToken(tokens, 'number', code.slice(i, j));
      i = j;
      continue;
    }

    // Bash / PHP / Template variables ($FOO)
    if (ch === '$' && (family === 'bash' || family === 'generic') && /[A-Za-z_{]/.test(next || '')) {
      let j = i + 1;
      if (code[j] === '{') {
        const end = code.indexOf('}', j + 1);
        j = end === -1 ? len : end + 1;
      } else {
        while (j < len && /[A-Za-z0-9_]/.test(code[j])) j++;
      }
      pushToken(tokens, 'variable', code.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers, keywords, types, builtins, function calls
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < len && (family === 'yaml' || family === 'css' ? /[A-Za-z0-9_-]/.test(code[j]) : /[A-Za-z0-9_]/.test(code[j]))) {
        j++;
      }
      const word = code.slice(i, j);
      const lower = word.toLowerCase();

      // Skip trailing spaces to check for `(` or `:`
      let k = j;
      while (k < len && (code[k] === ' ' || code[k] === '\t')) k++;

      if (family === 'yaml' && code[k] === ':' && (k + 1 === len || /\s/.test(code[k + 1]))) {
        pushToken(tokens, 'attr', word);
      } else if (family === 'css' && code[k] === ':') {
        pushToken(tokens, 'attr', word);
      } else if (family === 'sql' ? kw.has(lower) : kw.has(word)) {
        pushToken(tokens, 'keyword', word);
      } else if (family === 'sql' ? bi.has(lower) : bi.has(word)) {
        pushToken(tokens, 'builtin', word);
      } else if (code[k] === '(') {
        pushToken(tokens, 'function', word);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1 && /[a-z]/.test(word)) {
        pushToken(tokens, 'type', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = j;
      continue;
    }

    // Multi-char operators
    if ('=!<>+-*/%&|^~?:'.includes(ch)) {
      let j = i + 1;
      while (j < len && '=!<>+-*/%&|^~'.includes(code[j]) && j - i < 3) j++;
      pushToken(tokens, 'operator', code.slice(i, j));
      i = j;
      continue;
    }

    // Punctuation
    if ('()[]{};,.'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return tokens;
}
