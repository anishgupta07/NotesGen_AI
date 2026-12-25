import React from 'react';

interface RichInlineTextProps {
  text: string;
  allowHighlight?: boolean;
  className?: string;
}

const TOKEN_PATTERN = '(`[^`\\n]+`|\\*\\*(?!\\s)[^*\\n]*?(?<!\\s)\\*\\*|==(?!\\s)[^=\\n]*?(?<!\\s)==)';

/**
 * Safely render the lightweight inline markup subset (**bold**, `token`, ==highlight==)
 * as React elements — never uses dangerouslySetInnerHTML.
 */
function parseInline(input: string, allowHighlight: boolean, keyPrefix: string, depth = 0): React.ReactNode[] {
  if (!input || depth > 2) return [input];
  const nodes: React.ReactNode[] = [];
  const tokenRe = new RegExp(TOKEN_PATTERN, 'g');
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  let partIdx = 0;
  while ((match = tokenRe.exec(input)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(input.slice(lastIndex, match.index));
    }
    const raw = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="font-mono text-[0.9em] px-1.5 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/12 dark:text-indigo-300 border border-indigo-500/20"
        >
          {raw.slice(1, -1)}
        </code>
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      const inner = raw.slice(2, -2);
      nodes.push(
        <strong key={key} className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
          {parseInline(inner, allowHighlight, key, depth + 1)}
        </strong>
      );
    } else if (raw.startsWith('==') && raw.endsWith('==')) {
      const inner = raw.slice(2, -2);
      if (allowHighlight) {
        nodes.push(
          <mark
            key={key}
            className="bg-amber-200/70 text-amber-950 dark:bg-amber-400/15 dark:text-amber-200 px-1.5 py-0.5 rounded box-decoration-clone"
          >
            {parseInline(inner, false, key, depth + 1)}
          </mark>
        );
      } else {
        nodes.push(
          <strong key={key} className="font-semibold text-[#18181B] dark:text-[#F4F4F5]">
            {parseInline(inner, false, key, depth + 1)}
          </strong>
        );
      }
    } else {
      nodes.push(raw);
    }

    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    nodes.push(input.slice(lastIndex));
  }
  return nodes;
}

export const RichInlineText: React.FC<RichInlineTextProps> = ({
  text,
  allowHighlight = true,
  className,
}) => {
  const rendered = parseInline(text || '', allowHighlight, 'rt');
  return className ? <span className={className}>{rendered}</span> : <>{rendered}</>;
};
