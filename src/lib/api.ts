import type {
  AdminAuthMode,
  AdminOverviewResponse,
  HealthResponse,
  PublicStatusResponse,
  StkPushResponse,
  TransactionRecord,
  WebhookLogRecord,
} from '../types/gateway.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { rawText: text };
  }

  if (!response.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${response.status}.`;
    throw new ApiError(errMsg, response.status, data);
  }

  return data as T;
}

function buildHeaders(token: string | null, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchHealth(): Promise<{ data: HealthResponse; latencyMs: number }> {
  const start = performance.now();
  const response = await fetch('/health', { cache: 'no-store' });
  const data = await parseResponse<HealthResponse>(response);
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  return { data, latencyMs };
}

export async function fetchPublicStatus(token: string | null): Promise<PublicStatusResponse> {
  const response = await fetch('/api/status', {
    cache: 'no-store',
    headers: buildHeaders(token),
  });
  return parseResponse<PublicStatusResponse>(response);
}

export async function setupAdminPassword(
  password: string,
): Promise<{ token: string; expiresAt: string; authMode: AdminAuthMode }> {
  const response = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: buildHeaders(null, true),
    body: JSON.stringify({ password }),
  });
  return parseResponse(response);
}

export async function loginAdmin(
  password: string,
): Promise<{ token: string; expiresAt: string; authMode: AdminAuthMode }> {
  const response = await fetch('/api/admin/login', {
    method: 'POST',
    headers: buildHeaders(null, true),
    body: JSON.stringify({ password }),
  });
  return parseResponse(response);
}

export async function logoutAdmin(token: string): Promise<void> {
  await fetch('/api/admin/logout', {
    method: 'POST',
    headers: buildHeaders(token),
  });
}

export async function fetchAdminOverview(token: string): Promise<AdminOverviewResponse> {
  const response = await fetch('/api/admin/overview', {
    cache: 'no-store',
    headers: buildHeaders(token),
  });
  return parseResponse<AdminOverviewResponse>(response);
}

export async function fetchWebhookLogs(token: string): Promise<WebhookLogRecord[]> {
  const response = await fetch('/api/admin/webhooks', {
    cache: 'no-store',
    headers: buildHeaders(token),
  });
  const data = await parseResponse<{ logs: WebhookLogRecord[] }>(response);
  return data.logs;
}

export async function submitStkPush(
  payload: {
    phone: string;
    amount: number;
    accountReference: string;
    transactionDesc: string;
  },
  token: string | null,
): Promise<{ status: number; data: StkPushResponse }> {
  const response = await fetch('/api/payments/stk-push', {
    method: 'POST',
    headers: buildHeaders(token, true),
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let data: StkPushResponse = {};
  try {
    data = text ? (JSON.parse(text) as StkPushResponse) : {};
  } catch {
    data = { error: `Unexpected response (${response.status}).` };
  }
  return { status: response.status, data };
}

export async function lookupTransactionStatus(
  checkoutRequestId: string,
  token: string | null,
): Promise<TransactionRecord> {
  const response = await fetch(`/api/payments/status/${encodeURIComponent(checkoutRequestId.trim())}`, {
    cache: 'no-store',
    headers: buildHeaders(token),
  });
  return parseResponse<TransactionRecord>(response);
}

export function formatNairobiDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
