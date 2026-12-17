import type {
  FeeBreakdown,
  FeeTier,
  MpesaEnvironment,
  TransactionStatus,
  WebhookMatchStatus,
} from '../../shared/fees.ts';

export type NavSection = 'overview' | 'transactions' | 'stk-push' | 'endpoints' | 'webhooks';

export interface HealthResponse {
  status: string;
  env: MpesaEnvironment;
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

export interface AdminAuthMode {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
}

export interface PublicStatusResponse {
  appName: string;
  appId: string;
  env: MpesaEnvironment;
  shortCode: string;
  partyB: string;
  transactionType: string;
  darajaBaseUrl: string;
  feeRecipientLabel: string;
  callbackUrl: string;
  callbackIsPublicHttps: boolean;
  callbackTokenProtected: boolean;
  callbackSource: string;
  publicOrigin: string;
  feeTiers: FeeTier[];
  credentials: CredentialStatus;
  endpoints: EndpointDescriptor[];
  transactionCount: number;
  completedCount: number;
  pendingCount: number;
  failedCount: number;
  completedFeesTotal: number;
  completedVolumeTotal: number;
  completedChargedTotal: number;
  webhookCount: number;
  adminAuth: AdminAuthMode;
  authenticated: boolean;
  serverTime: string;
}

export interface TransactionRecord {
  id?: number;
  checkoutRequestId: string;
  merchantRequestId: string;
  phone: string;
  maskedPhone?: string;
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
  shortCode?: string;
  partyB?: string;
  transactionType?: string;
  env: MpesaEnvironment;
  status: TransactionStatus;
  resultCode: number | null;
  resultDesc: string | null;
  mpesaReceiptNumber: string | null;
  mpesaTransactionDate: string | null;
  customerMessage: string | null;
  darajaResponseCode?: string | null;
  darajaTimestamp?: string;
  callbackUrl?: string;
  callbackProcessed?: boolean;
  rawCallback?: unknown | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewResponse extends Omit<PublicStatusResponse, 'adminAuth' | 'authenticated'> {
  recentTransactions: TransactionRecord[];
}

export interface WebhookLogRecord {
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

export interface StkPushResponse {
  success?: boolean;
  error?: string;
  missing?: string[];
  credentialsConfigured?: boolean;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  responseCode?: string;
  responseDescription?: string;
  customerMessage?: string;
  status?: TransactionStatus;
  phone?: string;
  baseAmount?: number;
  fee?: number;
  feeRate?: number;
  feePercent?: string;
  feeLabel?: string;
  exactTotal?: number;
  amountCharged?: number;
  accountReference?: string;
  transactionDesc?: string;
  shortCode?: number;
  partyB?: number;
  transactionType?: string;
  env?: MpesaEnvironment;
  callbackUrl?: string;
  timestamp?: string;
  feeBreakdown?: FeeBreakdown;
  upstream?: Record<string, unknown>;
}
