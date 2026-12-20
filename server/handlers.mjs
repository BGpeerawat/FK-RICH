import {
  TIMEFRAME_MAP,
  fetchChartRaw,
  extractExtendedHours,
  searchSymbols,
  fetchQuickQuote,
} from './yahoo.mjs';
import { analyzeStock } from './quant.mjs';
import { getMT5State, sendMT5Command } from './mt5-bridge.mjs';

function applyCors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

function getQuery(req) {
  if (req.query && typeof req.query === 'object' && Object.keys(req.query).length > 0) {
    return req.query;
  }
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

export async function handleHealth(req, res) {
  if (applyCors(req, res)) return;
  res.status(200).json({ ok: true, timestamp: new Date().toISOString() });
}

export async function handleSearch(req, res) {
  if (applyCors(req, res)) return;
  try {
    const query = getQuery(req);
    const q = String(query.q || '').trim();
    if (!q) return res.status(200).json({ results: [] });
    const results = await searchSymbols(q);
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json({ results });
  } catch (err) {
    res.status(502).json({ error: err?.message || 'ค้นหาหุ้นไม่สำเร็จ' });
  }
}

export async function handleWatchlist(req, res) {
  if (applyCors(req, res)) return;
  try {
    const query = getQuery(req);
    const raw = String(query.symbols || 'MU,NVDA,AAPL,TSLA,PTT.BK,ADVANC.BK');
    const symbols = raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 16);

    const settled = await Promise.allSettled(symbols.map((sym) => fetchQuickQuote(sym)));
    const items = settled
      .map((r, i) => (r.status === 'fulfilled' ? r.value : { symbol: symbols[i], error: true }))
      .filter((item) => !item.error);

    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=40');
    res.status(200).json({ items, updatedAt: new Date().toISOString() });
  } catch (err) {
    res.status(502).json({ error: err?.message || 'ดึงข้อมูล Watchlist ไม่สำเร็จ' });
  }
}

export async function handleAnalyze(req, res) {
  if (applyCors(req, res)) return;
  try {
    const query = getQuery(req);
    const symbol = String(query.symbol || 'MU').trim().toUpperCase();
    const tf = TIMEFRAME_MAP[query.tf] ? String(query.tf) : '1d';
    const tfCfg = TIMEFRAME_MAP[tf];
    const riskProfile = ['balanced', 'aggressive', 'conservative'].includes(query.profile)
      ? String(query.profile)
      : 'balanced';

    const dailyPromise = fetchChartRaw(symbol, '1d', '5y', false, 25_000).catch(() =>
      fetchChartRaw(symbol, '1d', '1y', false, 25_000)
    );
    const chartPromise =
      tf === '1d'
        ? dailyPromise
        : fetchChartRaw(symbol, tfCfg.interval, tfCfg.range, tfCfg.isIntraday, tfCfg.ttlMs);
    const extPromise =
      tf === '1m' || tf === '5m'
        ? chartPromise
        : fetchChartRaw(symbol, '5m', '5d', true, 15_000).catch(() => null);

    const [dailyData, chartData, extData] = await Promise.all([
      dailyPromise,
      chartPromise,
      extPromise,
    ]);

    if (!dailyData.candles || dailyData.candles.length < 5) {
      return res.status(404).json({
        error: `ข้อมูลราคาย้อนหลังของ "${symbol}" ไม่เพียงพอสำหรับการวิเคราะห์ (ลองใส่ .BK สำหรับหุ้นไทย เช่น PTT.BK)`,
      });
    }

    const extendedHours = extractExtendedHours(extData, dailyData.meta);
    const analysis = analyzeStock({
      dailyCandles: dailyData.candles,
      chartCandles: chartData.candles.length > 0 ? chartData.candles : dailyData.candles,
      meta: extData?.meta || chartData.meta || dailyData.meta,
      extendedHours,
      timeframe: tf,
      riskProfile,
    });

    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    res.status(200).json({
      ...analysis,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err?.message || 'ไม่สามารถดึงข้อมูลหุ้นได้';
    const status = msg.includes('ไม่พบ') || msg.includes('404') ? 404 : 502;
    res.status(status).json({ error: msg });
  }
}

export async function handleMT5(req, res) {
  if (applyCors(req, res)) return;
  if (req.method === 'GET') {
    const state = getMT5State();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(state);
  }
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        body = JSON.parse(body || '{}');
      }
      const outcome = await sendMT5Command(body || {});
      return res.status(outcome.status || (outcome.ok ? 200 : 400)).json(outcome);
    } catch (err) {
      return res.status(400).json({ ok: false, error: err?.message || 'คำสั่งไม่ถูกต้อง' });
    }
  }
  return res.status(405).json({ error: 'Method not allowed' });
}
