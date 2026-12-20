// Yahoo Finance data fetcher with caching & extended-hours extraction

const CACHE = new Map();
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const TIMEFRAME_MAP = {
  '1m': { interval: '1m', range: '5d', ttlMs: 12_000, isIntraday: true },
  '5m': { interval: '5m', range: '1mo', ttlMs: 15_000, isIntraday: true },
  '15m': { interval: '15m', range: '1mo', ttlMs: 20_000, isIntraday: true },
  '1h': { interval: '60m', range: '3mo', ttlMs: 30_000, isIntraday: true },
  '1d': { interval: '1d', range: '1y', ttlMs: 30_000, isIntraday: false },
  '1wk': { interval: '1wk', range: '5y', ttlMs: 60_000, isIntraday: false },
};

function getCache(key) {
  const entry = CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    CACHE.delete(key);
    return null;
  }
  return entry.data;
}

function setCache(key, data, ttlMs) {
  CACHE.set(key, { data, expiresAt: Date.now() + ttlMs });
  if (CACHE.size > 300) {
    const oldestKey = CACHE.keys().next().value;
    CACHE.delete(oldestKey);
  }
}

async function fetchJsonWithFallback(pathAndQuery) {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastError = null;

  for (const host of hosts) {
    const url = `https://${host}${pathAndQuery}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        lastError = new Error(`Yahoo HTTP ${res.status}: ${text.slice(0, 140)}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Failed to fetch from Yahoo Finance');
}

function parseCandles(result) {
  const timestamps = result?.timestamp || [];
  const quote = result?.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const candles = [];
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];

    if (
      t == null ||
      o == null ||
      h == null ||
      l == null ||
      c == null ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c)
    ) {
      continue;
    }

    candles.push({
      time: Number(t),
      open: Number(o),
      high: Number(h),
      low: Number(l),
      close: Number(c),
      volume: Number.isFinite(v) ? Number(v) : 0,
    });
  }
  return candles;
}

