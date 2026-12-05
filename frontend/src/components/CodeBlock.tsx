import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  language?: string | null;
  title?: string | null;
}

export const CodeBlock: React.FC<CodeBlockProps> = ({ code, language, title }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="my-3 rounded-xl border border-[var(--ng-border)] bg-[#1A1A1A] text-[#F5F5F5] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-black/30 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-mono uppercase tracking-wider text-neutral-300">
            {language || 'code'}
          </span>
          {title && <span className="text-neutral-400">· {title}</span>}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-neutral-200 transition cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-xs md:text-[13px] leading-6 font-mono whitespace-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
};
