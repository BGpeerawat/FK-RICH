// Alpha-EA Pro Engine:
// 1) Quarterly Rolling Walk-Forward L2-Regularized ML Classifier (recency-weighted, zero lookahead)
// 2) 3 Competing Institutional EA Archetypes (Trend Rider Chandelier, Pullback Sniper, Adaptive Regime Hybrid)
// 3) Strict Chronological 68% Train / 32% Unseen Out-of-Sample Forward Validation
// 4) Market Regime Detector (ADX + Volatility Percentile + EMA Structure)

import {
  calcEMA,
  calcSMA,
  calcRSI,
  calcMACD,
  calcATR,
  calcBollinger,
  roundPrice,
  round2,
} from './quant.mjs';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function sigmoid(z) {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

// Wilder's ADX(14)
export function calcADX(candles, period = 14) {
  const n = candles.length;
  const adx = new Array(n).fill(null);
  const plusDI = new Array(n).fill(null);
  const minusDI = new Array(n).fill(null);
  if (n <= period * 2) return { adx, plusDI, minusDI };

  const tr = new Array(n).fill(0);
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const highDiff = candles[i].high - candles[i - 1].high;
    const lowDiff = candles[i - 1].low - candles[i].low;
    plusDM[i] = highDiff > lowDiff && highDiff > 0 ? highDiff : 0;
    minusDM[i] = lowDiff > highDiff && lowDiff > 0 ? lowDiff : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }

  let smoothTR = 0;
  let smoothPlusDM = 0;
  let smoothMinusDM = 0;
  for (let i = 1; i <= period; i++) {
    smoothTR += tr[i];
    smoothPlusDM += plusDM[i];
    smoothMinusDM += minusDM[i];
  }

  const dx = new Array(n).fill(null);
  for (let i = period; i < n; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPlusDM = smoothPlusDM - smoothPlusDM / period + plusDM[i];
      smoothMinusDM = smoothMinusDM - smoothMinusDM / period + minusDM[i];
    }
    const pdi = smoothTR > 0 ? (100 * smoothPlusDM) / smoothTR : 0;
    const mdi = smoothTR > 0 ? (100 * smoothMinusDM) / smoothTR : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const denom = pdi + mdi;
    dx[i] = denom > 0 ? (100 * Math.abs(pdi - mdi)) / denom : 0;
  }

  let dxSum = 0;
  for (let i = period; i < period * 2; i++) dxSum += dx[i] || 0;
  let currAdx = dxSum / period;
  adx[period * 2 - 1] = currAdx;

  for (let i = period * 2; i < n; i++) {
    currAdx = (currAdx * (period - 1) + (dx[i] || 0)) / period;
    adx[i] = currAdx;
  }

  return { adx, plusDI, minusDI };
}

function calcRollingHigh(candles, period) {
  const out = new Array(candles.length).fill(null);
  for (let i = period; i < candles.length; i++) {
    let mx = -Infinity;
    for (let j = i - period; j < i; j++) {
      if (candles[j].high > mx) mx = candles[j].high;
    }
    out[i] = mx;
  }
  return out;
}

const FEATURE_META = [
  { key: 'ret5', label: 'โมเมนตัม 5 วัน' },
  { key: 'ret20', label: 'โมเมนตัม 20 วัน' },
  { key: 'ema20Dist', label: 'ระยะห่างจาก EMA 20' },
  { key: 'ema50Dist', label: 'ระยะห่างจาก EMA 50' },
  { key: 'emaSpread', label: 'ความชันเทรนด์ EMA 20/50' },
  { key: 'rsiNorm', label: 'ระดับแรงซื้อ RSI (14)' },
  { key: 'macdNorm', label: 'แรงส่ง MACD Histogram' },
  { key: 'bbPos', label: 'ตำแหน่งในกรอบ Bollinger' },
  { key: 'volSurge', label: 'ปริมาณซื้อขายเทียบค่าเฉลี่ย' },
  { key: 'clv', label: 'แรงซื้อ/ขายปิดตลาด (CLV)' },
];

const ARCHETYPE_INFO = {
  TREND_RIDER: {
    name: 'Trend Rider (Chandelier Trailing)',
    shortName: 'Trend Rider',
    desc: 'จับเทรนด์ขาขึ้นใหญ่และ Breakout ปล่อยกำไรวิ่งด้วย ATR Chandelier Trailing Stop ตัดขาดทุนไวเมื่อเสียทรง',
  },
  PULLBACK_SNIPER: {
    name: 'Pullback Sniper (Buy-the-Dip)',
    shortName: 'Pullback Sniper',
    desc: 'รอย่อตัวในขาขึ้นที่ RSI พักตัวลงมาโซนคุ้มค่า แล้วเข้าซื้อเมื่อแท่งเทียนเริ่มดีดกลับ',
  },
  ADAPTIVE_HYBRID: {
    name: 'Adaptive Regime Hybrid (AI-Guided)',
    shortName: 'Adaptive Hybrid',
    desc: 'สลับกลยุทธ์อัตโนมัติตามสภาวะตลาด: รันเทรนด์เมื่อ ADX แรง และรับแนวรับ/ย่อตัวเมื่อตลาดพักฐาน พร้อมปรับน้ำหนักตาม ML',
  },
};

