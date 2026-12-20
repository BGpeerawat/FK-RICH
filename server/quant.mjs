// Quantitative Technical Indicators, Buy/TP/SL Plans, and Next-Day Market Open Estimator
import { trainAlphaEA } from './ea-engine.mjs';

export function roundPrice(val) {
  if (!Number.isFinite(val)) return 0;
  if (val >= 100) return Math.round(val * 100) / 100;
  if (val >= 10) return Math.round(val * 100) / 100;
  if (val >= 1) return Math.round(val * 1000) / 1000;
  return Math.round(val * 10000) / 10000;
}

export function round2(val) {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// Standard Normal CDF approximation (Abramowitz & Stegun)
function normalCDF(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  let prob =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  if (x > 0) prob = 1 - prob;
  return prob;
}

export function calcSMA(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period) return result;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}

export function calcEMA(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period) return result;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  result[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

// Wilder's RSI (matches TradingView)
export function calcRSI(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

export function calcMACD(closes, fast = 12, slow = 26, signalPeriod = 9) {
  const emaFast = calcEMA(closes, fast);
  const emaSlow = calcEMA(closes, slow);
  const macdLine = closes.map((_, i) =>
    emaFast[i] != null && emaSlow[i] != null ? emaFast[i] - emaSlow[i] : null
  );

  const validStart = macdLine.findIndex((v) => v != null);
  const signalLine = new Array(closes.length).fill(null);
  const histogram = new Array(closes.length).fill(null);

  if (validStart !== -1 && closes.length - validStart >= signalPeriod) {
    const sliced = macdLine.slice(validStart);
    const sig = calcEMA(sliced, signalPeriod);
    for (let i = 0; i < sig.length; i++) {
      const idx = validStart + i;
      signalLine[idx] = sig[i];
      if (sig[i] != null && macdLine[idx] != null) {
        histogram[idx] = macdLine[idx] - sig[i];
      }
    }
  }
  return { macdLine, signalLine, histogram };
}

export function calcATR(candles, period = 14) {
  const result = new Array(candles.length).fill(null);
  if (candles.length <= period) return result;
  const tr = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    tr.push(
      Math.max(
        c.high - c.low,
        Math.abs(c.high - prevClose),
        Math.abs(c.low - prevClose)
      )
    );
  }
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  let atr = sum / period;
  result[period - 1] = atr;
  for (let i = period; i < candles.length; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
    result[i] = atr;
  }
  return result;
}

export function calcBollinger(closes, period = 20, mult = 2) {
  const middle = calcSMA(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    const mean = middle[i];
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = closes[j] - mean;
      variance += d * d;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { upper, middle, lower };
}

export function calcVWAP(candles) {
  if (!candles || candles.length === 0) return null;
  // Compute over the latest calendar day in the series
  const lastDay = new Date(candles[candles.length - 1].time * 1000).toISOString().slice(0, 10);
  let pvSum = 0;
  let volSum = 0;
  for (let i = candles.length - 1; i >= 0; i--) {
    const day = new Date(candles[i].time * 1000).toISOString().slice(0, 10);
    if (day !== lastDay) break;
    const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
    const vol = candles[i].volume || 0;
    pvSum += typical * vol;
    volSum += vol;
  }
  return volSum > 0 ? pvSum / volSum : null;
}

function lastNonNull(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i] != null && Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}

export function findSupportResistance(candles, currentPrice, atr) {
  const recent = candles.slice(-180);
  const pivotWindow = recent.length >= 60 ? 4 : 2;
  const rawLevels = [];

  for (let i = pivotWindow; i < recent.length - pivotWindow; i++) {
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= pivotWindow; k++) {
      if (recent[i].high <= recent[i - k].high || recent[i].high <= recent[i + k].high) {
        isHigh = false;
      }
      if (recent[i].low >= recent[i - k].low || recent[i].low >= recent[i + k].low) {
        isLow = false;
      }
    }
    const recencyWeight = 0.6 + 0.8 * (i / recent.length);
    if (isHigh) rawLevels.push({ price: recent[i].high, weight: recencyWeight, type: 'high' });
    if (isLow) rawLevels.push({ price: recent[i].low, weight: recencyWeight, type: 'low' });
  }

  // Also include recent 5-bar swing low/high to ensure tight recent pivots aren't missed
  const last10 = recent.slice(-10);
  if (last10.length > 0) {
    const recentLow = Math.min(...last10.map((c) => c.low));
    const recentHigh = Math.max(...last10.map((c) => c.high));
    rawLevels.push({ price: recentLow, weight: 1.4, type: 'low' });
    rawLevels.push({ price: recentHigh, weight: 1.4, type: 'high' });
  }

  // Cluster levels within tolerance
  const tolerance = Math.max(currentPrice * 0.014, (atr || currentPrice * 0.02) * 0.55);
  rawLevels.sort((a, b) => a.price - b.price);

  const clusters = [];
  for (const lvl of rawLevels) {
    const existing = clusters.find((c) => Math.abs(c.price - lvl.price) <= tolerance);
    if (existing) {
      const totalWeight = existing.weight + lvl.weight;
      existing.price = (existing.price * existing.weight + lvl.price * lvl.weight) / totalWeight;
      existing.weight = totalWeight;
      existing.touches += 1;
    } else {
      clusters.push({ price: lvl.price, weight: lvl.weight, touches: 1 });
    }
  }

  const supports = clusters
    .filter((c) => c.price < currentPrice * 0.992)
    .sort((a, b) => b.price - a.price) // closest below currentPrice first
    .slice(0, 4)
    .map((c) => ({ price: roundPrice(c.price), strength: Math.min(5, Math.max(1, Math.round(c.touches))) }));

  const resistances = clusters
    .filter((c) => c.price > currentPrice * 1.008)
    .sort((a, b) => a.price - b.price) // closest above currentPrice first
    .slice(0, 4)
    .map((c) => ({ price: roundPrice(c.price), strength: Math.min(5, Math.max(1, Math.round(c.touches))) }));

  const safeAtr = atr || currentPrice * 0.025;
  while (supports.length < 3) {
    const base = supports.length > 0 ? supports[supports.length - 1].price : currentPrice;
    supports.push({ price: roundPrice(Math.max(0.01, base - safeAtr * 1.6)), strength: 1 });
  }
  while (resistances.length < 3) {
    const base = resistances.length > 0 ? resistances[resistances.length - 1].price : currentPrice;
    resistances.push({ price: roundPrice(base + safeAtr * 1.6), strength: 1 });
  }

  return { supports, resistances };
}

