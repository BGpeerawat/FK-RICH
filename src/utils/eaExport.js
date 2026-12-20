// Generates ready-to-use MetaTrader 5 (.mq5) Expert Advisor & TradingView Pine Script v5 (.pine)
// calibrated directly with the trained Alpha-EA parameters for the active symbol

export function generateMQL5(data) {
  const sym = (data?.quote?.symbol || 'SYMBOL').replace(/[^A-Za-z0-9_]/g, '_');
  const ea = data?.ea;
  const p = ea?.trainedParams || {
    archetype: 'ADAPTIVE_HYBRID',
    fastEma: 13,
    slowEma: 50,
    rsiMin: 34,
    rsiMax: 64,
    slAtrMult: 1.8,
    tpAtrMult: 5.0,
    trailAtrMult: 2.5,
    requireEma200: true,
  };
  const oos = ea?.outOfSample || {};
  const generatedAt = new Date().toISOString().slice(0, 10);

  return `//+------------------------------------------------------------------+
//|                                   AlphaEA_${sym}.mq5             |
//|         Trained by StockSignal Pro (Walk-Forward Quant Engine)   |
//|         Generated: ${generatedAt} | Archetype: ${p.archetype}    |
//|         OOS WinRate: ${oos.winRatePct ?? 'N/A'}% | PF: ${oos.profitFactor ?? 'N/A'} | Sharpe: ${oos.sharpe ?? 'N/A'} |
//+------------------------------------------------------------------+
#property copyright "StockSignal Pro Alpha-EA"
#property version   "2.00"
#property strict

#include <Trade\\Trade.mqh>
CTrade trade;

//--- Trained Strategy Parameters for ${data?.quote?.symbol || sym}
input group "=== Trained EA Parameters ==="
input int      InpFastEMA        = ${p.fastEma};          // Fast EMA Period
input int      InpSlowEMA        = ${p.slowEma};          // Slow EMA Period
input bool     InpUseEMA200      = ${p.requireEma200 ? 'true' : 'false'}; // Trend Filter: Above EMA 200
input int      InpRSIPeriod      = 14;                    // RSI Period
input double   InpRSIMin         = ${p.rsiMin}.0;         // Pullback RSI Min
input double   InpRSIMax         = ${p.rsiMax}.0;         // Pullback RSI Max
input int      InpADXPeriod      = 14;                    // ADX Regime Period
input double   InpADXTrendLevel  = 22.0;                  // ADX Strong Trend Threshold

input group "=== Risk & Volatility Management (ATR) ==="
input int      InpATRPeriod      = 14;                    // ATR Period
input double   InpSL_ATR_Mult    = ${p.slAtrMult};        // Initial Stop Loss (x ATR)
input double   InpTP_ATR_Mult    = ${p.archetype === 'TREND_RIDER' ? '0.0' : p.tpAtrMult}; // Take Profit (x ATR, 0 = Pure Trailing)
input double   InpTrail_ATR_Mult = ${p.trailAtrMult};     // Chandelier Trailing Stop (x ATR)
input double   InpBE_Trigger_R   = 1.25;                  // Activate Breakeven + Trail at R-multiple
input double   InpRiskPercent    = 1.5;                   // Risk % of Equity per Trade
input ulong    InpMagicNumber    = 20261221;              // EA Magic Number

//--- Indicator Handles
int hFastEMA, hSlowEMA, hEMA200, hRSI, hATR, hADX;
datetime lastBarTime = 0;
double gEntryPrice = 0.0;
double gInitialRisk = 0.0;
double gHighestSinceEntry = 0.0;

//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   trade.SetExpertMagicNumber(InpMagicNumber);
   hFastEMA = iMA(_Symbol, _Period, InpFastEMA, 0, MODE_EMA, PRICE_CLOSE);
   hSlowEMA = iMA(_Symbol, _Period, InpSlowEMA, 0, MODE_EMA, PRICE_CLOSE);
   hEMA200  = iMA(_Symbol, _Period, 200, 0, MODE_EMA, PRICE_CLOSE);
   hRSI     = iRSI(_Symbol, _Period, InpRSIPeriod, PRICE_CLOSE);
   hATR     = iATR(_Symbol, _Period, InpATRPeriod);
   hADX     = iADX(_Symbol, _Period, InpADXPeriod);

   if(hFastEMA == INVALID_HANDLE || hSlowEMA == INVALID_HANDLE ||
      hEMA200 == INVALID_HANDLE || hRSI == INVALID_HANDLE ||
      hATR == INVALID_HANDLE || hADX == INVALID_HANDLE)
   {
      Print("Failed to initialize indicator handles.");
      return(INIT_FAILED);
   }
   Print("AlphaEA_${sym} initialized successfully. Mode: ${p.archetype}");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   IndicatorRelease(hFastEMA);
   IndicatorRelease(hSlowEMA);
   IndicatorRelease(hEMA200);
   IndicatorRelease(hRSI);
   IndicatorRelease(hATR);
   IndicatorRelease(hADX);
}

double GetBuf(int handle, int bufferIdx, int shift)
{
   double arr[];
   ArraySetAsSeries(arr, true);
   if(CopyBuffer(handle, bufferIdx, shift, 1, arr) <= 0) return 0.0;
   return arr[0];
}

double CalcLots(double stopDistPrice)
{
   if(stopDistPrice <= 0.0) return SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double equity     = AccountInfoDouble(ACCOUNT_EQUITY);
   double riskMoney  = equity * (InpRiskPercent / 100.0);
   double tickValue  = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double tickSize   = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(tickValue <= 0.0 || tickSize <= 0.0) return SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);

   double moneyPerLot = (stopDistPrice / tickSize) * tickValue;
   if(moneyPerLot <= 0.0) return SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);

   double rawLots = riskMoney / moneyPerLot;
   double minLot  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxLot  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double stepLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);

   double lots = MathFloor(rawLots / stepLot) * stepLot;
   return MathMax(minLot, MathMin(maxLot, NormalizeDouble(lots, 2)));
}

bool HasOpenBuy(ulong &ticketOut, double &openPx, double &slOut, double &tpOut)
{
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(PositionSelectByTicket(ticket))
      {
         if(PositionGetString(POSITION_SYMBOL) == _Symbol &&
            PositionGetInteger(POSITION_MAGIC) == (long)InpMagicNumber &&
            PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY)
         {
            ticketOut = ticket;
            openPx    = PositionGetDouble(POSITION_PRICE_OPEN);
            slOut     = PositionGetDouble(POSITION_SL);
            tpOut     = PositionGetDouble(POSITION_TP);
            return true;
         }
      }
   }
   return false;
}

//+------------------------------------------------------------------+
//| Manage Active Position (Breakeven + Chandelier ATR Trailing)     |
//+------------------------------------------------------------------+
void ManagePosition(double atrVal, double fastEma, double slowEma, double prevClose)
{
   ulong ticket = 0;
   double openPx = 0, currSL = 0, currTP = 0;
   if(!HasOpenBuy(ticket, openPx, currSL, currTP)) return;

   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   if(gEntryPrice != openPx)
   {
      gEntryPrice = openPx;
      gInitialRisk = MathMax(openPx - currSL, atrVal * InpSL_ATR_Mult);
      gHighestSinceEntry = bid;
   }
   if(bid > gHighestSinceEntry) gHighestSinceEntry = bid;

   // Trend exit on deep trend flip
   if(fastEma < slowEma * 0.985 && prevClose < slowEma * 0.985)
   {
      trade.PositionClose(ticket);
      return;
   }

   // Chandelier ATR Trailing once profit reaches +InpBE_Trigger_R
   if(gInitialRisk > 0 && gHighestSinceEntry >= gEntryPrice + gInitialRisk * InpBE_Trigger_R)
   {
      double beStop   = gEntryPrice * 1.003;
      double trailSL  = gHighestSinceEntry - atrVal * InpTrail_ATR_Mult;
      double targetSL = NormalizeDouble(MathMax(beStop, trailSL), _Digits);
      if(targetSL > currSL + _Point * 10 && targetSL < bid)
      {
         trade.PositionModify(ticket, targetSL, currTP);
      }
   }
}

//+------------------------------------------------------------------+
//| Expert tick function (Evaluates entries once per closed bar)     |
//+------------------------------------------------------------------+
void OnTick()
{
   datetime barTime = iTime(_Symbol, _Period, 0);
   double atr1   = GetBuf(hATR, 0, 1);
   double fast1  = GetBuf(hFastEMA, 0, 1);
   double slow1  = GetBuf(hSlowEMA, 0, 1);
   double close1 = iClose(_Symbol, _Period, 1);

   ManagePosition(atr1, fast1, slow1, close1);

   if(barTime == lastBarTime) return;
   lastBarTime = barTime;

   ulong t = 0; double o = 0, s = 0, tp = 0;
   if(HasOpenBuy(t, o, s, tp)) return;

   double ema200 = GetBuf(hEMA200, 0, 1);
   double rsi1   = GetBuf(hRSI, 0, 1);
   double adx1   = GetBuf(hADX, 0, 1);
   double pdi1   = GetBuf(hADX, 1, 1);
   double mdi1   = GetBuf(hADX, 2, 1);
   double open1  = iOpen(_Symbol, _Period, 1);

   bool above200 = (!InpUseEMA200 || close1 >= ema200 * 0.96);
   bool trendUp  = (fast1 > slow1 && close1 >= slow1 * 0.99);
   bool strongTrend = (adx1 >= InpADXTrendLevel && pdi1 >= mdi1);

   bool buySignal = false;
   if(strongTrend)
      buySignal = (trendUp && above200 && rsi1 >= 44.0 && rsi1 <= 74.0);
   else
      buySignal = (above200 && ((trendUp && rsi1 >= InpRSIMin && rsi1 <= InpRSIMax && close1 >= open1) || (rsi1 <= 35.0 && close1 > open1)));

   if(buySignal && atr1 > 0)
   {
      double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
      double riskDist = MathMax(atr1 * InpSL_ATR_Mult, ask * 0.022);
      double slPrice  = NormalizeDouble(ask - riskDist, _Digits);
      double tpPrice  = (InpTP_ATR_Mult > 0.0) ? NormalizeDouble(ask + atr1 * InpTP_ATR_Mult, _Digits) : 0.0;
      double lots     = CalcLots(riskDist);

      if(trade.Buy(lots, _Symbol, ask, slPrice, tpPrice, "AlphaEA_${sym}"))
      {
         gEntryPrice = ask;
         gInitialRisk = riskDist;
         gHighestSinceEntry = ask;
      }
   }
}
`;
}

