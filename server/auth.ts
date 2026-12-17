import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { loadConfig } from './config.ts';
import { claimAdminPasswordHash, getStoredAdminHash } from './db.ts';

const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const MAX_ACTIVE_SESSIONS = 250;
const SCRYPT_KEYLEN = 64;

interface SessionRecord {
  expiresAt: number;
  createdAt: number;
}

// Store only SHA-256 hashes of opaque Bearer tokens in memory.
const activeSessions = new Map<string, SessionRecord>();

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy of equal length to reduce timing variance.
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, encoded: string): boolean {
  const parts = encoded.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, storedHex] = parts;
  if (!salt || !storedHex) {
    return false;
  }
  const storedBuf = Buffer.from(storedHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, storedBuf.length);
  if (storedBuf.length !== derivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(storedBuf, derivedBuf);
}

export function getAdminAuthMode(): {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
} {
  const config = loadConfig();
  if (config.adminPasscode.length > 0) {
    return { configured: true, source: 'env' };
  }
  const stored = getStoredAdminHash();
  if (stored) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'unclaimed' };
}

export function verifyAdminCredential(candidate: string): boolean {
  if (!candidate) {
    return false;
  }
  const config = loadConfig();
  // Configured ADMIN_PASSCODE environment variable always overrides any claimed fallback hash.
  if (config.adminPasscode.length > 0) {
    return constantTimeEqual(candidate, config.adminPasscode);
  }
  const storedHash = getStoredAdminHash();
  if (!storedHash) {
    return false;
  }
  return verifyPasswordHash(candidate, storedHash);
}

export function claimInitialAdminPassword(password: string): { ok: true } | { ok: false; reason: string; status: number } {
  const config = loadConfig();
  if (config.adminPasscode.length > 0) {
    return {
      ok: false,
      status: 409,
      reason: 'Admin passcode is managed by the ADMIN_PASSCODE environment variable.',
    };
  }
  if (password.length < 10 || password.length > 128) {
    return {
      ok: false,
      status: 400,
      reason: 'Password must be between 10 and 128 characters.',
    };
  }
  const encoded = hashPassword(password);
  const claimed = claimAdminPasswordHash(encoded);
  if (!claimed) {
    return {
      ok: false,
      status: 409,
      reason: 'An admin password has already been claimed. Sign in instead.',
    };
  }
  return { ok: true };
}

function pruneExpiredSessions(now: number): void {
  for (const [key, session] of activeSessions.entries()) {
    if (session.expiresAt <= now) {
      activeSessions.delete(key);
    }
  }
  if (activeSessions.size > MAX_ACTIVE_SESSIONS) {
    const oldest = Array.from(activeSessions.entries()).sort((a, b) => a[1].createdAt - b[1].createdAt);
    const excess = activeSessions.size - MAX_ACTIVE_SESSIONS;
    for (let i = 0; i < excess; i += 1) {
      activeSessions.delete(oldest[i][0]);
    }
  }
}

export function issueAdminSession(): { token: string; expiresAt: string } {
  const now = Date.now();
  pruneExpiredSessions(now);
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_TTL_MS;
  activeSessions.set(hashToken(token), { createdAt: now, expiresAt });
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function revokeAdminSession(req: Request): void {
  const token = extractBearerToken(req);
  if (token) {
    activeSessions.delete(hashToken(token));
  }
}

export function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') {
    return '';
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : '';
}

export function isAdminAuthenticated(req: Request): boolean {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const hashed = hashToken(bearer);
    const record = activeSessions.get(hashed);
    if (record) {
      if (record.expiresAt > Date.now()) {
        return true;
      }
      activeSessions.delete(hashed);
    }
  }

  const config = loadConfig();
  const apiKeyHeader = req.headers['x-admin-key'];
  if (config.adminPasscode.length > 0 && typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return constantTimeEqual(apiKeyHeader.trim(), config.adminPasscode);
  }

  return false;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminAuthenticated(req)) {
    res.status(401).json({
      error: 'Admin authentication required.',
      authMode: getAdminAuthMode(),
    });
    return;
  }
  next();
}

export function hasValidPaymentClientAccess(req: Request): boolean {
  const config = loadConfig();
  if (!config.paymentApiKey) {
    return true;
  }
  if (isAdminAuthenticated(req)) {
    return true;
  }
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return constantTimeEqual(apiKeyHeader.trim(), config.paymentApiKey);
  }
  const bearer = extractBearerToken(req);
  if (bearer) {
    return constantTimeEqual(bearer, config.paymentApiKey);
  }
  return false;
}

export function hasValidCallbackToken(req: Request): boolean {
  const config = loadConfig();
  if (!config.callbackToken) {
    return true;
  }
  const tokenParam = req.query.token;
  if (typeof tokenParam !== 'string' || !tokenParam.trim()) {
    return false;
  }
  return constantTimeEqual(tokenParam.trim(), config.callbackToken);
}
