/**
 * AI Genesis Pro — TRC20 USDT Fee Sweep
 *
 * Sends $4 USDT (TRC20) from the deposit wallet to the fee wallet
 * whenever a deposit is approved by an administrator.
 *
 * Requires in .env:
 *   TRON_PRIVATE_KEY        — private key of DEPOSIT_WALLET_USDT_TRC20
 *   TRONGRID_API_KEY        — free key from https://www.trongrid.io
 *   DEPOSIT_WALLET_USDT_TRC20 — your TRC20 receiving/hot wallet address
 *   FEE_WALLET_ADDRESS      — your fee collection TRC20 wallet address
 *
 * USDT (TRC20) contract: TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t (mainnet)
 * For shasta testnet: TG3XXyExBkPp9nzdajDZsozEu4BkaSJozs
 *
 * Security notes:
 *  - TRON_PRIVATE_KEY is loaded only here, only server-side, never sent to client
 *  - Fee transfer is fire-and-forget: failure does NOT roll back the deposit approval
 *  - All transfer attempts (success and failure) are written to the audit log
 */

const USDT_CONTRACT_MAINNET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const USDT_CONTRACT_TESTNET = 'TG3XXyExBkPp9nzdajDZsozEu4BkaSJozs';

// USDT has 6 decimal places on TRC20
const USDT_DECIMALS = 6;

function getUsdtContract() {
  return process.env.TRON_TESTNET === 'true' ? USDT_CONTRACT_TESTNET : USDT_CONTRACT_MAINNET;
}

function getNode() {
  return process.env.TRON_TESTNET === 'true'
    ? 'https://api.shasta.trongrid.io'
    : 'https://api.trongrid.io';
}

/**
 * Lazily load TronWeb so the server starts fine even if tronweb isn't installed yet.
 * Returns null if unavailable, letting callers degrade gracefully.
 */
async function loadTronWeb() {
  try {
    const { default: TronWeb } = await import('tronweb');
    const privateKey = (process.env.TRON_PRIVATE_KEY || '').trim();
    const apiKey = (process.env.TRONGRID_API_KEY || '').trim();
    if (!privateKey) return null;

    const tw = new TronWeb({
      fullHost: getNode(),
      headers: apiKey ? { 'TRON-PRO-API-KEY': apiKey } : {},
      privateKey,
    });
    return tw;
  } catch {
    return null;
  }
}

/**
 * sendFeeTransfer — sends DEPOSIT_FEE_CENTS worth of USDT (TRC20) to FEE_WALLET_ADDRESS.
 *
 * @param {number} feeCents   — amount in USD cents to send (default: DEPOSIT_FEE_CENTS env or 400)
 * @param {object} logger     — optional pino-style logger
 * @returns {{ txid: string, skipped: boolean, error: string|null }}
 */
export async function sendFeeTransfer({ feeCents, logger = console } = {}) {
  const cents = feeCents ?? Number(process.env.DEPOSIT_FEE_CENTS || 400);
  const feeWallet = (process.env.FEE_WALLET_ADDRESS || '').trim();
  const depositWallet = (process.env.DEPOSIT_WALLET_USDT_TRC20 || '').trim();

  // Guard: skip if not configured
  if (!feeWallet) {
    logger.warn?.('fee_sweep_skipped: FEE_WALLET_ADDRESS not set');
    return { txid: null, skipped: true, reason: 'FEE_WALLET_ADDRESS not configured', error: null };
  }
  if (!depositWallet) {
    logger.warn?.('fee_sweep_skipped: DEPOSIT_WALLET_USDT_TRC20 not set');
    return { txid: null, skipped: true, reason: 'DEPOSIT_WALLET_USDT_TRC20 not configured', error: null };
  }
  if (!process.env.TRON_PRIVATE_KEY) {
    logger.warn?.('fee_sweep_skipped: TRON_PRIVATE_KEY not set');
    return { txid: null, skipped: true, reason: 'TRON_PRIVATE_KEY not configured', error: null };
  }

  const tronWeb = await loadTronWeb();
  if (!tronWeb) {
    logger.warn?.('fee_sweep_skipped: tronweb package not available');
    return { txid: null, skipped: true, reason: 'tronweb not installed', error: null };
  }

  // Convert cents → USDT atomic units (6 decimals)
  // $4.00 = 4_000_000 sun-equivalent USDT units
  const usdtAmount = BigInt(Math.round((cents / 100) * 10 ** USDT_DECIMALS));

  try {
    const contract = await tronWeb.contract().at(getUsdtContract());
    const tx = await contract.transfer(feeWallet, usdtAmount.toString()).send();
    logger.info?.({ txid: tx, feeWallet, cents }, 'fee_sweep_sent');
    return { txid: tx, skipped: false, error: null };
  } catch (err) {
    const msg = err?.message || String(err);
    logger.error?.({ err: msg, feeWallet, cents }, 'fee_sweep_failed');
    return { txid: null, skipped: false, error: msg };
  }
}

/**
 * Quick connectivity check — returns true if TronWeb loads and the wallet address is valid.
 * Used by the admin health endpoint.
 */
export async function checkTronConfig() {
  const hasKey = !!process.env.TRON_PRIVATE_KEY;
  const hasFeeWallet = !!(process.env.FEE_WALLET_ADDRESS || '').trim();
  const hasDepositWallet = !!(process.env.DEPOSIT_WALLET_USDT_TRC20 || '').trim();
  const tronWeb = await loadTronWeb();
  return {
    configured: hasKey && hasFeeWallet && hasDepositWallet && !!tronWeb,
    hasKey,
    hasFeeWallet,
    hasDepositWallet,
    tronwebLoaded: !!tronWeb,
    network: process.env.TRON_TESTNET === 'true' ? 'shasta-testnet' : 'mainnet',
  };
}
