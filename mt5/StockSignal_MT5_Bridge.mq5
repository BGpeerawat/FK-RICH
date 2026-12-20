//+------------------------------------------------------------------+
//|                                     StockSignal_MT5_Bridge.mq5   |
//|         Real-Time Live Bridge for StockSignal Pro Web App        |
//|         Uses FILE_COMMON IPC (Zero WebRequest config needed!)    |
//+------------------------------------------------------------------+
#property copyright "StockSignal Pro Live Bridge"
#property version   "1.00"
#property strict

#include <Trade\Trade.mqh>
CTrade trade;

input group "=== StockSignal Pro Bridge Settings ==="
input double InpMaxLotSafety   = 1.00;     // Safety Cap: Maximum Lot Size allowed per web order
input ulong  InpMagicNumber    = 20269999; // Magic Number for orders sent from Web App
input int    InpRefreshMs      = 500;      // State export interval (ms)
input int    InpMaxQuotes      = 25;       // Max Market Watch symbols to stream

string gDir        = "StockSignalBridge";
string gStateFile  = "StockSignalBridge\\state.json";
string gStateTmp   = "StockSignalBridge\\state.tmp";
string gCmdFile    = "StockSignalBridge\\cmd.txt";
string gResFile    = "StockSignalBridge\\result.json";
string gResTmp     = "StockSignalBridge\\result.tmp";

ulong  gLastStateTick = 0;

//+------------------------------------------------------------------+
//| Helpers                                                          |
//+------------------------------------------------------------------+
string JsonEsc(string s)
{
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", "");
   StringReplace(s, "\n", " ");
   return s;
}

string GetTradeModeStr()
{
   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode == ACCOUNT_TRADE_MODE_DEMO)    return "DEMO";
   if(mode == ACCOUNT_TRADE_MODE_CONTEST) return "CONTEST";
   return "REAL";
}

string GetTimeframeStr()
{
   switch(_Period)
   {
      case PERIOD_M1:  return "M1";
      case PERIOD_M5:  return "M5";
      case PERIOD_M15: return "M15";
      case PERIOD_M30: return "M30";
      case PERIOD_H1:  return "H1";
      case PERIOD_H4:  return "H4";
      case PERIOD_D1:  return "D1";
      case PERIOD_W1:  return "W1";
      case PERIOD_MN1: return "MN1";
      default:         return EnumToString(_Period);
   }
}

bool WriteTextAtomic(string tmpPath, string finalPath, string content)
{
   int fh = FileOpen(tmpPath, FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(fh == INVALID_HANDLE) return false;
   FileWriteString(fh, content);
   FileClose(fh);
   return FileMove(tmpPath, FILE_COMMON, finalPath, FILE_COMMON | FILE_REWRITE);
}

string ResolveBrokerSymbol(string requested)
{
   string req = requested;
   StringTrimLeft(req);
   StringTrimRight(req);
   if(StringLen(req) == 0) return _Symbol;

   // 1) Exact match
   if(SymbolSelect(req, true)) return req;

   // 2) Common aliases (Yahoo -> MT5 broker names)
   string upper = req;
   StringToUpper(upper);

   string candidates[];
   if(upper == "GC=F" || upper == "GOLD" || upper == "XAUUSD")
   {
      ArrayResize(candidates, 6);
      candidates[0] = "XAUUSD";
      candidates[1] = "GOLD";
      candidates[2] = "XAUUSDm";
      candidates[3] = "GOLDmicro";
      candidates[4] = "XAUUSD#";
      candidates[5] = "XAUUSD.a";
   }
   else if(upper == "BTC-USD" || upper == "BTCUSD")
   {
      ArrayResize(candidates, 5);
      candidates[0] = "BTCUSD";
      candidates[1] = "BTCUSDm";
      candidates[2] = "BTCUSD#";
      candidates[3] = "BITCOIN";
      candidates[4] = "BTCUSDT";
   }
   else if(upper == "ETH-USD" || upper == "ETHUSD")
   {
      ArrayResize(candidates, 4);
      candidates[0] = "ETHUSD";
      candidates[1] = "ETHUSDm";
      candidates[2] = "ETHUSD#";
      candidates[3] = "ETHUSDT";
   }
   else
   {
      string stripped = upper;
      StringReplace(stripped, "=X", "");
      StringReplace(stripped, "-USD", "USD");
      ArrayResize(candidates, 4);
      candidates[0] = stripped;
      candidates[1] = stripped + ".NAS";
      candidates[2] = stripped + "m";
      candidates[3] = stripped + "#";
   }

   for(int i = 0; i < ArraySize(candidates); i++)
   {
      if(SymbolSelect(candidates[i], true)) return candidates[i];
   }

   // 3) Substring scan across broker symbols
   string needle = upper;
   if(needle == "GC=F") needle = "GOLD";
   StringReplace(needle, "=X", "");
   StringReplace(needle, "-USD", "");

   int total = SymbolsTotal(false);
   for(int i = 0; i < total; i++)
   {
      string name = SymbolName(i, false);
      string nameUp = name;
      StringToUpper(nameUp);
      if(StringFind(nameUp, needle) == 0)
      {
         if(SymbolSelect(name, true)) return name;
      }
   }

   return "";
}

double NormalizeLots(string sym, double rawLots)
{
   double minLot  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double maxLot  = MathMin(SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX), InpMaxLotSafety);
   double stepLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(stepLot <= 0) stepLot = 0.01;
   double lots = MathFloor(rawLots / stepLot + 1e-9) * stepLot;
   lots = MathMax(minLot, MathMin(maxLot, lots));
   return NormalizeDouble(lots, 2);
}

