import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DiagramBlock } from '../diagrams/DiagramBlock';
import ReactMarkdown, { Components } from 'react-markdown';
import { Loader2, Send } from 'lucide-react';
import { ChatMessage } from '../../types';

function makeMarkdownComponents(isDraft: boolean, theme?: 'light' | 'dark'): Components {
  return {
    p: ({ children }) => <p className="my-1 leading-relaxed">{children}</p>,
    ul: ({ children }) => <ul className="list-disc pl-4 space-y-1 my-1">{children}</ul>,
    ol: ({ children }) => <ol className="list-decimal pl-4 space-y-1 my-1">{children}</ol>,
    pre: ({ children }) => <>{children}</>,
    code: ({ children, className }) =>
      className === 'language-mermaid' ? (
        isDraft ? (
          <span>Preparing diagram...</span>
        ) : (
          <DiagramBlock code={String(children)} theme={theme} />
        )
      ) : className ? (
        <pre className="p-2.5 rounded-lg bg-[#1A1A1A] text-neutral-100 overflow-x-auto text-[11px] font-mono my-1.5">
          <code>{children}</code>
        </pre>
      ) : (
        <code className="px-1 py-0.5 rounded bg-[var(--ng-surface-alt)] text-[var(--ng-accent)] font-mono text-[11px]">
          {children}
        </code>
      ),
  };
}

const ChatMessageBubble = React.memo<{ message: ChatMessage; theme?: 'light' | 'dark' }>(({ message, theme }) => {
  const isUser = message.role === 'user';
  const isDraft = message.id.startsWith('draft-');
  const components = useMemo(() => makeMarkdownComponents(isDraft, theme), [isDraft, theme]);

  return (
    <div className={`ng-message flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      {isUser ? (
        <div className="max-w-[88%] rounded-2xl rounded-tr-xs px-3.5 py-2 bg-[var(--ng-button)] text-white text-sm leading-6 break-words whitespace-pre-wrap">
          {message.content}
        </div>
      ) : (
        <div className="max-w-[96%] rounded-2xl rounded-tl-xs px-3.5 py-2.5 bg-[var(--ng-surface)] border border-[var(--ng-border)] text-sm leading-6 break-words space-y-1.5">
          <ReactMarkdown components={components}>{message.content}</ReactMarkdown>
          {isDraft && <span className="live-cursor" aria-label="Writing" />}
        </div>
      )}
    </div>
  );
});

interface ChatBoxProps {
  videoTitle: string;
  messages: ChatMessage[];
  onSendMessage: (question: string) => Promise<void>;
  isSending: boolean;
  language?: string;
  theme?: 'light' | 'dark';
}

export const ChatBox: React.FC<ChatBoxProps> = ({
  videoTitle,
  theme,
  messages,
  onSendMessage,
  isSending,
  language = 'english',
}) => {
  const [input, setInput] = useState('');
  const follow = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (follow.current) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, isSending]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || isSending) return;
    follow.current = true;
    setInput('');
    await onSendMessage(q);
  };

  const suggestions =
    language === 'hinglish'
      ? [
          'Iska simple intuition samjhao',
          'Instructor ne kaunsa analogy diya tha?',
          'Important edge cases aur mistakes kya hain?',
        ]
      : [
          'Explain the core intuition from basics',
          'What analogy did the instructor use?',
          'What are the common mistakes to avoid?',
        ];

  return (
    <div className="flex flex-col h-full bg-[var(--ng-bg)] text-[var(--ng-text)] overflow-hidden">
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4" onScroll={e => {
        const panel = e.currentTarget;
        follow.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 60;
      }}>
        {messages.length === 0 ? (
          <div className="py-8 px-3 text-center space-y-3">
            <div className="text-xs font-semibold text-[var(--ng-text)]">
              Ask about this lecture
            </div>
            <p className="text-[11px] text-[var(--ng-muted)] leading-relaxed">
              Using “{videoTitle.slice(0, 48)}”. Ask about any chapter, formula, or timestamp.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5 pt-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    follow.current = true;
                    void onSendMessage(s);
                  }}
                  className="px-2.5 py-1.5 rounded-full bg-[var(--ng-surface)] border border-[var(--ng-border)] hover:border-[var(--ng-accent)] text-[11px] transition cursor-pointer text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <ChatMessageBubble key={m.id} message={m} theme={theme} />)
        )}
        {isSending && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="flex items-center gap-2 text-xs text-[var(--ng-muted)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ng-accent)]" />
            <span>Checking lecture evidence...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-[var(--ng-border)] bg-[var(--ng-surface)] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={language === 'hinglish' ? 'Apna doubt likho...' : 'Ask a question about this lecture...'}
          disabled={isSending}
          className="flex-1 bg-[var(--ng-bg)] border border-[var(--ng-border)] focus:border-[var(--ng-accent)] rounded-xl px-3 py-2 text-xs outline-none"
        />
        <button
          type="submit"
          disabled={!input.trim() || isSending}
          className="px-3.5 py-2 rounded-xl bg-[var(--ng-button)] hover:bg-[var(--ng-accent-hover)] disabled:opacity-40 text-white text-xs font-medium cursor-pointer flex items-center gap-1"
        >
          {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        </button>
      </form>
    </div>
  );
};
