import { useEffect, useRef, useState } from 'react';
import { Check, FileText, Mail, MailCheck, Play } from 'lucide-react';

type Props = {
  privateMode: boolean;
  mood: 'reading' | 'sending' | 'sent' | 'thinking' | 'error';
};

export default function StudyBuddy({ privateMode, mood }: Props) {
  const [waving, setWaving] = useState(false);
  const Tile = mood === 'sent' ? MailCheck : mood === 'sending' ? Mail : FileText;
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scene.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function follow(event: PointerEvent) {
      if (reduced.matches || event.pointerType === 'touch') return;
      const bounds = node.getBoundingClientRect();
      const x = (event.clientX - bounds.left - bounds.width / 2) / innerWidth;
      const y = (event.clientY - bounds.top - bounds.height / 2) / innerHeight;
      node.style.setProperty('--yaw', x * 24 + 'deg');
      node.style.setProperty('--pitch', -y * 20 + 'deg');
      node.style.setProperty('--gaze', x * 16 + 'px');
    }
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, []);

  return (
    <aside className="study-stage" data-mood={mood}>
      <div className="study-stars" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>

      <div className="relative z-10 self-start inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-mono">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
        Multimodal AI Study Studio
      </div>

      <div ref={scene} className={privateMode ? 'buddy shy' : 'buddy'}>
        <span className="orbit-tile">
          <span className="w-5 h-5 rounded-md bg-rose-500/90 flex items-center justify-center">
            <Play className="w-2.5 h-2.5 text-white ml-0.5" fill="currentColor" />
          </span>
          <span className="text-[10px] font-mono font-semibold">Video</span>
        </span>
        <span className="orbit-tile">
          <Tile key={mood} className="w-3.5 h-3.5" />
          <span className="text-[10px] font-mono font-semibold text-white">Notes</span>
        </span>
        <span className="orbit-tile orbit-tile-recall">
          <Check className="w-3.5 h-3.5" />
          <span className="text-[10px] font-mono font-semibold text-emerald-100">Recall</span>
        </span>

        <div className="buddy-shadow" />
        <div className="bot">
          <div className="bot-body" />
          <div className="bot-head">
            <div className="antenna" />
            <div className="ear" />
            <div className="ear right-ear" />
            <div className="visor">
              <div className="eyes"><i /><i /></div>
              <div className="smile" />
            </div>
          </div>
          <div className="bot-book">
            <div className="page" />
            <div className="page page-right" />
            <div className="mitten" />
            <div
              className={waving ? 'mitten right-hand waving' : 'mitten right-hand'}
              onAnimationEnd={() => setWaving(false)}
            />
          </div>
        </div>
        <button
          type="button"
          className="buddy-hello"
          aria-label="Wave to the study robot"
          title="Say hello!"
          onClick={() => setWaving(true)}
        />
      </div>

      <div className="study-caption relative z-10">
        <p className="font-display text-3xl font-bold tracking-tight">From video to notes.</p>
        <p className="mt-2 text-sm text-indigo-100/90 max-w-sm">
          Structured notes, clean diagrams, flashcards, and active recall — zero clutter.
        </p>
      </div>
    </aside>
  );
}
