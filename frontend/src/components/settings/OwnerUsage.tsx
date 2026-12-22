import { useEffect, useState } from 'react';
import { apiRequest } from '../../api';

type DailyVideo = {
  day: string;
  calls: number;
  used_seconds: number;
  budget_seconds: number;
  remaining_seconds: number;
};

function duration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  return seconds % 60 ? `${mins}m ${seconds % 60}s` : `${mins} min`;
}

function GeminiVideoUsage({ video }: { video: DailyVideo }) {
  const over = video.used_seconds - video.budget_seconds;
  return (
    <div className="rounded-xl border border-[var(--ng-border)] p-3 space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-1">
        <h5 className="font-semibold text-sm">Gemini video today</h5>
        <span className="text-[var(--ng-muted)]">{video.day} UTC</span>
      </div>
      <div className="flex justify-between flex-wrap gap-1 tabular-nums">
        <span><strong>{duration(video.used_seconds)}</strong> / {duration(video.budget_seconds)}</span>
        <span className="font-semibold">
          {over > 0 ? duration(over) + ' over budget' : duration(video.remaining_seconds) + ' left'}
        </span>
      </div>
      <progress aria-label="Daily Gemini video budget" className="block w-full accent-[var(--ng-learning)]"
        value={Math.min(video.used_seconds, video.budget_seconds)} max={video.budget_seconds} />
      <p className="text-[var(--ng-muted)] leading-relaxed">
        {video.calls} video {video.calls === 1 ? 'response' : 'responses'} across all accounts.
        Resets at 00:00 UTC (05:30 IST).
      </p>
      <p className="text-[var(--ng-muted)] leading-relaxed">
        Estimated from YouTube clips processed by this app. Google may count usage differently.
      </p>
    </div>
  );
}

type Report = {
  gemini_video: DailyVideo;
  month: string;
  total: number;
  providers: {
    provider: string;
    used: number;
    budget: number | null;
    remaining: number | null;
    breakdown: {
      model: string; task: string; calls: number; tokens: number;
      input_tokens: number; output_tokens: number;
    }[];
  }[];
};

export function OwnerUsage() {
  const [data, setData] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    setFailed(false);
    apiRequest<Report>('/owner/usage', { signal: request.signal })
      .then(setData).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [refresh]);

  return <section className="space-y-3 text-xs">
    <div className="flex items-center justify-between">
      <h4 className="font-semibold text-sm">Owner dashboard</h4>
      <button type="button" className="font-semibold text-[var(--ng-learning)] cursor-pointer"
        onClick={() => setRefresh(value => value + 1)}>Refresh</button>
    </div>
    {failed && <p role="alert">Could not refresh usage. Please try again.</p>}
    {!data && !failed && <p role="status">Loading token usage.</p>}
    {data && <>
      {data.gemini_video && <GeminiVideoUsage video={data.gemini_video} />}
      <div className="flex items-center justify-between">
        <h5 className="font-semibold text-sm">Monthly tokens</h5>
        <span>{data.month} UTC</span>
      </div>
      <p className="text-2xl font-bold tabular-nums">{data.total.toLocaleString()} tokens</p>
      {data.providers.map(p => <details key={p.provider} className="rounded-xl bg-[var(--ng-surface-alt)] p-3">
        <summary className="cursor-pointer">
          <strong>{p.provider}</strong> · {p.used.toLocaleString()} used · {p.remaining === null
            ? 'No budget set' : p.remaining.toLocaleString() + ' remaining'}
          {p.budget !== null && <div className="mt-2">
            <progress className="w-full accent-[var(--ng-learning)]" value={p.used} max={p.budget || 1} />
            Budget {p.budget.toLocaleString()} {p.used > p.budget && ' · Over budget'}
          </div>}
        </summary>
        {!p.breakdown.length && <p className="mt-2">No recorded calls yet.</p>}
        {p.breakdown.map(row => <div key={row.model + ':' + row.task} className="mt-3 border-t border-[var(--ng-border)] pt-2 break-words">
          <p className="font-semibold">{row.task} · {row.tokens.toLocaleString()} tokens</p>
          <p>{row.model} · {row.calls} calls</p>
          <p>{row.input_tokens.toLocaleString()} input · {row.output_tokens.toLocaleString()} output</p>
        </div>)}
      </details>)}
      <p className="text-[var(--ng-muted)]">Provider-reported tokens across all accounts this month.
        Remaining tokens reflect your monthly budget. Provider limits and billing may differ.</p>
    </>}
  </section>;
}