//+------------------------------------------------------------------+
//| Export Live Account, Quotes, Positions, and Pending Orders       |
//+------------------------------------------------------------------+
void ExportState()
{
   bool algoAllowed = (bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) &&
                      (bool)MQLInfoInteger(MQL_TRADE_ALLOWED);

   long nowUtc = (long)TimeGMT();
   string j = "{";
   j += "\"timestamp\":" + IntegerToString(nowUtc) + ",";
   j += "\"broker\":\"" + JsonEsc(AccountInfoString(ACCOUNT_COMPANY)) + "\",";
   j += "\"server\":\"" + JsonEsc(AccountInfoString(ACCOUNT_SERVER)) + "\",";
   j += "\"login\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ",";
   j += "\"currency\":\"" + JsonEsc(AccountInfoString(ACCOUNT_CURRENCY)) + "\",";
   j += "\"tradeMode\":\"" + GetTradeModeStr() + "\",";
   j += "\"algoAllowed\":" + (algoAllowed ? "true" : "false") + ",";
   j += "\"maxLotSafety\":" + DoubleToString(InpMaxLotSafety, 2) + ",";
   j += "\"chartSymbol\":\"" + JsonEsc(_Symbol) + "\",";
   j += "\"chartTimeframe\":\"" + GetTimeframeStr() + "\",";

   // Account object
   j += "\"account\":{";
   j += "\"balance\":" + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) + ",";
   j += "\"equity\":" + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2) + ",";
   j += "\"margin\":" + DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN), 2) + ",";
   j += "\"freeMargin\":" + DoubleToString(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2) + ",";
   j += "\"profit\":" + DoubleToString(AccountInfoDouble(ACCOUNT_PROFIT), 2) + ",";
   j += "\"leverage\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LEVERAGE));
   j += "},";

   // Market Watch live quotes (always include _Symbol first)
   j += "\"quotes\":[";
   string emitted[];
   ArrayResize(emitted, 1);
   emitted[0] = _Symbol;

   int totalMW = SymbolsTotal(true);
   for(int i = 0; i < totalMW && ArraySize(emitted) < InpMaxQuotes; i++)
   {
      string sym = SymbolName(i, true);
      if(sym == _Symbol) continue;
      int sz = ArraySize(emitted);
      ArrayResize(emitted, sz + 1);
      emitted[sz] = sym;
   }

   for(int i = 0; i < ArraySize(emitted); i++)
   {
      string sym = emitted[i];
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double bid = SymbolInfoDouble(sym, SYMBOL_BID);
      double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      long spread = SymbolInfoInteger(sym, SYMBOL_SPREAD);
      double minLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
      double maxLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      double stepLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
      double tickVal = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE);
      double tickSz  = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);

      if(i > 0) j += ",";
      j += "{";
      j += "\"symbol\":\"" + JsonEsc(sym) + "\",";
      j += "\"bid\":" + DoubleToString(bid, digits) + ",";
      j += "\"ask\":" + DoubleToString(ask, digits) + ",";
      j += "\"spread\":" + IntegerToString(spread) + ",";
      j += "\"digits\":" + IntegerToString(digits) + ",";
      j += "\"minLot\":" + DoubleToString(minLot, 2) + ",";
      j += "\"maxLot\":" + DoubleToString(maxLot, 2) + ",";
      j += "\"lotStep\":" + DoubleToString(stepLot, 2) + ",";
      j += "\"tickValue\":" + DoubleToString(tickVal, 5) + ",";
      j += "\"tickSize\":" + DoubleToString(tickSz, digits);
      j += "}";
   }
   j += "],";

   // Open Positions
   j += "\"positions\":[";
   int posTotal = PositionsTotal();
   int posWritten = 0;
   for(int i = 0; i < posTotal; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(!PositionSelectByTicket(ticket)) continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      long ptype = PositionGetInteger(POSITION_TYPE);

      if(posWritten > 0) j += ",";
      posWritten++;
      j += "{";
      j += "\"ticket\":" + IntegerToString((long)ticket) + ",";
      j += "\"symbol\":\"" + JsonEsc(sym) + "\",";
      j += "\"type\":\"" + (ptype == POSITION_TYPE_BUY ? "BUY" : "SELL") + "\",";
      j += "\"volume\":" + DoubleToString(PositionGetDouble(POSITION_VOLUME), 2) + ",";
      j += "\"openPrice\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), digits) + ",";
      j += "\"currentPrice\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_CURRENT), digits) + ",";
      j += "\"sl\":" + DoubleToString(PositionGetDouble(POSITION_SL), digits) + ",";
      j += "\"tp\":" + DoubleToString(PositionGetDouble(POSITION_TP), digits) + ",";
      j += "\"profit\":" + DoubleToString(PositionGetDouble(POSITION_PROFIT), 2) + ",";
      j += "\"swap\":" + DoubleToString(PositionGetDouble(POSITION_SWAP), 2) + ",";
      j += "\"magic\":" + IntegerToString(PositionGetInteger(POSITION_MAGIC)) + ",";
      j += "\"time\":" + IntegerToString(PositionGetInteger(POSITION_TIME)) + ",";
      j += "\"comment\":\"" + JsonEsc(PositionGetString(POSITION_COMMENT)) + "\"";
      j += "}";
   }
   j += "],";

   // Pending Orders
   j += "\"orders\":[";
   int ordTotal = OrdersTotal();
   int ordWritten = 0;
   for(int i = 0; i < ordTotal; i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(!OrderSelect(ticket)) continue;
      string sym = OrderGetString(ORDER_SYMBOL);
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      ENUM_ORDER_TYPE otype = (ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);

      if(ordWritten > 0) j += ",";
      ordWritten++;
      j += "{";
      j += "\"ticket\":" + IntegerToString((long)ticket) + ",";
      j += "\"symbol\":\"" + JsonEsc(sym) + "\",";
      j += "\"type\":\"" + EnumToString(otype) + "\",";
      j += "\"volume\":" + DoubleToString(OrderGetDouble(ORDER_VOLUME_CURRENT), 2) + ",";
      j += "\"openPrice\":" + DoubleToString(OrderGetDouble(ORDER_PRICE_OPEN), digits) + ",";
      j += "\"sl\":" + DoubleToString(OrderGetDouble(ORDER_SL), digits) + ",";
      j += "\"tp\":" + DoubleToString(OrderGetDouble(ORDER_TP), digits) + ",";
      j += "\"magic\":" + IntegerToString(OrderGetInteger(ORDER_MAGIC)) + ",";
      j += "\"time\":" + IntegerToString(OrderGetInteger(ORDER_TIME_SETUP)) + ",";
      j += "\"comment\":\"" + JsonEsc(OrderGetString(ORDER_COMMENT)) + "\"";
      j += "}";
   }
   j += "]}";

   WriteTextAtomic(gStateTmp, gStateFile, j);
}

