// Existing lectures remain unchanged in storage. Collapse only obvious prose loops.
export function hasProseLoop(text: string) {
  if (text.length < 160) return false;
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  for (let i = 0; i < words.length; i++) {
    for (let size = 1; size <= 32; size++) {
      const length = size * Math.max(4, Math.ceil(20 / size));
      if (i + length > words.length) continue;
      let offset = size;
      while (offset < length && words[i + offset] === words[i + offset % size]) offset++;
      if (offset === length) return true;
    }
  }
  return false;
}

const LIST_PREFIX_RE = /^(?:step\s*\d+\s*[:.\-–—]\s*|\d{1,2}[.)]\s+|[•●◦▪]\s+|[-*]\s+(?=[A-Za-z*`]))/i;

/** Strip redundant leading prefixes like '1. ', 'Step 1:', '2) ', '-', '•', or '*' while preserving negative numbers. */
export function stripListPrefix(text: string): string {
  let value = (text || '').trim();
  while (value) {
    const next = value.replace(LIST_PREFIX_RE, '').trim();
    if (next === value) break;
    value = next;
  }
  return value;
}

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'highlight'; children: InlineToken[] };

function normalizeDoubleBackticks(input: string): string {
  // Repair legacy outputs that echoed `` `token` `` from prompt documentation.
  return input.replace(/``\s*`([^`\n]+?)`\s*``/g, (_, inner: string) => `\`${inner.trim()}\``);
}

function findClosingDelimiter(input: string, start: number, delim: '**' | '=='): number {
  let j = start;
  while (j < input.length) {
    const ch = input[j];
    if (ch === '\n') return -1;
    // Skip atomic backtick spans so inner characters cannot break outer ** or == wrappers.
    if (ch === '`') {
      if (input[j + 1] === '`') {
        const closeDouble = input.indexOf('``', j + 2);
        if (closeDouble !== -1 && !input.slice(j + 2, closeDouble).includes('\n')) {
          j = closeDouble + 2;
          continue;
        }
        j += 2;
        continue;
      }
      const closeTick = input.indexOf('`', j + 1);
      if (closeTick !== -1 && !input.slice(j + 1, closeTick).includes('\n')) {
        j = closeTick + 1;
        continue;
      }
      j += 1;
      continue;
    }
    if (input.startsWith(delim, j)) {
      if (delim === '==' && input[j + 2] === '=') {
        j += 3;
        continue;
      }
      if (j > start && !/\s/.test(input[j - 1])) {
        return j;
      }
    }
    j += 1;
  }
  return -1;
}

function scanInline(input: string, allowBold: boolean, allowHighlight: boolean): InlineToken[] {
  const tokens: InlineToken[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) {
      tokens.push({ type: 'text', value: buffer });
      buffer = '';
    }
  };

  let i = 0;
  while (i < input.length) {
    const ch = input[i];

    // Atomic inline code spans: `code` (and legacy ``code``)
    if (ch === '`') {
      if (input[i + 1] === '`') {
        const closeDouble = input.indexOf('``', i + 2);
        if (closeDouble !== -1 && !input.slice(i + 2, closeDouble).includes('\n')) {
          const inner = input.slice(i + 2, closeDouble).trim();
          flush();
          if (inner) tokens.push({ type: 'code', value: inner });
          i = closeDouble + 2;
          continue;
        }
        // Stray empty `` pair: drop silently so it cannot invert parity or leave an empty pill.
        i += 2;
        continue;
      }
      const closeTick = input.indexOf('`', i + 1);
      if (closeTick !== -1 && !input.slice(i + 1, closeTick).includes('\n')) {
        const inner = input.slice(i + 1, closeTick).trim();
        flush();
        if (inner) tokens.push({ type: 'code', value: inner });
        i = closeTick + 1;
        continue;
      }
      buffer += ch;
      i += 1;
      continue;
    }

    // Highlight spans: ==...== (allows nested **bold** and `code`, skips ===)
    if (ch === '=' && input[i + 1] === '=') {
      if (input[i + 2] === '=') {
        buffer += '===';
        i += 3;
        continue;
      }
      if (i + 2 < input.length && !/\s/.test(input[i + 2])) {
        const close = findClosingDelimiter(input, i + 2, '==');
        if (close !== -1) {
          flush();
          const children = scanInline(input.slice(i + 2, close), allowBold, false);
          if (children.length > 0) {
            tokens.push({ type: allowHighlight ? 'highlight' : 'bold', children });
          }
          i = close + 2;
          continue;
        }
      }
      buffer += '==';
      i += 2;
      continue;
    }

    // Bold spans: **...** (allows nested `code`)
    if (allowBold && ch === '*' && input[i + 1] === '*') {
      if (i + 2 < input.length && !/\s/.test(input[i + 2])) {
        const close = findClosingDelimiter(input, i + 2, '**');
        if (close !== -1) {
          flush();
          const children = scanInline(input.slice(i + 2, close), false, allowHighlight);
          if (children.length > 0) {
            tokens.push({ type: 'bold', children });
          }
          i = close + 2;
          continue;
        }
      }
      buffer += '**';
      i += 2;
      continue;
    }

    buffer += ch;
    i += 1;
  }

  flush();
  return tokens;
}

/** Deterministic single-pass recursive tokenizer for **bold**, `code`, and ==highlight==. */
export function tokenizeInline(text: string, allowHighlight = true): InlineToken[] {
  if (!text) return [];
  return scanInline(normalizeDoubleBackticks(text), true, allowHighlight);
}

function flattenTokens(tokens: InlineToken[]): string {
  return tokens
    .map((t) => (t.type === 'text' || t.type === 'code' ? t.value : flattenTokens(t.children)))
    .join('');
}

/** Remove paired inline markers (**bold**, `token`, ==highlight==) while leaving x == y and 2 * 3 intact. */
export function stripInlineMarkup(text: string): string {
  if (!text) return '';
  return flattenTokens(tokenizeInline(text, true));
}

export function normalizeTextKey(text: string): string {
  return stripInlineMarkup(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
