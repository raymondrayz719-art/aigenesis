/**
 * AI Genesis Pro — Market Data
 * Fetches live prices from CoinGecko (free, no API key).
 * Falls back to internal PRNG simulation if the fetch fails.
 */

const COINGECKO_IDS = {
  'BTC/USD': 'bitcoin',
  'ETH/USD': 'ethereum',
  'SOL/USD': 'solana',
  'XRP/USD': 'ripple',
  'ADA/USD': 'cardano',
  'DOGE/USD': 'dogecoin',
  'AVAX/USD': 'avalanche-2',
  'LINK/USD': 'chainlink',
  'LTC/USD': 'litecoin',
  'DOT/USD': 'polkadot',
};

const FALLBACK_PRICES = {
  'BTC/USD': 65000, 'ETH/USD': 3200, 'SOL/USD': 145,
  'XRP/USD': 0.6, 'ADA/USD': 0.45, 'DOGE/USD': 0.15,
  'AVAX/USD': 35, 'LINK/USD': 16, 'LTC/USD': 82, 'DOT/USD': 7,
};

// In-memory cache: { [pair]: { price, pct24h, timestamp } }
const priceCache = new Map();
const candleCache = new Map(); // { [pair]: CandleData[] }
const CACHE_TTL_MS = 30_000; // 30 seconds

function jitterPrice(base) {
  return base * (1 + (Math.random() - 0.5) * 0.002);
}

async function fetchLivePrices(pairs) {
  const ids = [...new Set(pairs.map((p) => COINGECKO_IDS[p]).filter(Boolean))];
  if (!ids.length) return {};
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'AI-Genesis-Pro/1.0' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`CoinGecko responded ${res.status}`);
  return await res.json();
}

export async function refreshPrices(pairs = Object.keys(COINGECKO_IDS)) {
  try {
    const data = await fetchLivePrices(pairs);
    const now = Date.now();
    for (const pair of pairs) {
      const id = COINGECKO_IDS[pair];
      if (!id || !data[id]) continue;
      const price = Number(data[id].usd);
      const pct24h = Number(data[id].usd_24h_change || 0);
      if (price > 0) {
        priceCache.set(pair, { price, pct24h, live: true, timestamp: now });
        appendCandle(pair, price, now);
      }
    }
    return true;
  } catch {
    // Fallback: use PRNG jitter on last known price
    const now = Date.now();
    for (const pair of pairs) {
      const last = priceCache.get(pair);
      const base = last ? last.price : FALLBACK_PRICES[pair] || 1000;
      const price = jitterPrice(base);
      priceCache.set(pair, { price, pct24h: last?.pct24h || 0, live: false, timestamp: now });
      appendCandle(pair, price, now);
    }
    return false;
  }
}

function appendCandle(pair, price, now) {
  const candles = candleCache.get(pair) || [];
  const minuteTs = Math.floor(now / 60_000) * 60; // seconds, 1-min candles
  const last = candles[candles.length - 1];
  if (last && last.time === minuteTs) {
    last.high = Math.max(last.high, price);
    last.low = Math.min(last.low, price);
    last.close = price;
  } else {
    candles.push({ time: minuteTs, open: price, high: price, low: price, close: price });
    if (candles.length > 300) candles.shift(); // keep 5 hours of 1-min candles
  }
  candleCache.set(pair, candles);
}

export function getPrice(pair) {
  const cached = priceCache.get(pair);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached;
  // Return fallback synchronously while async refresh happens in background
  return { price: FALLBACK_PRICES[pair] || 1000, pct24h: 0, live: false, timestamp: 0 };
}

export function getAllPrices() {
  return Object.keys(COINGECKO_IDS).map((pair) => {
    const d = priceCache.get(pair) || { price: FALLBACK_PRICES[pair] || 0, pct24h: 0, live: false };
    return { pair, price: d.price, pct24h: Number(d.pct24h.toFixed(2)), live: d.live };
  });
}

export function getCandles(pair, limit = 120) {
  const candles = candleCache.get(pair) || [];
  return candles.slice(-limit);
}

// Seed candles with historical-looking data on first load
export function seedCandles(pair, count = 120) {
  if (candleCache.has(pair)) return;
  const base = FALLBACK_PRICES[pair] || 1000;
  const now = Math.floor(Date.now() / 60_000) * 60;
  const candles = [];
  let price = base;
  for (let i = count; i >= 0; i--) {
    const t = now - i * 60;
    const change = price * (Math.random() - 0.5) * 0.004;
    const open = price;
    price = Math.max(0.01, price + change);
    const high = Math.max(open, price) * (1 + Math.random() * 0.002);
    const low = Math.min(open, price) * (1 - Math.random() * 0.002);
    candles.push({ time: t, open, high, low, close: price });
  }
  candleCache.set(pair, candles);
}

export function startMarketWorker({ intervalMs = 15_000, logger = console } = {}) {
  const pairs = Object.keys(COINGECKO_IDS);
  // Seed all pairs with synthetic history immediately
  for (const pair of pairs) seedCandles(pair);
  // First fetch
  refreshPrices(pairs).catch(() => {});
  const handle = setInterval(() => {
    refreshPrices(pairs).catch((err) => logger.error?.({ err }, 'market_refresh_failed'));
  }, intervalMs);
  handle.unref?.();
  return () => clearInterval(handle);
}