function buildFeaturePack(candles) {
  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume || 0);

  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, 200);
  const rsi14 = calcRSI(closes, 14);
  const macd = calcMACD(closes, 12, 26, 9);
  const atr14 = calcATR(candles, 14);
  const bb = calcBollinger(closes, 20, 2);
  const volSma20 = calcSMA(volumes, 20);
  const { adx, plusDI, minusDI } = calcADX(candles, 14);
  const high20 = calcRollingHigh(candles, 20);

  const features = new Array(n).fill(null);

  for (let i = 55; i < n; i++) {
    const c = candles[i];
    const atr = atr14[i] || c.close * 0.02;
    if (
      ema20[i] == null ||
      ema50[i] == null ||
      rsi14[i] == null ||
      macd.histogram[i] == null ||
      bb.upper[i] == null ||
      bb.lower[i] == null
    ) {
      continue;
    }

    const ret5 = candles[i - 5].close > 0 ? (c.close - candles[i - 5].close) / candles[i - 5].close : 0;
    const ret20 = candles[i - 20].close > 0 ? (c.close - candles[i - 20].close) / candles[i - 20].close : 0;
    const ema20Dist = (c.close - ema20[i]) / Math.max(atr, 0.0001);
    const ema50Dist = (c.close - ema50[i]) / Math.max(atr, 0.0001);
    const emaSpread = (ema20[i] - ema50[i]) / Math.max(ema50[i], 0.0001);
    const rsiNorm = (rsi14[i] - 50) / 25;
    const macdNorm = macd.histogram[i] / Math.max(atr, 0.0001);
    const bbSpan = Math.max(0.0001, bb.upper[i] - bb.lower[i]);
    const bbPos = ((c.close - bb.lower[i]) / bbSpan) * 2 - 1;
    const rvol = volSma20[i] > 0 ? (c.volume || 0) / volSma20[i] : 1;
    const volSurge = Math.log(clamp(rvol, 0.2, 5));
    const hl = c.high - c.low;
    const clv = hl > 0 ? ((c.close - c.low) - (c.high - c.close)) / hl : 0;

    features[i] = [
      clamp(ret5, -0.35, 0.35),
      clamp(ret20, -0.6, 0.6),
      clamp(ema20Dist, -5, 5),
      clamp(ema50Dist, -6, 6),
      clamp(emaSpread, -0.3, 0.3),
      clamp(rsiNorm, -2, 2),
      clamp(macdNorm, -3, 3),
      clamp(bbPos, -2, 2),
      clamp(volSurge, -1.6, 1.6),
      clamp(clv, -1, 1),
    ];
  }

  return {
    closes,
    ema20,
    ema50,
    ema200,
    rsi14,
    macd,
    atr14,
    bb,
    volSma20,
    adx,
    plusDI,
    minusDI,
    high20,
    features,
  };
}

// Fit a single recency-weighted L2-regularized Logistic Regression on bars strictly before cutoffIdx
function fitLogisticWindow(candles, pack, cutoffIdx, horizon = 5) {
  const numFeatures = FEATURE_META.length;
  const rowsX = [];
  const rowsY = [];
  const sampleWeights = [];

  const maxTrainEnd = cutoffIdx - horizon;
  const lookbackStart = Math.max(55, maxTrainEnd - 520); // ~2-year rolling regime window

  for (let i = lookbackStart; i < maxTrainEnd; i++) {
    const feat = pack.features[i];
    if (!feat) continue;
    const fwdRet = (candles[i + horizon].close - candles[i].close) / Math.max(candles[i].close, 0.0001);
    const label = fwdRet > 0 ? 1 : 0;
    const age = maxTrainEnd - i;
    // Exponential recency decay: half-life ~180 trading days
    const sw = Math.exp((-Math.LN2 * age) / 180);
    rowsX.push(feat);
    rowsY.push(label);
    sampleWeights.push(sw);
  }

  if (rowsX.length < 40) return null;

  const weightSum = sampleWeights.reduce((a, b) => a + b, 0) || 1;
  const means = new Array(numFeatures).fill(0);
  const stds = new Array(numFeatures).fill(1);

  for (let f = 0; f < numFeatures; f++) {
    let s = 0;
    for (let r = 0; r < rowsX.length; r++) s += rowsX[r][f] * sampleWeights[r];
    means[f] = s / weightSum;

    let v = 0;
    for (let r = 0; r < rowsX.length; r++) {
      const d = rowsX[r][f] - means[f];
      v += d * d * sampleWeights[r];
    }
    stds[f] = Math.max(1e-5, Math.sqrt(v / weightSum));
  }

  const normRow = (row) => row.map((val, f) => clamp((val - means[f]) / stds[f], -4, 4));
  const normX = rowsX.map(normRow);

  const weights = new Array(numFeatures).fill(0);
  const vel = new Array(numFeatures).fill(0);
  let bias = 0;
  let biasVel = 0;
  const lr = 0.09;
  const lambda = 0.12;
  const momentum = 0.65;

  for (let ep = 0; ep < 90; ep++) {
    const gradW = new Array(numFeatures).fill(0);
    let gradB = 0;
    for (let r = 0; r < normX.length; r++) {
      let z = bias;
      const row = normX[r];
      for (let f = 0; f < numFeatures; f++) z += weights[f] * row[f];
      const err = (sigmoid(z) - rowsY[r]) * sampleWeights[r];
      gradB += err;
      for (let f = 0; f < numFeatures; f++) gradW[f] += err * row[f];
    }
    biasVel = momentum * biasVel + (lr * gradB) / weightSum;
    bias -= biasVel;
    for (let f = 0; f < numFeatures; f++) {
      const g = gradW[f] / weightSum + (lambda * weights[f]) / weightSum;
      vel[f] = momentum * vel[f] + lr * g;
      weights[f] -= vel[f];
    }
  }

  return {
    weights,
    bias,
    means,
    stds,
    trainCount: rowsX.length,
    predict(rawRow) {
      const nr = normRow(rawRow);
      let z = bias;
      for (let f = 0; f < numFeatures; f++) z += weights[f] * nr[f];
      return sigmoid(z);
    },
    explain(rawRow) {
      const nr = normRow(rawRow);
      return FEATURE_META.map((meta, f) => {
        const contribution = weights[f] * nr[f];
        return {
          key: meta.key,
          label: meta.label,
          weight: round2(weights[f]),
          contribution: round2(contribution),
          direction: contribution >= 0.04 ? 'bullish' : contribution <= -0.04 ? 'bearish' : 'neutral',
        };
      })
        .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
        .slice(0, 5);
    },
  };
}

