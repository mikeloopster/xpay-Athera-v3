import type { Request } from 'express';
import {
  APP_PACKAGE_ID,
  FEE_RECIPIENT_LABEL,
  FEE_TIERS,
  type MpesaEnvironment,
} from '../shared/fees.ts';

const DARAJA_HOSTS: Record<MpesaEnvironment, string> = {
  production: 'https://api.safaricom.co.ke',
  sandbox: 'https://sandbox.safaricom.co.ke',
};

const VALID_HOSTNAME_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export interface GatewayConfig {
  port: number;
  env: MpesaEnvironment;
  shortCode: string;
  partyB: string;
  transactionType: string;
  feeRecipientPhone: string;
  darajaBaseUrl: string;
  callbackUrlOverride: string;
  appUrl: string;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  callbackToken: string;
  paymentApiKey: string;
  adminPasscode: string;
  corsAllowedOrigins: string[];
}

export interface CredentialStatus {
  consumerKey: boolean;
  consumerSecret: boolean;
  passkey: boolean;
  callbackToken: boolean;
  paymentApiKey: boolean;
  adminPasscodeEnv: boolean;
  readyCount: number;
  requiredCount: number;
  allRequiredConfigured: boolean;
  missingRequired: string[];
}

export interface EndpointDescriptor {
  method: 'GET' | 'POST';
  path: string;
  access: 'Public' | 'Webhook' | 'Admin' | 'API key optional';
  summary: string;
}

function readEnv(key: string): string {
  const value = process.env[key];
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (trimmed === 'MY_GEMINI_API_KEY' || trimmed === 'MY_APP_URL') {
    return '';
  }
  return trimmed;
}

function normalizeDigits(value: string, fallback: string): string {
  return /^\d{4,12}$/.test(value) ? value : fallback;
}

function parseOriginList(raw: string): string[] {
  if (!raw) {
    return [];
  }
  const origins: string[] = [];
  for (const part of raw.split(',')) {
    const candidate = part.trim();
    if (!candidate) {
      continue;
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'capacitor:') {
        origins.push(parsed.origin);
      }
    } catch {
      // Ignore malformed origins in CORS_ALLOWED_ORIGINS.
    }
  }
  return Array.from(new Set(origins));
}

