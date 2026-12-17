import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import {
  FEE_RECIPIENT_LABEL,
  MAX_AMOUNT_KES,
  MIN_AMOUNT_KES,
  calculateTieredFee,
  formatKes,
  normalizeKenyanPhone,
} from '../../shared/fees.ts';
import { ApiError, formatNairobiDateTime, lookupTransactionStatus, submitStkPush } from '../lib/api.ts';
import type { PublicStatusResponse, StkPushResponse, TransactionRecord } from '../types/gateway.ts';

interface StkPushConsoleProps {
  status: PublicStatusResponse | null;
  token: string | null;
  onTransactionCreated: () => void;
}

export function StkPushConsole({ status, token, onTransactionCreated }: StkPushConsoleProps) {
  const [phone, setPhone] = useState('0712345678');
  const [amount, setAmount] = useState('500');
  const [accountReference, setAccountReference] = useState('XMARKETS');
  const [transactionDesc, setTransactionDesc] = useState('Atherax Pay');
  const [sending, setSending] = useState(false);
  const [responseState, setResponseState] = useState<{ status: number; data: StkPushResponse } | null>(null);

  const [lookupId, setLookupId] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState<TransactionRecord | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const parsedAmount = Number(amount);
  const amountValid = Number.isFinite(parsedAmount) && parsedAmount >= MIN_AMOUNT_KES && parsedAmount <= MAX_AMOUNT_KES;
  const normalizedPhone = useMemo(() => normalizeKenyanPhone(phone), [phone]);
  const preview = useMemo(() => (amountValid ? calculateTieredFee(parsedAmount) : null), [amountValid, parsedAmount]);

  async function handleSendStk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!amountValid) return;

    setSending(true);
    setResponseState(null);
    try {
      const result = await submitStkPush(
        {
          phone,
          amount: parsedAmount,
          accountReference: accountReference.trim() || 'XMARKETS',
          transactionDesc: transactionDesc.trim() || 'Atherax Pay',
        },
        token,
      );
      setResponseState(result);
      if (result.data.checkoutRequestId) {
        setLookupId(result.data.checkoutRequestId);
        onTransactionCreated();
      }
    } catch {
      setResponseState({ status: 0, data: { error: 'Network error while contacting backend.' } });
    } finally {
      setSending(false);
    }
  }

  async function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = lookupId.trim();
    if (!id) return;

    setLookingUp(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const tx = await lookupTransactionStatus(id, token);
      setLookupResult(tx);
    } catch (err) {
      setLookupError(err instanceof ApiError ? err.message : 'Unable to fetch transaction status.');
    } finally {
      setLookingUp(false);
    }
  }

  const credentialsReady = status?.credentials.allRequiredConfigured ?? false;
  const requiresAuthToSend = Boolean(status?.credentials.paymentApiKey && !token);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="lg:col-span-7 rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[#f3f4f8]">Initiate STK Push</h2>
            <span className="font-mono text-xs text-[#22d3ee]">POST /api/payments/stk-push</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#b2b8cc]">
            Phone numbers are normalized server-side to <span className="font-mono text-[#f3f4f8]">2547XXXXXXXX</span> or{' '}
            <span className="font-mono text-[#f3f4f8]">2541XXXXXXXX</span>. The tiered fee-on-top is computed on the server before calling Safaricom Daraja.
          </p>

          {!credentialsReady && status && (
            <p className="mt-4 rounded-md border border-[#fbbf24]/30 bg-[#fbbf24]/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-[#fbbf24]">
              Daraja secrets missing ({status.credentials.missingRequired.join(', ')}). Submitting will validate inputs and return the calculated fee preview with HTTP 503 until keys are added in Settings -&gt; Secrets.
            </p>
          )}

          {requiresAuthToSend && (
            <p className="mt-4 rounded-md border border-[#8b5cf6]/35 bg-[#8b5cf6]/[0.08] px-3.5 py-2.5 text-xs text-[#c4b5fd]">
              PAYMENT_API_KEY is enabled on this server. Sign in as admin to dispatch an STK Push from this browser.
            </p>
          )}

          <form onSubmit={handleSendStk} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="stk-phone" className="block text-xs font-medium text-[#b2b8cc]">
                Customer phone number
              </label>
              <input
                id="stk-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0712345678 or 254712345678"
                className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 font-mono text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
                required
              />
              <p className="mt-1 text-[11px] text-[#8890a8]">
                {normalizedPhone ? (
                  <>
                    Normalized: <span className="font-mono text-[#34d399]">{normalizedPhone}</span>
                  </>
                ) : (
                  <span className="text-[#f87171]">Enter a valid 07, 01, or 254 number.</span>
                )}
              </p>
            </div>

            <div>
              <label htmlFor="stk-amount" className="block text-xs font-medium text-[#b2b8cc]">
                Base amount (KES)
              </label>
              <input
                id="stk-amount"
                type="number"
                inputMode="decimal"
                min={MIN_AMOUNT_KES}
                max={MAX_AMOUNT_KES}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 font-mono text-sm text-[#f3f4f8] tabular-nums placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
                required
              />
              <p className="mt-1 text-[11px] text-[#8890a8]">
                Range: KES 1 – KES 250,000 (fee added on top)
              </p>
            </div>

            <div>
              <label htmlFor="stk-ref" className="block text-xs font-medium text-[#b2b8cc]">
                Account reference (max 12 sent to Daraja)
              </label>
              <input
                id="stk-ref"
                type="text"
                maxLength={64}
                value={accountReference}
                onChange={(e) => setAccountReference(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="stk-desc" className="block text-xs font-medium text-[#b2b8cc]">
                Transaction description (max 13 sent to Daraja)
              </label>
              <input
                id="stk-desc"
                type="text"
                maxLength={100}
                value={transactionDesc}
                onChange={(e) => setTransactionDesc(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 pt-2">
              <span className="text-xs text-[#8890a8]">
                {status?.env === 'production'
                  ? 'Live production endpoint active when Daraja secrets are set.'
                  : 'Sandbox endpoint active.'}
              </span>
              <button
                type="submit"
                disabled={sending || !amountValid || !normalizedPhone || requiresAuthToSend}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#8b5cf6] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#7c3aed] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {sending ? 'Sending request…' : 'Send STK Push'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>

          {responseState && (
            <div className="mt-6 border-t border-white/[0.08] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#b2b8cc]">Server response</span>
                <span
                  className={`font-mono font-medium ${
                    responseState.status >= 200 && responseState.status < 300
                      ? 'text-[#34d399]'
                      : 'text-[#f87171]'
                  }`}
                >
                  HTTP {responseState.status || 'ERR'}
                </span>
              </div>
              <pre className="mt-2 max-h-60 overflow-auto rounded-md border border-white/[0.08] bg-[#07070b] p-3.5 font-mono text-[11px] leading-relaxed text-[#b2b8cc]">
                {JSON.stringify(responseState.data, null, 2)}
              </pre>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
          <div>
            <h2 className="text-base font-semibold text-[#f3f4f8]">Charge preview</h2>
            <p className="mt-1.5 text-xs text-[#b2b8cc]">
              Mirrors the exact server-side tiered fee calculation applied on submission.
            </p>

            {preview ? (
              <dl className="mt-5 divide-y divide-white/[0.07] text-sm">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-xs text-[#8890a8]">Applied tier</dt>
                  <dd className="text-xs font-medium text-[#f3f4f8]">
                    {preview.tierLabel} ({preview.feePercent})
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-xs text-[#8890a8]">Base amount</dt>
                  <dd className="font-mono text-[#f3f4f8] tabular-nums">{formatKes(preview.baseAmount)}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-xs text-[#8890a8]">{FEE_RECIPIENT_LABEL}</dt>
                  <dd className="font-mono text-[#22d3ee] tabular-nums">{formatKes(preview.fee)}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-xs text-[#8890a8]">Exact total</dt>
                  <dd className="font-mono text-[#b2b8cc] tabular-nums">{formatKes(preview.exactTotal)}</dd>
                </div>
                <div className="flex items-baseline justify-between pt-4">
                  <dt className="text-sm font-medium text-[#f3f4f8]">Total charged via M-Pesa</dt>
                  <dd className="font-mono text-2xl font-semibold text-[#f3f4f8] tabular-nums">
                    {formatKes(preview.amountCharged, 0)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-6 text-xs text-[#8890a8]">
                Enter an amount between KES 1 and KES 250,000 to compute the fee breakdown.
              </p>
            )}
          </div>

          <div className="mt-6 border-t border-white/[0.08] pt-4 text-[11px] leading-relaxed text-[#8890a8]">
            Safaricom STK Push requires whole-shilling integers for <span className="font-mono text-[#b2b8cc]">Amount</span>, so fractional totals are rounded to the nearest KES (minimum 1). Both the exact fee and rounded charge are saved in the ledger.
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-[#f3f4f8]">Transaction status lookup</h2>
          <span className="font-mono text-xs text-[#22d3ee]">GET /api/payments/status/:checkoutRequestId</span>
        </div>

        <form onSubmit={handleLookup} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8890a8]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder="ws_CO_17122026123045123706555747"
              aria-label="CheckoutRequestID"
              className="w-full rounded-md border border-white/[0.12] bg-[#07070b] py-2.5 pl-10 pr-3.5 font-mono text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={lookingUp || !lookupId.trim()}
            className="inline-flex min-h-[42px] items-center justify-center rounded-md border border-white/[0.14] bg-[#131520] px-5 py-2 text-sm font-medium text-[#f3f4f8] transition-colors hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {lookingUp ? 'Checking…' : 'Check status'}
          </button>
        </form>

        {lookupError && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#f87171]">
            {lookupError}
          </p>
        )}

        {lookupResult && (
          <dl className="mt-5 grid grid-cols-1 gap-x-8 gap-y-3 border-t border-white/[0.08] pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-[#8890a8]">Status</dt>
              <dd
                className={`mt-0.5 font-medium capitalize ${
                  lookupResult.status === 'completed'
                    ? 'text-[#34d399]'
                    : lookupResult.status === 'pending'
                      ? 'text-[#fbbf24]'
                      : 'text-[#f87171]'
                }`}
              >
                {lookupResult.status}
              </dd>
            </div>
            <div>
              <dt className="text-[#8890a8]">Phone</dt>
              <dd className="mt-0.5 font-mono text-[#f3f4f8] tabular-nums">{lookupResult.phone}</dd>
            </div>
            <div>
              <dt className="text-[#8890a8]">Base / {FEE_RECIPIENT_LABEL}</dt>
              <dd className="mt-0.5 font-mono text-[#f3f4f8] tabular-nums">
                {formatKes(lookupResult.baseAmount)} / <span className="text-[#22d3ee]">{formatKes(lookupResult.fee)}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[#8890a8]">Receipt / Updated</dt>
              <dd className="mt-0.5 font-mono text-[#f3f4f8] tabular-nums">
                {lookupResult.mpesaReceiptNumber ?? '—'} · {formatNairobiDateTime(lookupResult.updatedAt)}
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