/**
 * Quarterly Rolling Walk-Forward ML Classifier
 * Retrains every 63 trading days strictly on past bars -> adapts cleanly to regime changes
 * while keeping 100% zero lookahead bias!
 */
function runRollingWalkForwardML(candles, pack, splitIdx, horizon = 5) {
  const n = candles.length;
  const probs = new Array(n).fill(0.5);
  const step = 63; // retrain every ~1 trading quarter

  // Predict across both training and OOS strictly using models trained BEFORE each block
  for (let start = 140; start < n; start += step) {
    const model = fitLogisticWindow(candles, pack, start, horizon);
    const blockEnd = Math.min(n, start + step);
    if (!model) continue;
    for (let i = start; i < blockEnd; i++) {
      if (pack.features[i]) {
        probs[i] = model.predict(pack.features[i]);
      }
    }
  }

  // Fit freshest model up to today for the live prediction & feature explanation
  const liveModel = fitLogisticWindow(candles, pack, n, horizon);
  const lastIdx = n - 1;
  if (liveModel && pack.features[lastIdx]) {
    probs[lastIdx] = liveModel.predict(pack.features[lastIdx]);
  }

  // Evaluate honest Out-of-Sample accuracy on [splitIdx .. n - horizon)
  let oosCount = 0;
  let oosCorrect = 0;
  let upSignalCount = 0;
  let upSignalHits = 0;
  for (let i = splitIdx; i < n - horizon; i++) {
    if (!pack.features[i]) continue;
    const fwdRet = (candles[i + horizon].close - candles[i].close) / Math.max(candles[i].close, 0.0001);
    const actualUp = fwdRet > 0 ? 1 : 0;
    const p = probs[i];
    oosCount++;
    if ((p >= 0.5 ? 1 : 0) === actualUp) oosCorrect++;
    if (p >= 0.55) {
      upSignalCount++;
      if (actualUp === 1) upSignalHits++;
    }
  }

  const latestProb = probs[lastIdx] ?? 0.5;
  const oosAccuracy = oosCount > 0 ? round2((oosCorrect / oosCount) * 100) : 50;
  const oosPrecisionUp = upSignalCount > 0 ? round2((upSignalHits / upSignalCount) * 100) : oosAccuracy;
  const topFactors = liveModel && pack.features[lastIdx] ? liveModel.explain(pack.features[lastIdx]) : [];

  return {
    probs,
    latestProb: round2(latestProb * 100),
    oosAccuracy,
    oosPrecisionUp,
    trainSamples: liveModel?.trainCount || 0,
    oosSamples: oosCount,
    topFactors,
  };
}

/**
 * Evaluate entry condition for each of the 3 EA archetypes on bar i
 */
