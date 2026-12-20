import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  TIMEFRAME_MAP,
  fetchChartRaw,
  extractExtendedHours,
  searchSymbols,
  fetchQuickQuote,
} from './yahoo.mjs';
import { analyzeStock } from './quant.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const app = express();
const PORT = Number(process.env.PORT || 3456);

app.use(express.json());

// Basic CORS headers for local dev
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get('/api/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ results: [] });
    const results = await searchSymbols(q);
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err.message || 'ค้นหาหุ้นไม่สำเร็จ' });
  }
});

app.get('/api/watchlist', async (req, res) => {
  try {
    const raw = String(req.query.symbols || 'MU,NVDA,AAPL,TSLA,PTT.BK,ADVANC.BK');
    const symbols = raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 16);

    const settled = await Promise.allSettled(symbols.map((sym) => fetchQuickQuote(sym)));
    const items = settled
      .map((r, i) => (r.status === 'fulfilled' ? r.value : { symbol: symbols[i], error: true }))
      .filter((item) => !item.error);

    res.json({ items, updatedAt: new Date().toISOString() });
  } catch (err) {
    res.status(502).json({ error: err.message || 'ดึงข้อมูล Watchlist ไม่สำเร็จ' });
  }
});

app.get('/api/analyze', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'MU').trim().toUpperCase();
    const tf = TIMEFRAME_MAP[req.query.tf] ? String(req.query.tf) : '1d';
    const tfCfg = TIMEFRAME_MAP[tf];

    // Fetch daily structural data, requested chart timeframe, and short intraday extended-hours data in parallel
    const dailyPromise = fetchChartRaw(symbol, '1d', '1y', false, 25_000);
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
    });

    res.json({
      ...analysis,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err?.message || 'ไม่สามารถดึงข้อมูลหุ้นได้';
    const status = msg.includes('ไม่พบ') || msg.includes('404') ? 404 : 502;
    res.status(status).json({ error: msg });
  }
});

// Serve built React app in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API endpoint not found' });
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`StockSignal Pro server listening at http://localhost:${PORT}`);
});