function sanitizeHttpUrl(raw: string): string {
  if (!raw) {
    return '';
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (parsed.username || parsed.password) {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function loadConfig(): GatewayConfig {
  const rawEnv = readEnv('MPESA_ENV').toLowerCase();
  const env: MpesaEnvironment = rawEnv === 'sandbox' ? 'sandbox' : 'production';

  const parsedPort = Number(readEnv('PORT'));
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 8080;

  const rawType = readEnv('MPESA_TRANSACTION_TYPE');
  const transactionType =
    rawType === 'CustomerPayBillOnline' || rawType === 'CustomerBuyGoodsOnline'
      ? rawType
      : 'CustomerBuyGoodsOnline';

  return {
    port,
    env,
    shortCode: normalizeDigits(readEnv('MPESA_SHORTCODE'), '6080569'),
    partyB: normalizeDigits(readEnv('MPESA_PARTY_B'), '7423034'),
    transactionType,
    feeRecipientPhone: readEnv('FEE_RECIPIENT_PHONE') || '254706555747',
    darajaBaseUrl: DARAJA_HOSTS[env],
    callbackUrlOverride: sanitizeHttpUrl(readEnv('MPESA_CALLBACK_URL')),
    appUrl: sanitizeHttpUrl(readEnv('APP_URL')),
    consumerKey: readEnv('MPESA_CONSUMER_KEY'),
    consumerSecret: readEnv('MPESA_CONSUMER_SECRET'),
    passkey: readEnv('MPESA_PASSKEY'),
    callbackToken: readEnv('MPESA_CALLBACK_TOKEN'),
    paymentApiKey: readEnv('PAYMENT_API_KEY'),
    adminPasscode: readEnv('ADMIN_PASSCODE'),
    corsAllowedOrigins: parseOriginList(readEnv('CORS_ALLOWED_ORIGINS')),
  };
}

export function getCredentialStatus(config: GatewayConfig): CredentialStatus {
  const consumerKey = config.consumerKey.length > 0;
  const consumerSecret = config.consumerSecret.length > 0;
  const passkey = config.passkey.length > 0;
  const missingRequired: string[] = [];

  if (!consumerKey) missingRequired.push('MPESA_CONSUMER_KEY');
  if (!consumerSecret) missingRequired.push('MPESA_CONSUMER_SECRET');
  if (!passkey) missingRequired.push('MPESA_PASSKEY');

  const requiredCount = 3;
  const readyCount = requiredCount - missingRequired.length;

  return {
    consumerKey,
    consumerSecret,
    passkey,
    callbackToken: config.callbackToken.length > 0,
    paymentApiKey: config.paymentApiKey.length > 0,
    adminPasscodeEnv: config.adminPasscode.length > 0,
    readyCount,
    requiredCount,
    allRequiredConfigured: missingRequired.length === 0,
    missingRequired,
  };
}

function isLocalHost(host: string): boolean {
  const bare = host.split(':')[0].toLowerCase();
  return bare === 'localhost' || bare === '127.0.0.1' || bare === '[::1]' || bare === '0.0.0.0';
}

export function resolveRequestOrigin(req: Request, config: GatewayConfig): string {
  if (config.appUrl) {
    return config.appUrl;
  }

  const forwardedHostRaw = req.headers['x-forwarded-host'];
  const forwardedHost = Array.isArray(forwardedHostRaw)
    ? forwardedHostRaw[0]
    : typeof forwardedHostRaw === 'string'
      ? forwardedHostRaw.split(',')[0].trim()
      : '';
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  const host = forwardedHost || hostHeader;

  if (!host || !VALID_HOSTNAME_RE.test(host) || host.includes('..')) {
    return '';
  }

  const forwardedProtoRaw = req.headers['x-forwarded-proto'];
  const forwardedProto = Array.isArray(forwardedProtoRaw)
    ? forwardedProtoRaw[0]
    : typeof forwardedProtoRaw === 'string'
      ? forwardedProtoRaw.split(',')[0].trim().toLowerCase()
      : '';

  if (isLocalHost(host)) {
    const proto = forwardedProto === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }

  return `https://${host}`;
}

export function resolveCallbackUrl(req: Request, config: GatewayConfig, includeToken: boolean): string {
  let baseUrl = '';
  if (config.callbackUrlOverride) {
    baseUrl = config.callbackUrlOverride;
  } else {
    const origin = resolveRequestOrigin(req, config);
    if (origin) {
      baseUrl = `${origin}/api/payments/callback`;
    }
  }

  if (!baseUrl) {
    return '';
  }

  try {
    const parsed = new URL(baseUrl);
    if (includeToken && config.callbackToken && !parsed.searchParams.has('token')) {
      parsed.searchParams.set('token', config.callbackToken);
    } else if (!includeToken) {
      parsed.searchParams.delete('token');
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isPublicHttpsCallback(callbackUrl: string): boolean {
  if (!callbackUrl) {
    return false;
  }
  try {
    const parsed = new URL(callbackUrl);
    return parsed.protocol === 'https:' && !isLocalHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function getActiveEndpoints(config: GatewayConfig): EndpointDescriptor[] {
  return [
    {
      method: 'GET',
      path: '/health',
      access: 'Public',
      summary: 'Returns server health status and active MPESA_ENV.',
    },
    {
      method: 'POST',
      path: '/api/payments/stk-push',
      access: config.paymentApiKey ? 'Admin' : 'API key optional',
      summary: 'Normalizes phone, adds server-side tiered fee, and initiates Daraja STK Push.',
    },
    {
      method: 'POST',
      path: '/api/payments/callback',
      access: 'Webhook',
      summary: 'Receives Safaricom STK callbacks, logs raw payloads, and prevents duplicates.',
    },
    {
      method: 'GET',
      path: '/api/payments/status/:checkoutRequestId',
      access: 'Public',
      summary: 'Returns the stored transaction record for a given CheckoutRequestID.',
    },
    {
      method: 'GET',
      path: '/api/admin/overview',
      access: 'Admin',
      summary: 'Returns shortcode metadata, fee totals, and recent transactions for signed-in admins.',
    },
  ];
}

export function getGatewayMetadata(req: Request, config: GatewayConfig) {
  const callbackUrl = resolveCallbackUrl(req, config, false);
  const publicOrigin = resolveRequestOrigin(req, config);
  const credentials = getCredentialStatus(config);

  return {
    appName: 'XMARKETS / Atherax Pay',
    appId: APP_PACKAGE_ID,
    env: config.env,
    shortCode: config.shortCode,
    partyB: config.partyB,
    transactionType: config.transactionType,
    darajaBaseUrl: config.darajaBaseUrl,
    feeRecipientLabel: FEE_RECIPIENT_LABEL,
    callbackUrl,
    callbackIsPublicHttps: isPublicHttpsCallback(callbackUrl),
    callbackTokenProtected: config.callbackToken.length > 0,
    callbackSource: config.callbackUrlOverride
      ? 'MPESA_CALLBACK_URL'
      : config.appUrl
        ? 'APP_URL'
        : publicOrigin
          ? 'request-host'
          : 'unset',
    publicOrigin,
    feeTiers: FEE_TIERS,
    credentials,
    endpoints: getActiveEndpoints(config),
  };
}