export function generatePineScript(data) {
  const sym = data?.quote?.symbol || 'SYMBOL';
  const ea = data?.ea;
  const p = ea?.trainedParams || {
    archetype: 'ADAPTIVE_HYBRID',
    fastEma: 13,
    slowEma: 50,
    rsiMin: 34,
    rsiMax: 64,
    slAtrMult: 1.8,
    tpAtrMult: 5.0,
    trailAtrMult: 2.5,
    requireEma200: true,
  };
  const oos = ea?.outOfSample || {};

  return `//@version=5
// StockSignal Pro — Alpha-EA Strategy for ${sym}
// Trained Archetype: ${p.archetype} | OOS WinRate: ${oos.winRatePct ?? 'N/A'}% | Profit Factor: ${oos.profitFactor ?? 'N/A'}
strategy("Alpha-EA Pro [${sym}]", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=95, commission_type=strategy.commission.percent, commission_value=0.1)

// === Trained Parameters ===
fastLen      = input.int(${p.fastEma}, "Fast EMA")
slowLen      = input.int(${p.slowEma}, "Slow EMA")
useEma200    = input.bool(${p.requireEma200 ? 'true' : 'false'}, "Require Price Above EMA 200")
rsiMin       = input.float(${p.rsiMin}, "Pullback RSI Min")
rsiMax       = input.float(${p.rsiMax}, "Pullback RSI Max")
slAtrMult    = input.float(${p.slAtrMult}, "Stop Loss (x ATR)", step=0.1)
tpAtrMult    = input.float(${p.archetype === 'TREND_RIDER' ? '0.0' : p.tpAtrMult}, "Take Profit (x ATR, 0=Trail Only)", step=0.1)
trailAtrMult = input.float(${p.trailAtrMult}, "Chandelier Trail (x ATR)", step=0.1)

// === Indicators ===
emaFast = ta.ema(close, fastLen)
emaSlow = ta.ema(close, slowLen)
ema200  = ta.ema(close, 200)
rsiVal  = ta.rsi(close, 14)
atrVal  = ta.atr(14)
[diPlus, diMinus, adxVal] = ta.dmi(14, 14)

above200    = not useEma200 or close >= ema200 * 0.96
trendUp     = emaFast > emaSlow and close >= emaSlow * 0.99
strongTrend = adxVal >= 22 and diPlus >= diMinus

// === Adaptive Regime Entry ===
longCond = strongTrend ? (trendUp and above200 and rsiVal >= 44 and rsiVal <= 74) : (above200 and ((trendUp and rsiVal >= rsiMin and rsiVal <= rsiMax and close >= open) or (rsiVal <= 35 and close > open)))

var float entryPx    = na
var float initRisk   = na
var float highSince  = na
var float activeStop = na
var float activeTp   = na

if longCond and strategy.position_size == 0
    entryPx    := close
    initRisk   := math.max(atrVal * slAtrMult, close * 0.022)
    highSince  := high
    activeStop := close - initRisk
    activeTp   := tpAtrMult > 0 ? close + atrVal * tpAtrMult : na
    strategy.entry("AlphaLong", strategy.long)

if strategy.position_size > 0
    highSince := math.max(highSince, high)
    if highSince >= entryPx + initRisk * 1.25
        beStop     = entryPx * 1.003
        trailStop  = highSince - atrVal * trailAtrMult
        activeStop := math.max(activeStop, beStop, trailStop)

    if emaFast < emaSlow * 0.985 and close < emaSlow * 0.985
        strategy.close("AlphaLong", comment="Trend Exit")
    else
        strategy.exit("ExitLong", "AlphaLong", stop=activeStop, limit=activeTp)

// === Visual Plots ===
plot(emaFast, "Fast EMA", color=color.new(#38bdf8, 0), linewidth=2)
plot(emaSlow, "Slow EMA", color=color.new(#f59e0b, 0), linewidth=2)
plot(useEma200 ? ema200 : na, "EMA 200", color=color.new(#a78bfa, 35), linewidth=1)
plot(strategy.position_size > 0 ? activeStop : na, "Active Stop / Trail", color=color.new(#f43f5e, 0), style=plot.style_linebr, linewidth=2)
plot(strategy.position_size > 0 and not na(activeTp) ? activeTp : na, "Target TP", color=color.new(#10b981, 0), style=plot.style_linebr, linewidth=2)
plotshape(longCond and strategy.position_size == 0, title="EA Buy", location=location.belowbar, color=#10b981, style=shape.labelup, text="BUY", textcolor=color.black, size=size.small)
`;
}

export function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
