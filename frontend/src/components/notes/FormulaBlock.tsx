import React, { useMemo } from 'react';
import katex from 'katex';
import DOMPurify from 'dompurify';

interface FormulaBlockProps {
  formula: string;
  title?: string | null;
  displayMode?: boolean;
}

export const FormulaBlock: React.FC<FormulaBlockProps> = ({
  formula,
  title,
  displayMode = true,
}) => {
  const renderedHtml = useMemo(() => {
    const cleanLatex = (formula || '').replace(/^\$\$|\$\$$/g, '').trim();
    if (!cleanLatex) return '';
    try {
      const html = katex.renderToString(cleanLatex, {
        displayMode,
        throwOnError: false,
        strict: false,
      });
      return DOMPurify.sanitize(html);
    } catch {
      return '';
    }
  }, [formula, displayMode]);

  return (
    <div className="my-4 rounded-2xl border border-indigo-500/25 border-l-4 border-l-indigo-500 bg-indigo-500/[0.05] px-4 py-3.5 overflow-x-auto">
      {title && (
        <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] mb-1.5">
          {title}
        </div>
      )}
      {renderedHtml ? (
        <div
          className="text-sm sm:text-base text-[var(--text-primary)] overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      ) : (
        <code className="text-xs sm:text-sm font-mono text-[var(--text-primary)] whitespace-pre-wrap">
          {formula}
        </code>
      )}
    </div>
  );
};
