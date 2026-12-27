import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  HelpCircle,
  Lightbulb,
  Pin,
  Sparkles,
} from 'lucide-react';
import { conceptOutline, diagramSource, isDiagram } from '../../utils/diagram';
import { ContentBlock as ContentBlockType, ThemeMode, Concept } from '../../types';
import { CodeBlock } from './CodeBlock';
import { FlowDiagram } from '../diagrams/FlowDiagram';
import type { FlowLayoutGraph } from '../../utils/flow';
import { DiagramBlock } from '../diagrams/DiagramBlock';
import { AsciiTreeDiagram } from '../diagrams/AsciiTreeDiagram';
import { FormulaBlock } from './FormulaBlock';
import { splitExampleContent } from '../../utils/asciiTree';
import { hasProseLoop, normalizeTextKey, stripInlineMarkup, stripListPrefix } from '../../utils/noteQuality';
import { RepeatedText } from './RepeatedText';
import { RichInlineText } from './RichInlineText';
import { formatSeconds } from '../../utils/formatTime';

interface ContentBlockProps {
  onFlow?: () => Promise<void>;
  onEditOnBoard?: (graph: FlowLayoutGraph, title: string) => void;
  onPinToBoard?: (title: string, text: string) => void;
  block: ContentBlockType;
  concept?: Concept;
  theme: ThemeMode;
  onSeekTimestamp?: (seconds: number) => void;
  /** Suppress block timestamp when it duplicates the parent chapter/concept header timestamp. */
  suppressTimestampSec?: number | null;
  suppressDiagramFallback?: boolean;
  onDiagramFallback?: () => void;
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
    defaultLabel: 'Concept Takeaway',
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
  onEditOnBoard,
  onPinToBoard,
  block,
  concept,
  theme,
  onSeekTimestamp,
  suppressTimestampSec,
  suppressDiagramFallback = false,
  onDiagramFallback,
}) => {
  const badge = SOURCE_BADGE[block.sourceType] || SOURCE_BADGE.instructor;
  const showTimestamp =
    typeof block.startTime === 'number' &&
    Boolean(onSeekTimestamp) &&
    block.startTime !== suppressTimestampSec;
  const showBadge = block.sourceType !== 'instructor';

  const renderMeta = () => {
    if (!showBadge && !showTimestamp) return null;
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        {showBadge && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-medium whitespace-nowrap ${badge.className}`}
          >
            <Sparkles className="w-2.5 h-2.5" />
            {badge.label}
          </span>
        )}
        {showTimestamp && (
          <button
            type="button"
            onClick={() => onSeekTimestamp!(block.startTime!)}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/12 text-[10px] font-mono text-[var(--accent)] hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap"
          >
            <Clock className="w-2.5 h-2.5" />
            {formatSeconds(block.startTime!)}
          </button>
        )}
      </div>
    );
  };

  if (block.type === 'diagram' && block.flow) {
    return (
      <div className="min-w-0 space-y-1">
        {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
        <FlowDiagram
          flow={block.flow}
          title={block.title || concept?.title || 'Concept flow'}
          theme={theme}
          generate={onFlow}
          onEditOnBoard={onEditOnBoard}
        />
      </div>
    );
  }

  if (isDiagram(block)) {
    return (
      <div className="min-w-0 space-y-1">
        {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
        <DiagramBlock
          code={diagramSource(block)}
          title={block.title || concept?.title}
          theme={theme}
          fallback={concept ? conceptOutline(concept) : undefined}
          suppressFallback={suppressDiagramFallback}
          onFallback={onDiagramFallback}
        />
        {!!block.items?.length && (
          <aside className="mb-4 border-l-2 border-indigo-500 pl-4">
            <h5 className="mb-1 font-mono text-[10px] uppercase tracking-wider font-semibold text-[var(--accent)]">
              What to notice
            </h5>
            <ol className="list-decimal pl-4 space-y-1 text-sm leading-[1.7] text-[var(--text-body)]">
              {block.items.map((item, index) => (
                <li key={index}>
                  {hasProseLoop(item) ? <RepeatedText text={item} /> : <RichInlineText text={stripListPrefix(stripRawTags(item))} />}
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    );
  }

  if (block.type === 'code' && block.content) {
    return (
      <div className="space-y-1">
        {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
        <CodeBlock code={block.content} language={block.language} title={block.title} />
      </div>
    );
  }

  if (block.type === 'formula' && block.content) {
    return (
      <div className="space-y-1">
        {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
        <FormulaBlock formula={block.content} title={block.title} />
      </div>
    );
  }

  if ((block.type === 'table' || block.type === 'comparison' || block.type === 'dry_run') && block.headers && block.rows) {
    return (
      <div className="ng-print-table my-4 rounded-2xl elevated-card overflow-hidden">
        {(block.title || showBadge || showTimestamp) && (
          <div className="px-4 py-2.5 border-b hairline bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
            <span className="font-display text-xs font-semibold text-[var(--text-primary)]">
              {block.title || (TONE_MAP[block.type]?.defaultLabel ?? 'Table')}
            </span>
            {renderMeta()}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-[var(--bg-subtle)]">
                {block.headers.map((h, i) => (
                  <th key={i} className="px-4 py-2.5 font-display font-semibold text-[var(--text-primary)] border-b hairline">
                    <RichInlineText text={h} allowHighlight={false} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b hairline last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-4 py-2.5 text-[var(--text-body)] align-top">
                      <RichInlineText text={cell} allowHighlight={false} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (block.type === 'heading' && block.content) {
    return (
      <div className="flex items-center justify-between gap-2 mt-6 mb-2">
        <h4 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)]">
          <RichInlineText text={stripRawTags(block.content)} allowHighlight={false} />
        </h4>
        {renderMeta()}
      </div>
    );
  }

  if (block.content && hasProseLoop(block.content)) {
    return (
      <div className="space-y-1">
        {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
        <RepeatedText text={block.content} />
      </div>
    );
  }

  const isProblemContext = Boolean(block.title && /problem\s*context/i.test(block.title));

  // Detect raw bracketed evidence tags or Problem Context inside paragraph/observation blocks.
  if (block.content && (block.type === 'paragraph' || block.type === 'observation')) {
    const parsed = parseEvidenceTag(block.content);
    if (parsed) {
      if (parsed.kind === 'spoken') {
        return (
          <div className="my-2.5 max-w-[65ch] text-[15px] leading-[1.75] text-[var(--text-body)] space-y-1.5">
            {(showBadge || showTimestamp) && <div className="flex items-center gap-2">{renderMeta()}</div>}
            <p className="whitespace-pre-line"><RichInlineText text={parsed.body} /></p>
          </div>
        );
      }
      if (parsed.kind === 'visual') {
        return (
          <div className="ng-print-card my-3.5 rounded-2xl border border-indigo-500/25 border-l-4 border-l-indigo-500 bg-indigo-500/[0.05] p-4 sm:p-5 flex items-start gap-3">
            <span className="p-1.5 rounded-lg bg-indigo-500/15 text-[var(--accent)] shrink-0 mt-0.5">
              <Eye className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  {block.title || 'Visual / Whiteboard'}
                </span>
                {renderMeta()}
              </div>
              <p className="text-sm leading-[1.7] text-[var(--text-body)] whitespace-pre-line"><RichInlineText text={parsed.body} /></p>
            </div>
          </div>
        );
      }
      if (parsed.kind === 'analogy') {
        return (
          <div className="ng-print-card my-3.5 rounded-2xl border border-amber-500/20 bg-amber-500/[0.05] p-4 sm:p-5 flex items-start gap-3">
            <span className="p-2 rounded-xl bg-amber-500/15 text-[var(--amber)] shrink-0">
              <Lightbulb className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-[var(--amber)]">
                  {block.title || 'Instructor Analogy'}
                </span>
                {renderMeta()}
              </div>
              <p className="text-sm leading-[1.7] text-[var(--text-body)] whitespace-pre-line"><RichInlineText text={parsed.body} /></p>
            </div>
          </div>
        );
      }
      if (parsed.kind === 'formula_code') {
        return (
          <div className="space-y-1">
            {(showBadge || showTimestamp) && <div className="flex justify-end">{renderMeta()}</div>}
            <CodeBlock code={parsed.body} title={block.title || 'On Screen'} />
          </div>
        );
      }
    }
  }

  if (block.type === 'paragraph' && !isProblemContext) {
    if (!block.content?.trim()) return null;
    const segments = splitExampleContent(block.content);
    const hasEmbeddedVisual = segments.some((s) => s.kind !== 'text');
    return (
      <div className="my-2.5 max-w-[65ch] text-[15px] leading-[1.75] text-[var(--text-body)] space-y-2">
        {(block.title || showBadge || showTimestamp) && (
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            {block.title && (
              <span className="font-display text-sm font-semibold text-[var(--text-primary)]">{block.title}</span>
            )}
            {renderMeta()}
          </div>
        )}
        {hasEmbeddedVisual ? (
          segments.map((seg, idx) => {
            if (seg.kind === 'tree') {
              return <AsciiTreeDiagram key={idx} root={seg.root} theme={theme} label={block.title || undefined} />;
            }
            if (seg.kind === 'pre') {
              return seg.language ? (
                <CodeBlock key={idx} code={seg.text} language={seg.language} />
              ) : (
                <pre
                  key={idx}
                  className="ng-print-card my-2 rounded-xl border hairline bg-[#0B0B10] text-zinc-100 p-3.5 overflow-x-auto text-xs font-mono whitespace-pre leading-relaxed"
                >
                  <code>{seg.text}</code>
                </pre>
              );
            }
            return (
              <p key={idx} className="whitespace-pre-line">
                <RichInlineText text={stripRawTags(seg.lines.join('\n'))} />
              </p>
            );
          })
        ) : (
          <p className="whitespace-pre-line"><RichInlineText text={stripRawTags(block.content)} /></p>
        )}
      </div>
    );
  }

  if (block.type === 'step_list' || block.type === 'bullet_list') {
    const ListTag = block.type === 'step_list' ? 'ol' : 'ul';
    return (
      <div className="my-3.5 max-w-[65ch] space-y-2">
        {(block.title || showBadge || showTimestamp) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {block.title || (block.type === 'step_list' ? 'Steps' : 'Key Points')}
            </span>
            {renderMeta()}
          </div>
        )}
        <ListTag
          className={`pl-5 space-y-1.5 text-[15px] leading-[1.7] text-[var(--text-body)] ${
            block.type === 'step_list' ? 'list-decimal' : 'list-disc'
          }`}
        >
          {(block.items || []).map((item, idx) => {
            const parsed = parseEvidenceTag(item);
            const cleanText = stripListPrefix(parsed ? parsed.body : item);
            return (
              <li key={idx} className="ng-print-step pl-1 marker:font-semibold marker:text-[var(--accent)]">
                {hasProseLoop(item) ? <RepeatedText text={item} /> : <RichInlineText text={cleanText} />}
              </li>
            );
          })}
        </ListTag>
        {!block.items?.length && block.content && (
          <p className="text-[15px] leading-[1.7] text-[var(--text-body)] whitespace-pre-line">
            <RichInlineText text={stripRawTags(block.content)} />
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'source_reference') {
    if (!showTimestamp && !block.content) return null;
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

  // Dedicated scannable timeline layout for Worked Examples with vector ASCII-tree parsing & Result footer strip.
  if (block.type === 'example') {
    const rawCombined = [block.content || '', ...(block.items || [])].filter(Boolean).join('\n');
    if (!rawCombined.trim()) return null;

    const isResultLine = (line: string) =>
      /^(?:==\s*)?(?:\*\*)?(?:result|outcome|final result|takeaway)\s*:/i.test(line);

    const segments = splitExampleContent(rawCombined, block.title || '');
    const seenResults = new Set<string>();
    const resultLines: string[] = [];
    const bodySegments = segments
      .map((seg) => {
        if (seg.kind !== 'text') return seg;
        const keptLines: string[] = [];
        for (const rawLine of seg.lines) {
          const cleaned = stripListPrefix(stripRawTags(rawLine));
          if (!cleaned) continue;
          if (isResultLine(cleaned)) {
            const key = normalizeTextKey(cleaned);
            if (key && !seenResults.has(key)) {
              seenResults.add(key);
              resultLines.push(cleaned);
            }
          } else {
            keptLines.push(cleaned);
          }
        }
        return keptLines.length ? { kind: 'text' as const, lines: keptLines } : null;
      })
      .filter((seg): seg is NonNullable<typeof seg> => seg !== null);

    if (!bodySegments.length && !resultLines.length) return null;

    return (
      <div className="ng-print-card my-4 rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.04] overflow-hidden">
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{block.title || 'Worked Example'}</span>
            </span>
            <div className="flex items-center gap-1.5">
              {onPinToBoard && (
                <button
                  type="button"
                  onClick={() => onPinToBoard(block.title || 'Worked Example', stripInlineMarkup(rawCombined))}
                  title="Pin card to Whiteboard"
                  className="print:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-md border hairline text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)] hover:border-indigo-500/40 transition cursor-pointer"
                >
                  <Pin className="w-2.5 h-2.5" />
                  <span className="hidden sm:inline">Pin to Board</span>
                </button>
              )}
              {renderMeta()}
            </div>
          </div>

          <div className="space-y-3">
            {bodySegments.map((seg, sIdx) => {
              if (seg.kind === 'tree') {
                return <AsciiTreeDiagram key={sIdx} root={seg.root} theme={theme} label={block.title || 'Example tree'} />;
              }
              if (seg.kind === 'pre') {
                if (!seg.language && /\*\*[^*]+:\*\*/.test(seg.text) && !/[/\\├└│]/.test(seg.text)) {
                  return (
                    <ol key={sIdx} className="relative ml-2 border-l-2 border-indigo-500/30 pl-4 space-y-2.5">
                      {seg.text.split(/\n+/).map((line, i) => (
                        <li key={i} className="ng-print-step relative text-sm leading-[1.7] text-[var(--text-body)]">
                          <span
                            aria-hidden="true"
                            className="absolute -left-[21px] top-2 w-2.5 h-2.5 rounded-full bg-indigo-500 ring-4 ring-[var(--bg-canvas)]"
                          />
                          <RichInlineText text={stripListPrefix(line)} />
                        </li>
                      ))}
                    </ol>
                  );
                }
                return seg.language ? (
                  <CodeBlock key={sIdx} code={seg.text} language={seg.language} />
                ) : (
                  <pre
                    key={sIdx}
                    className="ng-diagram-card my-2 rounded-xl border border-indigo-500/20 bg-[#0B0B10] text-zinc-100 p-3.5 overflow-x-auto text-xs font-mono whitespace-pre leading-relaxed"
                  >
                    <code>{seg.text}</code>
                  </pre>
                );
              }
              if (seg.lines.length > 1 || bodySegments.length > 1) {
                return (
                  <ol key={sIdx} className="relative ml-2 border-l-2 border-indigo-500/30 pl-4 space-y-2.5">
                    {seg.lines.map((beat, idx) => (
                      <li key={idx} className="ng-print-step relative text-sm leading-[1.7] text-[var(--text-body)]">
                        <span
                          aria-hidden="true"
                          className="absolute -left-[21px] top-2 w-2.5 h-2.5 rounded-full bg-indigo-500 ring-4 ring-[var(--bg-canvas)]"
                        />
                        {hasProseLoop(beat) ? <RepeatedText text={beat} /> : <RichInlineText text={beat} />}
                      </li>
                    ))}
                  </ol>
                );
              }
              return (
                <p key={sIdx} className="text-sm leading-[1.7] text-[var(--text-body)]">
                  <RichInlineText text={seg.lines[0]} />
                </p>
              );
            })}
          </div>
        </div>

        {resultLines.length > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-amber-500/25 bg-amber-500/[0.08] space-y-1">
            {resultLines.map((res, idx) => {
              const cleaned = res
                .trim()
                .replace(/^==\s*([\s\S]*?)\s*==$/, '$1')
                .replace(/^(?:\*\*)?(?:result|outcome|final result|takeaway)\s*:\s*(?:\*\*)?\s*/i, '');
              return (
                <p key={idx} className="text-sm leading-relaxed text-[var(--text-primary)]">
                  <strong className="font-semibold text-amber-700 dark:text-amber-300 mr-1.5">Result:</strong>
                  <RichInlineText text={cleaned || res} allowHighlight={false} />
                </p>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Unified bordered card for definition, observation, Problem Context, analogy, intuition, warning, key_takeaway, etc.
  const style = isProblemContext ? TONE_MAP.definition : (TONE_MAP[block.type] || TONE_MAP.observation);
  const isAnalogyCard = block.type === 'analogy' || block.type === 'intuition';
  const hasBody = Boolean(block.content?.trim() || block.items?.length);
  if (!hasBody) return null;

  return (
    <div
      className={`ng-print-card my-3.5 rounded-2xl border ${style.border} ${style.bg} p-4 sm:p-5 ${
        isAnalogyCard ? 'flex items-start gap-3' : ''
      }`}
    >
      {isAnalogyCard && (
        <span className="p-2 rounded-xl bg-amber-500/15 text-[var(--amber)] shrink-0">
          <Lightbulb className="w-4 h-4" />
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 ${
              isAnalogyCard
                ? 'font-display text-sm font-semibold'
                : 'font-mono text-[10px] font-semibold uppercase tracking-wider'
            } ${style.labelColor}`}
          >
            {!isAnalogyCard && style.icon}
            <span>{block.title || style.defaultLabel}</span>
          </span>
          <div className="flex items-center gap-1.5">
            {onPinToBoard && (isProblemContext || block.type === 'analogy' || block.type === 'key_takeaway') && (
              <button
                type="button"
                onClick={() =>
                  onPinToBoard(
                    block.title || style.defaultLabel,
                    stripInlineMarkup(block.content || (block.items || []).join('\n'))
                  )
                }
                title="Pin card to Whiteboard"
                className="print:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-md border hairline text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)] hover:border-indigo-500/40 transition cursor-pointer"
              >
                <Pin className="w-2.5 h-2.5" />
                <span className="hidden sm:inline">Pin to Board</span>
              </button>
            )}
            {renderMeta()}
          </div>
        </div>

        {block.content?.trim() && (
          <p
            className={`text-sm leading-[1.7] whitespace-pre-line ${
              block.type === 'key_takeaway' ? 'text-[var(--text-primary)]' : 'text-[var(--text-body)]'
            }`}
          >
            <RichInlineText text={stripRawTags(block.content)} />
          </p>
        )}

        {block.items && block.items.length > 0 && (
          <ul className="list-disc pl-5 space-y-1 text-sm leading-[1.65] text-[var(--text-body)]">
            {block.items.map((item, idx) => (
              <li key={idx}>
                {hasProseLoop(item) ? <RepeatedText text={item} /> : <RichInlineText text={stripListPrefix(stripRawTags(item))} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