/**
 * Estimates Next Trading Day's Market Open Price using:
 * 1) Real Extended-Hours data (Pre-Market / After-Hours) when available
 * 2) Historical Overnight Gap Statistics (120 trading sessions)
 * 3) Conditional Analogue Filtering (how the stock gapped after similar moves)
 * 4) Close Location Value (CLV) intraday reversal/momentum & RSI mean-reversion
 */
export function estimateNextDayOpen({
  dailyCandles,
  livePrice,
  extendedHours,
  indicators,
}) {
  if (!dailyCandles || dailyCandles.length < 15) {
    return null;
  }

  const lookback = dailyCandles.slice(-125);
  const lastCandle = lookback[lookback.length - 1];
  const prevCandle = lookback[lookback.length - 2];
  const anchorClose = Number.isFinite(livePrice) && extendedHours?.sessionState === 'REGULAR'
    ? livePrice
    : lastCandle.close;

  const gaps = [];
  const samplePairs = [];
  for (let i = 1; i < lookback.length; i++) {
    const prev = lookback[i - 1];
    const curr = lookback[i];
    if (prev.close > 0 && curr.open > 0) {
      const gapPct = (curr.open - prev.close) / prev.close;
      // Ignore extreme data artifacts (> 35% overnight split glitch)
      if (Math.abs(gapPct) < 0.35) {
        gaps.push(gapPct);
        const prevRet = i >= 2 && lookback[i - 2].close > 0
          ? (prev.close - lookback[i - 2].close) / lookback[i - 2].close
          : 0;
        samplePairs.push({ prevRet, gapPct });
      }
    }
  }

  const n = gaps.length || 1;
  const meanGap = gaps.reduce((a, b) => a + b, 0) / n;
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)] || 0;
  const variance = gaps.reduce((acc, g) => acc + (g - meanGap) ** 2, 0) / n;
  const stdGap = Math.max(0.003, Math.sqrt(variance));

  const upGaps = gaps.filter((g) => g > 0);
  const downGaps = gaps.filter((g) => g < 0);
  const overallGapUpRate = upGaps.length / n;
  const avgGapUp = upGaps.length > 0 ? upGaps.reduce((a, b) => a + b, 0) / upGaps.length : stdGap * 0.6;
  const avgGapDown = downGaps.length > 0 ? downGaps.reduce((a, b) => a + b, 0) / downGaps.length : -stdGap * 0.6;

  // Last session move & Close Location Value (CLV)
  const lastReturn = prevCandle?.close > 0 ? (anchorClose - prevCandle.close) / prevCandle.close : 0;
  const rangeHL = lastCandle.high - lastCandle.low;
  const clv = rangeHL > 0
    ? ((lastCandle.close - lastCandle.low) - (lastCandle.high - lastCandle.close)) / rangeHL
    : 0;

  // Conditional historical analogues (similar direction & magnitude)
  const isBigMove = Math.abs(lastReturn) >= 0.02;
  let analogues = samplePairs.filter((p) =>
    isBigMove
      ? (lastReturn >= 0 ? p.prevRet >= 0.02 : p.prevRet <= -0.02)
      : (lastReturn >= 0 ? p.prevRet >= 0 : p.prevRet < 0)
  );
  if (analogues.length < 8) {
    analogues = samplePairs.filter((p) => (lastReturn >= 0 ? p.prevRet >= 0 : p.prevRet < 0));
  }
  const condMeanGap = analogues.length > 0
    ? analogues.reduce((acc, a) => acc + a.gapPct, 0) / analogues.length
    : meanGap;
  const condGapUpRate = analogues.length > 0
    ? analogues.filter((a) => a.gapPct > 0).length / analogues.length
    : overallGapUpRate;

  // Short-term drift & RSI mean-reversion components
  const ema5 = indicators.ema5 ?? anchorClose;
  const ema20 = indicators.ema20 ?? anchorClose;
  const rsi = indicators.rsi ?? 50;

  const baseDrift = 0.55 * condMeanGap + 0.25 * meanGap + 0.20 * medianGap;
  const clvComponent = clv * stdGap * 0.28;
  const trendComponent = clamp((ema5 - ema20) / Math.max(ema20, 0.01), -0.06, 0.06) * 0.08;
  const rsiComponent =
    rsi < 30 ? (30 - rsi) * 0.00035 : rsi > 75 ? -(rsi - 75) * 0.0003 : 0;

  const quantGapPct = clamp(
    baseDrift + clvComponent + trendComponent + rsiComponent,
    -2.0 * stdGap,
    2.0 * stdGap
  );
  const quantOpenPrice = anchorClose * (1 + quantGapPct);

  // Blend with Extended-Hours Live Anchor if available
  const prePrice = extendedHours?.preMarketPrice;
  const postPrice = extendedHours?.postMarketPrice;
  const hasFreshPre = Boolean(extendedHours?.hasFreshPreMarket && prePrice);
  const hasFreshPost = Boolean(extendedHours?.hasFreshPostMarket && postPrice);

  let estimatedOpen = quantOpenPrice;
  let rangeSigma = stdGap;
  let anchorMode = 'QUANT_MODEL';
  let anchorModeLabel = 'โมเดลสถิติ Gap ข้ามคืน 120 วัน + แรงปิดตลาด';
  let confidenceLabel = 'ปานกลาง (อิงสถิติย้อนหลัง)';

  if (extendedHours?.sessionState === 'PRE_MARKET' && prePrice) {
    estimatedOpen = 0.82 * prePrice + 0.18 * quantOpenPrice;
    rangeSigma = stdGap * 0.42;
    anchorMode = 'PRE_MARKET_LIVE';
    anchorModeLabel = 'อ้างอิงราคา Pre-Market สด (82%) + โมเดล Gap (18%)';
    confidenceLabel = 'สูง (มีราคา Pre-Market สด)';
  } else if (hasFreshPre && extendedHours?.sessionState !== 'REGULAR') {
    estimatedOpen = 0.72 * prePrice + 0.28 * quantOpenPrice;
    rangeSigma = stdGap * 0.55;
    anchorMode = 'PRE_MARKET_RECENT';
    anchorModeLabel = 'อ้างอิง Pre-Market ล่าสุด (72%) + โมเดล Gap (28%)';
    confidenceLabel = 'สูง (อิง Pre-Market ล่าสุด)';
  } else if (hasFreshPost && extendedHours?.sessionState !== 'REGULAR') {
    estimatedOpen = 0.55 * postPrice + 0.45 * quantOpenPrice;
    rangeSigma = stdGap * 0.80;
    anchorMode = 'AFTER_HOURS_BLEND';
    anchorModeLabel = 'ผสมราคา After-Hours (55%) + โมเดลสถิติ Gap (45%)';
    confidenceLabel = 'ปานกลาง–สูง (มีราคาหลังปิดตลาด)';
  }

  const expectedGapAbs = estimatedOpen - anchorClose;
  const expectedGapPct = anchorClose > 0 ? (expectedGapAbs / anchorClose) * 100 : 0;

  const bullishOpen = estimatedOpen * (1 + rangeSigma);
  const bearishOpen = Math.max(0.01, estimatedOpen * (1 - rangeSigma));

  // Probability of Gap Up (normal CDF around expected gap blended with conditional history)
  const zScore = rangeSigma > 0 ? (estimatedOpen - anchorClose) / (anchorClose * rangeSigma) : 0;
  const modelGapUpProb = normalCDF(zScore);
  const blendedGapUpProb = clamp(
    (anchorMode.startsWith('PRE_MARKET') ? 0.8 * modelGapUpProb + 0.2 * condGapUpRate : 0.65 * modelGapUpProb + 0.35 * condGapUpRate) * 100,
    12,
    88
  );

  // Build transparent factor list in Thai
  const factors = [
    {
      label: 'ราคาอ้างอิงปิดล่าสุด (Last Close)',
      value: roundPrice(anchorClose),
      impact: 'neutral',
      detail: `วันล่าสุดเปลี่ยนแปลง ${lastReturn >= 0 ? '+' : ''}${round2(lastReturn * 100)}%`,
    },
  ];

  if (prePrice != null) {
    const preDiffPct = ((prePrice - anchorClose) / anchorClose) * 100;
    factors.push({
      label: 'ราคา Pre-Market ล่าสุด',
      value: roundPrice(prePrice),
      impact: preDiffPct > 0.15 ? 'bullish' : preDiffPct < -0.15 ? 'bearish' : 'neutral',
      detail: `${preDiffPct >= 0 ? '+' : ''}${round2(preDiffPct)}% เทียบราคาปิด`,
    });
  }

  if (postPrice != null) {
    const postDiffPct = ((postPrice - anchorClose) / anchorClose) * 100;
    factors.push({
      label: 'ราคา After-Hours หลังปิดตลาด',
      value: roundPrice(postPrice),
      impact: postDiffPct > 0.15 ? 'bullish' : postDiffPct < -0.15 ? 'bearish' : 'neutral',
      detail: `${postDiffPct >= 0 ? '+' : ''}${round2(postDiffPct)}% เทียบราคาปิด`,
    });
  }

  factors.push(
    {
      label: 'แรงซื้อ/ขายท้ายตลาด (CLV)',
      value: `${clv >= 0 ? '+' : ''}${round2(clv)}`,
      impact: clv > 0.25 ? 'bullish' : clv < -0.25 ? 'bearish' : 'neutral',
      detail:
        clv > 0.35
          ? 'ปิดใกล้จุดสูงสุดของวัน แรงรับช่วงท้ายแข็งแกร่ง หนุนโอกาสเปิดบวก'
          : clv < -0.35
            ? 'ปิดใกล้จุดต่ำสุดของวัน แรงขายท้ายตลาดยังกดดันราคาเปิด'
            : 'ปิดกลางกรอบของวัน แรงซื้อ-ขายค่อนข้างสมดุล',
    },
    {
      label: `สถิติ Gap หลังวันที่คล้ายกัน (${analogues.length} ครั้ง)`,
      value: `${condMeanGap >= 0 ? '+' : ''}${round2(condMeanGap * 100)}%`,
      impact: condMeanGap > 0.0015 ? 'bullish' : condMeanGap < -0.0015 ? 'bearish' : 'neutral',
      detail: `ในอดีตวันถัดมาเปิด Gap Up ${round2(condGapUpRate * 100)}% (เฉลี่ยทั้ง 120 วัน: ${round2(overallGapUpRate * 100)}%)`,
    },
    {
      label: 'ความผันผวน Gap ข้ามคืน (±1 SD)',
      value: `±${round2(stdGap * 100)}%`,
      impact: 'neutral',
      detail: `Gap Up เฉลี่ย +${round2(avgGapUp * 100)}% | Gap Down เฉลี่ย ${round2(avgGapDown * 100)}%`,
    }
  );

  const direction =
    expectedGapPct > 0.25
      ? 'GAP_UP'
      : expectedGapPct < -0.25
        ? 'GAP_DOWN'
        : 'FLAT';

  return {
    anchorClose: roundPrice(anchorClose),
    estimatedOpen: roundPrice(estimatedOpen),
    quantOnlyOpen: roundPrice(quantOpenPrice),
    expectedGapAbs: roundPrice(expectedGapAbs),
    expectedGapPct: round2(expectedGapPct),
    bullishOpen: roundPrice(bullishOpen),
    bearishOpen: roundPrice(bearishOpen),
    rangePct: round2(rangeSigma * 100),
    gapUpProbability: Math.round(blendedGapUpProb),
    gapDownProbability: Math.round(100 - blendedGapUpProb),
    direction,
    anchorMode,
    anchorModeLabel,
    confidenceLabel,
    preMarketPrice: prePrice != null ? roundPrice(prePrice) : null,
    postMarketPrice: postPrice != null ? roundPrice(postPrice) : null,
    stats: {
      sampleSize: n,
      meanGapPct: round2(meanGap * 100),
      medianGapPct: round2(medianGap * 100),
      stdGapPct: round2(stdGap * 100),
      overallGapUpRate: round2(overallGapUpRate * 100),
      condGapUpRate: round2(condGapUpRate * 100),
      avgGapUpPct: round2(avgGapUp * 100),
      avgGapDownPct: round2(avgGapDown * 100),
      clv: round2(clv),
    },
    factors,
  };
}

