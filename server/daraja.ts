import crypto from 'node:crypto';
import type { GatewayConfig } from './config.ts';

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedToken: CachedToken | null = null;
let inFlightTokenPromise: Promise<string> | null = null;
let inFlightCacheKey = '';

const DARAJA_TIMEOUT_MS = 15_000;

export function formatNairobiTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date);

  const byType = new Map<string, string>();
  for (const part of parts) {
    byType.set(part.type, part.value);
  }

  return (
    (byType.get('year') ?? '0000') +
    (byType.get('month') ?? '00') +
    (byType.get('day') ?? '00') +
    (byType.get('hour') ?? '00') +
    (byType.get('minute') ?? '00') +
    (byType.get('second') ?? '00')
  );
}

export function generateStkPassword(shortCode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortCode}${passkey}${timestamp}`, 'utf8').toString('base64');
}

function buildTokenCacheKey(config: GatewayConfig): string {
  // Hash key components so credential strings are never stored verbatim as map keys.
  return crypto
    .createHash('sha256')
    .update(`${config.env}:${config.darajaBaseUrl}:${config.consumerKey}:${config.consumerSecret}`)
    .digest('hex');
}

export function clearCachedOAuthToken(): void {
  cachedToken = null;
}

async function fetchOAuthTokenFromDaraja(config: GatewayConfig, cacheKey: string): Promise<string> {
  const basicAuth = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`, 'utf8').toString('base64');
  const url = `${config.darajaBaseUrl}/oauth/v1/generate?grant_type=client_credentials`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(DARAJA_TIMEOUT_MS),
  });

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!response.ok || typeof parsed.access_token !== 'string' || !parsed.access_token) {
    const detail =
      typeof parsed.errorMessage === 'string'
        ? parsed.errorMessage
        : typeof parsed.error_description === 'string'
          ? parsed.error_description
          : `Daraja OAuth request failed with status ${response.status}.`;
    throw new DarajaError(detail, response.status === 401 ? 502 : 502, parsed);
  }

  const expiresInSec = Number(parsed.expires_in);
  const ttlSec = Number.isFinite(expiresInSec) && expiresInSec > 90 ? expiresInSec - 60 : 30;
  cachedToken = {
    accessToken: parsed.access_token,
    expiresAtMs: Date.now() + ttlSec * 1000,
    cacheKey,
  };

  return parsed.access_token;
}

export async function getDarajaOAuthToken(config: GatewayConfig, forceRefresh = false): Promise<string> {
  const cacheKey = buildTokenCacheKey(config);
  const now = Date.now();

  if (!forceRefresh && cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs > now) {
    return cachedToken.accessToken;
  }

  if (inFlightTokenPromise && inFlightCacheKey === cacheKey && !forceRefresh) {
    return inFlightTokenPromise;
  }

  inFlightCacheKey = cacheKey;
  const promise = fetchOAuthTokenFromDaraja(config, cacheKey).finally(() => {
    if (inFlightTokenPromise === promise) {
      inFlightTokenPromise = null;
      inFlightCacheKey = '';
    }
  });

  inFlightTokenPromise = promise;
  return promise;
}

export class DarajaError extends Error {
  readonly httpStatus: number;
  readonly upstream: Record<string, unknown>;

  constructor(message: string, httpStatus = 502, upstream: Record<string, unknown> = {}) {
    super(message);
    this.name = 'DarajaError';
    this.httpStatus = httpStatus;
    this.upstream = upstream;
  }
}

export interface StkPushRequestParams {
  phone: string;
  amountCharged: number;
  accountReference: string;
  transactionDesc: string;
  callbackUrl: string;
}

export interface StkPushUpstreamResult {
  merchantRequestId: string;
  checkoutRequestId: string;
  responseCode: string;
  responseDescription: string;
  customerMessage: string;
  timestamp: string;
  raw: Record<string, unknown>;
}

async function sendStkRequest(
  config: GatewayConfig,
  accessToken: string,
  payload: Record<string, string | number>,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const url = `${config.darajaBaseUrl}/mpesa/stkpush/v1/processrequest`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(DARAJA_TIMEOUT_MS),
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { rawText: text.slice(0, 500) };
  }

  return { ok: response.ok, status: response.status, data };
}

export async function initiateDarajaStkPush(
  config: GatewayConfig,
  params: StkPushRequestParams,
): Promise<StkPushUpstreamResult> {
  const timestamp = formatNairobiTimestamp(new Date());
  const password = generateStkPassword(config.shortCode, config.passkey, timestamp);

  const payload = {
    BusinessShortCode: Number(config.shortCode),
    Password: password,
    Timestamp: timestamp,
    TransactionType: config.transactionType,
    Amount: Math.max(1, Math.round(params.amountCharged)),
    PartyA: params.phone,
    PartyB: Number(config.partyB),
    PhoneNumber: params.phone,
    CallBackURL: params.callbackUrl,
    AccountReference: params.accountReference,
    TransactionDesc: params.transactionDesc,
  };

  let token = await getDarajaOAuthToken(config, false);
  let result = await sendStkRequest(config, token, payload);

  // Retry once with a fresh OAuth token if Daraja reports an expired/invalid bearer token.
  if (result.status === 401 || result.data.errorCode === '404.001.03') {
    clearCachedOAuthToken();
    token = await getDarajaOAuthToken(config, true);
    result = await sendStkRequest(config, token, payload);
  }

  const merchantRequestId = typeof result.data.MerchantRequestID === 'string' ? result.data.MerchantRequestID : '';
  const checkoutRequestId = typeof result.data.CheckoutRequestID === 'string' ? result.data.CheckoutRequestID : '';
  const responseCode = typeof result.data.ResponseCode === 'string' ? result.data.ResponseCode : '';
  const responseDescription =
    typeof result.data.ResponseDescription === 'string'
      ? result.data.ResponseDescription
      : typeof result.data.errorMessage === 'string'
        ? result.data.errorMessage
        : 'Unexpected response from Safaricom Daraja.';
  const customerMessage =
    typeof result.data.CustomerMessage === 'string' ? result.data.CustomerMessage : responseDescription;

  if (!result.ok && !checkoutRequestId) {
    const safeStatus = result.status >= 400 && result.status < 500 ? 400 : 502;
    throw new DarajaError(responseDescription, safeStatus, {
      errorCode: result.data.errorCode ?? null,
      errorMessage: result.data.errorMessage ?? responseDescription,
    });
  }

  if (!checkoutRequestId) {
    throw new DarajaError('Safaricom Daraja response omitted CheckoutRequestID.', 502, {
      responseCode: responseCode || null,
      responseDescription,
    });
  }

  return {
    merchantRequestId,
    checkoutRequestId,
    responseCode,
    responseDescription,
    customerMessage,
    timestamp,
    raw: result.data,
  };
}