void WriteResult(string id, bool ok, uint retcode, string message, ulong ticket, double execPrice)
{
   string j = "{";
   j += "\"id\":\"" + JsonEsc(id) + "\",";
   j += "\"ok\":" + (ok ? "true" : "false") + ",";
   j += "\"retcode\":" + IntegerToString((long)retcode) + ",";
   j += "\"message\":\"" + JsonEsc(message) + "\",";
   j += "\"ticket\":" + IntegerToString((long)ticket) + ",";
   j += "\"price\":" + DoubleToString(execPrice, 5) + ",";
   j += "\"timestamp\":" + IntegerToString((long)TimeGMT());
   j += "}";
   WriteTextAtomic(gResTmp, gResFile, j);
}

//+------------------------------------------------------------------+
//| Process Incoming Web Command File (cmd.txt)                      |
//+------------------------------------------------------------------+
void ProcessCommandIfAny()
{
   if(!FileIsExist(gCmdFile, FILE_COMMON)) return;

   int fh = FileOpen(gCmdFile, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(fh == INVALID_HANDLE) return;

   string id = "", action = "", reqSym = "", comment = "StockSignalPro";
   double volume = 0.01, price = 0.0, sl = 0.0, tp = 0.0;
   ulong ticket = 0;

   while(!FileIsEnding(fh))
   {
      string line = FileReadString(fh);
      int eq = StringFind(line, "=");
      if(eq <= 0) continue;
      string k = StringSubstr(line, 0, eq);
      string v = StringSubstr(line, eq + 1);
      StringTrimLeft(k); StringTrimRight(k);
      StringTrimLeft(v); StringTrimRight(v);

      if(k == "id")      id = v;
      if(k == "action")  action = v;
      if(k == "symbol")  reqSym = v;
      if(k == "volume")  volume = StringToDouble(v);
      if(k == "price")   price  = StringToDouble(v);
      if(k == "sl")      sl     = StringToDouble(v);
      if(k == "tp")      tp     = StringToDouble(v);
      if(k == "ticket")  ticket = (ulong)StringToInteger(v);
      if(k == "comment" && StringLen(v) > 0) comment = v;
   }
   FileClose(fh);
   FileDelete(gCmdFile, FILE_COMMON);

   if(StringLen(action) == 0) return;

   bool algoAllowed = (bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) &&
                      (bool)MQLInfoInteger(MQL_TRADE_ALLOWED);
   if(!algoAllowed)
   {
      WriteResult(id, false, 10027, "ALGO_TRADING_DISABLED: Please enable Algo Trading (green button) in MT5 and tick Allow Algo Trading in EA properties.", 0, 0);
      return;
   }

   trade.SetExpertMagicNumber(InpMagicNumber);
   trade.SetDeviationInPoints(30);

   if(action == "CLOSE_POS")
   {
      bool ok = trade.PositionClose(ticket);
      WriteResult(id, ok, trade.ResultRetcode(), trade.ResultRetcodeDescription(), ticket, trade.ResultPrice());
      ExportState();
      return;
   }

   if(action == "CANCEL_ORDER")
   {
      bool ok = trade.OrderDelete(ticket);
      WriteResult(id, ok, trade.ResultRetcode(), trade.ResultRetcodeDescription(), ticket, 0);
      ExportState();
      return;
   }

   if(action == "CLOSE_ALL")
   {
      int closed = 0;
      for(int i = PositionsTotal() - 1; i >= 0; i--)
      {
         ulong t = PositionGetTicket(i);
         if(PositionSelectByTicket(t))
         {
            if(trade.PositionClose(t)) closed++;
         }
      }
      WriteResult(id, true, 10009, "Closed " + IntegerToString(closed) + " open position(s)", 0, 0);
      ExportState();
      return;
   }

   if(action == "MODIFY_SLTP")
   {
      if(!PositionSelectByTicket(ticket))
      {
         WriteResult(id, false, 10013, "Position ticket #" + IntegerToString((long)ticket) + " not found", ticket, 0);
         return;
      }
      string psym = PositionGetString(POSITION_SYMBOL);
      int digits = (int)SymbolInfoInteger(psym, SYMBOL_DIGITS);
      double nSL = sl > 0 ? NormalizeDouble(sl, digits) : 0.0;
      double nTP = tp > 0 ? NormalizeDouble(tp, digits) : 0.0;
      bool ok = trade.PositionModify(ticket, nSL, nTP);
      WriteResult(id, ok, trade.ResultRetcode(), trade.ResultRetcodeDescription(), ticket, 0);
      ExportState();
      return;
   }

   // New Order Actions: BUY, SELL, BUY_LIMIT, SELL_LIMIT
   string sym = ResolveBrokerSymbol(reqSym);
   if(StringLen(sym) == 0)
   {
      WriteResult(id, false, 10013, "Symbol '" + reqSym + "' not found in MT5 broker. Select a symbol from Market Watch.", 0, 0);
      return;
   }

   if(volume > InpMaxLotSafety)
   {
      WriteResult(id, false, 10014, "Lot size (" + DoubleToString(volume, 2) + ") exceeds safety cap (" + DoubleToString(InpMaxLotSafety, 2) + " lot).", 0, 0);
      return;
   }

   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   double lots = NormalizeLots(sym, volume);
   double ask  = SymbolInfoDouble(sym, SYMBOL_ASK);
   double bid  = SymbolInfoDouble(sym, SYMBOL_BID);
   double nSL  = sl > 0 ? NormalizeDouble(sl, digits) : 0.0;
   double nTP  = tp > 0 ? NormalizeDouble(tp, digits) : 0.0;
   double nPx  = price > 0 ? NormalizeDouble(price, digits) : 0.0;

   bool ok = false;
   if(action == "BUY")
      ok = trade.Buy(lots, sym, ask, nSL, nTP, comment);
   else if(action == "SELL")
      ok = trade.Sell(lots, sym, bid, nSL, nTP, comment);
   else if(action == "BUY_LIMIT")
   {
      if(nPx <= 0 || nPx >= ask)
      {
         WriteResult(id, false, 10015, "Buy Limit price (" + DoubleToString(nPx, digits) + ") must be below current Ask (" + DoubleToString(ask, digits) + ").", 0, 0);
         return;
      }
      ok = trade.BuyLimit(lots, nPx, sym, nSL, nTP, ORDER_TIME_GTC, 0, comment);
   }
   else if(action == "SELL_LIMIT")
   {
      if(nPx <= 0 || nPx <= bid)
      {
         WriteResult(id, false, 10015, "Sell Limit price (" + DoubleToString(nPx, digits) + ") must be above current Bid (" + DoubleToString(bid, digits) + ").", 0, 0);
         return;
      }
      ok = trade.SellLimit(lots, nPx, sym, nSL, nTP, ORDER_TIME_GTC, 0, comment);
   }
   else
   {
      WriteResult(id, false, 10013, "Unknown action: " + action, 0, 0);
      return;
   }

   ulong resTicket = trade.ResultOrder() > 0 ? trade.ResultOrder() : trade.ResultDeal();
   WriteResult(id, ok, trade.ResultRetcode(), trade.ResultRetcodeDescription(), resTicket, trade.ResultPrice());
   ExportState();
}

//+------------------------------------------------------------------+
//| Lifecycle                                                        |
//+------------------------------------------------------------------+
int OnInit()
{
   FolderCreate(gDir, FILE_COMMON);
   EventSetMillisecondTimer(250);
   ExportState();
   gLastStateTick = GetTickCount64();
   Comment("StockSignal Pro Bridge: CONNECTED\nWeb App: http://localhost:3456\nMax Lot Cap: ", DoubleToString(InpMaxLotSafety, 2));
   Print("StockSignal_MT5_Bridge initialized cleanly via FILE_COMMON.");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}

void OnTimer()
{
   ProcessCommandIfAny();
   ulong nowMs = GetTickCount64();
   if(nowMs - gLastStateTick >= (ulong)InpRefreshMs)
   {
      ExportState();
      gLastStateTick = nowMs;
   }
}

void OnTick()
{
   ProcessCommandIfAny();
   ulong nowMs = GetTickCount64();
   if(nowMs - gLastStateTick >= (ulong)InpRefreshMs)
   {
      ExportState();
      gLastStateTick = nowMs;
   }
}
