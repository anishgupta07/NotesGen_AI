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
    <div className="my-3 rounded-xl border border-blue-500/25 bg-blue-500/5 px-4 py-3 overflow-x-auto">
      {title && (
        <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400 mb-1.5">
          {title}
        </div>
      )}
      {renderedHtml ? (
        <div
          className="text-sm md:text-base text-[var(--ng-text)] overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      ) : (
        <code className="text-xs md:text-sm font-mono text-[var(--ng-text)] whitespace-pre-wrap">
          {formula}
        </code>
      )}
    </div>
  );
};
