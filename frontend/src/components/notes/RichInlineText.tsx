import React from 'react';
import { tokenizeInline, type InlineToken } from '../../utils/noteQuality';

interface RichInlineTextProps {
  text: string;
  allowHighlight?: boolean;
  className?: string;
}

function renderTokens(tokens: InlineToken[], keyPrefix: string, inHighlight = false): React.ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.type === 'text') return token.value;
    if (token.type === 'code') {
      const codeCls = inHighlight
        ? 'font-mono text-[0.9em] px-1 py-px rounded bg-amber-950/10 text-amber-950 border border-amber-700/25 dark:bg-black/30 dark:text-amber-100 dark:border-amber-300/30'
        : 'font-mono text-[0.9em] px-1 py-px rounded-md bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 border border-indigo-500/20';
      return (
        <code key={key} className={codeCls}>
          {token.value}
        </code>
      );
    }
    if (token.type === 'bold') {
      return (
        <strong
          key={key}
          className={
            inHighlight
              ? 'font-semibold text-amber-950 dark:text-amber-50'
              : 'font-semibold text-[#18181B] dark:text-[#F4F4F5]'
          }
        >
          {renderTokens(token.children, key, inHighlight)}
        </strong>
      );
    }
    return (
      <mark
        key={key}
        className="bg-amber-200/75 text-amber-950 dark:bg-amber-400/15 dark:text-amber-200 px-1 py-px rounded box-decoration-clone"
      >
        {renderTokens(token.children, key, true)}
      </mark>
    );
  });
}

export const RichInlineText: React.FC<RichInlineTextProps> = ({
  text,
  allowHighlight = true,
  className,
}) => {
  const rendered = renderTokens(tokenizeInline(text || '', allowHighlight), 'rt');
  return className ? <span className={className}>{rendered}</span> : <>{rendered}</>;
};
