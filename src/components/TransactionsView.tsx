import { useMemo, useState } from 'react';
import { Download, Eye, EyeOff, Search } from 'lucide-react';
import { FEE_RECIPIENT_LABEL, formatKes, maskPhone, type TransactionStatus } from '../../shared/fees.ts';
import { formatNairobiDateTime } from '../lib/api.ts';
import type { TransactionRecord } from '../types/gateway.ts';

interface TransactionsViewProps {
  transactions: TransactionRecord[];
  loading: boolean;
  error: string | null;
  compact?: boolean;
  onSelect: (tx: TransactionRecord) => void;
  onOpenStkPush: () => void;
  onViewAll?: () => void;
}

const STATUS_LABEL: Record<TransactionStatus, string> = {
  completed: 'Completed',
  pending: 'Pending',
  failed: 'Failed',
};

const STATUS_CLASS: Record<TransactionStatus, string> = {
  completed: 'text-[#34d399]',
  pending: 'text-[#fbbf24]',
  failed: 'text-[#f87171]',
};

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Neutralize leading spreadsheet formula characters.
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function TransactionsView({
  transactions,
  loading,
  error,
  compact = false,
  onSelect,
  onOpenStkPush,
  onViewAll,
}: TransactionsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | TransactionStatus>('all');
  const [query, setQuery] = useState('');
  const [revealPhones, setRevealPhones] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== 'all' && tx.status !== statusFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        tx.checkoutRequestId.toLowerCase().includes(q) ||
        tx.merchantRequestId.toLowerCase().includes(q) ||
        tx.phone.toLowerCase().includes(q) ||
        tx.accountReference.toLowerCase().includes(q) ||
        (tx.mpesaReceiptNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [transactions, statusFilter, query]);

  const rows = compact ? filtered.slice(0, 8) : filtered;

  function handleExportCsv() {
    const headers = [
      'Created (UTC)',
      'CheckoutRequestID',
      'MerchantRequestID',
      'Phone',
      'AccountReference',
      'BaseAmount (KES)',
      'FeePercent',
      FEE_RECIPIENT_LABEL,
      'AmountCharged (KES)',
      'PaidAmount (KES)',
      'MpesaReceiptNumber',
      'Status',
      'ResultDesc',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filtered.map((tx) =>
        [
          tx.createdAt,
          tx.checkoutRequestId,
          tx.merchantRequestId,
          revealPhones ? tx.phone : tx.maskedPhone ?? maskPhone(tx.phone),
          tx.accountReference,
          tx.baseAmount.toFixed(2),
          tx.feePercent,
          tx.fee.toFixed(2),
          tx.amountCharged,
          tx.paidAmount ?? '',
          tx.mpesaReceiptNumber ?? '',
          tx.status,
          tx.resultDesc ?? '',
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `xmarkets-pay-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#0d0e15] overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-white/[0.08] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#07070b] p-0.5">
            {(['all', 'completed', 'pending', 'failed'] as const).map((tab) => {
              const active = statusFilter === tab;
              const label = tab === 'all' ? 'All' : STATUS_LABEL[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#8b5cf6] text-white'
                      : 'text-[#b2b8cc] hover:text-[#f3f4f8]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8890a8]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ID, receipt, phone"
              aria-label="Search transactions"
              className="w-full rounded-md border border-white/[0.1] bg-[#07070b] py-1.5 pl-8 pr-3 text-xs text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRevealPhones((prev) => !prev)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#b2b8cc] transition-colors hover:bg-white/[0.04] hover:text-[#f3f4f8] whitespace-nowrap shrink-0"
          >
            {revealPhones ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            {revealPhones ? 'Mask phones' : 'Show phones'}
          </button>

          {!compact && filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#b2b8cc] transition-colors hover:bg-white/[0.04] hover:text-[#f3f4f8] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download CSV
            </button>
          )}

          {compact && onViewAll && transactions.length > 0 && (
            <button
              type="button"
              onClick={onViewAll}
              className="inline-flex min-h-[34px] items-center rounded-md px-3 py-1.5 text-xs font-medium text-[#22d3ee] transition-colors hover:bg-white/[0.04] whitespace-nowrap shrink-0"
            >
              View all ({transactions.length})
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="border-b border-white/[0.08] px-5 py-3 text-xs text-[#f87171]">
          {error}
        </div>
      )}

      {loading && transactions.length === 0 ? (
        <div className="divide-y divide-white/[0.06] px-5">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="grid grid-cols-6 gap-4 py-3.5">
              <div className="h-3.5 rounded bg-white/[0.06]" />
              <div className="h-3.5 rounded bg-white/[0.06]" />
              <div className="h-3.5 rounded bg-white/[0.06]" />
              <div className="h-3.5 rounded bg-white/[0.06]" />
              <div className="h-3.5 rounded bg-white/[0.06]" />
              <div className="h-3.5 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#f3f4f8]">
            {transactions.length === 0 ? 'No transactions recorded yet' : 'No matching transactions'}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#8890a8]">
            {transactions.length === 0
              ? 'Once a client sends a request to POST /api/payments/stk-push, each prompt and its Safaricom callback will appear here with fee totals.'
              : 'Adjust your status filter or search term to see other stored records.'}
          </p>
          {transactions.length === 0 && (
            <button
              type="button"
              onClick={onOpenStkPush}
              className="mt-4 inline-flex min-h-[38px] items-center justify-center rounded-md bg-[#8b5cf6] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#7c3aed] whitespace-nowrap"
            >
              Open STK Push &amp; lookup
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#0a0b11] text-[#8890a8]">
                <th className="px-5 py-3 font-medium">Time (EAT)</th>
                <th className="px-4 py-3 font-medium">Checkout ID</th>
                <th className="px-4 py-3 font-medium">Phone</th>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 text-right font-medium">Base</th>
                <th className="px-4 py-3 text-right font-medium">{FEE_RECIPIENT_LABEL}</th>
                <th className="px-4 py-3 text-right font-medium">Charged</th>
                <th className="px-4 py-3 font-medium">Receipt</th>
                <th className="px-5 py-3 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map((tx) => {
                const displayPhone = revealPhones ? tx.phone : tx.maskedPhone ?? maskPhone(tx.phone);
                return (
                  <tr
                    key={tx.checkoutRequestId}
                    onClick={() => onSelect(tx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(tx);
                      }
                    }}
                    tabIndex={0}
                    className="cursor-pointer transition-colors hover:bg-[#131520] focus:bg-[#131520] focus:outline-none"
                  >
                    <td className="px-5 py-3 font-mono text-[11px] text-[#b2b8cc] tabular-nums whitespace-nowrap">
                      {formatNairobiDateTime(tx.createdAt)}
                    </td>
                    <td className="max-w-[170px] truncate px-4 py-3 font-mono text-[11px] text-[#f3f4f8]">
                      {tx.checkoutRequestId}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#b2b8cc] tabular-nums whitespace-nowrap">
                      {displayPhone}
                    </td>
                    <td className="max-w-[130px] truncate px-4 py-3 text-[#b2b8cc]">
                      {tx.accountReference}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#b2b8cc] tabular-nums whitespace-nowrap">
                      {formatKes(tx.baseAmount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#22d3ee] tabular-nums whitespace-nowrap">
                      {formatKes(tx.fee)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-[#f3f4f8] tabular-nums whitespace-nowrap">
                      {formatKes(tx.amountCharged, 0)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#b2b8cc] whitespace-nowrap">
                      {tx.mpesaReceiptNumber ?? '—'}
                    </td>
                    <td className={`px-5 py-3 text-right font-medium whitespace-nowrap ${STATUS_CLASS[tx.status]}`}>
                      {STATUS_LABEL[tx.status]}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