function checkEntrySignal({ archetype, i, candles, emaFast, emaSlow, pack, mlProbs, params }) {
  const bar = candles[i];
  const prev = candles[i - 1];
  const f = emaFast[i];
  const s = emaSlow[i];
  const e200 = pack.ema200[i];
  const r = pack.rsi14[i];
  const rPrev = pack.rsi14[i - 1] ?? r;
  const a = pack.atr14[i];
  const adxVal = pack.adx[i] ?? 20;
  const pdi = pack.plusDI[i] ?? 20;
  const mdi = pack.minusDI[i] ?? 20;
  const h20 = pack.high20[i];
  const prob = mlProbs[i] ?? 0.5;

  if (f == null || s == null || r == null || a == null) return { trigger: false, sizeMult: 1 };

  const aboveLongTerm = !params.requireEma200 || e200 == null || bar.close >= e200 * 0.96;
  const trendUp = f > s && bar.close >= s * 0.99;

  if (archetype === 'TREND_RIDER') {
    const breakout = h20 != null && bar.close >= h20 * 0.992 && pdi >= mdi;
    const trendEntry = trendUp && aboveLongTerm && r >= 48 && r <= 76 && adxVal >= 16 && prob >= params.mlMin;
    const trigger = (breakout && aboveLongTerm && prob >= params.mlMin - 0.04) || trendEntry;
    const sizeMult = prob >= 0.58 ? 1.0 : prob >= 0.48 ? 0.85 : 0.65;
    return { trigger, sizeMult };
  }

  if (archetype === 'PULLBACK_SNIPER') {
    const pullbackZone =
      trendUp &&
      aboveLongTerm &&
      r >= params.rsiMin &&
      r <= params.rsiMax &&
      (r >= rPrev - 1.5 || bar.close > prev.close);
    const deepDip =
      aboveLongTerm &&
      r <= 34 &&
      bar.close > bar.open &&
      prob >= params.mlMin;
    const trigger = (pullbackZone && prob >= params.mlMin) || deepDip;
    const sizeMult = prob >= 0.58 ? 1.0 : 0.8;
    return { trigger, sizeMult };
  }

  // ADAPTIVE_HYBRID: Switches automatically between Trend Riding (ADX >= 22) and Pullback/Dip (ADX < 22)
  const strongTrendRegime = adxVal >= 22 && pdi >= mdi;
  if (strongTrendRegime) {
    const breakoutOrCont =
      trendUp &&
      aboveLongTerm &&
      r >= 44 &&
      r <= 74 &&
      prob >= params.mlMin - 0.03;
    const sizeMult = prob >= 0.58 ? 1.0 : 0.85;
    return { trigger: breakoutOrCont, sizeMult };
  } else {
    const dipRebound =
      aboveLongTerm &&
      ((trendUp && r >= params.rsiMin && r <= Math.min(58, params.rsiMax) && bar.close >= bar.open) ||
        (r <= 35 && bar.close > bar.open)) &&
      prob >= params.mlMin;
    const sizeMult = prob >= 0.56 ? 0.85 : 0.65;
    return { trigger: dipRebound, sizeMult };
  }
}

/**
 * Realistic Event-Driven EA Backtest Simulator
 * - Zero lookahead: signal on bar i close -> fills at bar i+1 Open
 * - Realistic 0.10% commission + slippage per side (0.20% round-trip)
 * - Conservative intra-bar fill order (SL checked before TP)
 * - Chandelier ATR Trailing Stop lets monster winners run while protecting capital
 */