export function analyzeStock({
  dailyCandles,
  chartCandles,
  meta,
  extendedHours,
  timeframe,
  riskProfile = 'balanced',
}) {
  const dailyCloses = dailyCandles.map((c) => c.close);
  const dailyVolumes = dailyCandles.map((c) => c.volume);
  const lastDaily = dailyCandles[dailyCandles.length - 1];
  const prevDaily = dailyCandles.length >= 2 ? dailyCandles[dailyCandles.length - 2] : lastDaily;

  const livePrice = Number.isFinite(meta?.regularMarketPrice)
    ? Number(meta.regularMarketPrice)
    : lastDaily?.close ?? 0;

  // Determine previous close reliably
  const prevClose =
    prevDaily && Math.abs(lastDaily.close - livePrice) / Math.max(livePrice, 0.01) < 0.001
      ? prevDaily.close
      : Number.isFinite(meta?.previousClose)
        ? Number(meta.previousClose)
        : prevDaily?.close ?? meta?.chartPreviousClose ?? livePrice;

  const change = livePrice - prevClose;
  const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;

  // Daily indicators (structural & swing anchor)
  const ema5Arr = calcEMA(dailyCloses, 5);
  const ema20Arr = calcEMA(dailyCloses, 20);
  const ema50Arr = calcEMA(dailyCloses, 50);
  const ema200Arr = calcEMA(dailyCloses, 200);
  const rsiArr = calcRSI(dailyCloses, 14);
  const macd = calcMACD(dailyCloses, 12, 26, 9);
  const atrArr = calcATR(dailyCandles, 14);
  const bb = calcBollinger(dailyCloses, 20, 2);
  const volSma20 = calcSMA(dailyVolumes, 20);

  const ema5 = lastNonNull(ema5Arr) ?? livePrice;
  const ema20 = lastNonNull(ema20Arr) ?? livePrice;
  const ema50 = lastNonNull(ema50Arr) ?? ema20;
  const ema200 = lastNonNull(ema200Arr) ?? ema50;
  const rsi = lastNonNull(rsiArr) ?? 50;
  const macdVal = lastNonNull(macd.macdLine) ?? 0;
  const macdSig = lastNonNull(macd.signalLine) ?? 0;
  const macdHist = lastNonNull(macd.histogram) ?? 0;
  const prevMacdHist = macd.histogram.length >= 2 ? (macd.histogram[macd.histogram.length - 2] ?? macdHist) : macdHist;
  const atr = lastNonNull(atrArr) ?? livePrice * 0.025;
  const atrPct = livePrice > 0 ? (atr / livePrice) * 100 : 2.5;
  const bbUpper = lastNonNull(bb.upper) ?? livePrice * 1.08;
  const bbMiddle = lastNonNull(bb.middle) ?? livePrice;
  const bbLower = lastNonNull(bb.lower) ?? livePrice * 0.92;
  const avgVol20 = lastNonNull(volSma20) ?? 1;
  const latestVol = lastDaily?.volume ?? 0;
  const rvol = avgVol20 > 0 ? latestVol / avgVol20 : 1;

  // 52-week High / Low (use last ~252 trading sessions)
  const lastYearDaily = dailyCandles.slice(-252);
  const high52w = Number.isFinite(meta?.fiftyTwoWeekHigh)
    ? Number(meta.fiftyTwoWeekHigh)
    : Math.max(...lastYearDaily.map((c) => c.high));
  const low52w = Number.isFinite(meta?.fiftyTwoWeekLow)
    ? Number(meta.fiftyTwoWeekLow)
    : Math.min(...lastYearDaily.map((c) => c.low));
  const drawdownFrom52wHighPct = high52w > 0 ? ((livePrice - high52w) / high52w) * 100 : 0;

  // Chart-timeframe EMA overlays for plotting directly on active chart
  const chartCloses = chartCandles.map((c) => c.close);
  const chartEma20 = calcEMA(chartCloses, 20);
  const chartEma50 = calcEMA(chartCloses, 50);
  const chartEma200 = calcEMA(chartCloses, 200);
  const vwap = calcVWAP(chartCandles);

  // Support & Resistance from Daily structural candles
  const sr = findSupportResistance(dailyCandles, livePrice, atr);
  const s1 = sr.supports[0].price;
  const s2 = sr.supports[1].price;
  const s3 = sr.supports[2].price;
  const r1 = sr.resistances[0].price;
  const r2 = sr.resistances[1].price;

  // --- Signal Scoring (0 - 100) ---
  let score = 50;
  const reasons = [];

  // 1) Trend structure (+/- 22)
  const aboveEma20 = livePrice >= ema20;
  const aboveEma50 = livePrice >= ema50;
  const aboveEma200 = livePrice >= ema200;
  const emaBullStack = ema20 > ema50 && ema50 > ema200;
  const emaBearStack = ema20 < ema50 && ema50 < ema200;

  if (aboveEma20 && aboveEma50 && aboveEma200) {
    score += 18;
    reasons.push({
      type: 'bullish',
      title: 'เทรนด์ขาขึ้นแข็งแกร่ง',
      detail: `ราคาอยู่เหนือเส้น EMA 20 (${roundPrice(ema20)}), EMA 50 (${roundPrice(ema50)}) และ EMA 200 (${roundPrice(ema200)})`,
    });
  } else if (aboveEma50 && aboveEma200 && !aboveEma20) {
    score += 10;
    reasons.push({
      type: 'bullish',
      title: 'ขาขึ้นระยะกลางกำลังย่อพักตัว',
      detail: `ราคาย่อต่ำกว่า EMA 20 (${roundPrice(ema20)}) แต่ยังยืนเหนือ EMA 50 (${roundPrice(ema50)}) เป็นจังหวะเฝ้าดูแนวรับ`,
    });
  } else if (!aboveEma50 && aboveEma200) {
    score -= 4;
    reasons.push({
      type: 'neutral',
      title: 'ช่วงสร้างฐาน / พักตัวกลางทาง',
      detail: `ราคาหลุด EMA 50 (${roundPrice(ema50)}) แต่ยังประคองเหนือ EMA 200 (${roundPrice(ema200)})`,
    });
  } else if (!aboveEma50 && !aboveEma200) {
    score -= 18;
    reasons.push({
      type: 'bearish',
      title: 'เทรนด์ระยะกลาง–ยาวเป็นขาลง',
      detail: `ราคาอยู่ใต้ทั้ง EMA 50 (${roundPrice(ema50)}) และ EMA 200 (${roundPrice(ema200)}) ควรระวังการรับมีด`,
    });
  }

  if (emaBullStack) score += 5;
  if (emaBearStack) score -= 5;

  // 2) RSI Momentum (+/- 14)
  if (rsi <= 32) {
    score += 10;
    reasons.push({
      type: 'bullish',
      title: `RSI อยู่ในโซนขายมากเกินไป (${round2(rsi)})`,
      detail: 'มีโอกาสเกิดการรีบาวด์ระยะสั้น แต่ควรรอแท่งกลับตัวหรือแบ่งไม้รับที่แนวรับ',
    });
  } else if (rsi > 32 && rsi <= 58) {
    score += 6;
    reasons.push({
      type: 'bullish',
      title: `RSI อยู่ในโซนสมดุลพร้อมไปต่อ (${round2(rsi)})`,
      detail: 'ยังไม่แพงเกินไป (ไม่ Overbought) มีพื้นที่ให้ราคาขยับขึ้นได้อีก',
    });
  } else if (rsi > 58 && rsi <= 70) {
    score += 2;
    reasons.push({
      type: 'neutral',
      title: `RSI โมเมนตัมแรง (${round2(rsi)})`,
      detail: 'แรงซื้อยังดี แต่อยู่ใกล้โซนตึงตัว หลีกเลี่ยงการไล่ราคาห่างแนวรับ',
    });
  } else {
    score -= 12;
    reasons.push({
      type: 'bearish',
      title: `RSI เข้าเขต Overbought (${round2(rsi)})`,
      detail: 'ราคาขึ้นมาร้อนแรงเกินไป เสี่ยงโดนขายทำกำไรระยะสั้น ควรรอย่อตัวก่อนเข้า',
    });
  }

  // 3) MACD (+/- 10)
  if (macdVal > macdSig && macdHist >= prevMacdHist) {
    score += 9;
    reasons.push({
      type: 'bullish',
      title: 'MACD ตัดขึ้นและแรงส่งเพิ่มขึ้น',
      detail: `MACD (${round2(macdVal)}) อยู่เหนือ Signal (${round2(macdSig)}) สนับสนุนฝั่งซื้อ`,
    });
  } else if (macdVal > macdSig && macdHist < prevMacdHist) {
    score += 2;
    reasons.push({
      type: 'neutral',
      title: 'MACD ยังบวกแต่แรงส่งเริ่มชะลอ',
      detail: 'โมเมนตัมขาขึ้นแผ่วลง ควรติดตามว่ามีการพักตัวลงหาแนวรับหรือไม่',
    });
  } else if (macdVal < macdSig && macdHist > prevMacdHist) {
    score += 1;
    reasons.push({
      type: 'neutral',
      title: 'MACD แดงเริ่มหดตัว (แรงขายชะลอ)',
      detail: 'แรงกดดันฝั่งขายเริ่มเบาลง มีลุ้นสร้างฐานกลับตัว',
    });
  } else {
    score -= 9;
    reasons.push({
      type: 'bearish',
      title: 'MACD อยู่ใต้เส้น Signal',
      detail: `โมเมนตัมระยะสั้นยังเป็นฝั่งขาย (${round2(macdVal)} vs ${round2(macdSig)})`,
    });
  }

  // 4) Support proximity & Volatility / Volume (+/- 12)
  const distToS1Pct = ((livePrice - s1) / livePrice) * 100;
  const distToR1Pct = ((r1 - livePrice) / livePrice) * 100;

  if (distToS1Pct <= Math.max(2.5, atrPct * 1.1)) {
    score += 8;
    reasons.push({
      type: 'bullish',
      title: `ราคาอยู่ใกล้แนวรับสำคัญ (${roundPrice(s1)})`,
      detail: `ห่างจากแนวรับแรกเพียง ${round2(distToS1Pct)}% ทำให้จุดตัดขาดทุนแคบและคุมความเสี่ยงได้ดี`,
    });
  } else if (distToS1Pct > Math.max(8, atrPct * 2.5)) {
    score -= 7;
    reasons.push({
      type: 'bearish',
      title: 'ราคาห่างแนวรับมากเกินไป',
      detail: `อยู่เหนือแนวรับแรก (${roundPrice(s1)}) ถึง ${round2(distToS1Pct)}% หากไล่ซื้อตอนนี้จะเสียเปรียบ Risk/Reward`,
    });
  }

  if (rvol >= 1.5) {
    const isNetUpDay = changePct >= 0 && lastDaily.close >= lastDaily.open;
    const isGapDownRecovery = changePct <= -2.5 && lastDaily.close > lastDaily.open;
    if (isNetUpDay) {
      score += 5;
      reasons.push({
        type: 'bullish',
        title: `วอลุ่มซื้อหนาแน่นผิดปกติ (${round2(rvol)}x ของค่าเฉลี่ย)`,
        detail: 'มีแรงซื้อเข้าเก็บพร้อมวอลุ่มยืนยันชัดเจนและปิดบวก',
      });
    } else if (isGapDownRecovery) {
      score -= 6;
      reasons.push({
        type: 'neutral',
        title: `วอลุ่มผันผวนสูงหลังทิ้งตัว (${round2(rvol)}x ของค่าเฉลี่ย)`,
        detail: `ราคาปรับลดลง ${round2(changePct)}% แต่วอลุ่มหนาและดึงกลับเหนือราคาเปิด สะท้อนแรงรับสู้แรงขาย — ควรรอสร้างฐานให้ชัวร์ก่อนเข้าเต็มไม้`,
      });
    } else {
      score -= 8;
      reasons.push({
        type: 'bearish',
        title: `วอลุ่มขายหนาแน่นผิดปกติ (${round2(rvol)}x ของค่าเฉลี่ย)`,
        detail: 'มีแรงขาย/ความผันผวนสูง ควรรอให้ราคาสร้างฐานนิ่งก่อนเข้าซื้อ',
      });
    }
  } else if (changePct <= -4) {
    score -= 6;
    reasons.push({
      type: 'bearish',
      title: `ราคาล่าสุดปรับตัวลงแรง (${round2(changePct)}%)`,
      detail: 'โมเมนตัมระยะสั้นผันผวนสูง ควรรอยืนแนวรับให้มั่นคงก่อนเข้าไม้ใหญ่',
    });
  }

  score = Math.round(clamp(score, 5, 95));

  // --- Swing Trade Buy Zone, Stop Loss & Take Profits ---
  // Pick the most actionable swing buy zone anchored to S1 / EMA20 / Bollinger Lower
  let buyHigh;
  let buyLow;

  const nearEma20Below = ema20 < livePrice && (livePrice - ema20) / livePrice <= Math.max(0.07, atrPct * 0.025);
  const anchorSupport =
    aboveEma50 && nearEma20Below && ema20 > s1 ? (ema20 * 0.6 + s1 * 0.4) : s1;

  if (distToS1Pct <= Math.max(2.2, atrPct * 0.85)) {
    // Already right near support
    buyHigh = roundPrice(Math.min(livePrice, anchorSupport + atr * 0.35));
    buyLow = roundPrice(Math.max(0.01, anchorSupport - atr * 0.35));
  } else {
    // Wait for pullback toward anchorSupport
    buyHigh = roundPrice(Math.min(livePrice * 0.992, anchorSupport + atr * 0.45));
    buyLow = roundPrice(Math.max(0.01, anchorSupport - atr * 0.35));
  }

  if (buyLow >= buyHigh) {
    buyLow = roundPrice(Math.max(0.01, buyHigh - Math.max(atr * 0.5, livePrice * 0.015)));
  }

  const idealEntry = roundPrice((buyLow + buyHigh) / 2);

  // Stop loss below buyLow with volatility buffer
  let stopLoss = buyLow - Math.max(atr * 0.85, buyLow * 0.018);
  // If S2 is tightly below buyLow (within 1.5 ATR), place SL just beneath S2
  if (s2 < buyLow && buyLow - s2 <= atr * 1.35) {
    stopLoss = s2 - atr * 0.35;
  }
  // Cap stop loss distance to realistic swing bounds (2.5% to 12% below idealEntry)
  const minRiskDist = idealEntry * Math.max(0.025, Math.min(0.05, atrPct * 0.012));
  const maxRiskDist = idealEntry * Math.max(0.075, Math.min(0.14, atrPct * 0.028));
  const rawRiskDist = idealEntry - stopLoss;
  if (rawRiskDist < minRiskDist) stopLoss = idealEntry - minRiskDist;
  if (rawRiskDist > maxRiskDist) stopLoss = idealEntry - maxRiskDist;
  stopLoss = roundPrice(Math.max(0.01, stopLoss));

  const riskPerShare = Math.max(0.01, idealEntry - stopLoss);
  const riskPct = (riskPerShare / idealEntry) * 100;

  // Take Profit 1 & 2 aligned to resistance + R-multiple
  const minTp1 = idealEntry + riskPerShare * 1.5;
  const tp1Raw = r1 >= idealEntry + riskPerShare * 1.25 ? r1 : Math.max(r1, minTp1);
  const tp1 = roundPrice(tp1Raw);

  const minTp2 = Math.max(tp1 + riskPerShare * 1.1, idealEntry + riskPerShare * 2.8);
  const tp2 = roundPrice(r2 >= minTp2 * 0.92 ? r2 : minTp2);

  const rr1 = round2((tp1 - idealEntry) / riskPerShare);
  const rr2 = round2((tp2 - idealEntry) / riskPerShare);

  // Also compute R:R if buying right now at livePrice
  const marketRisk = Math.max(0.01, livePrice - stopLoss);
  const marketRR1 = livePrice > stopLoss ? round2((tp1 - livePrice) / marketRisk) : 0;
  const marketRR2 = livePrice > stopLoss ? round2((tp2 - livePrice) / marketRisk) : 0;

  // Determine Action Verdict
  const inBuyZone = livePrice >= buyLow && livePrice <= buyHigh * 1.012;
  let verdictCode = 'WAIT_BASE';
  let verdictLabel = 'เฝ้าระวัง / รอสร้างฐาน';
  let verdictColor = 'amber';
  let verdictSummary = 'สัญญาณยังผสมกัน แนะนำรอราคาสร้างฐานเหนือแนวรับหรือรอจังหวะย่อเข้า Buy Zone';

  if (score >= 66 && inBuyZone && rr1 >= 1.4) {
    verdictCode = 'BUY_ZONE';
    verdictLabel = 'อยู่ในโซนน่าทยอยซื้อ (Buy Zone)';
    verdictColor = 'emerald';
    verdictSummary = `ราคาอยู่ใกล้แนวรับสำคัญและคุ้มค่าความเสี่ยง (R:R 1:${rr1} ถึง 1:${rr2}) พิจารณาแบ่งไม้เข้าตามแผนและคุม Stop Loss ที่ ${stopLoss}`;
  } else if (score >= 60 && !inBuyZone && livePrice > buyHigh) {
    verdictCode = 'WAIT_PULLBACK';
    verdictLabel = 'เทรนด์ดี — รอย่อเข้า Buy Zone';
    verdictColor = 'cyan';
    verdictSummary = `ภาพรวมเป็นบวกแต่ราคาอยู่สูงกว่าโซนซื้อ อย่ารีบไล่ราคา รอย่อลงโซน ${buyLow} – ${buyHigh} เพื่อได้ R:R ที่ดีกว่า (1:${rr1})`;
  } else if (score <= 38) {
    verdictCode = 'BEARISH_CAUTION';
    verdictLabel = 'ระวังแรงขาย / หลีกเลี่ยงการรีบรับ';
    verdictColor = 'rose';
    verdictSummary = `โมเมนตัมและเทรนด์ยังอ่อนแรง หากอยากเก็บให้รอลงทดสอบแนวรับลึกแถว ${s2} หรือรอแท่งเทียนกลับตัวยืนเหนือ EMA 20 (${roundPrice(ema20)})`;
  } else if (inBuyZone) {
    verdictCode = 'SPECULATIVE_BUY';
    verdictLabel = 'ใกล้แนวรับ — แบ่งไม้เล็กทดลองรับได้';
    verdictColor = 'amber';
    verdictSummary = `ราคาแตะโซนแนวรับ ${buyLow} – ${buyHigh} แต่โมเมนตัมยังไม่คอนเฟิร์มเต็มที่ แนะนำแบ่งไม้เล็กและวาง Stop Loss ชัดเจนที่ ${stopLoss}`;
  }

  // --- DCA / Long-Term Accumulation Plan (3 Tranches) ---
  const t1Price = roundPrice(Math.min(livePrice, Math.max(s1, livePrice * 0.965)));
  const t2Candidate = ema50 < t1Price * 0.96 ? ema50 : Math.min(s2, t1Price * 0.93);
  const t2Price = roundPrice(Math.max(0.01, Math.min(t1Price * 0.95, t2Candidate)));
  const t3Candidate = ema200 < t2Price * 0.95 ? ema200 : Math.min(s3, t2Price * 0.91);
  const t3Price = roundPrice(Math.max(0.01, Math.min(t2Price * 0.93, t3Candidate)));

  const dcaAvgCost = roundPrice(t1Price * 0.3 + t2Price * 0.3 + t3Price * 0.4);
  const dcaTarget = roundPrice(Math.max(high52w, dcaAvgCost * 1.28, tp2));
  const dcaUpsidePct = round2(((dcaTarget - dcaAvgCost) / dcaAvgCost) * 100);

  const dcaPlan = {
    drawdownFrom52wHighPct: round2(drawdownFrom52wHighPct),
    high52w: roundPrice(high52w),
    low52w: roundPrice(low52w),
    tranches: [
      {
        step: 1,
        name: 'ไม้ที่ 1 (เริ่มสะสม / แนวรับแรก)',
        weightPct: 30,
        price: t1Price,
        discountPct: round2(((t1Price - livePrice) / livePrice) * 100),
      },
      {
        step: 2,
        name: 'ไม้ที่ 2 (ย่อกลาง / EMA 50–S2)',
        weightPct: 30,
        price: t2Price,
        discountPct: round2(((t2Price - livePrice) / livePrice) * 100),
      },
      {
        step: 3,
        name: 'ไม้ที่ 3 (โซนลดราคาหนัก / แนวรับใหญ่)',
        weightPct: 40,
        price: t3Price,
        discountPct: round2(((t3Price - livePrice) / livePrice) * 100),
      },
    ],
    blendedAvgCost: dcaAvgCost,
    longTermTarget: dcaTarget,
    upsidePct: dcaUpsidePct,
    invalidationLevel: roundPrice(Math.max(0.01, t3Price * 0.88)),
  };

  // --- Alpha-EA Walk-Forward ML + Parameter Training ---
  const ea = trainAlphaEA(dailyCandles, riskProfile);

  // --- Next-Day Market Open Price Estimator ---
  const nextDayOpen = estimateNextDayOpen({
    dailyCandles,
    livePrice,
    extendedHours,
    indicators: { ema5, ema20, rsi, atr },
  });

  // Pack EMA series aligned to chartCandles timestamps
  const emaSeries = {
    ema20: chartCandles
      .map((c, i) => (chartEma20[i] != null ? { time: c.time, value: roundPrice(chartEma20[i]) } : null))
      .filter(Boolean),
    ema50: chartCandles
      .map((c, i) => (chartEma50[i] != null ? { time: c.time, value: roundPrice(chartEma50[i]) } : null))
      .filter(Boolean),
    ema200: chartCandles
      .map((c, i) => (chartEma200[i] != null ? { time: c.time, value: roundPrice(chartEma200[i]) } : null))
      .filter(Boolean),
  };

  return {
    quote: {
      symbol: meta?.symbol || '',
      name: meta?.shortName || meta?.longName || meta?.symbol || '',
      exchange: meta?.exchangeName || '',
      currency: meta?.currency || 'USD',
      price: roundPrice(livePrice),
      prevClose: roundPrice(prevClose),
      change: roundPrice(change),
      changePct: round2(changePct),
      dayHigh: roundPrice(meta?.regularMarketDayHigh ?? lastDaily?.high ?? livePrice),
      dayLow: roundPrice(meta?.regularMarketDayLow ?? lastDaily?.low ?? livePrice),
      volume: latestVol,
      avgVol20: Math.round(avgVol20),
      rvol: round2(rvol),
      marketTime: meta?.regularMarketTime || lastDaily?.time || null,
      sessionState: extendedHours?.sessionState || 'CLOSED',
      preMarketPrice: extendedHours?.preMarketPrice != null ? roundPrice(extendedHours.preMarketPrice) : null,
      postMarketPrice: extendedHours?.postMarketPrice != null ? roundPrice(extendedHours.postMarketPrice) : null,
    },
    timeframe,
    indicators: {
      ema5: roundPrice(ema5),
      ema20: roundPrice(ema20),
      ema50: roundPrice(ema50),
      ema200: roundPrice(ema200),
      rsi: round2(rsi),
      macd: round2(macdVal),
      macdSignal: round2(macdSig),
      macdHist: round2(macdHist),
      atr: roundPrice(atr),
      atrPct: round2(atrPct),
      bbUpper: roundPrice(bbUpper),
      bbMiddle: roundPrice(bbMiddle),
      bbLower: roundPrice(bbLower),
      vwap: vwap != null ? roundPrice(vwap) : null,
    },
    levels: sr,
    signal: {
      score,
      verdictCode,
      verdictLabel,
      verdictColor,
      verdictSummary,
      inBuyZone,
      reasons,
    },
    swingPlan: {
      buyLow,
      buyHigh,
      idealEntry,
      stopLoss,
      riskPct: round2(riskPct),
      tp1,
      tp2,
      tp1Pct: round2(((tp1 - idealEntry) / idealEntry) * 100),
      tp2Pct: round2(((tp2 - idealEntry) / idealEntry) * 100),
      rr1,
      rr2,
      marketRR1,
      marketRR2,
      distToBuyZonePct: round2(((livePrice - buyHigh) / livePrice) * 100),
      distToR1Pct: round2(distToR1Pct),
    },
    dcaPlan,
    ea,
    nextDayOpen,
    candles: chartCandles,
    emaSeries,
  };
}
