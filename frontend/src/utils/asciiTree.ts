export interface AsciiTreeNode {
  label: string;
  left?: AsciiTreeNode;
  right?: AsciiTreeNode;
  children?: AsciiTreeNode[];
}

export type ExampleSegment =
  | { kind: 'text'; lines: string[] }
  | { kind: 'tree'; root: AsciiTreeNode; raw: string }
  | { kind: 'pre'; text: string; language?: string };

const FENCE_TRIPLE_RE = /^```([a-zA-Z0-9_+-]*)\s*$/;
const FENCE_SINGLE_RE = /^`\s*$/;
const CONNECTOR_LINE_RE = /^[\s/\\|v^]+$/;
const NODE_LINE_RE = /^\s*[^\s/\\|`]+(?:\s+[^\s/\\|`]+)*\s*$/;
const BOX_DRAW_LINE_RE = /^[\s│|]*(?:├──|└──|\|--|\+--|\\--)\s*(.+)$/;
const BOX_CONT_LINE_RE = /^[\s│|]+$/;

function isTreeConnectorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return CONNECTOR_LINE_RE.test(trimmed) && (/[/\\|]/.test(trimmed));
}

function isSimpleNodeLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (!NODE_LINE_RE.test(line)) return false;
  const tokens = trimmed.split(/\s+/);
  // Node tokens are short values (numbers, letters, short identifiers, NULL, etc.), not prose sentences.
  return tokens.length >= 1 && tokens.length <= 16 && tokens.every((t) => t.length <= 10 && !/[.;!?]$/.test(t));
}

interface PositionedToken {
  text: string;
  center: number;
  start: number;
  end: number;
}

function extractTokens(line: string): PositionedToken[] {
  const result: PositionedToken[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const start = m.index;
    const end = start + m[0].length - 1;
    result.push({
      text: m[0],
      start,
      end,
      center: (start + end) / 2,
    });
  }
  return result;
}

function extractSlashes(line: string): Array<{ ch: '/' | '\\'; pos: number }> {
  const result: Array<{ ch: '/' | '\\'; pos: number }> = [];
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '/' || ch === '\\') {
      result.push({ ch, pos: i });
    }
  }
  return result;
}

interface EdgeSlot {
  parent: AsciiTreeNode;
  parentCenter: number;
  side: 'left' | 'right';
  slashPos: number;
}

function isLineIndented(lines: string[]): boolean {
  return lines.some((l) => /^\s+\S/.test(l) || /\S\s{2,}\S/.test(l));
}

function findHintParents(contextText: string, children: string[]): Set<string> {
  const hits = new Set<string>();
  if (!contextText || children.length === 0) return hits;
  const escaped = children.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Matches phrases like "LCA(2,7,4) recurses to children 7 and 4" or "At node 2, left = 7, right = 4"
  if (escaped.length === 2) {
    const [a, b] = escaped;
    const reNodeLR = new RegExp(`node\\s+\`?([A-Za-z0-9_]+)\`?[^.\\n]{0,40}(?:left\\s*=\\s*\`?${a}\`?[^.\\n]{0,20}right\\s*=\\s*\`?${b}\`?)`, 'i');
    const m1 = contextText.match(reNodeLR);
    if (m1) hits.add(m1[1]);

    const reFn = new RegExp(`\\(\\s*\`?([A-Za-z0-9_]+)\`?\\s*,\\s*\`?${a}\`?\\s*,\\s*\`?${b}\`?\\s*\\)[^.\\n]{0,45}children\\s+\`?${a}\`?\\s+and\\s+\`?${b}\`?`, 'i');
    const m2 = contextText.match(reFn);
    if (m2) hits.add(m2[1]);

    const reFnSimple = new RegExp(`(?:node|parent)\\s+\`?([A-Za-z0-9_]+)\`?[^.\\n]{0,30}children\\s+\`?${a}\`?\\s+and\\s+\`?${b}\`?`, 'i');
    const m3 = contextText.match(reFnSimple);
    if (m3) hits.add(m3[1]);
  } else if (escaped.length === 1) {
    const [a] = escaped;
    const reSingle = new RegExp(`node\\s+\`?([A-Za-z0-9_]+)\`?[^.\\n]{0,35}(?:left|right|child)\\s*(?:=|is)\\s*\`?${a}\`?`, 'i');
    const m = contextText.match(reSingle);
    if (m) hits.add(m[1]);
  }
  return hits;
}

