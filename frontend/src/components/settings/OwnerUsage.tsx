import { useEffect, useState } from 'react';
import { apiRequest } from '../../api';

type Report = {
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
  useEffect(() => {
    const request = new AbortController();
    apiRequest<Report>('/owner/usage', { signal: request.signal })
      .then(setData).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, []);

  if (!data) return <p role="status">{failed ? 'Could not load usage.' : 'Loading token usage…'}</p>;
  return <section className="space-y-3 text-xs">
    <div className="flex items-center justify-between">
      <h4 className="font-semibold text-sm">Owner dashboard</h4>
      <span>{data.month} · UTC</span>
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
    <p className="text-[var(--ng-muted)]">Provider-reported tokens across all accounts since tracking began.
      Remaining tokens reflect your monthly budget. Provider limits and billing may differ.</p>
  </section>;
}
