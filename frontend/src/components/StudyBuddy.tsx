import { useEffect, useRef } from 'react';
import { FileText, Play, Sparkles } from 'lucide-react';

export default function StudyBuddy({ privateMode }: { privateMode: boolean }) {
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
    <aside className="study-stage">
      <div aria-hidden="true" ref={scene} className={privateMode ? 'buddy shy' : 'buddy'}>
        <span className="orbit-tile"><Play fill="currentColor" /></span>
        <span className="orbit-tile"><FileText /></span>
        <Sparkles className="absolute top-4 right-16 text-cyan-200" />
        <div className="buddy-shadow" />
        <div className="bot">
          <div className="bot-body" />
          <div className="bot-head">
            <div className="antenna" />
            <div className="ear" /><div className="ear right-ear" />
            <div className="visor"><div className="eyes"><i /><i /></div><div className="smile" /></div>
          </div>
          <div className="bot-book">
            <div className="page" /><div className="page page-right" />
            <div className="mitten" /><div className="mitten right-hand" />
          </div>
        </div>
      </div>
      <div className="study-caption">
        <p className="font-serif text-3xl font-bold">From video to notes.</p>
        <p className="mt-3 text-blue-100">Explore chapters, follow diagrams and<br /> test yourself with practice questions.</p>
      </div>
    </aside>
  );
}