/**
 * Parse a level-by-level ASCII slash tree such as:
 *     3
 *    / \
 *   5   1
 * Also recovers compacted (indentation-stripped) trees when unambiguous or backed by prose hints.
 */
export function parseSlashAsciiTree(lines: string[], contextText = ''): AsciiTreeNode | null {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length < 3 || nonEmpty.length % 2 === 0) return null;

  for (let i = 0; i < nonEmpty.length; i++) {
    if (i % 2 === 0 && !isSimpleNodeLine(nonEmpty[i])) return null;
    if (i % 2 === 1 && !isTreeConnectorLine(nonEmpty[i])) return null;
  }

  const rootTokens = extractTokens(nonEmpty[0]);
  if (rootTokens.length !== 1) return null;

  const indented = isLineIndented(nonEmpty);
  const root: AsciiTreeNode = { label: rootTokens[0].text };
  let currentLevel: Array<{ node: AsciiTreeNode; center: number }> = [
    { node: root, center: rootTokens[0].center },
  ];

  for (let r = 1; r < nonEmpty.length; r += 2) {
    const slashes = extractSlashes(nonEmpty[r]);
    const childTokens = extractTokens(nonEmpty[r + 1]);
    if (slashes.length === 0 || slashes.length !== childTokens.length) return null;

    const slots: EdgeSlot[] = [];

    if (indented) {
      let parentFloor = 0;
      for (const s of slashes) {
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let pIdx = parentFloor; pIdx < currentLevel.length; pIdx++) {
          const p = currentLevel[pIdx];
          if (s.ch === '/' && p.node.left) continue;
          if (s.ch === '\\' && p.node.right) continue;
          if (s.ch === '/' && s.pos > p.center + 0.5) continue;
          if (s.ch === '\\' && s.pos < p.center - 0.5) continue;
          const dist = Math.abs(p.center - s.pos);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = pIdx;
          }
        }
        // Slightly looser pass if ASCII spacing was slightly skewed by a multi-digit label.
        if (bestIdx === -1) {
          for (let pIdx = parentFloor; pIdx < currentLevel.length; pIdx++) {
            const p = currentLevel[pIdx];
            if (s.ch === '/' && p.node.left) continue;
            if (s.ch === '\\' && p.node.right) continue;
            const dist = Math.abs(p.center - s.pos);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = pIdx;
            }
          }
        }
        if (bestIdx === -1) return null;
        parentFloor = bestIdx;
        slots.push({
          parent: currentLevel[bestIdx].node,
          parentCenter: currentLevel[bestIdx].center,
          side: s.ch === '/' ? 'left' : 'right',
          slashPos: s.pos,
        });
      }
    } else {
      // Compacted (space-stripped) row: match unambiguous patterns first, then prose hints.
      const pCount = currentLevel.length;
      const sCount = slashes.length;
      const isPairAt = (idx: number) => idx + 1 < sCount && slashes[idx].ch === '/' && slashes[idx + 1].ch === '\\';

      if (pCount === 1) {
        for (const s of slashes) {
          const side = s.ch === '/' ? 'left' : 'right';
          if ((side === 'left' && currentLevel[0].node.left) || (side === 'right' && currentLevel[0].node.right)) {
            return null;
          }
          slots.push({
            parent: currentLevel[0].node,
            parentCenter: currentLevel[0].center,
            side,
            slashPos: s.pos,
          });
        }
      } else if (sCount === 2 * pCount) {
        for (let i = 0; i < pCount; i++) {
          const p = currentLevel[i];
          if (slashes[2 * i].ch !== '/' || slashes[2 * i + 1].ch !== '\\') return null;
          slots.push({ parent: p.node, parentCenter: p.center, side: 'left', slashPos: slashes[2 * i].pos });
          slots.push({ parent: p.node, parentCenter: p.center, side: 'right', slashPos: slashes[2 * i + 1].pos });
        }
      } else if (sCount === 2 * pCount - 1) {
        // Exactly one parent has a single child; greedy pairing uniquely identifies `/\` pairs vs single `\` or `/`.
        let si = 0;
        for (let pi = 0; pi < pCount; pi++) {
          const p = currentLevel[pi];
          const remainingParents = pCount - pi - 1;
          const remainingSlashes = sCount - si;
          if (isPairAt(si) && remainingSlashes - 2 >= remainingParents) {
            slots.push({ parent: p.node, parentCenter: p.center, side: 'left', slashPos: slashes[si].pos });
            slots.push({ parent: p.node, parentCenter: p.center, side: 'right', slashPos: slashes[si + 1].pos });
            si += 2;
          } else if (si < sCount) {
            const side = slashes[si].ch === '/' ? 'left' : 'right';
            slots.push({ parent: p.node, parentCenter: p.center, side, slashPos: slashes[si].pos });
            si += 1;
          }
        }
        if (si !== sCount) return null;
      } else {
        // Multiple parents may be childless; check surrounding worked-example text for an explicit parent hint.
        const hintLabels = findHintParents(contextText, childTokens.map((t) => t.text));
        const hintParents = currentLevel.filter((p) => hintLabels.has(p.node.label));
        if (hintParents.length === 1 && sCount <= 2) {
          const target = hintParents[0];
          for (const s of slashes) {
            const side = s.ch === '/' ? 'left' : 'right';
            slots.push({ parent: target.node, parentCenter: target.center, side, slashPos: s.pos });
          }
        } else {
          // Ambiguous compacted tree with no reliable hint — return null so caller renders clean <pre>.
          return null;
        }
      }
    }

    const nextLevel: Array<{ node: AsciiTreeNode; center: number }> = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const tok = childTokens[i];
      const childNode: AsciiTreeNode = { label: tok.text };
      if (slot.side === 'left') {
        if (slot.parent.left) return null;
        slot.parent.left = childNode;
      } else {
        if (slot.parent.right) return null;
        slot.parent.right = childNode;
      }
      nextLevel.push({ node: childNode, center: tok.center });
    }
    currentLevel = nextLevel;
  }

  return root;
}