function simulateStrategy({
  candles,
  emaFast,
  emaSlow,
  pack,
  mlProbs,
  startIdx,
  endIdx,
  params,
  recordDetails = false,
}) {
  const { archetype, slAtrMult, tpAtrMult, trailAtrMult } = params;
  const costPerSide = 0.001;

  let equity = 10_000;
  let peakEquity = equity;
  let maxDrawdown = 0;

  let inPos = false;
  let posScale = 1.0;
  let entryPrice = 0;
  let entryTime = 0;
  let entryBar = 0;
  let stopPrice = 0;
  let targetPrice = Infinity;
  let highestSinceEntry = 0;
  let initialRisk = 0;
  let trailingActive = false;

  const tradeReturns = [];
  const trades = [];
  const equityCurve = [];

  const safeStart = Math.max(startIdx, 60);
  const safeEnd = Math.min(endIdx, candles.length - 1);
  const firstClose = candles[safeStart]?.close || 1;

  for (let i = safeStart; i <= safeEnd; i++) {
    const bar = candles[i];

    if (inPos) {
      highestSinceEntry = Math.max(highestSinceEntry, bar.high);
      const barAtr = pack.atr14[i - 1] || entryPrice * 0.025;

      // Activate breakeven + Chandelier ATR trailing stop once profit reaches +1.25R
      if (highestSinceEntry >= entryPrice + initialRisk * 1.25) {
        trailingActive = true;
        const chandelierStop = highestSinceEntry - barAtr * trailAtrMult;
        const beStop = entryPrice * 1.003;
        stopPrice = Math.max(stopPrice, beStop, chandelierStop);
      }

      let exitPrice = null;
      let exitReason = '';

      if (bar.open <= stopPrice) {
        exitPrice = bar.open;
        exitReason = trailingActive ? 'Trailing Stop' : 'Stop Loss';
      } else if (bar.low <= stopPrice) {
        exitPrice = stopPrice;
        exitReason = trailingActive ? 'Trailing Stop' : 'Stop Loss';
      } else if (Number.isFinite(targetPrice) && bar.open >= targetPrice) {
        exitPrice = bar.open;
        exitReason = 'Take Profit';
      } else if (Number.isFinite(targetPrice) && bar.high >= targetPrice) {
        exitPrice = targetPrice;
        exitReason = 'Take Profit';
      } else if (
        emaFast[i] != null &&
        emaSlow[i] != null &&
        emaFast[i] < emaSlow[i] * 0.985 &&
        bar.close < emaSlow[i] * 0.985 &&
        i - entryBar >= 4
      ) {
        exitPrice = bar.close;
        exitReason = 'Trend Exit';
      }

      if (exitPrice != null) {
        const rawRet = (exitPrice * (1 - costPerSide)) / (entryPrice * (1 + costPerSide)) - 1;
        const portfolioRet = rawRet * posScale;
        equity *= 1 + portfolioRet;
        tradeReturns.push(rawRet);

        if (recordDetails) {
          trades.push({
            entryTime,
            exitTime: bar.time,
            entryPrice: roundPrice(entryPrice),
            exitPrice: roundPrice(exitPrice),
            returnPct: round2(rawRet * 100),
            barsHeld: i - entryBar,
            reason: exitReason,
          });
        }
        inPos = false;
      }
    }

    const mtmEquity = inPos
      ? equity * (1 + (((bar.close * (1 - costPerSide)) / (entryPrice * (1 + costPerSide)) - 1) * posScale))
      : equity;

    if (mtmEquity > peakEquity) peakEquity = mtmEquity;
    const dd = peakEquity > 0 ? (peakEquity - mtmEquity) / peakEquity : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;

    if (recordDetails) {
      equityCurve.push({
        time: bar.time,
        eaEquity: round2(mtmEquity),
        buyHoldEquity: round2(10_000 * (bar.close / firstClose)),
      });
    }

    if (!inPos && i < safeEnd) {
      const sig = checkEntrySignal({
        archetype,
        i,
        candles,
        emaFast,
        emaSlow,
        pack,
        mlProbs,
        params,
      });

      if (sig.trigger) {
        const nextBar = candles[i + 1];
        const barAtr = pack.atr14[i] || nextBar.open * 0.025;
        entryPrice = nextBar.open;
        entryTime = nextBar.time;
        entryBar = i + 1;
        posScale = sig.sizeMult;
        initialRisk = Math.max(barAtr * slAtrMult, entryPrice * 0.022);
        stopPrice = Math.max(0.01, entryPrice - initialRisk);
        // Trend Rider relies on Chandelier Trailing Stop (uncapped winners!); Pullback/Hybrid use wide TP + Trail
        targetPrice = archetype === 'TREND_RIDER' ? Infinity : entryPrice + barAtr * tpAtrMult;
        highestSinceEntry = nextBar.high;
        trailingActive = false;
        inPos = true;
      }
    }
  }

  let finalEquity = equity;
  if (inPos) {
    const lastBar = candles[safeEnd];
    const openRet = (lastBar.close * (1 - costPerSide)) / (entryPrice * (1 + costPerSide)) - 1;
    finalEquity = equity * (1 + openRet * posScale);
    tradeReturns.push(openRet);
    if (recordDetails) {
      trades.push({
        entryTime,
        exitTime: lastBar.time,
        entryPrice: roundPrice(entryPrice),
        exitPrice: roundPrice(lastBar.close),
        returnPct: round2(openRet * 100),
        barsHeld: safeEnd - entryBar,
        reason: 'ถืออยู่ในพอร์ต',
      });
    }
  }

  const totalTrades = tradeReturns.length;
  const wins = tradeReturns.filter((r) => r > 0);
  const losses = tradeReturns.filter((r) => r <= 0);
  const winRate = totalTrades > 0 ? wins.length / totalTrades : 0;
  const grossProfit = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 4.0 : 0;
  const avgWin = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLoss = losses.length > 0 ? grossLoss / losses.length : 0;
  const expectancy = totalTrades > 0 ? tradeReturns.reduce((a, b) => a + b, 0) / totalTrades : 0;

  let sharpe = 0;
  if (totalTrades >= 3) {
    const meanR = expectancy;
    const varR = tradeReturns.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / totalTrades;
    const sdR = Math.sqrt(varR);
    const barsSpan = Math.max(1, safeEnd - safeStart);
    const tradesPerYear = (totalTrades / barsSpan) * 252;
    sharpe = sdR > 0 ? (meanR / sdR) * Math.sqrt(Math.max(1, tradesPerYear)) : 0;
  }

  const totalReturn = (finalEquity - 10_000) / 10_000;
  const buyHoldReturn =
    candles[safeStart]?.close > 0
      ? (candles[safeEnd].close - candles[safeStart].close) / candles[safeStart].close
      : 0;

  // Buy & Hold max drawdown on same window for fair risk comparison!
  let bhPeak = firstClose;
  let bhMaxDD = 0;
  for (let i = safeStart; i <= safeEnd; i++) {
    if (candles[i].close > bhPeak) bhPeak = candles[i].close;
    const d = bhPeak > 0 ? (bhPeak - candles[i].close) / bhPeak : 0;
    if (d > bhMaxDD) bhMaxDD = d;
  }

  return {
    totalTrades,
    winRate,
    winRatePct: round2(winRate * 100),
    profitFactor: round2(Math.min(profitFactor, 9.99)),
    totalReturnPct: round2(totalReturn * 100),
    buyHoldReturnPct: round2(buyHoldReturn * 100),
    alphaPct: round2((totalReturn - buyHoldReturn) * 100),
    maxDrawdownPct: round2(maxDrawdown * 100),
    buyHoldMaxDrawdownPct: round2(bhMaxDD * 100),
    sharpe: round2(clamp(sharpe, -5, 8)),
    avgWinPct: round2(avgWin * 100),
    avgLossPct: round2(avgLoss * 100),
    expectancyPct: round2(expectancy * 100),
    finalEquity: round2(finalEquity),
    trades: recordDetails ? trades.slice(-20).reverse() : [],
    equityCurve: recordDetails ? equityCurve : [],
  };
}

