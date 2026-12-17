import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  FEE_RECIPIENT_LABEL,
  maskPhone,
  type MpesaEnvironment,
  type TransactionStatus,
  type WebhookMatchStatus,
} from '../shared/fees.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'xmarkets-pay.db');

export interface StoredTransaction {
  id: number;
  checkoutRequestId: string;
  merchantRequestId: string;
  phone: string;
  maskedPhone: string;
  baseAmount: number;
  feeRate: number;
  feePercent: string;
  fee: number;
  feeLabel: string;
  exactTotal: number;
  amountCharged: number;
  paidAmount: number | null;
  accountReference: string;
  transactionDesc: string;
  shortCode: string;
  partyB: string;
  transactionType: string;
  env: MpesaEnvironment;
  status: TransactionStatus;
  resultCode: number | null;
  resultDesc: string | null;
  mpesaReceiptNumber: string | null;
  mpesaTransactionDate: string | null;
  customerMessage: string | null;
  darajaResponseCode: string | null;
  darajaTimestamp: string;
  callbackUrl: string;
  callbackProcessed: boolean;
  rawCallback: unknown | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicTransactionRecord {
  checkoutRequestId: string;
  merchantRequestId: string;
  phone: string;
  baseAmount: number;
  feeRate: number;
  feePercent: string;
  fee: number;
  feeLabel: string;
  exactTotal: number;
  amountCharged: number;
  paidAmount: number | null;
  accountReference: string;
  transactionDesc: string;
  status: TransactionStatus;
  resultCode: number | null;
  resultDesc: string | null;
  mpesaReceiptNumber: string | null;
  mpesaTransactionDate: string | null;
  customerMessage: string | null;
  env: MpesaEnvironment;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookLogEntry {
  id: number;
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  matchStatus: WebhookMatchStatus;
  note: string | null;
  rawPayload: string;
  receivedAt: string;
}

export interface TransactionAggregates {
  transactionCount: number;
  completedCount: number;
  pendingCount: number;
  failedCount: number;
  completedFeesTotal: number;
  completedVolumeTotal: number;
  completedChargedTotal: number;
  webhookCount: number;
}

interface TransactionRow {
  id: number;
  checkout_request_id: string;
  merchant_request_id: string;
  phone: string;
  base_amount: number;
  fee_rate: number;
  fee_percent: string;
  fee: number;
  fee_label: string;
  exact_total: number;
  amount_charged: number;
  paid_amount: number | null;
  account_reference: string;
  transaction_desc: string;
  short_code: string;
  party_b: string;
  transaction_type: string;
  env: MpesaEnvironment;
  status: TransactionStatus;
  result_code: number | null;
  result_desc: string | null;
  mpesa_receipt_number: string | null;
  mpesa_transaction_date: string | null;
  customer_message: string | null;
  daraja_response_code: string | null;
  daraja_timestamp: string;
  callback_url: string;
  callback_processed: number;
  raw_callback: string | null;
  created_at: string;
  updated_at: string;
}

interface WebhookRow {
  id: number;
  checkout_request_id: string | null;
  merchant_request_id: string | null;
  result_code: number | null;
  result_desc: string | null;
  match_status: WebhookMatchStatus;
  note: string | null;
  raw_payload: string;
  received_at: string;
}

interface AdminAuthRow {
  id: number;
  password_hash: string;
  created_at: string;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      checkout_request_id TEXT NOT NULL UNIQUE,
      merchant_request_id TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      base_amount REAL NOT NULL,
      fee_rate REAL NOT NULL,
      fee_percent TEXT NOT NULL,
      fee REAL NOT NULL,
      fee_label TEXT NOT NULL DEFAULT 'Fee sent to XMARKETS',
      exact_total REAL NOT NULL,
      amount_charged INTEGER NOT NULL,
      paid_amount REAL,
      account_reference TEXT NOT NULL,
      transaction_desc TEXT NOT NULL,
      short_code TEXT NOT NULL,
      party_b TEXT NOT NULL,
      transaction_type TEXT NOT NULL,
      env TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
      result_code INTEGER,
      result_desc TEXT,
      mpesa_receipt_number TEXT,
      mpesa_transaction_date TEXT,
      customer_message TEXT,
      daraja_response_code TEXT,
      daraja_timestamp TEXT NOT NULL,
      callback_url TEXT NOT NULL,
      callback_processed INTEGER NOT NULL DEFAULT 0,
      raw_callback TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);

    CREATE TABLE IF NOT EXISTS webhook_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      checkout_request_id TEXT,
      merchant_request_id TEXT,
      result_code INTEGER,
      result_desc TEXT,
      match_status TEXT NOT NULL,
      note TEXT,
      raw_payload TEXT NOT NULL,
      received_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_webhook_logs_received_at ON webhook_logs(received_at DESC);

    CREATE TABLE IF NOT EXISTS admin_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

function parseJsonSafe(raw: string | null): unknown | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function mapTransactionRow(row: TransactionRow): StoredTransaction {
  return {
    id: row.id,
    checkoutRequestId: row.checkout_request_id,
    merchantRequestId: row.merchant_request_id,
    phone: row.phone,
    maskedPhone: maskPhone(row.phone),
    baseAmount: Number(row.base_amount),
    feeRate: Number(row.fee_rate),
    feePercent: row.fee_percent,
    fee: Number(row.fee),
    feeLabel: row.fee_label || FEE_RECIPIENT_LABEL,
    exactTotal: Number(row.exact_total),
    amountCharged: Number(row.amount_charged),
    paidAmount: row.paid_amount === null ? null : Number(row.paid_amount),
    accountReference: row.account_reference,
    transactionDesc: row.transaction_desc,
    shortCode: row.short_code,
    partyB: row.party_b,
    transactionType: row.transaction_type,
    env: row.env,
    status: row.status,
    resultCode: row.result_code,
    resultDesc: row.result_desc,
    mpesaReceiptNumber: row.mpesa_receipt_number,
    mpesaTransactionDate: row.mpesa_transaction_date,
    customerMessage: row.customer_message,
    darajaResponseCode: row.daraja_response_code,
    darajaTimestamp: row.daraja_timestamp,
    callbackUrl: row.callback_url,
    callbackProcessed: row.callback_processed === 1,
    rawCallback: parseJsonSafe(row.raw_callback),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicTransaction(tx: StoredTransaction): PublicTransactionRecord {
  return {
    checkoutRequestId: tx.checkoutRequestId,
    merchantRequestId: tx.merchantRequestId,
    phone: tx.maskedPhone,
    baseAmount: tx.baseAmount,
    feeRate: tx.feeRate,
    feePercent: tx.feePercent,
    fee: tx.fee,
    feeLabel: tx.feeLabel,
    exactTotal: tx.exactTotal,
    amountCharged: tx.amountCharged,
    paidAmount: tx.paidAmount,
    accountReference: tx.accountReference,
    transactionDesc: tx.transactionDesc,
    status: tx.status,
    resultCode: tx.resultCode,
    resultDesc: tx.resultDesc,
    mpesaReceiptNumber: tx.mpesaReceiptNumber,
    mpesaTransactionDate: tx.mpesaTransactionDate,
    customerMessage: tx.customerMessage,
    env: tx.env,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

export interface CreateTransactionInput {
  checkoutRequestId: string;
  merchantRequestId: string;
  phone: string;
  baseAmount: number;
  feeRate: number;
  feePercent: string;
  fee: number;
  exactTotal: number;
  amountCharged: number;
  accountReference: string;
  transactionDesc: string;
  shortCode: string;
  partyB: string;
  transactionType: string;
  env: MpesaEnvironment;
  status: TransactionStatus;
  customerMessage: string | null;
  darajaResponseCode: string | null;
  resultDesc: string | null;
  darajaTimestamp: string;
  callbackUrl: string;
}

export function createTransaction(input: CreateTransactionInput): StoredTransaction {
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO transactions (
      checkout_request_id, merchant_request_id, phone, base_amount, fee_rate, fee_percent,
      fee, fee_label, exact_total, amount_charged, account_reference, transaction_desc,
      short_code, party_b, transaction_type, env, status, customer_message,
      daraja_response_code, result_desc, daraja_timestamp, callback_url,
      callback_processed, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.checkoutRequestId,
    input.merchantRequestId,
    input.phone,
    input.baseAmount,
    input.feeRate,
    input.feePercent,
    input.fee,
    FEE_RECIPIENT_LABEL,
    input.exactTotal,
    input.amountCharged,
    input.accountReference,
    input.transactionDesc,
    input.shortCode,
    input.partyB,
    input.transactionType,
    input.env,
    input.status,
    input.customerMessage,
    input.darajaResponseCode,
    input.resultDesc,
    input.darajaTimestamp,
    input.callbackUrl,
    input.status === 'pending' ? 0 : 1,
    now,
    now,
  );

  const created = getTransactionByCheckoutId(input.checkoutRequestId);
  if (!created) {
    throw new Error('Failed to retrieve newly created transaction.');
  }
  return created;
}

export function getTransactionByCheckoutId(checkoutRequestId: string): StoredTransaction | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM transactions WHERE checkout_request_id = ? LIMIT 1')
    .get(checkoutRequestId) as unknown as TransactionRow | undefined;
  return row ? mapTransactionRow(row) : null;
}

export function listRecentTransactions(limit = 100): StoredTransaction[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 250);
  const rows = db
    .prepare('SELECT * FROM transactions ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as unknown as TransactionRow[];
  return rows.map(mapTransactionRow);
}

export function getAggregates(): TransactionAggregates {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT
        COUNT(*) AS transaction_count,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_count,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN fee ELSE 0 END), 0) AS completed_fees_total,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN base_amount ELSE 0 END), 0) AS completed_volume_total,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN COALESCE(paid_amount, amount_charged) ELSE 0 END), 0) AS completed_charged_total
      FROM transactions
    `)
    .get() as unknown as Record<string, number | null>;

  const webhookRow = db
    .prepare('SELECT COUNT(*) AS webhook_count FROM webhook_logs')
    .get() as unknown as Record<string, number | null>;

  return {
    transactionCount: Number(row?.transaction_count ?? 0),
    completedCount: Number(row?.completed_count ?? 0),
    pendingCount: Number(row?.pending_count ?? 0),
    failedCount: Number(row?.failed_count ?? 0),
    completedFeesTotal: Math.round(Number(row?.completed_fees_total ?? 0) * 100) / 100,
    completedVolumeTotal: Math.round(Number(row?.completed_volume_total ?? 0) * 100) / 100,
    completedChargedTotal: Math.round(Number(row?.completed_charged_total ?? 0) * 100) / 100,
    webhookCount: Number(webhookRow?.webhook_count ?? 0),
  };
}

export function insertWebhookLog(entry: {
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  matchStatus: WebhookMatchStatus;
  note: string | null;
  rawPayload: string;
}): void {
  const db = getDb();
  const truncatedPayload = entry.rawPayload.length > 32000
    ? `${entry.rawPayload.slice(0, 32000)}…[truncated]`
    : entry.rawPayload;

  db.prepare(`
    INSERT INTO webhook_logs (
      checkout_request_id, merchant_request_id, result_code, result_desc,
      match_status, note, raw_payload, received_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.checkoutRequestId,
    entry.merchantRequestId,
    entry.resultCode,
    entry.resultDesc,
    entry.matchStatus,
    entry.note,
    truncatedPayload,
    new Date().toISOString(),
  );
}

