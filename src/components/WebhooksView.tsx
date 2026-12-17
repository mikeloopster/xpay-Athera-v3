import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { WebhookMatchStatus } from '../../shared/fees.ts';
import { formatNairobiDateTime } from '../lib/api.ts';
import type { WebhookLogRecord } from '../types/gateway.ts';

interface WebhooksViewProps {
  logs: WebhookLogRecord[];
  loading: boolean;
  error: string | null;
}

const MATCH_STYLE: Record<WebhookMatchStatus, { label: string; className: string }> = {
  matched: { label: 'Matched', className: 'text-[#34d399]' },
  duplicate: { label: 'Duplicate ignored', className: 'text-[#fbbf24]' },
  unmatched: { label: 'Unmatched', className: 'text-[#b2b8cc]' },
  mismatch: { label: 'Merchant mismatch', className: 'text-[#f87171]' },
  invalid: { label: 'Invalid', className: 'text-[#f87171]' },
};

function formatPayload(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function WebhooksView({ logs, loading, error }: WebhooksViewProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);

  return (
    <section className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#0d0e15]">
      <div className="border-b border-white/[0.08] px-6 py-4">
        <h2 className="text-base font-semibold text-[#f3f4f8]">Safaricom callback logs</h2>
        <p className="mt-1 text-xs text-[#b2b8cc]">
          Only callbacks matching a pending tracked STK Push request update transaction status and fee totals. Duplicates and unmatched payloads are recorded here for inspection.
        </p>
      </div>

      {error && (
        <div role="alert" className="border-b border-white/[0.08] px-6 py-3 text-xs text-[#f87171]">
          {error}
        </div>
      )}

      {loading && logs.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-[#8890a8]">Loading callback logs…</div>
      ) : logs.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#f3f4f8]">No callbacks received yet</p>
          <p className="mt-1.5 text-xs text-[#8890a8]">
            Incoming POST requests to <span className="font-mono text-[#b2b8cc]">/api/payments/callback</span> are archived here automatically.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06]">
          {logs.map((entry) => {
            const expanded = expandedId === entry.id;
            const meta = MATCH_STYLE[entry.matchStatus] ?? MATCH_STYLE.invalid;
            return (
              <div key={entry.id}>
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  aria-expanded={expanded}
                  className="flex w-full items-center justify-between gap-4 px-6 py-3.5 text-left text-xs transition-colors hover:bg-[#131520]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8890a8]" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8890a8]" aria-hidden="true" />
                    )}
                    <span className="font-mono text-[11px] text-[#8890a8] tabular-nums whitespace-nowrap">
                      {formatNairobiDateTime(entry.receivedAt)}
                    </span>
                    <span className="truncate font-mono text-[#f3f4f8]">
                      {entry.checkoutRequestId ?? 'No CheckoutRequestID'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-4">
                    <span className="hidden font-mono text-[11px] text-[#b2b8cc] sm:inline">
                      Code {entry.resultCode === null ? '—' : entry.resultCode}
                    </span>
                    <span className={`font-medium whitespace-nowrap ${meta.className}`}>{meta.label}</span>
                  </div>
                </button>
                {expanded && (
                  <div className="border-t border-white/[0.06] bg-[#07070b] px-6 py-4">
                    {entry.note && <p className="mb-3 text-xs text-[#b2b8cc]">{entry.note}</p>}
                    <pre className="max-h-72 overflow-auto font-mono text-[11px] leading-relaxed text-[#b2b8cc]">
                      {formatPayload(entry.rawPayload)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
