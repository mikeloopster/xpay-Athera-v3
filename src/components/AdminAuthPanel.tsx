import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { ApiError, loginAdmin, setupAdminPassword } from '../lib/api.ts';
import type { AdminAuthMode } from '../types/gateway.ts';

interface AdminAuthPanelProps {
  authMode: AdminAuthMode;
  heading?: string;
  description?: string;
  onAuthenticated: (token: string, nextMode: AdminAuthMode) => void;
}

export function AdminAuthPanel({
  authMode,
  heading,
  description,
  onAuthenticated,
}: AdminAuthPanelProps) {
  const isSetup = !authMode.configured;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 10) {
        setError('Use at least 10 characters for your admin password.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password.trim()) {
      setError('Enter your admin password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSetup ? await setupAdminPassword(password) : await loginAdmin(password);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(result.token, result.authMode);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to authenticate right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#0d0e15] p-6 sm:p-8">
      <div className="max-w-md">
        <div className="flex items-center gap-2.5 text-[#c4b5fd]">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#f3f4f8]">
            {heading ?? (isSetup ? 'Set an admin password' : 'Sign in to view protected records')}
          </h3>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#b2b8cc]">
          {description ??
            (isSetup
              ? 'Customer phone numbers, receipts, and raw Safaricom callback logs are protected. Create a one-time password for this console, or set ADMIN_PASSCODE in Settings -> Secrets to override it.'
              : authMode.source === 'env'
                ? 'Enter the ADMIN_PASSCODE configured in server secrets to inspect customer transactions, fees, and callback logs.'
                : 'Enter your admin console password to inspect customer transactions, fees, and callback logs.')}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-[#b2b8cc]">
              {isSetup ? 'New admin password (min. 10 characters)' : 'Admin password'}
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
              placeholder={isSetup ? 'Choose a strong password' : 'Enter password'}
              required
            />
          </div>

          {isSetup && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-xs font-medium text-[#b2b8cc]">
                Confirm password
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
                className="mt-1.5 w-full rounded-md border border-white/[0.12] bg-[#07070b] px-3.5 py-2.5 text-sm text-[#f3f4f8] placeholder:text-[#8890a8] focus:border-[#8b5cf6] focus:outline-none"
                placeholder="Re-enter password"
                required
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#f87171]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[40px] items-center justify-center rounded-md bg-[#8b5cf6] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#7c3aed] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Verifying…' : isSetup ? 'Save password and unlock' : 'Sign in'}
            </button>
            <span className="text-xs text-[#8890a8]">
              Session token stays in page memory only.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
