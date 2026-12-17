import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { PublicStatusResponse } from '../types/gateway.ts';

interface EndpointsViewProps {
  status: PublicStatusResponse | null;
}

export function EndpointsView({ status }: EndpointsViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const origin = status?.publicOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const endpoints = status?.endpoints ?? [];

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  const stkCurl = `curl -X POST "${origin}/api/payments/stk-push" \\
  -H "Content-Type: application/json"${status?.credentials.paymentApiKey ? ' \\\n  -H "X-API-Key: <YOUR_PAYMENT_API_KEY>"' : ''} \\
  -d '{"phone":"0706555747","amount":500,"accountReference":"XMARKETS","transactionDesc":"Atherax Pay"}'`;

  const statusCurl = `curl "${origin}/api/payments/status/<CHECKOUT_REQUEST_ID>"`;

  const nextSteps = [
    {
      number: '01',
      title: 'Add Daraja secrets in Settings -> Secrets',
      detail:
        'Set MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, and MPESA_PASSKEY in the server Secrets panel so live keys never live in source files. If you previously shared keys in chat, regenerate them in the Safaricom Daraja portal first.',
    },
    {
      number: '02',
      title: 'Set optional hardening secrets',
      detail:
        'Add ADMIN_PASSCODE to lock the admin overview with a secret passcode, MPESA_CALLBACK_TOKEN to verify Safaricom callbacks automatically via query token, and PAYMENT_API_KEY once your Android app sends X-API-Key.',
    },
    {
      number: '03',
      title: 'Deploy and verify the public HTTPS callback URL',
      detail: `Safaricom requires a publicly reachable HTTPS callback URL. After publishing, confirm ${origin}/api/payments/callback is reachable (or set MPESA_CALLBACK_URL explicitly in Secrets).`,
    },
    {
      number: '04',
      title: 'Point the Android app to this base URL',
      detail: `Configure com.aistudio.xmarkets.kmpqzx to send requests to ${origin}. Test GET /health first, then run a small live STK Push (e.g., KES 1) to verify the prompt and callback update.`,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#0d0e15]">
        <div className="border-b border-white/[0.08] px-6 py-4">
          <h2 className="text-base font-semibold text-[#f3f4f8]">Active API endpoints</h2>
          <p className="mt-1 text-xs text-[#b2b8cc]">
            Base origin: <span className="font-mono text-[#f3f4f8]">{origin || 'Resolving…'}</span> · CORS enabled for mobile and web clients.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#0a0b11] text-[#8890a8]">
                <th className="px-6 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Route</th>
                <th className="px-4 py-3 font-medium">Access</th>
                <th className="px-4 py-3 font-medium">Behavior</th>
                <th className="px-6 py-3 text-right font-medium">Copy URL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {endpoints.map((ep) => {
                const fullUrl = `${origin}${ep.path}`;
                const copied = copiedKey === ep.path;
                return (
                  <tr key={ep.path} className="hover:bg-[#131520]">
                    <td
                      className={`px-6 py-3.5 font-mono font-semibold whitespace-nowrap ${
                        ep.method === 'GET' ? 'text-[#22d3ee]' : 'text-[#c4b5fd]'
                      }`}
                    >
                      {ep.method}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[#f3f4f8] whitespace-nowrap">{ep.path}</td>
                    <td className="px-4 py-3.5 text-[#b2b8cc] whitespace-nowrap">{ep.access}</td>
                    <td className="px-4 py-3.5 text-[#b2b8cc]">{ep.summary}</td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => copyText(ep.path, fullUrl)}
                        aria-label={`Copy ${ep.path}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 py-1 text-[11px] font-medium text-[#b2b8cc] transition-colors hover:bg-white/[0.05] hover:text-[#f3f4f8] whitespace-nowrap"
                      >
                        {copied ? <Check className="h-3 w-3 text-[#34d399]" /> : <Copy className="h-3 w-3" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#f3f4f8]">Sample STK Push request</h3>
            <button
              type="button"
              onClick={() => copyText('stk-curl', stkCurl)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22d3ee] hover:underline whitespace-nowrap"
            >
              {copiedKey === 'stk-curl' ? 'Copied' : 'Copy snippet'}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-md border border-white/[0.08] bg-[#07070b] p-4 font-mono text-[11px] leading-relaxed text-[#b2b8cc]">
            {stkCurl}
          </pre>
        </section>

        <section className="rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#f3f4f8]">Sample status check</h3>
            <button
              type="button"
              onClick={() => copyText('status-curl', statusCurl)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22d3ee] hover:underline whitespace-nowrap"
            >
              {copiedKey === 'status-curl' ? 'Copied' : 'Copy snippet'}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-md border border-white/[0.08] bg-[#07070b] p-4 font-mono text-[11px] leading-relaxed text-[#b2b8cc]">
            {statusCurl}
          </pre>
          <p className="mt-3 text-xs leading-relaxed text-[#8890a8]">
            For the admin overview endpoint, send <span className="font-mono text-[#b2b8cc]">Authorization: Bearer &lt;session-token&gt;</span> or <span className="font-mono text-[#b2b8cc]">X-Admin-Key: &lt;ADMIN_PASSCODE&gt;</span> when configured.
          </p>
        </section>
      </div>

      <section className="rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6">
        <h2 className="text-base font-semibold text-[#f3f4f8]">What to do next</h2>
        <ol className="mt-4 divide-y divide-white/[0.07]">
          {nextSteps.map((step) => (
            <li key={step.number} className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-12 sm:gap-4">
              <div className="sm:col-span-4 flex items-baseline gap-3">
                <span className="font-mono text-xs font-medium text-[#c4b5fd] tabular-nums">
                  {step.number}.
                </span>
                <span className="text-sm font-medium text-[#f3f4f8]">{step.title}</span>
              </div>
              <p className="sm:col-span-8 text-xs leading-relaxed text-[#b2b8cc]">{step.detail}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