/**
 * Parse a box-drawing ASCII tree such as:
 *   3
 *   ├── 5
 *   │   ├── 6
 *   │   └── 2
 *   └── 1
 */
export function parseBoxAsciiTree(lines: string[]): AsciiTreeNode | null {
  const nonEmpty = lines.filter((l) => l.trim().length > 0 && !BOX_CONT_LINE_RE.test(l));
  if (nonEmpty.length < 2) return null;
  if (BOX_DRAW_LINE_RE.test(nonEmpty[0])) return null;

  const root: AsciiTreeNode = { label: nonEmpty[0].trim(), children: [] };
  const stack: Array<{ depth: number; node: AsciiTreeNode }> = [{ depth: -1, node: root }];

  let sawBranch = false;
  for (let i = 1; i < nonEmpty.length; i++) {
    const match = nonEmpty[i].match(BOX_DRAW_LINE_RE);
    if (!match) return null;
    sawBranch = true;
    const prefixLen = nonEmpty[i].indexOf(match[1]);
    const depth = Math.max(0, Math.floor((prefixLen - 4) / 4));
    const node: AsciiTreeNode = { label: match[1].trim(), children: [] };

    while (stack.length > 1 && stack[stack.length - 1].depth >= depth) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].node;
    if (!parent.children) parent.children = [];
    parent.children.push(node);
    stack.push({ depth, node });
  }

  if (!sawBranch) return null;
  return root;
}

export function parseAsciiTree(lines: string[], contextText = ''): AsciiTreeNode | null {
  return parseBoxAsciiTree(lines) ?? parseSlashAsciiTree(lines, contextText);
}

function isLikelyAsciiDiagram(lines: string[]): boolean {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length < 2) return false;
  const connectorCount = nonEmpty.filter((l) => isTreeConnectorLine(l) || BOX_DRAW_LINE_RE.test(l)).length;
  return connectorCount >= 1 && nonEmpty.every((l) => l.trim().length <= 80);
}

const PSEUDO_TEXT_LANGS = new Set(['', 'text', 'txt', 'plaintext', 'plain', 'md', 'markdown']);

