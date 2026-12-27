import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { tokenizeCode, type SyntaxTokenKind } from '../../utils/syntaxHighlight';

interface CodeBlockProps {
  code: string;
  language?: string | null;
  title?: string | null;
}

const TOKEN_CLASSES: Record<SyntaxTokenKind, string> = {
  plain: 'text-zinc-100',
  comment: 'text-zinc-500 italic',
  string: 'text-emerald-400',
  keyword: 'text-purple-400 font-medium',
  type: 'text-amber-300',
  builtin: 'text-cyan-300',
  function: 'text-sky-400',
  number: 'text-orange-300',
  operator: 'text-pink-300',
  decorator: 'text-pink-400',
  tag: 'text-rose-400',
  attr: 'text-amber-200',
  variable: 'text-indigo-300',
  punctuation: 'text-zinc-400',
};

export const CodeBlock: React.FC<CodeBlockProps> = ({ code, language, title }) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const lineCount = useMemo(() => code.replace(/\n$/, '').split('\n').length, [code]);
  const tokens = useMemo(() => tokenizeCode(code, language), [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="ng-print-card my-4 rounded-2xl border border-white/10 bg-[#0B0B10] text-zinc-100 overflow-hidden shadow-lg shadow-black/20">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 bg-[#12121A] text-[11px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/75" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/75" />
          </div>
          <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-400/20 font-mono text-[10px] font-semibold uppercase tracking-wider text-indigo-300 shrink-0">
            {language || 'code'}
          </span>
          {title && <span className="text-zinc-400 truncate font-medium">{title}</span>}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="print:hidden flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 transition cursor-pointer shrink-0"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 icon-pop" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <div className="overflow-x-auto flex">
        {lineCount > 1 && (
          <div
            aria-hidden="true"
            className="select-none shrink-0 py-4 pl-3.5 pr-3 text-right font-mono text-[11px] sm:text-xs leading-6 text-zinc-600 border-r border-white/[0.06] bg-white/[0.015] tabular-nums"
          >
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
        )}
        <pre className="flex-1 p-4 text-xs sm:text-[13px] leading-6 font-mono whitespace-pre m-0">
          <code>
            {tokens.map((tok, idx) => (
              <span key={idx} className={TOKEN_CLASSES[tok.type]}>
                {tok.value}
              </span>
            ))}
          </code>
        </pre>
      </div>
    </div>
  );
};
