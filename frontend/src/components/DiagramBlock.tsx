import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
import { ThemeMode } from '../types';

interface DiagramBlockProps {
  code: string;
  title?: string | null;
  theme?: ThemeMode;
}

export const DiagramBlock: React.FC<DiagramBlockProps> = ({
  code,
  title,
  theme = 'light',
}) => {
  const rawId = useId();
  const safeId = `ng-mermaid-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const renderDiagram = async () => {
      const cleanCode = (code || '')
        .replace(/^```mermaid\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      if (!cleanCode) {
        setFailed(true);
        return;
      }

      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: theme === 'dark' ? 'dark' : 'neutral',
        });
        const result = await mermaid.render(safeId, cleanCode);
        if (!cancelled) {
          const sanitized = DOMPurify.sanitize(result.svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
          });
          setSvg(sanitized);
          setFailed(false);
        }
      } catch {
        if (!cancelled) {
          setSvg(null);
          setFailed(true);
        }
      }
    };
    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [code, safeId, theme]);

  return (
    <div className="my-3 rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4 overflow-x-auto">
      {title && (
        <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400 mb-2">
          {title}
        </div>
      )}
      {svg && !failed ? (
        <div
          className="flex justify-center overflow-x-auto [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <pre className="text-xs font-mono text-[var(--ng-muted)] bg-[var(--ng-surface-alt)] p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
          {code}
        </pre>
      )}
    </div>
  );
};
