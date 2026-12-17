import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(_req: VercelRequest, res: VercelResponse) {
  const hasKey = Boolean(process.env.MPESA_CONSUMER_KEY);
  const hasSecret = Boolean(process.env.MPESA_CONSUMER_SECRET);
  const hasPasskey = Boolean(process.env.MPESA_PASSKEY);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    status: 'ok',
    env: process.env.MPESA_ENV || 'production',
    shortCode: process.env.MPESA_SHORTCODE || '6080569',
    partyB: process.env.MPESA_PARTY_B || '7423034',
    transactionType: process.env.MPESA_TRANSACTION_TYPE || 'CustomerBuyGoodsOnline',
    credentialsConfigured: hasKey && hasSecret && hasPasskey,
    serverTime: new Date().toISOString(),
  });
}
