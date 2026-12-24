import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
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
    className: 'bg-[var(--ng-surface-alt)] text-[var(--ng-muted)] border-[var(--ng-border)]',
  },
  transcript_quote: {
    label: 'Source Quote',
    className: 'bg-[var(--ng-surface-alt)] text-[var(--ng-muted)] border-[var(--ng-border)]',
  },
  ai_explanation: {
    label: 'AI Explanation',
    className: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
  },
  ai_example: {
    label: 'AI Example',
    className: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
  },
};

// Semantic callout palettes: red=warning, blue=definition/observation, indigo=intuition/analogy/example,
// emerald=takeaway/solution, purple=question.
const TONE_MAP: Record<string, { border: string; bg: string; labelColor: string; icon: React.ReactNode; defaultLabel: string }> = {
  warning: {
    border: 'border-red-500/35',
    bg: 'bg-red-500/8',
    labelColor: 'text-red-700 dark:text-red-400',
    icon: <AlertTriangle className="w-3.5 h-3.5" />,
    defaultLabel: 'Common Mistake / Watch Out',
  },
  definition: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/6',
    labelColor: 'text-blue-700 dark:text-blue-400',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Definition',
  },
  observation: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/6',
    labelColor: 'text-blue-700 dark:text-blue-400',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Key Observation',
  },
  intuition: {
    border: 'border-indigo-500/35',
    bg: 'bg-indigo-500/8',
    labelColor: 'text-indigo-800 dark:text-indigo-300',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Intuition',
  },
  analogy: {
    border: 'border-indigo-500/35',
    bg: 'bg-indigo-500/8',
    labelColor: 'text-indigo-800 dark:text-indigo-300',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Analogy',
  },
  example: {
    border: 'border-indigo-500/30',
    bg: 'bg-indigo-500/5',
    labelColor: 'text-indigo-800 dark:text-indigo-300',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
    defaultLabel: 'Worked Example',
  },
  dry_run: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/6',
    labelColor: 'text-blue-700 dark:text-blue-400',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    defaultLabel: 'Dry Run',
  },
  key_takeaway: {
    border: 'border-emerald-600/35',
    bg: 'bg-emerald-500/8',
    labelColor: 'text-emerald-800 dark:text-emerald-300',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    defaultLabel: 'Key Learning',
  },
  solution: {
    border: 'border-emerald-600/35',
    bg: 'bg-emerald-500/8',
    labelColor: 'text-emerald-800 dark:text-emerald-300',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    defaultLabel: 'Solution',
  },
  question: {
    border: 'border-purple-500/35',
    bg: 'bg-purple-500/8',
    labelColor: 'text-purple-700 dark:text-purple-300',
    icon: <HelpCircle className="w-3.5 h-3.5" />,
    defaultLabel: 'Practice / Recall Prompt',
  },
  comparison: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/6',
    labelColor: 'text-blue-700 dark:text-blue-400',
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
      <div className="flex items-center gap-2 mt-1.5">
        {block.sourceType !== 'instructor' && (
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${badge.className}`}>
            <Sparkles className="w-2.5 h-2.5" />
            {badge.label}
          </span>
        )}
        {typeof block.startTime === 'number' && onSeekTimestamp && (
          <button
            type="button"
            onClick={() => onSeekTimestamp(block.startTime!)}
            className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--ng-accent)] hover:underline cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            {formatSeconds(block.startTime)}
          </button>
        )}
      </div>
    );
  };

  if (block.type === 'diagram' && block.flow) {
    return <div className="min-w-0">
      <FlowDiagram flow={block.flow} title={block.title || concept?.title || 'Concept flow'} theme={theme} generate={onFlow} />
      {renderAttribution()}
    </div>;
  }

  if (isDiagram(block)) {
    return (
      <div className="min-w-0">
        <DiagramBlock code={diagramSource(block)} title={block.title || concept?.title} theme={theme}
          fallback={concept ? conceptOutline(concept) : undefined} />
        {!!block.items?.length && (
          <aside className="mb-4 border-l-2 border-[var(--ng-accent)] pl-4">
            <h5 className="mb-1 text-xs font-semibold text-[var(--ng-accent)]">What to notice</h5>
            <ol className="list-decimal pl-4 space-y-1 text-[15px] leading-6">
              {block.items.map((item, index) => <li key={index}>{item}</li>)}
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
      <div className="my-3 rounded-xl border border-[var(--ng-border)] bg-[var(--ng-surface)] overflow-hidden">
        {block.title && (
          <div className="px-4 py-2 border-b border-[var(--ng-border)] bg-[var(--ng-surface-alt)] text-xs font-semibold text-[var(--ng-text)]">
            {block.title}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs md:text-sm border-collapse">
            <thead>
              <tr className="bg-[var(--ng-surface-alt)]">
                {block.headers.map((h, i) => (
                  <th key={i} className="px-3.5 py-2.5 font-semibold text-[var(--ng-text)] border-b border-[var(--ng-border)]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-[var(--ng-border)] last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2.5 text-[var(--ng-text)] align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-3.5 pb-2">{renderAttribution()}</div>
      </div>
    );
  }

  if (block.type === 'heading' && block.content) {
    return (
      <h4 className="text-base md:text-lg font-serif font-semibold text-[var(--ng-text)] mt-5 mb-2">
        {block.content}
      </h4>
    );
  }

  if (block.content && hasProseLoop(block.content)) {
    return <RepeatedText text={block.content} />;
  }

  if (block.type === 'paragraph') {
    return (
      <div className="my-2.5 text-[15px] md:text-base leading-7 text-[var(--ng-text)]">
        {block.title && <span className="font-semibold mr-1.5">{block.title}:</span>}
        <span className="whitespace-pre-line">{block.content}</span>
        {renderAttribution()}
      </div>
    );
  }

  if (block.type === 'step_list' || block.type === 'bullet_list') {
    const ListTag = block.type === 'step_list' ? 'ol' : 'ul';
    return (
      <div className="my-3">
        {block.title && (
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ng-muted)] mb-1.5">
            {block.title}
          </div>
        )}
        <ListTag
          className={`pl-5 space-y-1.5 text-[15px] md:text-base leading-7 text-[var(--ng-text)] ${
            block.type === 'step_list' ? 'list-decimal' : 'list-disc'
          }`}
        >
          {(block.items || []).map((item, idx) => (
            <li key={idx} className="pl-1 marker:font-semibold marker:text-[var(--ng-accent)]">
              {hasProseLoop(item) ? <RepeatedText text={item} /> : item}
            </li>
          ))}
        </ListTag>
        {!block.items?.length && block.content && (
          <p className="text-sm text-[var(--ng-text)] whitespace-pre-line">{block.content}</p>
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
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] text-xs font-mono text-[var(--ng-accent)] hover:border-[var(--ng-accent)] transition cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            <span>
              {formatSeconds(block.startTime)}
              {typeof block.endTime === 'number' ? ` - ${formatSeconds(block.endTime)}` : ''}
            </span>
            {block.content && <span className="font-sans text-[var(--ng-muted)]">· {block.content}</span>}
          </button>
        )}
      </div>
    );
  }

  const style = TONE_MAP[block.type] || TONE_MAP.observation;

  return (
    <div className={`my-3 rounded-xl border ${style.border} ${style.bg} px-4 py-3`}>
      <div className={`flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider mb-1 ${style.labelColor}`}>
        <span className="flex items-center gap-1.5">
          {style.icon}
          <span>{block.title || style.defaultLabel}</span>
        </span>
      </div>
      {block.content && (
        <p className="text-sm leading-relaxed text-[var(--ng-text)] whitespace-pre-line">
          {block.content}
        </p>
      )}
      {block.items && block.items.length > 0 && (
        <ul className="list-disc pl-5 mt-1.5 space-y-1 text-sm text-[var(--ng-text)]">
          {block.items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}
      {renderAttribution()}
    </div>
  );
};