function looksLikeProseWalkthrough(lines: string[]): boolean {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (!nonEmpty.length || isLikelyAsciiDiagram(nonEmpty)) return false;
  const boldLeadCount = nonEmpty.filter((l) => /^\*\*[^*]+:\*\*/.test(l)).length;
  const proseSignals = nonEmpty.filter(
    (l) =>
      /^\*\*[^*]+:\*\*/.test(l) ||
      /^(?:result|outcome|final result|takeaway)\s*:/i.test(l) ||
      /(?:→|\*\*|==)/.test(l)
  ).length;
  const codeSignals = nonEmpty.filter(
    (l) =>
      /^(?:def |class |function |const |let |var |int |void |bool |return |if\s*\(|for\s*\(|while\s*\(|#include|SELECT |INSERT |UPDATE |DELETE )/i.test(
        l
      ) || /^[{}\[\]]\s*$/.test(l)
  ).length;
  if (boldLeadCount >= 2 && codeSignals === 0) return true;
  return proseSignals >= Math.ceil(nonEmpty.length / 2) && codeSignals < proseSignals;
}

function flushText(segments: ExampleSegment[], buffer: string[]) {
  const cleaned = buffer.map((l) => l.trim()).filter(Boolean);
  if (cleaned.length > 0) {
    segments.push({ kind: 'text', lines: cleaned });
  }
  buffer.length = 0;
}

function pushBlockSegment(segments: ExampleSegment[], blockLines: string[], contextText: string, language?: string) {
  const trimmedLines = [...blockLines];
  while (trimmedLines.length && !trimmedLines[0].trim()) trimmedLines.shift();
  while (trimmedLines.length && !trimmedLines[trimmedLines.length - 1].trim()) trimmedLines.pop();
  if (!trimmedLines.length) return;

  const tree = parseAsciiTree(trimmedLines, contextText);
  if (tree) {
    segments.push({ kind: 'tree', root: tree, raw: trimmedLines.join('\n') });
    return;
  }
  const normLang = (language || '').trim().toLowerCase();
  if (PSEUDO_TEXT_LANGS.has(normLang) && looksLikeProseWalkthrough(trimmedLines)) {
    segments.push({ kind: 'text', lines: trimmedLines.map((l) => l.trim()).filter(Boolean) });
    return;
  }
  segments.push({ kind: 'pre', text: trimmedLines.join('\n'), language });
}

/**
 * Split Worked Example (or prose) content into scannable text beats, parsed vector SVG trees,
 * and preserved whitespace monospace blocks. Handles triple-backtick fences, stray single-backtick
 * fence lines (as seen in LLM outputs), and unfenced ASCII slash/box trees.
 */
export function splitExampleContent(raw: string, extraContext = ''): ExampleSegment[] {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const fullContext = `${raw}\n${extraContext}`;
  const segments: ExampleSegment[] = [];
  const textBuffer: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Case 1: Triple-backtick fenced block
    const tripleMatch = trimmed.match(FENCE_TRIPLE_RE);
    if (tripleMatch) {
      const lang = tripleMatch[1] || undefined;
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim().startsWith('```')) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        flushText(segments, textBuffer);
        pushBlockSegment(segments, lines.slice(i + 1, closeIdx), fullContext, lang);
        i = closeIdx + 1;
        continue;
      }
    }

    // Case 2: Broken standalone single-backtick fence line (` on its own line)
    if (FENCE_SINGLE_RE.test(trimmed)) {
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (FENCE_SINGLE_RE.test(lines[j].trim())) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const inner = lines.slice(i + 1, closeIdx);
        flushText(segments, textBuffer);
        pushBlockSegment(segments, inner, fullContext);
        i = closeIdx + 1;
        continue;
      }
      // Stray lone backtick line — drop it silently instead of rendering a blank bullet dot.
      i++;
      continue;
    }

    // Case 3: Unfenced inline ASCII tree block (root line followed by connector line, or box-drawing block)
    if (
      i + 1 < lines.length &&
      ((isSimpleNodeLine(line) && isTreeConnectorLine(lines[i + 1])) ||
        (lines[i].trim() && BOX_DRAW_LINE_RE.test(lines[i + 1])))
    ) {
      let endIdx = i + 1;
      while (endIdx < lines.length) {
        const curr = lines[endIdx];
        if (!curr.trim()) break;
        if (isTreeConnectorLine(curr) || BOX_DRAW_LINE_RE.test(curr) || BOX_CONT_LINE_RE.test(curr)) {
          endIdx++;
          continue;
        }
        if (isSimpleNodeLine(curr) && endIdx > 0 && isTreeConnectorLine(lines[endIdx - 1])) {
          endIdx++;
          continue;
        }
        break;
      }
      const candidate = lines.slice(i, endIdx);
      if (isLikelyAsciiDiagram(candidate)) {
        flushText(segments, textBuffer);
        pushBlockSegment(segments, candidate, fullContext);
        i = endIdx;
        continue;
      }
    }

    textBuffer.push(line);
    i++;
  }

  flushText(segments, textBuffer);
  return segments;
}
