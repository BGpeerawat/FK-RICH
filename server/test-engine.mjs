import assert from 'node:assert/strict';
import {
  calcEMA,
  calcRSI,
  calcMACD,
  calcATR,
  estimateNextDayOpen,
  analyzeStock,
} from './quant.mjs';

// Generate realistic synthetic OHLCV dataset (160 daily candles)
function makeSyntheticDaily(count = 160, startPrice = 500) {
  const candles = [];
  let price = startPrice;
  const startTs = Math.floor(Date.now() / 1000) - count * 86400;

  for (let i = 0; i < count; i++) {
    const gap = Math.sin(i * 0.35) * 0.008 + 0.0015;
    const open = price * (1 + gap);
    const body = Math.cos(i * 0.25) * 0.018 + 0.002;
    const close = open * (1 + body);
    const high = Math.max(open, close) * 1.014;
    const low = Math.min(open, close) * 0.986;
    candles.push({
      time: startTs + i * 86400,
      open,
      high,
      low,
      close,
      volume: 20_000_000 + (i % 7) * 3_500_000,
    });
    price = close;
  }
  return candles;
}

const daily = makeSyntheticDaily(160, 500);
const closes = daily.map((c) => c.close);

const ema20 = calcEMA(closes, 20);
assert.ok(ema20[19] != null && Number.isFinite(ema20[19]), 'EMA20 should start at index 19');

const rsi = calcRSI(closes, 14);
const lastRsi = rsi[rsi.length - 1];
assert.ok(lastRsi >= 0 && lastRsi <= 100, `RSI out of range: ${lastRsi}`);

const macd = calcMACD(closes);
assert.ok(macd.histogram[macd.histogram.length - 1] != null, 'MACD histogram should be populated');

const atr = calcATR(daily, 14);
assert.ok(atr[atr.length - 1] > 0, 'ATR should be positive');

// Test Quant-only Next-Day Open Estimate
const estQuant = estimateNextDayOpen({
  dailyCandles: daily,
  livePrice: daily[daily.length - 1].close,
  extendedHours: { sessionState: 'CLOSED' },
  indicators: { ema5: closes[closes.length - 1], ema20: ema20[ema20.length - 1], rsi: lastRsi, atr: atr[atr.length - 1] },
});
assert.ok(estQuant.estimatedOpen > 0, 'Estimated open should be positive');
assert.ok(estQuant.bearishOpen < estQuant.estimatedOpen && estQuant.estimatedOpen < estQuant.bullishOpen, 'Open confidence band ordering');
assert.ok(estQuant.gapUpProbability + estQuant.gapDownProbability === 100, 'Gap probabilities must sum to 100');

// Test Pre-Market Anchored Next-Day Open Estimate
const prePrice = daily[daily.length - 1].close * 1.03;
const estPre = estimateNextDayOpen({
  dailyCandles: daily,
  livePrice: daily[daily.length - 1].close,
  extendedHours: {
    sessionState: 'PRE_MARKET',
    preMarketPrice: prePrice,
    preMarketTime: Math.floor(Date.now() / 1000),
    hasFreshPreMarket: true,
  },
  indicators: { ema5: closes[closes.length - 1], ema20: ema20[ema20.length - 1], rsi: lastRsi, atr: atr[atr.length - 1] },
});
assert.equal(estPre.anchorMode, 'PRE_MARKET_LIVE');
assert.ok(estPre.estimatedOpen > daily[daily.length - 1].close * 1.015, 'Pre-market anchor should pull estimate upward');

// Test full analyzeStock pipeline
const result = analyzeStock({
  dailyCandles: daily,
  chartCandles: daily,
  meta: {
    symbol: 'MU',
    shortName: 'Micron Technology, Inc.',
    currency: 'USD',
    exchangeName: 'NMS',
    regularMarketPrice: daily[daily.length - 1].close,
  },
  extendedHours: { sessionState: 'CLOSED' },
  timeframe: '1d',
});

assert.ok(result.swingPlan.buyLow < result.swingPlan.buyHigh, 'buyLow < buyHigh');
assert.ok(result.swingPlan.stopLoss < result.swingPlan.buyLow, 'stopLoss < buyLow');
assert.ok(result.swingPlan.tp1 > result.swingPlan.idealEntry, 'tp1 > idealEntry');
assert.ok(result.swingPlan.tp2 > result.swingPlan.tp1, 'tp2 > tp1');
assert.equal(result.dcaPlan.tranches.length, 3, 'DCA should have 3 tranches');
assert.ok(result.nextDayOpen.estimatedOpen > 0, 'Next day open should be present');

console.log('ALL QUANT ENGINE UNIT TESTS PASSED!');
console.log({
  price: result.quote.price,
  score: result.signal.score,
  verdict: result.signal.verdictLabel,
  buyZone: `${result.swingPlan.buyLow} - ${result.swingPlan.buyHigh}`,
  sl: result.swingPlan.stopLoss,
  tp1: result.swingPlan.tp1,
  tp2: result.swingPlan.tp2,
  nextDayOpen: result.nextDayOpen.estimatedOpen,
  openRange: `${result.nextDayOpen.bearishOpen} - ${result.nextDayOpen.bullishOpen}`,
});
