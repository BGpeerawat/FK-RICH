import assert from 'node:assert/strict';
import {
  calcEMA,
  calcRSI,
  calcMACD,
  calcATR,
  estimateNextDayOpen,
  analyzeStock,
} from './quant.mjs';
import { trainAlphaEA } from './ea-engine.mjs';

function makeSyntheticDaily(count = 600, startPrice = 200) {
  const candles = [];
  let price = startPrice;
  const startTs = Math.floor(Date.now() / 1000) - count * 86400;

  for (let i = 0; i < count; i++) {
    const cycle = Math.sin(i * 0.045) * 0.012 + 0.0018;
    const gap = Math.sin(i * 0.35) * 0.006 + 0.001;
    const open = price * (1 + gap);
    const close = open * (1 + cycle + Math.cos(i * 0.21) * 0.014);
    const high = Math.max(open, close) * 1.015;
    const low = Math.min(open, close) * 0.985;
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

const daily = makeSyntheticDaily(600, 200);
const closes = daily.map((c) => c.close);

const ema20 = calcEMA(closes, 20);
assert.ok(ema20[19] != null && Number.isFinite(ema20[19]));

const rsi = calcRSI(closes, 14);
const lastRsi = rsi[rsi.length - 1];
assert.ok(lastRsi >= 0 && lastRsi <= 100);

const macd = calcMACD(closes);
assert.ok(macd.histogram[macd.histogram.length - 1] != null);

const atr = calcATR(daily, 14);
assert.ok(atr[atr.length - 1] > 0);

const estQuant = estimateNextDayOpen({
  dailyCandles: daily,
  livePrice: daily[daily.length - 1].close,
  extendedHours: { sessionState: 'CLOSED' },
  indicators: { ema5: closes[closes.length - 1], ema20: ema20[ema20.length - 1], rsi: lastRsi, atr: atr[atr.length - 1] },
});
assert.ok(estQuant.estimatedOpen > 0);
assert.ok(estQuant.bearishOpen < estQuant.estimatedOpen && estQuant.estimatedOpen < estQuant.bullishOpen);
assert.equal(estQuant.gapUpProbability + estQuant.gapDownProbability, 100);

const ea = trainAlphaEA(daily, 'balanced');
assert.ok(ea != null, 'Alpha-EA should train cleanly on 600 bars');
assert.ok(ea.trainingMeta.candidatesTested >= 100, 'Should test >= 100 strategy configs');
assert.ok(ea.ml.upProbability5d >= 0 && ea.ml.upProbability5d <= 100);
assert.ok(ea.outOfSample.equityCurve.length > 50, 'OOS equity curve should be populated');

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
  riskProfile: 'balanced',
});

assert.ok(result.ea != null, 'analyzeStock should return ea object');
assert.ok(result.swingPlan.buyLow < result.swingPlan.buyHigh);
assert.ok(result.swingPlan.stopLoss < result.swingPlan.buyLow);
assert.ok(result.swingPlan.tp2 > result.swingPlan.tp1);
assert.equal(result.dcaPlan.tranches.length, 3);

console.log('ALL QUANT + ALPHA-EA PRO UNIT TESTS PASSED!');
console.log({
  eaGrade: result.ea.grade,
  archetype: result.ea.archetype.shortName,
  candidatesTested: result.ea.trainingMeta.candidatesTested,
  mlUp5d: result.ea.ml.upProbability5d + '%',
  oosTrades: result.ea.outOfSample.totalTrades,
  oosWinRate: result.ea.outOfSample.winRatePct + '%',
  oosPF: result.ea.outOfSample.profitFactor,
});
