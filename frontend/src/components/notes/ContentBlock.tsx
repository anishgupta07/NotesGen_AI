import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  HelpCircle,
  Lightbulb,
  Sparkles,
} from 'lucide-react';
import { conceptOutline, diagramSource, isDiagram } from '../../utils/diagram';
import { ContentBlock as ContentBlockType, ThemeMode, Concept } from '../../types';
import { CodeBlock } from './CodeBlock';
import { FlowDiagram } from '../diagrams/FlowDiagram';
import { DiagramBlock } from '../diagrams/DiagramBlock';
import { FormulaBlock } from './FormulaBlock';
import { hasProseLoop } from '../../utils/noteQuality';
import { RepeatedText } from './RepeatedText';
import { formatSeconds } from '../../utils/formatTime';

interface ContentBlockProps {
  onFlow?: () => Promise<void>;
  block: ContentBlockType;
  concept?: Concept;
  theme: ThemeMode;
  onSeekTimestamp?: (seconds: number) => void;
}

const SOURCE_BADGE: Record<string, { label: string; className: string }> = {
  instructor: {
    label: 'Instructor',
    className: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border hairline',
  },
  transcript_quote: {
    label: 'Source Quote',
    className: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border hairline',
  },
  ai_explanation: {
    label: 'AI Explanation',
    className: 'bg-indigo-500/10 text-[var(--accent)] border border-indigo-500/25',
  },
  ai_example: {
    label: 'AI Example',
    className: 'bg-amber-500/10 text-[var(--amber)] border border-amber-500/25',
  },
};

// Map raw bracketed evidence labels into clean semantic sections (never show raw debug tags).
const EVIDENCE_TAG_RE =
  /^\s*\[(SPOKEN SUMMARY|VISUAL\/SLIDE\/WHITEBOARD|INSTRUCTOR ANALOGIES|FORMULAS\/CODE ON SCREEN|SOLVED EXAMPLES)\]:\s*/i;

type EvidenceTagKind = 'spoken' | 'visual' | 'analogy' | 'formula_code' | 'example';

function parseEvidenceTag(text: string): { kind: EvidenceTagKind; body: string } | null {
  const match = text.match(EVIDENCE_TAG_RE);
  if (!match) return null;
  const raw = match[1].toUpperCase();
  const body = text.slice(match[0].length).trim();
  if (raw === 'SPOKEN SUMMARY') return { kind: 'spoken', body };
  if (raw === 'VISUAL/SLIDE/WHITEBOARD') return { kind: 'visual', body };
  if (raw === 'INSTRUCTOR ANALOGIES') return { kind: 'analogy', body };
  if (raw === 'FORMULAS/CODE ON SCREEN') return { kind: 'formula_code', body };
  return { kind: 'example', body };
}

function stripRawTags(text: string): string {
  return text.replace(EVIDENCE_TAG_RE, '').trim();
}

const TONE_MAP: Record<
  string,
  { border: string; bg: string; labelColor: string; icon: React.ReactNode; defaultLabel: string }
> = {
  warning: {
    border: 'border-rose-500/25 border-l-4 border-l-rose-500',
    bg: 'bg-rose-500/[0.06]',
    labelColor: 'text-[var(--rose)]',
    icon: <AlertTriangle className="w-3.5 h-3.5" />,
    defaultLabel: 'Common Mistake / Watch Out',
  },
  definition: {
    border: 'border-indigo-500/20 border-l-4 border-l-indigo-500',
    bg: 'bg-indigo-500/[0.05]',
    labelColor: 'text-[var(--accent)]',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Definition',
  },
  observation: {
    border: 'border-indigo-500/25 border-l-4 border-l-indigo-500',
    bg: 'bg-indigo-500/[0.05]',
    labelColor: 'text-[var(--accent)]',
    icon: <Eye className="w-3.5 h-3.5" />,
    defaultLabel: 'Visual Observation',
  },
  intuition: {
    border: 'border-amber-500/20',
    bg: 'bg-amber-500/[0.05]',
    labelColor: 'text-[var(--amber)]',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Intuition',
  },
  analogy: {
    border: 'border-amber-500/20',
    bg: 'bg-amber-500/[0.05]',
    labelColor: 'text-[var(--amber)]',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Instructor Analogy',
  },
  example: {
    border: 'border-indigo-500/20',
    bg: 'bg-indigo-500/[0.05]',
    labelColor: 'text-[var(--accent)]',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Worked Example',
  },
  dry_run: {
    border: 'border-indigo-500/20 border-l-4 border-l-indigo-500',
    bg: 'bg-indigo-500/[0.05]',
    labelColor: 'text-[var(--accent)]',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Dry Run',
  },
  key_takeaway: {
    border: 'border-emerald-500/20 border-l-4 border-l-emerald-500',
    bg: 'bg-emerald-500/[0.06]',
    labelColor: 'text-[var(--emerald)]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    defaultLabel: 'Key Takeaway / TL;DR',
  },
  solution: {
    border: 'border-emerald-500/20 border-l-4 border-l-emerald-500',
    bg: 'bg-emerald-500/[0.06]',
    labelColor: 'text-[var(--emerald)]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    defaultLabel: 'Solution',
  },
  question: {
    border: 'border-indigo-500/25',
    bg: 'bg-indigo-500/[0.06]',
    labelColor: 'text-[var(--accent)]',
    icon: <HelpCircle className="w-3.5 h-3.5" />,
    defaultLabel: 'Recall Prompt',
  },
  comparison: {
    border: 'border-indigo-500/20 border-l-4 border-l-indigo-500',
    bg: 'bg-indigo-500/[0.05]',
    labelColor: 'text-[var(--accent)]',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Comparison',
  },
};

