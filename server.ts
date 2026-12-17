import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  claimInitialAdminPassword,
  getAdminAuthMode,
  hasValidCallbackToken,
  hasValidPaymentClientAccess,
  isAdminAuthenticated,
  issueAdminSession,
  requireAdmin,
  revokeAdminSession,
  verifyAdminCredential,
} from './server/auth.ts';
import {
  getCredentialStatus,
  getGatewayMetadata,
  loadConfig,
  resolveCallbackUrl,
  resolveRequestOrigin,
} from './server/config.ts';
import { DarajaError, initiateDarajaStkPush } from './server/daraja.ts';
import {
  createTransaction,
  getAggregates,
  getDb,
  getTransactionByCheckoutId,
  insertWebhookLog,
  listRecentTransactions,
  listWebhookLogs,
  processStkCallbackAtomic,
  toPublicTransaction,
} from './server/db.ts';
import {
  authIpLimiter,
  statusIpLimiter,
  stkIpLimiter,
  stkPhoneLimiter,
} from './server/rateLimit.ts';
import {
  FEE_RECIPIENT_LABEL,
  MAX_AMOUNT_KES,
  MIN_AMOUNT_KES,
  calculateTieredFee,
  normalizeKenyanPhone,
} from './shared/fees.ts';

const CHECKOUT_ID_RE = /^[A-Za-z0-9_-]{6,120}$/;
const MOBILE_WEBVIEW_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost',
]);

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function sanitizeDarajaText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[^A-Za-z0-9 ._\-/]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return fallback;
  }
  return cleaned.slice(0, maxLen);
}

function sanitizeDisplayText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function isAllowedOrigin(origin: string, req: Request, isAuthenticatedRoute: boolean): boolean {
  const config = loadConfig();
  const sameOrigin = resolveRequestOrigin(req, config);
  if (sameOrigin && origin === sameOrigin) {
    return true;
  }
  if (config.corsAllowedOrigins.includes(origin)) {
    return true;
  }
  if (MOBILE_WEBVIEW_ORIGINS.has(origin)) {
    return true;
  }
  if (!isAuthenticatedRoute && config.corsAllowedOrigins.length === 0) {
    return true;
  }
  return false;
}

function extractCallbackMetadata(items: unknown): {
  paidAmount: number | null;
  mpesaReceiptNumber: string | null;
  mpesaTransactionDate: string | null;
} {
  let paidAmount: number | null = null;
  let mpesaReceiptNumber: string | null = null;
  let mpesaTransactionDate: string | null = null;

  if (!Array.isArray(items)) {
    return { paidAmount, mpesaReceiptNumber, mpesaTransactionDate };
  }

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    const name = typeof record.Name === 'string' ? record.Name : '';
    const value = record.Value;

    if (name === 'Amount' && (typeof value === 'number' || typeof value === 'string')) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) {
        paidAmount = parsed;
      }
    } else if (name === 'MpesaReceiptNumber' && typeof value === 'string' && value.trim()) {
      mpesaReceiptNumber = value.trim().slice(0, 64);
    } else if (name === 'TransactionDate' && (typeof value === 'number' || typeof value === 'string')) {
      mpesaTransactionDate = String(value).trim().slice(0, 32);
    }
  }

  return { paidAmount, mpesaReceiptNumber, mpesaTransactionDate };
}

