import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { FEE_RECIPIENT_LABEL, formatKes } from '../../shared/fees.ts';
import { formatNairobiDateTime } from '../lib/api.ts';
import type { TransactionRecord } from '../types/gateway.ts';

interface TransactionDrawerProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
}

export function TransactionDrawer({ transaction, onClose }: TransactionDrawerProps) {
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!transaction) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [transaction, onClose]);

  if (!transaction) {
    return null;
  }

  async function copyCheckoutId() {
    if (!transaction) return;
    try {
      await navigator.clipboard.writeText(transaction.checkoutRequestId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  const statusColor =
    transaction.status === 'completed'
      ? 'text-[#34d399]'
      : transaction.status === 'pending'
        ? 'text-[#fbbf24]'
        : 'text-[#f87171]';

  const statusText =
    transaction.status === 'completed'
      ? 'Completed'
      : transaction.status === 'pending'
        ? 'Pending'
        : 'Failed';

  const details: Array<{ label: string; value: string; mono?: boolean; accent?: string }> = [
    { label: 'Status', value: statusText, accent: statusColor },
    { label: 'Customer phone', value: transaction.phone, mono: true },
    { label: 'Base amount', value: formatKes(transaction.baseAmount), mono: true },
    { label: `${FEE_RECIPIENT_LABEL} (${transaction.feePercent})`, value: formatKes(transaction.fee), mono: true, accent: 'text-[#22d3ee]' },
    { label: 'Exact total', value: formatKes(transaction.exactTotal), mono: true },
    { label: 'Charged via STK Push', value: formatKes(transaction.amountCharged, 0), mono: true },
    {
      label: 'Paid amount reported',
      value: transaction.paidAmount === null ? '—' : formatKes(transaction.paidAmount),
      mono: true,
    },
    { label: 'M-Pesa receipt', value: transaction.mpesaReceiptNumber ?? '—', mono: true },
    { label: 'Account reference', value: transaction.accountReference },
    { label: 'Description', value: transaction.transactionDesc },
    { label: 'MerchantRequestID', value: transaction.merchantRequestId || '—', mono: true },
    { label: 'Daraja timestamp', value: transaction.darajaTimestamp ?? '—', mono: true },
    { label: 'Shortcode / Till', value: `${transaction.shortCode ?? '6080569'} / ${transaction.partyB ?? '7423034'}`, mono: true },
    { label: 'Result code', value: transaction.resultCode === null ? '—' : String(transaction.resultCode), mono: true },
    { label: 'Result message', value: transaction.resultDesc ?? '—' },
    { label: 'Created (EAT)', value: formatNairobiDateTime(transaction.createdAt), mono: true },
    { label: 'Updated (EAT)', value: formatNairobiDateTime(transaction.updatedAt), mono: true },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Transaction details">
      <button
        type="button"
        aria-label="Close transaction details"
        onClick={onClose}
        className="fixed inset-0 bg-black/70"
      />
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-white/[0.1] bg-[#0a0b11]">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-6 py-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#f3f4f8]">Transaction record</h2>
            <div className="mt-1 flex items-center gap-2">
              <span className="truncate font-mono text-xs text-[#b2b8cc]">
                {transaction.checkoutRequestId}
              </span>
              <button
                type="button"
                onClick={copyCheckoutId}
                aria-label="Copy CheckoutRequestID"
                className="shrink-0 rounded p-1 text-[#8890a8] transition-colors hover:bg-white/[0.06] hover:text-[#f3f4f8]"
              >
                {copiedId ? <Check className="h-3.5 w-3.5 text-[#34d399]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.1] text-[#b2b8cc] transition-colors hover:bg-white/[0.06] hover:text-[#f3f4f8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <dl className="divide-y divide-white/[0.07] text-xs">
            {details.map((row) => (
              <div key={row.label} className="flex items-start justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-[#8890a8]">{row.label}</dt>
                <dd
                  className={`text-right break-all ${row.mono ? 'font-mono tabular-nums' : ''} ${
                    row.accent ?? 'text-[#f3f4f8]'
                  }`}
                >
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-6">
            <h3 className="text-xs font-medium text-[#b2b8cc]">Raw Safaricom callback payload</h3>
            {transaction.rawCallback ? (
              <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-white/[0.08] bg-[#07070b] p-3.5 font-mono text-[11px] leading-relaxed text-[#b2b8cc]">
                {typeof transaction.rawCallback === 'string'
                  ? transaction.rawCallback
                  : JSON.stringify(transaction.rawCallback, null, 2)}
              </pre>
            ) : (
              <p className="mt-2 rounded-md border border-white/[0.08] bg-[#07070b] px-3.5 py-3 text-xs text-[#8890a8]">
                No callback payload stored for this transaction yet.
              </p>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
