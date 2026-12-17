/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Menu,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  APP_PACKAGE_ID,
  FEE_RECIPIENT_LABEL,
  FEE_TIERS,
  MAX_AMOUNT_KES,
  MIN_AMOUNT_KES,
  calculateTieredFee,
  formatKes,
} from '../shared/fees.ts';
import { AdminAuthPanel } from './components/AdminAuthPanel.tsx';
import { EndpointsView } from './components/EndpointsView.tsx';
import { StkPushConsole } from './components/StkPushConsole.tsx';
import { TransactionDrawer } from './components/TransactionDrawer.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { WebhooksView } from './components/WebhooksView.tsx';
import {
  ApiError,
  fetchAdminOverview,
  fetchHealth,
  fetchPublicStatus,
  fetchWebhookLogs,
  formatNairobiDateTime,
  logoutAdmin,
} from './lib/api.ts';
import type {
  AdminAuthMode,
  AdminOverviewResponse,
  HealthResponse,
  NavSection,
  PublicStatusResponse,
  TransactionRecord,
  WebhookLogRecord,
} from './types/gateway.ts';

const NAV_ITEMS: ReadonlyArray<{ id: NavSection; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'stk-push', label: 'STK Push & Fees' },
  { id: 'endpoints', label: 'Endpoints' },
  { id: 'webhooks', label: 'Webhook Logs' },
];