export async function fetchChartRaw(symbol, interval = '1d', range = '1y', includePrePost = true, ttlMs = 20_000) {
  const cleanSymbol = symbol.trim().toUpperCase();
  const cacheKey = `chart:${cleanSymbol}:${interval}:${range}:${includePrePost}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const qs = new URLSearchParams({
    interval,
    range,
    includePrePost: includePrePost ? 'true' : 'false',
    events: 'div,splits',
  });
  const json = await fetchJsonWithFallback(`/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?${qs.toString()}`);

  const errorObj = json?.chart?.error;
  if (errorObj) {
    throw new Error(errorObj.description || `ไม่พบข้อมูลหุ้น "${cleanSymbol}"`);
  }
  const result = json?.chart?.result?.[0];
  if (!result) {
    throw new Error(`ไม่พบข้อมูลกราฟสำหรับ "${cleanSymbol}"`);
  }

  const parsed = {
    meta: result.meta || {},
    candles: parseCandles(result),
  };

  setCache(cacheKey, parsed, ttlMs);
  return parsed;
}

/**
 * Extracts real-time pre-market / post-market quote details using both meta
 * and intraday extended-hours candles (since Yahoo sometimes omits meta fields).
 */
export function extractExtendedHours(intradayData, dailyMeta) {
  const meta = intradayData?.meta || dailyMeta || {};
  const candles = intradayData?.candles || [];
  const periods = meta.currentTradingPeriod || {};

  const preStart = periods.pre?.start ?? null;
  const preEnd = periods.pre?.end ?? null;
  const regStart = periods.regular?.start ?? null;
  const regEnd = periods.regular?.end ?? null;
  const postStart = periods.post?.start ?? null;
  const postEnd = periods.post?.end ?? null;

  let preMarketPrice = Number.isFinite(meta.preMarketPrice) ? Number(meta.preMarketPrice) : null;
  let preMarketTime = Number.isFinite(meta.preMarketTime) ? Number(meta.preMarketTime) : null;
  let postMarketPrice = Number.isFinite(meta.postMarketPrice) ? Number(meta.postMarketPrice) : null;
  let postMarketTime = Number.isFinite(meta.postMarketTime) ? Number(meta.postMarketTime) : null;

  if (candles.length > 0) {
    for (let i = candles.length - 1; i >= 0; i--) {
      const c = candles[i];
      if (!postMarketPrice && postStart && postEnd && c.time >= postStart && c.time <= postEnd) {
        postMarketPrice = c.close;
        postMarketTime = c.time;
      }
      if (!preMarketPrice && preStart && preEnd && c.time >= preStart && c.time <= preEnd) {
        preMarketPrice = c.close;
        preMarketTime = c.time;
      }
      if (preMarketPrice && postMarketPrice) break;
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  let sessionState = 'CLOSED';
  if (regStart && regEnd && nowSec >= regStart && nowSec <= regEnd) {
    sessionState = 'REGULAR';
  } else if (preStart && preEnd && nowSec >= preStart && nowSec <= preEnd) {
    sessionState = 'PRE_MARKET';
  } else if (postStart && postEnd && nowSec >= postStart && nowSec <= postEnd) {
    sessionState = 'POST_MARKET';
  }

  // Determine whether preMarket or postMarket is newer than regular close
  const regularTime = Number(meta.regularMarketTime || 0);
  const hasFreshPreMarket = preMarketPrice != null && preMarketTime != null && preMarketTime > regularTime;
  const hasFreshPostMarket = postMarketPrice != null && postMarketTime != null && postMarketTime >= regularTime;

  return {
    sessionState,
    preMarketPrice: hasFreshPreMarket ? preMarketPrice : null,
    preMarketTime: hasFreshPreMarket ? preMarketTime : null,
    hasFreshPreMarket,
    postMarketPrice: hasFreshPostMarket ? postMarketPrice : null,
    postMarketTime: hasFreshPostMarket ? postMarketTime : null,
    hasFreshPostMarket,
    tradingPeriods: {
      pre: periods.pre || null,
      regular: periods.regular || null,
      post: periods.post || null,
    },
  };
}

export async function searchSymbols(query) {
  const q = query.trim();
  if (!q) return [];
  const cacheKey = `search:${q.toLowerCase()}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const qs = new URLSearchParams({
    q,
    quotesCount: '10',
    newsCount: '0',
    enableFuzzyQuery: 'true',
  });
  const json = await fetchJsonWithFallback(`/v1/finance/search?${qs.toString()}`);
  const quotes = (json?.quotes || [])
    .filter((item) => item?.symbol && ['EQUITY', 'ETF', 'INDEX', 'CRYPTOCURRENCY'].includes(item.quoteType))
    .map((item) => ({
      symbol: item.symbol,
      name: item.shortname || item.longname || item.symbol,
      exchange: item.exchDisp || item.exchange || '',
      type: item.quoteType || 'EQUITY',
    }));

  setCache(cacheKey, quotes, 60_000);
  return quotes;
}

export async function fetchQuickQuote(symbol) {
  const cleanSymbol = symbol.trim().toUpperCase();
  const data = await fetchChartRaw(cleanSymbol, '1d', '5d', false, 20_000);
  const meta = data.meta || {};
  const candles = data.candles || [];
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles.length >= 2 ? candles[candles.length - 2] : null;

  const price = Number.isFinite(meta.regularMarketPrice)
    ? Number(meta.regularMarketPrice)
    : lastCandle?.close ?? 0;
  const prevClose = Number.isFinite(meta.chartPreviousClose) && candles.length <= 1
    ? Number(meta.chartPreviousClose)
    : Number.isFinite(meta.previousClose)
      ? Number(meta.previousClose)
      : prevCandle?.close ?? meta.chartPreviousClose ?? price;

  const change = price - prevClose;
  const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;

  return {
    symbol: meta.symbol || cleanSymbol,
    name: meta.shortName || meta.longName || cleanSymbol,
    currency: meta.currency || (cleanSymbol.endsWith('.BK') ? 'THB' : 'USD'),
    exchange: meta.exchangeName || '',
    price,
    prevClose,
    change,
    changePct,
  };
}
