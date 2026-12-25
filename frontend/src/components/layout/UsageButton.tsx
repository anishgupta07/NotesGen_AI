import { useEffect, useRef, useState } from 'react';
import { fetchQuota } from '../../api';
import type { UserQuota } from '../../types';

function pending(quota: UserQuota) {
  return quota.active_jobs + (quota.waiting_jobs ?? 0);
}

function Meter({ label, used, limit, reserved = 0 }: {
  label: string;
  used: number;
  limit: number | null;
  reserved?: number;
}) {
  const remaining = limit === null ? null : Math.max(0, limit - used - reserved);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{label}</span>
        <span className="font-medium text-[var(--accent)] tabular-nums font-mono text-[11px]">
          {remaining === null ? 'Unlimited' : `${remaining} left`}
        </span>
      </div>
      {limit !== null && limit > 0 && (
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-hover)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--emerald)] transition-all duration-300"
            style={{ width: `${Math.min(100, Math.round(((used + reserved) / limit) * 100))}%` }}
          />
        </div>
      )}
      <p className="text-[var(--ng-muted)] tabular-nums">
        {used}{limit !== null && ` of ${limit}`} used
        {reserved > 0 && ` · ${reserved} in progress or queued`}
      </p>
    </div>
  );
}

export function DailyUsage({ quota }: { quota: UserQuota }) {
  return (
    <section className="space-y-3 text-xs text-[var(--ng-text)]">
      <h4 className="text-sm font-semibold">Daily usage</h4>
      <Meter label="Lecture generations" used={quota.daily_generation_used}
        limit={quota.daily_generation_limit} reserved={pending(quota)} />
      <Meter label="Tutor questions" used={quota.daily_chat_used} limit={quota.daily_chat_limit} />
      <p className="border-t border-[var(--ng-border)] pt-2 text-[var(--ng-muted)]">
        Resets at 00:00 UTC (05:30 IST)
      </p>
    </section>
  );
}

interface Props {
  quota: UserQuota | null;
  onUpdate: (quota: UserQuota) => void;
}

export function UsageButton({ quota, onUpdate }: Props) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let version = 0;
    const refresh = () => {
      const current = ++version;
      fetchQuota().then(value => {
        if (current !== version) return;
        onUpdate(value);
        setFailed(false);
      }).catch(() => {
        if (current === version) setFailed(true);
      });
    };
    if (open) refresh();
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    if (open) {
      document.addEventListener('pointerdown', outside);
      document.addEventListener('keydown', escape);
    }
    // Recheck on return to the app and at each UTC midnight.
    const day = 86_400_000;
    let timer: number;
    function scheduleReset() {
      timer = window.setTimeout(() => {
        refresh();
        scheduleReset();
      }, day - Date.now() % day + 1000);
    }
    scheduleReset();
    window.addEventListener('focus', refresh);
    return () => {
      version++;
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, onUpdate]);

  const limit = quota?.daily_generation_limit;
  const left = quota && limit != null ? Math.max(0, limit - quota.daily_generation_used - pending(quota)) : null;
  const fraction = left === null || !limit ? 1 : left / limit;
  const label = !quota ? 'Daily usage' : left === null ? 'Daily usage · Unlimited'
    : `Daily usage · ${left} of ${limit} lecture generations left`;

  return (
    <div ref={container} className="relative" onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" aria-label={label} title={label} aria-expanded={open}
        aria-controls={open ? 'daily-usage' : undefined} onClick={() => setOpen(value => !value)}
        className="grid size-9 place-items-center rounded-lg border hairline cursor-pointer text-[var(--text-body)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)] transition focus-visible:outline-2">
        <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" transform="rotate(-90 18 18)">
            <circle cx="18" cy="18" r="14" opacity=".24" />
            {fraction > 0 && <circle cx="18" cy="18" r="14" pathLength="100"
              strokeDasharray={`${fraction * 100} 100`} />}
          </g>
          <rect x="13.2" y="13.2" width="9.6" height="9.6" rx="1.5" transform="rotate(45 18 18)"
            fill="currentColor" opacity=".8" />
        </svg>
      </button>
      {open && (
        <div id="daily-usage" className="fixed top-14 right-3 sm:absolute sm:top-full sm:mt-2 sm:right-0 z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl elevated-card p-4">
          {failed && <p role="alert" className="text-xs">Could not refresh usage. Reopen to retry.</p>}
          {quota ? <DailyUsage quota={quota} /> : !failed && <p role="status" className="text-xs">Loading usage…</p>}
        </div>
      )}
    </div>
  );
}