const SECTION_TITLE: Record<NavSection, string> = {
  overview: 'Gateway Overview',
  transactions: 'Transactions',
  'stk-push': 'STK Push & Fees',
  endpoints: 'Endpoints & Setup',
  webhooks: 'Webhook Logs',
};

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="5.25" fill="#0d0e15" stroke="#2c2f42" strokeWidth="1.5" />
      <path d="M6.5 17L12 6.2L17.5 17" stroke="#c4b5fd" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.9 13.4H15.1" stroke="#22d3ee" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Admin session token lives strictly in React memory (never localStorage or sessionStorage).
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLatencyMs, setHealthLatencyMs] = useState<number | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [status, setStatus] = useState<PublicStatusResponse | null>(null);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookLogRecord[]>([]);

  const [loadingPublic, setLoadingPublic] = useState(true);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [estimatorInput, setEstimatorInput] = useState('500');

  const authAnchorRef = useRef<HTMLDivElement | null>(null);

  const loadGatewayState = useCallback(
    async (tokenOverride?: string | null, showSpinner = false) => {
      const effectiveToken = tokenOverride === undefined ? adminToken : tokenOverride;
      if (showSpinner) {
        setRefreshing(true);
      }

      const [healthRes, statusRes] = await Promise.allSettled([
        fetchHealth(),
        fetchPublicStatus(effectiveToken),
      ]);

      if (healthRes.status === 'fulfilled') {
        setHealth(healthRes.value.data);
        setHealthLatencyMs(healthRes.value.latencyMs);
        setHealthError(null);
      } else {
        setHealth(null);
        setHealthLatencyMs(null);
        setHealthError('Health endpoint unreachable.');
      }

      if (statusRes.status === 'fulfilled') {
        setStatus(statusRes.value);
      }

      setLoadingPublic(false);

      if (effectiveToken) {
        setLoadingAdmin(true);
        setAdminError(null);
        const [overviewRes, webhookRes] = await Promise.allSettled([
          fetchAdminOverview(effectiveToken),
          fetchWebhookLogs(effectiveToken),
        ]);

        if (overviewRes.status === 'fulfilled') {
          setOverview(overviewRes.value);
        } else {
          const reason = overviewRes.reason;
          if (reason instanceof ApiError && reason.status === 401) {
            setAdminToken(null);
            setOverview(null);
            setWebhooks([]);
          } else {
            setAdminError(reason instanceof ApiError ? reason.message : 'Unable to load admin overview.');
          }
        }

        if (webhookRes.status === 'fulfilled') {
          setWebhooks(webhookRes.value);
        }

        setLoadingAdmin(false);
      }

      if (showSpinner) {
        setRefreshing(false);
      }
    },
    [adminToken],
  );

  useEffect(() => {
    void loadGatewayState(null, false);
    // Run once on initial mount; subsequent refreshes use the current token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCopy(key: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard unavailable in this browsing context.
    }
  }

  function handleAuthenticated(token: string, nextMode: AdminAuthMode) {
    setAdminToken(token);
    setStatus((prev) => (prev ? { ...prev, adminAuth: nextMode, authenticated: true } : prev));
    void loadGatewayState(token, true);
  }

  async function handleSignOut() {
    const token = adminToken;
    setAdminToken(null);
    setOverview(null);
    setWebhooks([]);
    setSelectedTx(null);
    if (token) {
      try {
        await logoutAdmin(token);
      } catch {
        // Ignore network errors during logout.
      }
    }
    void loadGatewayState(null, false);
  }

  function handleJumpToAuth() {
    if (activeNav !== 'overview' && activeNav !== 'transactions' && activeNav !== 'webhooks') {
      setActiveNav('overview');
    }
    window.setTimeout(() => {
      authAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const input = document.getElementById('admin-password');
      if (input instanceof HTMLInputElement) {
        input.focus();
      }
    }, 60);
  }

  function selectNav(next: NavSection) {
    setActiveNav(next);
    setMobileNavOpen(false);
  }

  const estimatorValue = Number(estimatorInput);
  const estimatorValid =
    Number.isFinite(estimatorValue) && estimatorValue >= MIN_AMOUNT_KES && estimatorValue <= MAX_AMOUNT_KES;
  const estimatorBreakdown = useMemo(
    () => (estimatorValid ? calculateTieredFee(estimatorValue) : null),
    [estimatorValid, estimatorValue],
  );

  const isHealthy = health?.status === 'ok';
  const envLabel = (health?.env ?? status?.env ?? 'production') === 'sandbox' ? 'Sandbox' : 'Production';
  const shortCode = overview?.shortCode ?? status?.shortCode ?? '6080569';
  const partyB = overview?.partyB ?? status?.partyB ?? '7423034';
  const transactionType = overview?.transactionType ?? status?.transactionType ?? 'CustomerBuyGoodsOnline';
  const feeLabel = overview?.feeRecipientLabel ?? status?.feeRecipientLabel ?? FEE_RECIPIENT_LABEL;
  const darajaHost = (overview?.darajaBaseUrl ?? status?.darajaBaseUrl ?? 'https://api.safaricom.co.ke').replace(
    /^https?:\/\//,
    '',
  );
  const callbackUrl = overview?.callbackUrl ?? status?.callbackUrl ?? '';
  const transactionCount = overview?.transactionCount ?? status?.transactionCount ?? 0;
  const completedCount = overview?.completedCount ?? status?.completedCount ?? 0;
  const pendingCount = overview?.pendingCount ?? status?.pendingCount ?? 0;
  const failedCount = overview?.failedCount ?? status?.failedCount ?? 0;
  const completedFeesTotal = overview?.completedFeesTotal ?? status?.completedFeesTotal ?? 0;
  const completedVolumeTotal = overview?.completedVolumeTotal ?? status?.completedVolumeTotal ?? 0;
  const credentials = overview?.credentials ?? status?.credentials ?? null;
  const authMode: AdminAuthMode = status?.adminAuth ?? { configured: false, source: 'unclaimed' };
  const isAuthenticated = Boolean(adminToken);
  const activeEndpoints = overview?.endpoints ?? status?.endpoints ?? [];
  const publicOrigin =
    overview?.publicOrigin ?? status?.publicOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '');

  const secretReadinessRows = credentials
    ? [
        { name: 'MPESA_CONSUMER_KEY', ready: credentials.consumerKey, required: true },
        { name: 'MPESA_CONSUMER_SECRET', ready: credentials.consumerSecret, required: true },
        { name: 'MPESA_PASSKEY', ready: credentials.passkey, required: true },
        { name: 'MPESA_CALLBACK_TOKEN', ready: credentials.callbackToken, required: false },
        { name: 'PAYMENT_API_KEY', ready: credentials.paymentApiKey, required: false },
        { name: 'ADMIN_PASSCODE', ready: credentials.adminPasscodeEnv, required: false },
      ]
    : [];

  return (
    <div className="min-h-screen bg-[#07070b] text-[#f3f4f8]">
      <div className="h-[1px] w-full bg-gradient-to-r from-[#8b5cf6] via-[#22d3ee]/70 to-transparent" aria-hidden="true" />

      <div className="flex min-h-[calc(100vh-1px)]">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.08] lg:bg-[#0a0b11]">
          <div className="flex h-16 items-center gap-3 border-b border-white/[0.08] px-6">
            <BrandMark />
            <span className="font-display text-[15px] font-semibold tracking-tight text-[#f3f4f8] whitespace-nowrap">
              Atherax Pay
            </span>
          </div>

          <nav aria-label="Primary" className="flex-1 space-y-1 px-3 py-5">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full min-h-[40px] items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#8b5cf6]/[0.14] text-[#f3f4f8]'
                      : 'text-[#b2b8cc] hover:bg-white/[0.04] hover:text-[#f3f4f8]'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'transactions' && transactionCount > 0 && (
                    <span className="font-mono text-xs text-[#8890a8] tabular-nums">{transactionCount}</span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="border-t border-white/[0.08] px-6 py-5 text-xs">
            <p className="font-medium text-[#f3f4f8]">XMARKETS Merchant</p>
            <dl className="mt-2.5 space-y-1.5 text-[#8890a8]">
              <div className="flex items-center justify-between gap-2">
                <dt>Shortcode</dt>
                <dd className="font-mono text-[#b2b8cc] tabular-nums">{shortCode}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt>Till (Party B)</dt>
                <dd className="font-mono text-[#b2b8cc] tabular-nums">{partyB}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-[#22d3ee]">{feeLabel}</p>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-black/70"
            />
            <aside className="relative z-10 flex w-64 max-w-[82vw] flex-col border-r border-white/[0.08] bg-[#0a0b11]">
              <div className="flex h-16 items-center justify-between border-b border-white/[0.08] px-5">
                <div className="flex items-center gap-2.5">
                  <BrandMark />
                  <span className="font-display text-[15px] font-semibold text-[#f3f4f8] whitespace-nowrap">
                    Atherax Pay
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close menu"
                  className="flex h-10 w-10 items-center justify-center rounded-md text-[#b2b8cc] hover:bg-white/[0.06] hover:text-[#f3f4f8]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav aria-label="Mobile primary" className="flex-1 space-y-1 px-3 py-4">
                {NAV_ITEMS.map((item) => {
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectNav(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full min-h-[44px] items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#8b5cf6]/[0.14] text-[#f3f4f8]'
                          : 'text-[#b2b8cc] hover:bg-white/[0.04] hover:text-[#f3f4f8]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.id === 'transactions' && transactionCount > 0 && (
                        <span className="font-mono text-xs text-[#8890a8] tabular-nums">{transactionCount}</span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="border-t border-white/[0.08] px-5 py-4 text-xs text-[#8890a8]">
                <p className="font-mono text-[#b2b8cc] tabular-nums">
                  {shortCode} · Till {partyB}
                </p>
                <p className="mt-1 text-[11px] text-[#22d3ee]">{feeLabel}</p>
              </div>
            </aside>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#07070b]/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-white/[0.1] text-[#b2b8cc] hover:bg-white/[0.05] hover:text-[#f3f4f8] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="hidden text-[#8890a8] sm:inline whitespace-nowrap">XMARKETS</span>
                <span className="hidden text-[#8890a8] sm:inline" aria-hidden="true">/</span>
                <span className="truncate font-medium text-[#f3f4f8]">
                  {SECTION_TITLE[activeNav]}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadGatewayState(undefined, true)}
                disabled={refreshing}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-white/[0.12] px-3.5 py-1.5 text-xs font-medium text-[#f3f4f8] transition-colors hover:bg-white/[0.05] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>

              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex min-h-[36px] items-center rounded-md bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-[#f3f4f8] transition-colors hover:bg-white/[0.14] whitespace-nowrap shrink-0"
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleJumpToAuth}
                  className="inline-flex min-h-[36px] items-center rounded-md bg-[#8b5cf6] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#7c3aed] whitespace-nowrap shrink-0"
                >
                  {authMode.configured ? 'Admin sign in' : 'Set admin password'}
                </button>
              )}
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
            {/* Page Heading */}
            <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#f3f4f8] sm:text-[28px]">
                  {activeNav === 'overview' ? 'XMARKETS / Atherax Pay' : SECTION_TITLE[activeNav]}
                </h1>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#b2b8cc]">
                  <span className="font-mono text-[#c4b5fd]">{status?.appId ?? APP_PACKAGE_ID}</span>
                  <span aria-hidden="true" className="text-[#8890a8]">·</span>
                  <span>{envLabel}</span>
                  <span aria-hidden="true" className="text-[#8890a8]">·</span>
                  <span className="font-mono">{transactionType}</span>
                  <span aria-hidden="true" className="text-[#8890a8]">·</span>
                  <span className={isHealthy ? 'text-[#34d399]' : healthError ? 'text-[#f87171]' : 'text-[#b2b8cc]'}>
                    {loadingPublic ? 'Checking server…' : isHealthy ? 'Operational' : 'Unreachable'}
                  </span>
                </p>
              </div>
              {status?.serverTime && (
                <p className="font-mono text-[11px] text-[#8890a8] tabular-nums whitespace-nowrap">
                  Synced {formatNairobiDateTime(status.serverTime)} EAT
                </p>
              )}
            </div>

            {/* OVERVIEW */}
            {activeNav === 'overview' && (
              <div className="space-y-8">
                {/* 4-Column Flat KPI Strip */}
                <section
                  aria-label="Gateway summary"
                  className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#0d0e15] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
                >
                  <div className="p-5 sm:border-b sm:border-white/[0.08] sm:odd:border-r lg:border-b-0 lg:odd:border-r-0">
                    <p className="text-xs text-[#8890a8]">Server status</p>
                    <p
                      className={`mt-2 font-display text-xl font-semibold ${
                        isHealthy ? 'text-[#34d399]' : healthError ? 'text-[#f87171]' : 'text-[#f3f4f8]'
                      }`}
                    >
                      {loadingPublic ? '—' : isHealthy ? 'Operational' : 'Unavailable'}
                    </p>
                    <p className="mt-1.5 font-mono text-[11px] text-[#b2b8cc] tabular-nums">
                      {isHealthy
                        ? `${health.env} · /health ${healthLatencyMs} ms`
                        : healthError ?? 'Checking /health'}
                    </p>
                  </div>

                  <div className="p-5 sm:border-b sm:border-white/[0.08] lg:border-b-0">
                    <p className="text-xs text-[#8890a8]">Transactions</p>
                    <p className="mt-2 font-mono text-xl font-semibold text-[#f3f4f8] tabular-nums">
                      {transactionCount.toLocaleString('en-KE')}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#b2b8cc] tabular-nums">
                      {completedCount} completed · {pendingCount} pending · {failedCount} failed
                    </p>
                  </div>

                  <div className="p-5 sm:odd:border-r sm:odd:border-white/[0.08] lg:odd:border-r-0">
                    <p className="text-xs text-[#8890a8]">Completed fees</p>
                    <p className="mt-2 font-mono text-xl font-semibold text-[#22d3ee] tabular-nums">
                      {formatKes(completedFeesTotal)}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#b2b8cc] tabular-nums">
                      {feeLabel} · {formatKes(completedVolumeTotal)} base
                    </p>
                  </div>

                  <div className="p-5">
                    <p className="text-xs text-[#8890a8]">Daraja credentials</p>
                    <p
                      className={`mt-2 font-display text-xl font-semibold tabular-nums ${
                        credentials?.allRequiredConfigured ? 'text-[#34d399]' : 'text-[#fbbf24]'
                      }`}
                    >
                      {credentials
                        ? credentials.allRequiredConfigured
                          ? 'Configured'
                          : `${credentials.readyCount} of ${credentials.requiredCount} set`
                        : '—'}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#b2b8cc]">
                      {credentials?.allRequiredConfigured ? (
                        'Loaded from server secrets'
                      ) : (
                        <button
                          type="button"
                          onClick={() => selectNav('endpoints')}
                          className="inline-flex items-center gap-1 text-[#c4b5fd] hover:underline"
                        >
                          Add keys in Settings -&gt; Secrets
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </p>
                  </div>
                </section>

                {/* 2-Column Split: Routing Configuration + Fee Schedule */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
                  <section className="lg:col-span-7 flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="text-base font-semibold text-[#f3f4f8]">Gateway configuration</h2>
                        <span className="font-mono text-xs text-[#8890a8]">Server-managed</span>
                      </div>

                      <dl className="mt-4 divide-y divide-white/[0.07] text-xs">
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="text-[#8890a8]">BusinessShortCode (Store / HO)</dt>
                          <dd className="font-mono text-sm font-medium text-[#f3f4f8] tabular-nums">{shortCode}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="text-[#8890a8]">PartyB (Till Number)</dt>
                          <dd className="font-mono text-sm font-medium text-[#f3f4f8] tabular-nums">{partyB}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="text-[#8890a8]">TransactionType</dt>
                          <dd className="font-mono text-[#f3f4f8]">{transactionType}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="text-[#8890a8]">Daraja API host</dt>
                          <dd className="font-mono text-[#b2b8cc]">{darajaHost}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="text-[#8890a8]">Fee display label</dt>
                          <dd className="font-medium text-[#22d3ee]">{feeLabel}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <dt className="shrink-0 text-[#8890a8]">Callback URL</dt>
                          <dd className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-mono text-[11px] text-[#f3f4f8]">
                              {callbackUrl || 'Pending host origin'}
                            </span>
                            {callbackUrl && (
                              <button
                                type="button"
                                onClick={() => void handleCopy('callback', callbackUrl)}
                                aria-label="Copy callback URL"
                                className="shrink-0 rounded p-1 text-[#8890a8] transition-colors hover:bg-white/[0.06] hover:text-[#f3f4f8]"
                              >
                                {copiedField === 'callback' ? (
                                  <Check className="h-3.5 w-3.5 text-[#34d399]" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {secretReadinessRows.length > 0 && (
                      <div className="mt-6 border-t border-white/[0.08] pt-4">
                        <p className="text-xs font-medium text-[#b2b8cc]">
                          Environment variable status (raw values are never exposed)
                        </p>
                        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
                          {secretReadinessRows.map((row) => (
                            <div key={row.name} className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[11px] text-[#b2b8cc]">{row.name}</span>
                              <span
                                className={`shrink-0 font-medium ${
                                  row.ready
                                    ? 'text-[#34d399]'
                                    : row.required
                                      ? 'text-[#fbbf24]'
                                      : 'text-[#8890a8]'
                                }`}
                              >
                                {row.ready ? 'Set' : row.required ? 'Missing' : 'Optional'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="lg:col-span-5 flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
                    <div>
                      <h2 className="text-base font-semibold text-[#f3f4f8]">Tiered fee-on-top</h2>
                      <p className="mt-1 text-xs text-[#b2b8cc]">
                        Calculated server-side on every STK Push and recorded as {feeLabel}.
                      </p>

                      <table className="mt-4 w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-white/[0.08] text-left text-[#8890a8]">
                            <th className="py-2 font-medium">Base amount</th>
                            <th className="py-2 text-right font-medium">Fee rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {(status?.feeTiers ?? FEE_TIERS).map((tier) => {
                            const highlighted = estimatorBreakdown?.tierId === tier.id;
                            return (
                              <tr key={tier.id} className={highlighted ? 'bg-[#131520]' : ''}>
                                <td className={`py-2.5 ${highlighted ? 'font-medium text-[#f3f4f8]' : 'text-[#b2b8cc]'}`}>
                                  {tier.rangeLabel}
                                </td>
                                <td
                                  className={`py-2.5 text-right font-mono tabular-nums ${
                                    highlighted ? 'font-semibold text-[#22d3ee]' : 'text-[#f3f4f8]'
                                  }`}
                                >
                                  {tier.percentLabel}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-6 border-t border-white/[0.08] pt-4">
                      <label htmlFor="quick-fee-amount" className="block text-xs font-medium text-[#b2b8cc]">
                        Quick estimate (KES)
                      </label>
                      <div className="mt-2 flex items-center gap-3">
                        <input
                          id="quick-fee-amount"
                          type="number"
                          inputMode="decimal"
                          min={MIN_AMOUNT_KES}
                          max={MAX_AMOUNT_KES}
                          step="1"
                          value={estimatorInput}
                          onChange={(e) => setEstimatorInput(e.target.value)}
                          className="w-32 rounded-md border border-white/[0.12] bg-[#07070b] px-3 py-2 font-mono text-sm text-[#f3f4f8] tabular-nums focus:border-[#8b5cf6] focus:outline-none"
                        />
                        {estimatorBreakdown ? (
                          <div className="min-w-0 flex-1 text-right text-xs">
                            <p className="font-mono text-[#22d3ee] tabular-nums">
                              +{formatKes(estimatorBreakdown.fee)} ({estimatorBreakdown.feePercent})
                            </p>
                            <p className="mt-0.5 font-mono font-semibold text-[#f3f4f8] tabular-nums">
                              Total {formatKes(estimatorBreakdown.amountCharged, 0)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-[#8890a8]">Enter 1 – 250,000</span>
                        )}
                      </div>
                    </div>
                  </section>
                </div>

                {/* Active Endpoints Compact List */}
                <section className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#0d0e15]">
                  <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
                    <h2 className="text-base font-semibold text-[#f3f4f8]">Active endpoints</h2>
                    <button
                      type="button"
                      onClick={() => selectNav('endpoints')}
                      className="text-xs font-medium text-[#c4b5fd] hover:underline whitespace-nowrap"
                    >
                      Snippets &amp; setup guide
                    </button>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {activeEndpoints.map((ep) => {
                      const fullUrl = `${publicOrigin}${ep.path}`;
                      return (
                        <div
                          key={ep.path}
                          className="flex flex-col gap-1.5 px-6 py-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`w-10 shrink-0 font-mono font-semibold ${
                                ep.method === 'GET' ? 'text-[#22d3ee]' : 'text-[#c4b5fd]'
                              }`}
                            >
                              {ep.method}
                            </span>
                            <span className="truncate font-mono text-[#f3f4f8]">{ep.path}</span>
                          </div>
                          <div className="flex items-center justify-between gap-4 sm:justify-end">
                            <span className="text-[#8890a8]">{ep.access}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopy(`ep-${ep.path}`, fullUrl)}
                              aria-label={`Copy full URL for ${ep.path}`}
                              className="inline-flex items-center gap-1 text-[#b2b8cc] transition-colors hover:text-[#f3f4f8] whitespace-nowrap"
                            >
                              {copiedField === `ep-${ep.path}` ? (
                                <Check className="h-3.5 w-3.5 text-[#34d399]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              {copiedField === `ep-${ep.path}` ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Recent Transactions (Protected by Admin Auth) */}
                <section ref={authAnchorRef} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-base font-semibold text-[#f3f4f8]">Recent transactions</h2>
                    <span className="text-xs text-[#8890a8]">
                      {isAuthenticated ? `Showing latest from /api/admin/overview` : 'Admin sign-in required for customer records'}
                    </span>
                  </div>

                  {isAuthenticated ? (
                    <TransactionsView
                      transactions={overview?.recentTransactions ?? []}
                      loading={loadingAdmin}
                      error={adminError}
                      compact
                      onSelect={setSelectedTx}
                      onOpenStkPush={() => selectNav('stk-push')}
                      onViewAll={() => selectNav('transactions')}
                    />
                  ) : (
                    <AdminAuthPanel authMode={authMode} onAuthenticated={handleAuthenticated} />
                  )}
                </section>
              </div>
            )}

            {/* TRANSACTIONS */}
            {activeNav === 'transactions' && (
              <div ref={authAnchorRef}>
                {isAuthenticated ? (
                  <TransactionsView
                    transactions={overview?.recentTransactions ?? []}
                    loading={loadingAdmin}
                    error={adminError}
                    onSelect={setSelectedTx}
                    onOpenStkPush={() => selectNav('stk-push')}
                  />
                ) : (
                  <AdminAuthPanel authMode={authMode} onAuthenticated={handleAuthenticated} />
                )}
              </div>
            )}

            {/* STK PUSH & FEES */}
            {activeNav === 'stk-push' && (
              <StkPushConsole
                status={status}
                token={adminToken}
                onTransactionCreated={() => void loadGatewayState(undefined, false)}
              />
            )}

            {/* ENDPOINTS */}
            {activeNav === 'endpoints' && <EndpointsView status={status} />}

            {/* WEBHOOK LOGS */}
            {activeNav === 'webhooks' && (
              <div ref={authAnchorRef}>
                {isAuthenticated ? (
                  <WebhooksView logs={webhooks} loading={loadingAdmin} error={adminError} />
                ) : (
                  <AdminAuthPanel
                    authMode={authMode}
                    heading="Sign in to inspect callback logs"
                    onAuthenticated={handleAuthenticated}
                  />
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      <TransactionDrawer transaction={selectedTx} onClose={() => setSelectedTx(null)} />
    </div>
  );
}
