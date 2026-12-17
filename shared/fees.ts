export const APP_PACKAGE_ID = 'com.aistudio.xmarkets.kmpqzx';
export const FEE_RECIPIENT_LABEL = 'Fee sent to XMARKETS';
export const MIN_AMOUNT_KES = 1;
export const MAX_AMOUNT_KES = 250000;

export type TransactionStatus = 'pending' | 'completed' | 'failed';
export type MpesaEnvironment = 'production' | 'sandbox';
export type WebhookMatchStatus = 'matched' | 'duplicate' | 'unmatched' | 'mismatch' | 'invalid';

export interface FeeTier {
  id: string;
  rangeLabel: string;
  minInclusive: number;
  maxInclusive: number | null;
  minExclusive?: number;
  rate: number;
  percentLabel: string;
}

export const FEE_TIERS: readonly FeeTier[] = [
  {
    id: 'tier_micro',
    rangeLabel: 'Below KES 100',
    minInclusive: 1,
    maxInclusive: 99.99,
    rate: 0.001,
    percentLabel: '0.1%',
  },
  {
    id: 'tier_standard',
    rangeLabel: 'KES 100 – 1,000',
    minInclusive: 100,
    maxInclusive: 1000,
    rate: 0.01,
    percentLabel: '1%',
  },
  {
    id: 'tier_growth',
    rangeLabel: 'KES 1,001 – 10,000',
    minInclusive: 1000.01,
    minExclusive: 1000,
    maxInclusive: 10000,
    rate: 0.02,
    percentLabel: '2%',
  },
  {
    id: 'tier_high',
    rangeLabel: 'Above KES 10,000',
    minInclusive: 10000.01,
    minExclusive: 10000,
    maxInclusive: null,
    rate: 0.05,
    percentLabel: '5%',
  },
];

export interface FeeBreakdown {
  baseAmount: number;
  tierId: string;
  tierLabel: string;
  feeRate: number;
  feePercent: string;
  fee: number;
  exactTotal: number;
  amountCharged: number;
  feeLabel: string;
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveFeeTier(amount: number): FeeTier {
  if (amount < 100) {
    return FEE_TIERS[0];
  }
  if (amount <= 1000) {
    return FEE_TIERS[1];
  }
  if (amount <= 10000) {
    return FEE_TIERS[2];
  }
  return FEE_TIERS[3];
}

export function calculateTieredFee(rawAmount: number): FeeBreakdown {
  const baseAmount = roundCurrency(rawAmount);
  const tier = resolveFeeTier(baseAmount);
  const fee = roundCurrency(baseAmount * tier.rate);
  const exactTotal = roundCurrency(baseAmount + fee);
  // Safaricom Daraja STK Push requires an integer KES Amount >= 1.
  const amountCharged = Math.max(1, Math.round(exactTotal));

  return {
    baseAmount,
    tierId: tier.id,
    tierLabel: tier.rangeLabel,
    feeRate: tier.rate,
    feePercent: tier.percentLabel,
    fee,
    exactTotal,
    amountCharged,
    feeLabel: FEE_RECIPIENT_LABEL,
  };
}

export function normalizeKenyanPhone(input: unknown): string | null {
  if (typeof input !== 'string' && typeof input !== 'number') {
    return null;
  }

  const cleaned = String(input).trim().replace(/[\s\-()]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(cleaned)) {
    return null;
  }

  let normalized = cleaned;
  if (/^0[17]\d{8}$/.test(cleaned)) {
    normalized = `254${cleaned.slice(1)}`;
  } else if (/^[17]\d{8}$/.test(cleaned)) {
    normalized = `254${cleaned}`;
  }

  if (!/^254[17]\d{8}$/.test(normalized)) {
    return null;
  }

  return normalized;
}

export function maskPhone(phone: string): string {
  if (!phone || phone.length < 7) {
    return '••••';
  }
  const head = phone.slice(0, 4);
  const tail = phone.slice(-3);
  return `${head}•••••${tail}`;
}

export function formatKes(amount: number, decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `KES ${safe.toLocaleString('en-KE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