function detectMarketRegime(candles, pack) {
  const i = candles.length - 1;
  const close = candles[i].close;
  const ema20 = pack.ema20[i] ?? close;
  const ema50 = pack.ema50[i] ?? close;
  const ema200 = pack.ema200[i] ?? ema50;
  const adxVal = pack.adx[i] ?? 20;
  const pdi = pack.plusDI[i] ?? 20;
  const mdi = pack.minusDI[i] ?? 20;
  const atrVal = pack.atr14[i] ?? close * 0.02;
  const atrPct = close > 0 ? (atrVal / close) * 100 : 2;

  const recentAtrs = [];
  for (let k = Math.max(20, i - 252); k <= i; k++) {
    if (pack.atr14[k] != null && candles[k].close > 0) {
      recentAtrs.push((pack.atr14[k] / candles[k].close) * 100);
    }
  }
  const lowerCount = recentAtrs.filter((v) => v <= atrPct).length;
  const volPercentile = recentAtrs.length > 0 ? Math.round((lowerCount / recentAtrs.length) * 100) : 50;

  let code = 'SIDEWAYS_CHOP';
  let label = 'แกว่งออกข้าง (Sideways)';
  let color = 'amber';
  let positionScalePct = 50;
  let advice = 'ลดขนาดไม้ลงครึ่งหนึ่ง เน้นรับเฉพาะแนวรับล่าง ไม่ไล่กลางกรอบ';

  if (close > ema50 && ema50 > ema200 && adxVal >= 20 && pdi >= mdi) {
    if (close < ema20) {
      code = 'PULLBACK_UPTREND';
      label = 'ขาขึ้นกำลังย่อพักตัว';
      color = 'emerald';
      positionScalePct = volPercentile > 85 ? 75 : 100;
      advice = 'จังหวะดีในเทรนด์ขาขึ้น รอรับใน Buy Zone พร้อมคุม Stop Loss';
    } else {
      code = 'STRONG_UPTREND';
      label = 'เทรนด์ขาขึ้นแข็งแกร่ง';
      color = 'emerald';
      positionScalePct = volPercentile > 85 ? 75 : 100;
      advice = 'โมเมนตัมขาขึ้นชัด รันเทรนด์ตามแผนได้ แต่อย่าไล่ราคาห่างแนวรับ';
    }
  } else if (close < ema50 && close < ema200 && adxVal >= 18 && mdi > pdi) {
    code = 'DOWNTREND';
    label = 'เทรนด์ขาลง (Downtrend)';
    color = 'rose';
    positionScalePct = 0;
    advice = 'ความเสี่ยงสูง EA แนะนำถือเงินสดหรือรอสร้างฐานเหนือ EMA 50 ก่อน';
  } else if (volPercentile >= 82) {
    code = 'HIGH_VOL_CHOP';
    label = 'ผันผวนสูงพิเศษ';
    color = 'amber';
    positionScalePct = 50;
    advice = 'ความผันผวนสูงกว่าปกติ แบ่งไม้เล็กและเผื่อระยะ Stop Loss กว้างตาม ATR';
  } else if (close > ema200) {
    code = 'RECOVERY_BASE';
    label = 'สร้างฐานในแนวโน้มบวก';
    color = 'cyan';
    positionScalePct = 75;
    advice = 'ภาพรวมระยะยาวยังบวก ทยอยสะสมใกล้แนวรับได้แบบแบ่งไม้';
  }

  return {
    code,
    label,
    color,
    adx: round2(adxVal),
    plusDI: round2(pdi),
    minusDI: round2(mdi),
    atrPct: round2(atrPct),
    volPercentile,
    positionScalePct,
    advice,
  };
}

/**
 * Full Alpha-EA Pro Training Pipeline
 */