async function createServer() {
  // Ensure SQLite database and schema are initialized cleanly at startup.
  getDb();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (omit X-Frame-Options so embedded iframe previews render).
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Route-scoped CORS for mobile and web clients (never wildcard on authenticated admin routes).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const config = loadConfig();
    const isAdminRoute = req.path.startsWith('/api/admin');
    const isProtectedPaymentRoute = req.path === '/api/payments/stk-push' && config.paymentApiKey.length > 0;
    const isAuthenticatedRoute = isAdminRoute || isProtectedPaymentRoute;

    if (origin) {
      if (isAllowedOrigin(origin, req, isAuthenticatedRoute)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-API-Key, X-Admin-Key, Accept',
        );
        res.setHeader('Access-Control-Max-Age', '600');
      } else if (req.method === 'OPTIONS') {
        res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, X-Admin-Key, Accept');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // Handle malformed JSON payloads cleanly without stack traces.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  // 1. Health endpoint
  app.get('/health', (_req: Request, res: Response) => {
    const config = loadConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      env: config.env,
    });
  });

  // Public gateway status metadata (no customer PII, no receipts, no secret values).
  app.get('/api/status', (req: Request, res: Response) => {
    const config = loadConfig();
    const metadata = getGatewayMetadata(req, config);
    const aggregates = getAggregates();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...metadata,
      ...aggregates,
      adminAuth: getAdminAuthMode(),
      authenticated: isAdminAuthenticated(req),
      serverTime: new Date().toISOString(),
    });
  });

  // 2. Initiate M-Pesa Daraja STK Push
  app.post('/api/payments/stk-push', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    if (!hasValidPaymentClientAccess(req)) {
      res.status(401).json({ error: 'Valid X-API-Key or Bearer authorization is required.' });
      return;
    }

    const ipCheck = stkIpLimiter.check(getClientIp(req));
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({
        error: 'Too many STK Push requests from this IP. Please retry shortly.',
        retryAfterSec: ipCheck.retryAfterSec,
      });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const normalizedPhone = normalizeKenyanPhone(body.phone);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Phone number must be a valid Kenyan M-Pesa number (2547XXXXXXXX or 2541XXXXXXXX).',
      });
      return;
    }

    const rawAmount = typeof body.amount === 'string' ? Number(body.amount.trim()) : Number(body.amount);
    if (!Number.isFinite(rawAmount) || rawAmount < MIN_AMOUNT_KES || rawAmount > MAX_AMOUNT_KES) {
      res.status(400).json({
        error: `Amount must be a number between KES ${MIN_AMOUNT_KES} and KES ${MAX_AMOUNT_KES.toLocaleString('en-KE')}.`,
      });
      return;
    }

    const phoneCheck = stkPhoneLimiter.check(normalizedPhone);
    if (!phoneCheck.allowed) {
      res.setHeader('Retry-After', String(phoneCheck.retryAfterSec));
      res.status(429).json({
        error: 'Too many STK Push prompts sent to this phone number. Please wait before retrying.',
        retryAfterSec: phoneCheck.retryAfterSec,
      });
      return;
    }

    const accountReferenceDaraja = sanitizeDarajaText(body.accountReference, 'XMARKETS', 12);
    const transactionDescDaraja = sanitizeDarajaText(body.transactionDesc, 'Atherax Pay', 13);
    const accountReferenceStored = sanitizeDisplayText(body.accountReference, 'XMARKETS', 64);
    const transactionDescStored = sanitizeDisplayText(body.transactionDesc, 'Atherax Pay', 100);

    const feeBreakdown = calculateTieredFee(rawAmount);
    if (feeBreakdown.amountCharged > MAX_AMOUNT_KES) {
      res.status(400).json({
        error: `Total charge including fee (KES ${feeBreakdown.amountCharged.toLocaleString('en-KE')}) exceeds the KES ${MAX_AMOUNT_KES.toLocaleString('en-KE')} STK Push limit.`,
        feeBreakdown,
      });
      return;
    }

    const config = loadConfig();
    const credentials = getCredentialStatus(config);
    if (!credentials.allRequiredConfigured) {
      res.status(503).json({
        error: 'M-Pesa Daraja credentials are not configured on the server. Add the missing keys in Settings -> Secrets.',
        credentialsConfigured: false,
        missing: credentials.missingRequired,
        feeBreakdown,
      });
      return;
    }

    const callbackUrlWithToken = resolveCallbackUrl(req, config, true);
    const callbackUrlPublic = resolveCallbackUrl(req, config, false);
    if (!callbackUrlWithToken) {
      res.status(500).json({
        error: 'Unable to determine a valid MPESA_CALLBACK_URL. Configure MPESA_CALLBACK_URL or APP_URL.',
      });
      return;
    }

    try {
      const upstream = await initiateDarajaStkPush(config, {
        phone: normalizedPhone,
        amountCharged: feeBreakdown.amountCharged,
        accountReference: accountReferenceDaraja,
        transactionDesc: transactionDescDaraja,
        callbackUrl: callbackUrlWithToken,
      });

      const accepted = upstream.responseCode === '0';
      const stored = createTransaction({
        checkoutRequestId: upstream.checkoutRequestId,
        merchantRequestId: upstream.merchantRequestId,
        phone: normalizedPhone,
        baseAmount: feeBreakdown.baseAmount,
        feeRate: feeBreakdown.feeRate,
        feePercent: feeBreakdown.feePercent,
        fee: feeBreakdown.fee,
        exactTotal: feeBreakdown.exactTotal,
        amountCharged: feeBreakdown.amountCharged,
        accountReference: accountReferenceStored,
        transactionDesc: transactionDescStored,
        shortCode: config.shortCode,
        partyB: config.partyB,
        transactionType: config.transactionType,
        env: config.env,
        status: accepted ? 'pending' : 'failed',
        customerMessage: upstream.customerMessage,
        darajaResponseCode: upstream.responseCode,
        resultDesc: accepted ? 'Awaiting customer M-Pesa PIN confirmation.' : upstream.responseDescription,
        darajaTimestamp: upstream.timestamp,
        callbackUrl: callbackUrlPublic,
      });

      res.status(accepted ? 200 : 400).json({
        success: accepted,
        checkoutRequestId: stored.checkoutRequestId,
        merchantRequestId: stored.merchantRequestId,
        responseCode: upstream.responseCode,
        responseDescription: upstream.responseDescription,
        customerMessage: upstream.customerMessage,
        status: stored.status,
        phone: stored.phone,
        baseAmount: stored.baseAmount,
        fee: stored.fee,
        feeRate: stored.feeRate,
        feePercent: stored.feePercent,
        feeLabel: FEE_RECIPIENT_LABEL,
        exactTotal: stored.exactTotal,
        amountCharged: stored.amountCharged,
        accountReference: stored.accountReference,
        transactionDesc: stored.transactionDesc,
        shortCode: Number(config.shortCode),
        partyB: Number(config.partyB),
        transactionType: config.transactionType,
        env: config.env,
        callbackUrl: callbackUrlPublic,
        timestamp: upstream.timestamp,
      });
    } catch (err) {
      if (err instanceof DarajaError) {
        res.status(err.httpStatus).json({
          success: false,
          error: err.message,
          upstream: err.upstream,
          feeBreakdown,
        });
        return;
      }

      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      res.status(isTimeout ? 504 : 502).json({
        success: false,
        error: isTimeout
          ? 'Timed out while contacting Safaricom Daraja.'
          : 'Failed to communicate with Safaricom Daraja.',
      });
    }
  });

  // 3. Safaricom STK Push callback webhook
  app.post('/api/payments/callback', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    if (!hasValidCallbackToken(req)) {
      insertWebhookLog({
        checkoutRequestId: null,
        merchantRequestId: null,
        resultCode: null,
        resultDesc: 'Rejected callback with missing or invalid token.',
        matchStatus: 'invalid',
        note: 'Callback token verification failed.',
        rawPayload: JSON.stringify({ redacted: true }),
      });
      res.status(401).json({ error: 'Unauthorized callback request.' });
      return;
    }

    const rawPayload = JSON.stringify(req.body ?? null);
    console.info('[mpesa:callback] received', {
      length: rawPayload.length,
      timestamp: new Date().toISOString(),
    });

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      insertWebhookLog({
        checkoutRequestId: null,
        merchantRequestId: null,
        resultCode: null,
        resultDesc: 'Payload was not a JSON object.',
        matchStatus: 'invalid',
        note: 'Ignored malformed callback payload.',
        rawPayload,
      });
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      return;
    }

    const root = req.body as Record<string, unknown>;
    const bodyObj = root.Body && typeof root.Body === 'object' ? (root.Body as Record<string, unknown>) : null;
    const stkCallback =
      bodyObj?.stkCallback && typeof bodyObj.stkCallback === 'object'
        ? (bodyObj.stkCallback as Record<string, unknown>)
        : null;

    const checkoutRequestId =
      typeof stkCallback?.CheckoutRequestID === 'string' ? stkCallback.CheckoutRequestID.trim() : '';
    const merchantRequestId =
      typeof stkCallback?.MerchantRequestID === 'string' ? stkCallback.MerchantRequestID.trim() : null;
    const resultCode = Number(stkCallback?.ResultCode);
    const resultDesc = sanitizeDisplayText(stkCallback?.ResultDesc, 'No result description provided.', 300);

    if (!checkoutRequestId || !CHECKOUT_ID_RE.test(checkoutRequestId) || !Number.isInteger(resultCode)) {
      insertWebhookLog({
        checkoutRequestId: checkoutRequestId || null,
        merchantRequestId,
        resultCode: Number.isInteger(resultCode) ? resultCode : null,
        resultDesc,
        matchStatus: 'invalid',
        note: 'Missing or invalid Body.stkCallback.CheckoutRequestID or ResultCode.',
        rawPayload,
      });
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
      return;
    }

    const callbackMeta =
      stkCallback?.CallbackMetadata && typeof stkCallback.CallbackMetadata === 'object'
        ? (stkCallback.CallbackMetadata as Record<string, unknown>)
        : null;
    const extracted = extractCallbackMetadata(callbackMeta?.Item);

    const outcome = processStkCallbackAtomic({
      checkoutRequestId,
      merchantRequestId,
      resultCode,
      resultDesc,
      paidAmount: extracted.paidAmount,
      mpesaReceiptNumber: extracted.mpesaReceiptNumber,
      mpesaTransactionDate: extracted.mpesaTransactionDate,
      rawPayload,
    });

    console.info('[mpesa:callback] processed', {
      checkoutRequestId,
      matchStatus: outcome.matchStatus,
      updatedStatus: outcome.updatedStatus ?? null,
      feeLabel: FEE_RECIPIENT_LABEL,
    });

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  // 4. Lookup stored transaction by CheckoutRequestID
  app.get('/api/payments/status/:checkoutRequestId', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ipCheck = statusIpLimiter.check(getClientIp(req));
    if (!ipCheck.allowed) {
      res.setHeader('Retry-After', String(ipCheck.retryAfterSec));
      res.status(429).json({ error: 'Too many status requests. Please slow down.' });
      return;
    }

    const rawId = Array.isArray(req.params.checkoutRequestId)
      ? req.params.checkoutRequestId[0]
      : req.params.checkoutRequestId;
    const checkoutRequestId = typeof rawId === 'string' ? rawId.trim() : '';

    if (!CHECKOUT_ID_RE.test(checkoutRequestId)) {
      res.status(400).json({ error: 'Invalid checkoutRequestId format.' });
      return;
    }

    const tx = getTransactionByCheckoutId(checkoutRequestId);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }

    if (isAdminAuthenticated(req)) {
      res.json(tx);
      return;
    }

    res.json(toPublicTransaction(tx));
  });

  // Admin auth routes (Bearer token kept strictly in client memory; scrypt hash in SQLite).
  app.get('/api/admin/auth-state', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...getAdminAuthMode(),
      authenticated: isAdminAuthenticated(req),
    });
  });

  app.post('/api/admin/setup', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipCheck = authIpLimiter.check(`setup:${getClientIp(req)}`);
    if (!ipCheck.allowed) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimInitialAdminPassword(password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.reason });
      return;
    }

    const session = issueAdminSession();
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      authMode: getAdminAuthMode(),
    });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipCheck = authIpLimiter.check(`login:${getClientIp(req)}`);
    if (!ipCheck.allowed) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
      return;
    }

    const authMode = getAdminAuthMode();
    if (!authMode.configured) {
      res.status(409).json({ error: 'No admin password is set yet. Create one first.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminCredential(password)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }

    const session = issueAdminSession();
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      authMode,
    });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    revokeAdminSession(req);
    res.status(204).end();
  });

  // 5. Admin overview endpoint (authenticated)
  app.get('/api/admin/overview', requireAdmin, (req: Request, res: Response) => {
    const config = loadConfig();
    const metadata = getGatewayMetadata(req, config);
    const aggregates = getAggregates();
    const recentTransactions = listRecentTransactions(100);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...metadata,
      ...aggregates,
      feeRecipientLabel: FEE_RECIPIENT_LABEL,
      recentTransactions,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/admin/webhooks', requireAdmin, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      logs: listWebhookLogs(100),
    });
  });

  // Clean JSON 404 for unknown API paths.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Frontend serving: Vite middleware in development, built dist/ in production.
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isDevLifecycle =
    process.env.NODE_ENV === 'development' || process.env.npm_lifecycle_event === 'dev';
  const serveStaticProd = fs.existsSync(distIndex) && !isDevLifecycle;

  if (serveStaticProd) {
    app.use(express.static(distDir, { index: false }));
    app.get(/^\/(?!api\/|health$).*/, (_req: Request, res: Response) => {
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Final error boundary (no internal stack traces returned to clients).
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] unhandled error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'Internal server error.' });
  });

  const config = loadConfig();
  app.listen(config.port, '0.0.0.0', () => {
    console.info(
      `[xmarkets-pay] listening on http://0.0.0.0:${config.port} (env=${config.env}, shortcode=${config.shortCode}, till=${config.partyB})`,
    );
  });
}

createServer().catch((err) => {
  console.error('[xmarkets-pay] failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
