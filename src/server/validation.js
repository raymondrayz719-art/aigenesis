import { z } from 'zod';

export const idSchema = z.string().uuid();
export const depositSchema = z.object({
  asset: z.enum(['BTC','ETH','USDC']),
  network: z.enum(['Bitcoin','Ethereum','Polygon']),
  amount: z.union([z.string(), z.number()])
});
export const activationSchema = z.object({ passkey: z.string().min(12).max(128) });
export const configurationSchema = z.object({
  amountCents: z.number().int().min(0).max(100000000),
  pair: z.enum(['BTC/USD','ETH/USD','SOL/USD','XRP/USD','ADA/USD','DOGE/USD','AVAX/USD','LINK/USD','LTC/USD','DOT/USD']),
  timeframe: z.enum(['1m','5m','15m','1h']),
  durationMinutes: z.number().int().min(1).max(1440),
  riskBps: z.number().int().min(1).max(1000),
  stopLossBps: z.number().int().min(1).max(5000),
  takeProfitBps: z.number().int().min(1).max(10000),
  maxOpenPositions: z.number().int().min(1).max(10),
  maxDrawdownBps: z.number().int().min(1).max(10000),
  dailyLossLimitCents: z.number().int().min(0).max(100000000)
});
export const withdrawalSchema = z.object({
  amount: z.union([z.string(),z.number()]), asset: z.enum(['BTC','ETH','USDC']),
  network: z.enum(['Bitcoin','Ethereum','Polygon']), destination: z.string().trim().min(20).max(128)
});
export const feeSchema = z.object({ depositFeeCents: z.number().int().min(0).max(100000) });

export function networkIdFor(asset, network) {
  if (asset === 'BTC' && network === 'Bitcoin') return 'bitcoin-mainnet';
  if (asset === 'ETH' && network === 'Ethereum') return 'ethereum-mainnet';
  if (asset === 'USDC' && network === 'Ethereum') return 'ethereum-usdc';
  if (asset === 'USDC' && network === 'Polygon') return 'polygon-usdc';
  return null;
}

export function validAddress(asset, network, value) {
  const address = String(value || '').trim();
  if (asset === 'BTC' && network === 'Bitcoin') {
    return /^(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(address);
  }
  if ((asset === 'ETH' && network === 'Ethereum') || (asset === 'USDC' && ['Ethereum','Polygon'].includes(network))) {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
  }
  return false;
}