export function listWebhookLogs(limit = 100): WebhookLogEntry[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  const rows = db
    .prepare('SELECT * FROM webhook_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as unknown as WebhookRow[];

  return rows.map((row) => ({
    id: row.id,
    checkoutRequestId: row.checkout_request_id,
    merchantRequestId: row.merchant_request_id,
    resultCode: row.result_code,
    resultDesc: row.result_desc,
    matchStatus: row.match_status,
    note: row.note,
    rawPayload: row.raw_payload,
    receivedAt: row.received_at,
  }));
}

export interface CallbackProcessInput {
  checkoutRequestId: string;
  merchantRequestId: string | null;
  resultCode: number;
  resultDesc: string;
  paidAmount: number | null;
  mpesaReceiptNumber: string | null;
  mpesaTransactionDate: string | null;
  rawPayload: string;
}

export interface CallbackProcessResult {
  matchStatus: WebhookMatchStatus;
  note: string;
  updatedStatus?: TransactionStatus;
}

export function processStkCallbackAtomic(input: CallbackProcessInput): CallbackProcessResult {
  const db = getDb();
  const now = new Date().toISOString();
  const truncatedPayload = input.rawPayload.length > 32000
    ? `${input.rawPayload.slice(0, 32000)}…[truncated]`
    : input.rawPayload;

  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db
      .prepare('SELECT * FROM transactions WHERE checkout_request_id = ? LIMIT 1')
      .get(input.checkoutRequestId) as unknown as TransactionRow | undefined;

    if (!existing) {
      db.prepare(`
        INSERT INTO webhook_logs (
          checkout_request_id, merchant_request_id, result_code, result_desc,
          match_status, note, raw_payload, received_at
        ) VALUES (?, ?, ?, ?, 'unmatched', ?, ?, ?)
      `).run(
        input.checkoutRequestId,
        input.merchantRequestId,
        input.resultCode,
        input.resultDesc,
        'No matching STK Push transaction found; ledger unchanged.',
        truncatedPayload,
        now,
      );
      db.exec('COMMIT');
      return {
        matchStatus: 'unmatched',
        note: 'No matching STK Push transaction found.',
      };
    }

    if (
      input.merchantRequestId &&
      existing.merchant_request_id &&
      input.merchantRequestId !== existing.merchant_request_id
    ) {
      db.prepare(`
        INSERT INTO webhook_logs (
          checkout_request_id, merchant_request_id, result_code, result_desc,
          match_status, note, raw_payload, received_at
        ) VALUES (?, ?, ?, ?, 'mismatch', ?, ?, ?)
      `).run(
        input.checkoutRequestId,
        input.merchantRequestId,
        input.resultCode,
        input.resultDesc,
        'MerchantRequestID did not match tracked transaction; ledger unchanged.',
        truncatedPayload,
        now,
      );
      db.exec('COMMIT');
      return {
        matchStatus: 'mismatch',
        note: 'MerchantRequestID mismatch.',
      };
    }

    if (existing.callback_processed === 1 || existing.status !== 'pending') {
      db.prepare(`
        INSERT INTO webhook_logs (
          checkout_request_id, merchant_request_id, result_code, result_desc,
          match_status, note, raw_payload, received_at
        ) VALUES (?, ?, ?, ?, 'duplicate', ?, ?, ?)
      `).run(
        input.checkoutRequestId,
        input.merchantRequestId,
        input.resultCode,
        input.resultDesc,
        `Duplicate callback ignored; transaction already finalized as ${existing.status}.`,
        truncatedPayload,
        now,
      );
      db.exec('COMMIT');
      return {
        matchStatus: 'duplicate',
        note: 'Duplicate callback ignored.',
        updatedStatus: existing.status,
      };
    }

    const amountSufficient =
      input.resultCode !== 0 ||
      input.paidAmount === null ||
      input.paidAmount >= existing.amount_charged;

    const nextStatus: TransactionStatus =
      input.resultCode === 0 && amountSufficient ? 'completed' : 'failed';

    const finalDesc =
      input.resultCode === 0 && !amountSufficient
        ? `Paid amount (${input.paidAmount}) was below expected charge (${existing.amount_charged}).`
        : input.resultDesc;

    const updateResult = db.prepare(`
      UPDATE transactions
      SET
        status = ?,
        result_code = ?,
        result_desc = ?,
        paid_amount = ?,
        mpesa_receipt_number = ?,
        mpesa_transaction_date = ?,
        callback_processed = 1,
        raw_callback = ?,
        updated_at = ?
      WHERE checkout_request_id = ? AND callback_processed = 0
    `).run(
      nextStatus,
      input.resultCode,
      finalDesc,
      input.paidAmount,
      input.mpesaReceiptNumber,
      input.mpesaTransactionDate,
      truncatedPayload,
      now,
      input.checkoutRequestId,
    );

    const changed = Number(updateResult.changes ?? 0) > 0;
    const matchStatus: WebhookMatchStatus = changed ? 'matched' : 'duplicate';
    const note = changed
      ? `Updated transaction to ${nextStatus} (${FEE_RECIPIENT_LABEL}).`
      : 'Concurrent duplicate callback ignored.';

    db.prepare(`
      INSERT INTO webhook_logs (
        checkout_request_id, merchant_request_id, result_code, result_desc,
        match_status, note, raw_payload, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.checkoutRequestId,
      input.merchantRequestId,
      input.resultCode,
      finalDesc,
      matchStatus,
      note,
      truncatedPayload,
      now,
    );

    db.exec('COMMIT');
    return {
      matchStatus,
      note,
      updatedStatus: nextStatus,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getStoredAdminHash(): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT id, password_hash, created_at FROM admin_auth WHERE id = 1 LIMIT 1')
    .get() as unknown as AdminAuthRow | undefined;
  return row ? row.password_hash : null;
}

export function claimAdminPasswordHash(passwordHash: string): boolean {
  const db = getDb();
  const result = db.prepare(`
    INSERT OR IGNORE INTO admin_auth (id, password_hash, created_at)
    VALUES (1, ?, ?)
  `).run(passwordHash, new Date().toISOString());
  return Number(result.changes ?? 0) === 1;
}
