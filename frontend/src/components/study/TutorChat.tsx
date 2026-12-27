import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookmarkPlus, Check, Loader2, X } from 'lucide-react';
import ReactMarkdown, { Components } from 'react-markdown';
import { DiagramBlock } from '../diagrams/DiagramBlock';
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
        <pre className="p-2.5 rounded-lg bg-[#09090B] border hairline text-[#F4F4F5] overflow-x-auto text-[11px] font-mono my-1.5">
          <code>{children}</code>
        </pre>
      ) : (
        <code className="px-1.5 py-0.5 rounded bg-indigo-500/12 text-[var(--accent)] font-mono text-[11px]">
          {children}
        </code>
      ),
  };
}

const ChatMessageBubble = React.memo<{
  message: ChatMessage;
  theme?: 'light' | 'dark';
  onSaveToNotes?: (text: string) => void;
}>(
  ({ message, theme, onSaveToNotes }) => {
    const isUser = message.role === 'user';
    const isDraft = message.id.startsWith('draft-');
    const [saved, setSaved] = useState(false);
    const components = useMemo(() => makeMarkdownComponents(isDraft, theme), [isDraft, theme]);

    return (
      <div className={`ng-message flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        {isUser ? (
          <div className="ml-8 p-2.5 px-3.5 rounded-xl bg-indigo-500 text-white text-xs leading-relaxed break-words whitespace-pre-wrap">
            {message.content}
          </div>
        ) : (
          <div className="mr-4 p-3 rounded-xl bg-[var(--bg-subtle)] border hairline text-[var(--text-body)] text-xs leading-relaxed break-words space-y-1.5">
            <ReactMarkdown components={components}>{message.content}</ReactMarkdown>
            {isDraft && <span className="live-cursor" aria-label="Writing" />}
            {!isDraft && onSaveToNotes && (
              <div className="pt-1.5 flex justify-end border-t hairline/60">
                <button
                  type="button"
                  onClick={() => {
                    onSaveToNotes(message.content);
                    setSaved(true);
                    window.setTimeout(() => setSaved(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium text-[var(--accent)] hover:bg-indigo-500/10 transition cursor-pointer"
                >
                  {saved ? <Check className="w-3 h-3 text-[var(--emerald)]" /> : <BookmarkPlus className="w-3 h-3" />}
                  <span>{saved ? 'Saved to Notes' : 'Save to Notes'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

interface TutorChatProps {
  videoTitle: string;
  messages: ChatMessage[];
  onSendMessage: (question: string, options?: { imageBase64?: string; chapterTitle?: string }) => Promise<void>;
  isSending: boolean;
  language?: string;
  theme?: 'light' | 'dark';
  prefillPrompt?: string;
  autoFocus?: boolean;
  attachedSketch?: { dataUrl: string; label: string } | null;
  onClearSketch?: () => void;
  onSaveFeedbackToNotes?: (text: string) => void;
}

export const TutorChat: React.FC<TutorChatProps> = ({
  videoTitle,
  theme,
  messages,
  onSendMessage,
  isSending,
  language = 'english',
  prefillPrompt,
  autoFocus = false,
  attachedSketch = null,
  onClearSketch,
  onSaveFeedbackToNotes,
}) => {
  const [input, setInput] = useState('');
  const follow = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (prefillPrompt) {
      setInput(prefillPrompt);
      inputRef.current?.focus();
    }
  }, [prefillPrompt]);

  useEffect(() => {
    if (autoFocus) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 180);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus]);

  useEffect(() => {
    if (follow.current) endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, isSending]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || isSending) return;
    follow.current = true;
    const sketchToSend = attachedSketch;
    setInput('');
    onClearSketch?.();
    await onSendMessage(
      q,
      sketchToSend ? { imageBase64: sketchToSend.dataUrl, chapterTitle: sketchToSend.label } : undefined
    );
  };

  const suggestions =
    language === 'hinglish' || language === 'bilingual'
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
    <div className="flex-1 flex flex-col overflow-hidden text-[var(--text-primary)]">
      <div
        className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-xs"
        onScroll={(e) => {
          const panel = e.currentTarget;
          follow.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 60;
        }}
      >
        <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border hairline text-[var(--text-body)] leading-relaxed">
          Context: <strong className="text-[var(--text-primary)]">{videoTitle}</strong>. Ask anything about concepts, analogies, or timestamps.
        </div>

        {messages.length === 0 ? (
          <div className="space-y-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  follow.current = true;
                  void onSendMessage(s);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl border hairline hover:border-indigo-500/40 hover:bg-indigo-500/5 text-[var(--text-body)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          messages.map((m) => (
            <ChatMessageBubble key={m.id} message={m} theme={theme} onSaveToNotes={onSaveFeedbackToNotes} />
          ))
        )}

        {isSending && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border hairline" aria-label="Thinking">
            <span className="typing-dot w-1.5 h-1.5 rounded-full bg-indigo-400" />
            <span className="typing-dot w-1.5 h-1.5 rounded-full bg-indigo-400" />
            <span className="typing-dot w-1.5 h-1.5 rounded-full bg-indigo-400" />
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSubmit} className="p-3 border-t hairline shrink-0 space-y-2">
        {attachedSketch && (
          <div className="flex items-center gap-2.5 p-2 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06]">
            <img
              src={attachedSketch.dataUrl}
              alt="Attached whiteboard sketch"
              className="w-16 h-11 rounded-md object-cover border hairline shrink-0 bg-[#0A0A0C]"
            />
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[10px] font-semibold text-[var(--accent)] truncate">
                Sketch ready for critique
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">{attachedSketch.label}</div>
            </div>
            {onClearSketch && (
              <button
                type="button"
                onClick={onClearSketch}
                aria-label="Remove attached sketch"
                className="p-1 rounded-md text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 rounded-xl border hairline bg-[var(--bg-subtle)] px-3 py-2 focus-within:border-indigo-500 transition">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              language === 'hinglish'
                ? 'Apna doubt likho...'
                : 'Ask about this lecture...'
            }
            aria-label="Ask a question about this lecture"
            disabled={isSending}
            className="flex-1 bg-transparent text-xs outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            aria-label="Send message"
            className="p-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 disabled:opacity-40 text-white transition cursor-pointer"
          >
            {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </form>
    </div>
  );
};