export const ContentBlock: React.FC<ContentBlockProps> = ({
  onFlow,
  block,
  concept,
  theme,
  onSeekTimestamp,
}) => {
  const badge = SOURCE_BADGE[block.sourceType] || SOURCE_BADGE.instructor;

  const renderAttribution = () => {
    if (block.sourceType === 'instructor' && typeof block.startTime !== 'number') return null;
    return (
      <div className="flex items-center gap-2 mt-2">
        {block.sourceType !== 'instructor' && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-medium ${badge.className}`}
          >
            <Sparkles className="w-2.5 h-2.5" />
            {badge.label}
          </span>
        )}
        {typeof block.startTime === 'number' && onSeekTimestamp && (
          <button
            type="button"
            onClick={() => onSeekTimestamp(block.startTime!)}
            className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--accent)] hover:underline cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            {formatSeconds(block.startTime)}
          </button>
        )}
      </div>
    );
  };

  if (block.type === 'diagram' && block.flow) {
    return (
      <div className="min-w-0">
        <FlowDiagram flow={block.flow} title={block.title || concept?.title || 'Concept flow'} theme={theme} generate={onFlow} />
        {renderAttribution()}
      </div>
    );
  }

  if (isDiagram(block)) {
    return (
      <div className="min-w-0">
        <DiagramBlock
          code={diagramSource(block)}
          title={block.title || concept?.title}
          theme={theme}
          fallback={concept ? conceptOutline(concept) : undefined}
        />
        {!!block.items?.length && (
          <aside className="mb-4 border-l-2 border-indigo-500 pl-4">
            <h5 className="mb-1 font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--accent)]">
              What to notice
            </h5>
            <ol className="list-decimal pl-4 space-y-1 text-sm leading-[1.7] text-[var(--text-body)]">
              {block.items.map((item, index) => (
                <li key={index}>{hasProseLoop(item) ? <RepeatedText text={item} /> : stripRawTags(item)}</li>
              ))}
            </ol>
          </aside>
        )}
        {renderAttribution()}
      </div>
    );
  }

  if (block.type === 'code' && block.content) {
    return (
      <div>
        <CodeBlock code={block.content} language={block.language} title={block.title} />
        {renderAttribution()}
      </div>
    );
  }

  if (block.type === 'formula' && block.content) {
    return (
      <div>
        <FormulaBlock formula={block.content} title={block.title} />
        {renderAttribution()}
      </div>
    );
  }

  if ((block.type === 'table' || block.type === 'comparison' || block.type === 'dry_run') && block.headers && block.rows) {
    return (
      <div className="my-4 rounded-2xl elevated-card overflow-hidden">
        {block.title && (
          <div className="px-4 py-2.5 border-b hairline bg-[var(--bg-subtle)] font-display text-xs font-semibold text-[var(--text-primary)]">
            {block.title}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-[var(--bg-subtle)]">
                {block.headers.map((h, i) => (
                  <th key={i} className="px-4 py-2.5 font-display font-semibold text-[var(--text-primary)] border-b hairline">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b hairline last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-4 py-2.5 text-[var(--text-body)] align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-2.5">{renderAttribution()}</div>
      </div>
    );
  }

  if (block.type === 'heading' && block.content) {
    return (
      <h4 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] mt-6 mb-2">
        {stripRawTags(block.content)}
      </h4>
    );
  }

  if (block.content && hasProseLoop(block.content)) {
    return (
      <div>
        <RepeatedText text={block.content} />
        {renderAttribution()}
      </div>
    );
  }

  // Detect and visually transform raw bracketed evidence tags inside paragraph/plain blocks
  if (block.content && (block.type === 'paragraph' || block.type === 'observation')) {
    const parsed = parseEvidenceTag(block.content);
    if (parsed) {
      if (parsed.kind === 'spoken') {
        return (
          <div className="my-2.5 max-w-[65ch] text-[15px] leading-[1.75] text-[var(--text-body)]">
            <span className="whitespace-pre-line">{parsed.body}</span>
            {renderAttribution()}
          </div>
        );
      }
      if (parsed.kind === 'visual') {
        return (
          <div className="my-3.5 rounded-2xl border border-indigo-500/25 border-l-4 border-l-indigo-500 bg-indigo-500/[0.05] p-4 sm:p-5 flex items-start gap-3">
            <span className="p-1.5 rounded-lg bg-indigo-500/15 text-[var(--accent)] shrink-0 mt-0.5">
              <Eye className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
                {block.title || 'Visual / Whiteboard'}
              </div>
              <p className="text-sm leading-[1.7] text-[var(--text-body)] whitespace-pre-line">{parsed.body}</p>
              {renderAttribution()}
            </div>
          </div>
        );
      }
      if (parsed.kind === 'analogy') {
        return (
          <div className="my-3.5 rounded-2xl border border-amber-500/20 bg-amber-500/[0.05] p-4 sm:p-5 flex items-start gap-3">
            <span className="p-2 rounded-xl bg-amber-500/15 text-[var(--amber)] shrink-0">
              <Lightbulb className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-display text-sm font-semibold text-[var(--amber)] mb-1">
                {block.title || 'Instructor Analogy'}
              </div>
              <p className="text-sm leading-[1.7] text-[var(--text-body)] whitespace-pre-line">{parsed.body}</p>
              {renderAttribution()}
            </div>
          </div>
        );
      }
      if (parsed.kind === 'formula_code') {
        return (
          <div>
            <CodeBlock code={parsed.body} title={block.title || 'On Screen'} />
            {renderAttribution()}
          </div>
        );
      }
    }
  }

  if (block.type === 'paragraph') {
    if (!block.content?.trim()) return null;
    return (
      <div className="my-2.5 max-w-[65ch] text-[15px] leading-[1.75] text-[var(--text-body)]">
        {block.title && (
          <span className="font-semibold text-[var(--text-primary)] mr-1.5">{block.title}:</span>
        )}
        <span className="whitespace-pre-line">{stripRawTags(block.content)}</span>
        {renderAttribution()}
      </div>
    );
  }

  if (block.type === 'step_list' || block.type === 'bullet_list') {
    const ListTag = block.type === 'step_list' ? 'ol' : 'ul';
    return (
      <div className="my-3 max-w-[65ch]">
        {block.title && (
          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
            {block.title}
          </div>
        )}
        <ListTag
          className={`pl-5 space-y-1.5 text-[15px] leading-[1.7] text-[var(--text-body)] ${
            block.type === 'step_list' ? 'list-decimal' : 'list-disc'
          }`}
        >
          {(block.items || []).map((item, idx) => {
            const parsed = parseEvidenceTag(item);
            return (
              <li key={idx} className="pl-1 marker:font-semibold marker:text-[var(--accent)]">
                {hasProseLoop(item) ? <RepeatedText text={item} /> : parsed ? parsed.body : item}
              </li>
            );
          })}
        </ListTag>
        {!block.items?.length && block.content && (
          <p className="text-[15px] leading-[1.7] text-[var(--text-body)] whitespace-pre-line">
            {stripRawTags(block.content)}
          </p>
        )}
        {renderAttribution()}
      </div>
    );
  }

  if (block.type === 'source_reference') {
    return (
      <div className="my-2">
        {typeof block.startTime === 'number' && onSeekTimestamp && (
          <button
            type="button"
            onClick={() => onSeekTimestamp(block.startTime!)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/12 border border-indigo-500/20 text-xs font-mono text-[var(--accent)] hover:bg-indigo-500/20 transition cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            <span>
              {formatSeconds(block.startTime)}
              {typeof block.endTime === 'number' ? ` - ${formatSeconds(block.endTime)}` : ''}
            </span>
            {block.content && <span className="font-sans text-[var(--text-body)]">· {stripRawTags(block.content)}</span>}
          </button>
        )}
      </div>
    );
  }

  const style = TONE_MAP[block.type] || TONE_MAP.observation;
  const isAnalogyCard = block.type === 'analogy' || block.type === 'intuition';

  return (
    <div className={`my-3.5 rounded-2xl border ${style.border} ${style.bg} p-4 sm:p-5 ${isAnalogyCard ? 'flex items-start gap-3' : ''}`}>
      {isAnalogyCard && (
        <span className="p-2 rounded-xl bg-amber-500/15 text-[var(--amber)] shrink-0">
          <Lightbulb className="w-4 h-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className={`flex items-center gap-1.5 mb-1.5 ${isAnalogyCard ? 'font-display text-sm font-semibold' : 'font-mono text-[10px] font-semibold uppercase tracking-wider'} ${style.labelColor}`}>
          {!isAnalogyCard && style.icon}
          <span>{block.title || style.defaultLabel}</span>
        </div>
        {block.content && (
          <p className={`text-sm leading-[1.7] whitespace-pre-line ${block.type === 'key_takeaway' ? 'text-[var(--text-primary)]' : 'text-[var(--text-body)]'}`}>
            {stripRawTags(block.content)}
          </p>
        )}
        {block.items && block.items.length > 0 && (
          <ul className="list-disc pl-5 mt-2 space-y-1 text-sm leading-[1.65] text-[var(--text-body)]">
            {block.items.map((item, idx) => (
              <li key={idx}>{hasProseLoop(item) ? <RepeatedText text={item} /> : stripRawTags(item)}</li>
            ))}
          </ul>
        )}
        {renderAttribution()}
      </div>
    </div>
  );
};
