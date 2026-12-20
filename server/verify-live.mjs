const BASE = 'http://127.0.0.1:3456';

async function check(label, path) {
  const res = await fetch(`${BASE}${path}`);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${label} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return path.startsWith('/api/') ? JSON.parse(text) : text;
}

const html = await check('Index HTML', '/');
if (!html.includes('StockSignal Pro')) throw new Error('Index HTML missing title');

const health = await check('Health', '/api/health');
console.log('HEALTH:', health);

const mu = await check('MU Daily', '/api/analyze?symbol=MU&tf=1d');
console.log('MU LIVE ANALYSIS:', {
  symbol: mu.quote.symbol,
  name: mu.quote.name,
  price: mu.quote.price,
  prevClose: mu.quote.prevClose,
  changePct: mu.quote.changePct,
  sessionState: mu.quote.sessionState,
  preMarket: mu.quote.preMarketPrice,
  postMarket: mu.quote.postMarketPrice,
  candlesCount: mu.candles.length,
  score: mu.signal.score,
  verdict: mu.signal.verdictLabel,
  buyZone: `${mu.swingPlan.buyLow} - ${mu.swingPlan.buyHigh}`,
  stopLoss: mu.swingPlan.stopLoss,
  tp1: mu.swingPlan.tp1,
  tp2: mu.swingPlan.tp2,
  rr1: mu.swingPlan.rr1,
  nextDayOpen: mu.nextDayOpen.estimatedOpen,
  expectedGapPct: mu.nextDayOpen.expectedGapPct,
  openRange: `${mu.nextDayOpen.bearishOpen} - ${mu.nextDayOpen.bullishOpen}`,
  gapUpProb: `${mu.nextDayOpen.gapUpProbability}%`,
  anchorMode: mu.nextDayOpen.anchorMode,
});

const mu5m = await check('MU 5m', '/api/analyze?symbol=MU&tf=5m');
console.log('MU 5M CANDLES:', mu5m.candles.length);

const ptt = await check('PTT.BK Daily', '/api/analyze?symbol=PTT.BK&tf=1d');
console.log('PTT.BK LIVE ANALYSIS:', {
  symbol: ptt.quote.symbol,
  currency: ptt.quote.currency,
  price: ptt.quote.price,
  buyZone: `${ptt.swingPlan.buyLow} - ${ptt.swingPlan.buyHigh}`,
  nextDayOpen: ptt.nextDayOpen.estimatedOpen,
  gapUpProb: `${ptt.nextDayOpen.gapUpProbability}%`,
});

const search = await check('Search Micron', '/api/search?q=micron');
console.log('SEARCH RESULTS:', search.results.slice(0, 3).map((r) => r.symbol));
console.log('ALL LIVE VERIFICATIONS PASSED!');