export function trainAlphaEA(dailyCandles, riskProfile = 'balanced') {
  if (!dailyCandles || dailyCandles.length < 150) {
    return null;
  }

  const profile = ['balanced', 'aggressive', 'conservative'].includes(riskProfile)
    ? riskProfile
    : 'balanced';

  const pack = buildFeaturePack(dailyCandles);
  const n = dailyCandles.length;
  // Chronological 65% Train / 35% Unseen Out-of-Sample Forward Test (~1.7 years on 5y data)
  const splitIdx = Math.max(150, Math.floor(n * 0.65));

  // 1) Rolling Walk-Forward ML Classifier
  const ml = runRollingWalkForwardML(dailyCandles, pack, splitIdx, 5);

  // 2) Live Market Regime
  const regime = detectMarketRegime(dailyCandles, pack);

  // 3) Precompute EMA arrays once
  const fastOptions = [8, 13, 20];
  const slowOptions = [34, 50, 89];
  const emaCache = {};
  for (const p of [...fastOptions, ...slowOptions]) {
    emaCache[p] = calcEMA(pack.closes, p);
  }

  const archetypes = ['TREND_RIDER', 'PULLBACK_SNIPER', 'ADAPTIVE_HYBRID'];
  const cfg =
    profile === 'conservative'
      ? {
          slMults: [1.8, 2.2],
          tpMults: [4.0, 5.5],
          trailMults: [2.2, 2.8],
          mlMins: [0.48, 0.52],
          rsiMin: 35,
          rsiMax: 60,
          requireEma200: true,
          ddPenalty: 3.2,
        }
      : profile === 'aggressive'
        ? {
            slMults: [1.5, 2.0],
            tpMults: [5.0, 7.0],
            trailMults: [2.4, 3.2],
            mlMins: [0.42, 0.46],
            rsiMin: 32,
            rsiMax: 70,
            requireEma200: false,
            ddPenalty: 1.6,
          }
        : {
            slMults: [1.7, 2.2],
            tpMults: [4.5, 6.0],
            trailMults: [2.2, 3.0],
            mlMins: [0.44, 0.50],
            rsiMin: 34,
            rsiMax: 64,
            requireEma200: true,
            ddPenalty: 2.3,
          };

  let bestScore = -Infinity;
  let bestParams = null;
  let bestTrainStats = null;
  let candidatesTested = 0;

  for (const archetype of archetypes) {
    const tpList = archetype === 'TREND_RIDER' ? [6.0] : cfg.tpMults;
    for (const fast of fastOptions) {
      for (const slow of slowOptions) {
        if (fast >= slow) continue;
        for (const slAtrMult of cfg.slMults) {
          for (const tpAtrMult of tpList) {
            for (const trailAtrMult of cfg.trailMults) {
              for (const mlMin of cfg.mlMins) {
                const params = {
                  archetype,
                  fastEma: fast,
                  slowEma: slow,
                  rsiMin: cfg.rsiMin,
                  rsiMax: cfg.rsiMax,
                  slAtrMult,
                  tpAtrMult,
                  trailAtrMult,
                  mlMin,
                  requireEma200: cfg.requireEma200,
                };

                const stats = simulateStrategy({
                  candles: dailyCandles,
                  emaFast: emaCache[fast],
                  emaSlow: emaCache[slow],
                  pack,
                  mlProbs: ml.probs,
                  startIdx: 60,
                  endIdx: splitIdx - 1,
                  params,
                  recordDetails: false,
                });

                candidatesTested++;

                const tradePenalty = stats.totalTrades < 5 ? -5.0 : stats.totalTrades < 9 ? -1.4 : 0;
                const ddBonus = Math.max(0, (stats.buyHoldMaxDrawdownPct - stats.maxDrawdownPct) / 100) * 1.1;
                const fitness =
                  stats.sharpe * 1.45 +
                  Math.min(stats.profitFactor, 4.0) * 1.0 +
                  Math.log1p(clamp(stats.totalReturnPct / 100, -0.7, 8)) * 0.9 +
                  ddBonus -
                  (stats.maxDrawdownPct / 100) * cfg.ddPenalty +
                  tradePenalty;

                if (fitness > bestScore) {
                  bestScore = fitness;
                  bestParams = params;
                  bestTrainStats = stats;
                }
              }
            }
          }
        }
      }
    }
  }

  // 4) Run UNSEEN Out-of-Sample Forward Test on recent 35% of history
  const oosStats = simulateStrategy({
    candles: dailyCandles,
    emaFast: emaCache[bestParams.fastEma],
    emaSlow: emaCache[bestParams.slowEma],
    pack,
    mlProbs: ml.probs,
    startIdx: splitIdx,
    endIdx: n - 1,
    params: bestParams,
    recordDetails: true,
  });

  // 5) Evaluate Live Signal Today
  const lastIdx = n - 1;
  const lastClose = dailyCandles[lastIdx].close;
  const currFast = emaCache[bestParams.fastEma][lastIdx] ?? lastClose;
  const currSlow = emaCache[bestParams.slowEma][lastIdx] ?? lastClose;
  const currEma200 = pack.ema200[lastIdx] ?? currSlow;
  const currRsi = pack.rsi14[lastIdx] ?? 50;
  const currAtr = pack.atr14[lastIdx] ?? lastClose * 0.025;
  const currMlProb = ml.probs[lastIdx] ?? 0.5;

  const liveSig = checkEntrySignal({
    archetype: bestParams.archetype,
    i: lastIdx,
    candles: dailyCandles,
    emaFast: emaCache[bestParams.fastEma],
    emaSlow: emaCache[bestParams.slowEma],
    pack,
    mlProbs: ml.probs,
    params: bestParams,
  });

  const eaTrendAligned = currFast > currSlow && (!bestParams.requireEma200 || lastClose >= currEma200 * 0.96);
  const eaRsiAligned =
    bestParams.archetype === 'TREND_RIDER'
      ? currRsi >= 48 && currRsi <= 76
      : currRsi >= bestParams.rsiMin && currRsi <= bestParams.rsiMax;
  const eaMlAligned = currMlProb >= bestParams.mlMin;

  let eaConfidence = 50;
  eaConfidence += (currMlProb - 0.5) * 60;
  if (eaTrendAligned) eaConfidence += 14;
  else eaConfidence -= 12;
  if (eaRsiAligned) eaConfidence += 8;
  if (oosStats.profitFactor >= 1.5 && oosStats.totalTrades >= 3) eaConfidence += 12;
  else if (oosStats.profitFactor >= 1.15 && oosStats.totalTrades >= 3) eaConfidence += 5;
  else if (oosStats.profitFactor < 0.95 && oosStats.totalTrades >= 4) eaConfidence -= 10;
  if (regime.code === 'DOWNTREND') eaConfidence -= 18;
  eaConfidence = Math.round(clamp(eaConfidence, 12, 96));

  let eaActionCode = 'WAIT';
  let eaActionLabel = 'รอจังหวะ / ชะลอเข้า';
  let eaActionColor = 'amber';
  let eaOneLiner = '';

  if (regime.code === 'DOWNTREND') {
    eaActionCode = 'AVOID';
    eaActionLabel = 'เลี่ยงก่อน (ขาลง)';
    eaActionColor = 'rose';
    eaOneLiner = `สภาวะตลาดเป็นขาลง (ADX ${regime.adx}) EA แนะนำถือเงินสดรอสร้างฐานก่อน`;
  } else if (liveSig.trigger && eaConfidence >= 62) {
    eaActionCode = 'BUY_NOW';
    eaActionLabel = 'สัญญาณ EA เข้าซื้อได้';
    eaActionColor = 'emerald';
    eaOneLiner = `เงื่อนไข ${ARCHETYPE_INFO[bestParams.archetype].shortName} ผ่านครบ (ML โอกาสขึ้น 5 วัน ${ml.latestProb}%) — แบ่งเข้าตามแผนและคุม SL`;
  } else if (eaTrendAligned) {
    eaActionCode = 'LIMIT_BUY';
    eaActionLabel = 'เทรนด์ดี — ตั้งรอรับในโซน';
    eaActionColor = 'cyan';
    eaOneLiner = `เทรนด์หลักยังเป็นขาขึ้น (EMA ${bestParams.fastEma} > ${bestParams.slowEma}) รอรับใกล้แนวรับ/Buy Zone เพื่อได้จุดคุ้มเสี่ยงสุด`;
  } else {
    eaActionCode = 'WAIT';
    eaActionLabel = 'รอสัญญาณยืนยัน';
    eaActionColor = 'amber';
    eaOneLiner = `ราคากำลังพักฐาน ยังไม่ครบเงื่อนไข ${ARCHETYPE_INFO[bestParams.archetype].shortName} — รอดูการยืนแนวรับก่อน`;
  }

  let eaGrade = 'B';
  if (oosStats.totalTrades >= 3 && oosStats.profitFactor >= 2.0 && oosStats.totalReturnPct > 0) {
    eaGrade = 'A+';
  } else if (oosStats.totalTrades >= 3 && oosStats.profitFactor >= 1.45 && oosStats.totalReturnPct > 0) {
    eaGrade = 'A';
  } else if (oosStats.totalTrades >= 2 && oosStats.profitFactor >= 1.1) {
    eaGrade = 'B+';
  } else if (oosStats.totalTrades < 2) {
    eaGrade = 'B';
  } else {
    eaGrade = 'C';
  }

  const archInfo = ARCHETYPE_INFO[bestParams.archetype];

  return {
    riskProfile: profile,
    grade: eaGrade,
    confidence: eaConfidence,
    archetype: {
      code: bestParams.archetype,
      name: archInfo.name,
      shortName: archInfo.shortName,
      description: archInfo.desc,
    },
    action: {
      code: eaActionCode,
      label: eaActionLabel,
      color: eaActionColor,
      oneLiner: eaOneLiner,
      triggersNow: liveSig.trigger,
      suggestedScalePct: regime.code === 'DOWNTREND' ? 0 : Math.round(regime.positionScalePct * liveSig.sizeMult),
      checklist: [
        { label: `เทรนด์ EMA ${bestParams.fastEma} > EMA ${bestParams.slowEma}`, passed: eaTrendAligned },
        {
          label:
            bestParams.archetype === 'TREND_RIDER'
              ? `โมเมนตัม RSI (${round2(currRsi)}) อยู่ในช่วง 48–76`
              : `RSI (${round2(currRsi)}) อยู่ในช่วง ${bestParams.rsiMin}–${bestParams.rsiMax}`,
          passed: eaRsiAligned,
        },
        { label: `ML โอกาสขึ้น 5 วัน (${ml.latestProb}%) ≥ ${Math.round(bestParams.mlMin * 100)}%`, passed: eaMlAligned },
        { label: `สภาวะตลาดไม่ใช่ขาลง (${regime.label})`, passed: regime.code !== 'DOWNTREND' },
      ],
    },
    regime,
    ml: {
      upProbability5d: ml.latestProb,
      downProbability5d: round2(100 - ml.latestProb),
      oosAccuracyPct: ml.oosAccuracy,
      oosPrecisionUpPct: ml.oosPrecisionUp,
      trainSamples: ml.trainSamples,
      oosSamples: ml.oosSamples,
      topFactors: ml.topFactors,
    },
    trainedParams: {
      ...bestParams,
      atrSlPrice: roundPrice(Math.max(0.01, lastClose - currAtr * bestParams.slAtrMult)),
      atrTpPrice: roundPrice(lastClose + currAtr * bestParams.tpAtrMult),
      atrTrailDist: roundPrice(currAtr * bestParams.trailAtrMult),
    },
    trainingMeta: {
      totalBars: n,
      trainBars: splitIdx,
      oosBars: n - splitIdx,
      trainStart: dailyCandles[0].time,
      splitTime: dailyCandles[splitIdx].time,
      oosEnd: dailyCandles[n - 1].time,
      candidatesTested,
    },
    inSample: bestTrainStats,
    outOfSample: oosStats,
  };
}
