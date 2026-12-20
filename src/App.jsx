import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Search,
  RefreshCw,
  Settings,
  Star,
  Wifi,
  CandlestickChart,
  LineChart,
  Cpu,
  Sunrise,
  Calculator,
  ArrowRight,
  PlugZap,
} from 'lucide-react';
import StockChart from './components/StockChart.jsx';
import TradingViewWidget from './components/TradingViewWidget.jsx';
import NextDayOpenCard from './components/NextDayOpenCard.jsx';
import SignalPlanPanel from './components/SignalPlanPanel.jsx';
import PositionCalculator from './components/PositionCalculator.jsx';
import EADashboardTab from './components/EADashboardTab.jsx';
import MT5BridgeTab from './components/MT5BridgeTab.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import {
  formatPrice,
  formatSignedPrice,
  formatPercent,
  formatVolume,
  formatThaiTime,
  getSessionLabel,
} from './utils/format.js';

const DEFAULT_WATCHLIST = [
  'MU', 'NVDA', 'AAPL', 'TSLA', 'AMD', 'MSFT', 'SPY',
  'PTT.BK', 'ADVANC.BK', 'DELTA.BK', 'KBANK.BK',
  'GC=F', 'BTC-USD', 'ETH-USD',
];
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '1d', '1wk'];

function getWatchlistDisplaySym(sym) {
  if (sym === 'GC=F') return 'GOLD';
  if (sym.endsWith('.BK')) return sym.replace('.BK', '');
  if (sym.endsWith('-USD')) return sym.replace('-USD', '');
  return sym;
}

export default function App() {
  const [symbol, setSymbol] = useState('MU');
  const [timeframe, setTimeframe] = useState('1d');
  const [riskProfile, setRiskProfile] = useState('balanced');
  const [activeTab, setActiveTab] = useState('chart'); // 'chart' | 'ea' | 'open' | 'calc'
  const [chartTab, setChartTab] = useState('quant'); // 'quant' | 'tradingview'
  const [mode, setMode] = useState('swing'); // 'swing' | 'dca'

  const [overlays, setOverlays] = useState({
    signals: true,
    nextOpen: true,
    ema: true,
    sr: false,
  });

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchWrapRef = useRef(null);

  // Watchlist state (upgrade old saved list to include Gold/Crypto once)
  const [customPinned, setCustomPinned] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ssp_watchlist_v2') || 'null');
      return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_WATCHLIST;
    } catch {
      return DEFAULT_WATCHLIST;
    }
  });
  const [watchlistQuotes, setWatchlistQuotes] = useState({});

  // Settings & Live Finnhub WebSocket
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [finnhubKey, setFinnhubKey] = useState(() => localStorage.getItem('ssp_finnhub_key') || '');
  const [refreshIntervalSec, setRefreshIntervalSec] = useState(() => {
    const v = Number(localStorage.getItem('ssp_refresh_sec'));
    return Number.isFinite(v) && v >= 0 ? v : 30;
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [liveTick, setLiveTick] = useState(null);

  // External price injection into Position Calculator
  const [calcExternalEntry, setCalcExternalEntry] = useState(null);

  // Live MT5 Bridge status
  const [mt5State, setMt5State] = useState(null);
  const loadMT5State = useCallback(async () => {
    try {
      const res = await fetch('/api/mt5');
      if (res.ok) {
        const json = await res.json();
        setMt5State(json);
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadMT5State();
    const id = setInterval(loadMT5State, 4000);
    return () => clearInterval(id);
  }, [loadMT5State]);

  const loadAnalysis = useCallback(async (targetSymbol, targetTf, targetProfile, silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const res = await fetch(
        `/api/analyze?symbol=${encodeURIComponent(targetSymbol)}&tf=${encodeURIComponent(targetTf)}&profile=${encodeURIComponent(targetProfile)}`
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setData(json);
      setLiveTick(null);
    } catch (err) {
      setError(err.message || 'ไม่สามารถดึงข้อมูลหุ้นได้ กรุณาลองใหม่');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAnalysis(symbol, timeframe, riskProfile, Boolean(data && data.quote?.symbol === symbol));
  }, [symbol, timeframe, riskProfile, loadAnalysis]);

  useEffect(() => {
    if (!refreshIntervalSec || refreshIntervalSec <= 0) return;
    const timer = setInterval(() => {
      loadAnalysis(symbol, timeframe, riskProfile, true);
    }, refreshIntervalSec * 1000);
    return () => clearInterval(timer);
  }, [symbol, timeframe, riskProfile, refreshIntervalSec, loadAnalysis]);

  const loadWatchlist = useCallback(async (symbolsList) => {
    if (!symbolsList.length) return;
    try {
      const res = await fetch(`/api/watchlist?symbols=${encodeURIComponent(symbolsList.join(','))}`);
      const json = await res.json();
      if (res.ok && Array.isArray(json.items)) {
        const map = {};
        for (const item of json.items) {
          map[item.symbol] = item;
        }
        setWatchlistQuotes(map);
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadWatchlist(customPinned);
    const id = setInterval(() => loadWatchlist(customPinned), 45_000);
    return () => clearInterval(id);
  }, [customPinned, loadWatchlist]);

  // Optional Live Finnhub WebSocket for US stocks
  useEffect(() => {
    if (!finnhubKey || symbol.endsWith('.BK') || symbol.includes('=')) {
      setWsConnected(false);
      return;
    }

    let ws;
    try {
      ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(finnhubKey)}`);
      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'subscribe', symbol }));
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'trade' && Array.isArray(msg.data) && msg.data.length > 0) {
            const last = msg.data[msg.data.length - 1];
            if (last?.p && last?.s === symbol) {
              setLiveTick({ symbol, price: last.p, time: Math.floor((last.t || Date.now()) / 1000) });
            }
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
    } catch {
      setWsConnected(false);
    }

    return () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'unsubscribe', symbol }));
      }
      ws?.close();
    };
  }, [finnhubKey, symbol]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (res.ok) setSearchResults(json.results || []);
      } catch {
        setSearchResults([]);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selectSymbol = (sym) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    setSymbol(clean);
    setSearchQuery('');
    setSearchOpen(false);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) selectSymbol(searchQuery.trim());
  };

  const togglePinSymbol = (sym) => {
    setCustomPinned((prev) => {
      const next = prev.includes(sym) ? prev.filter((s) => s !== sym) : [sym, ...prev];
      localStorage.setItem('ssp_watchlist_v2', JSON.stringify(next));
      return next;
    });
  };

  const handleSaveSettings = ({ finnhubKey: newKey, refreshIntervalSec: newSec }) => {
    setFinnhubKey(newKey);
    setRefreshIntervalSec(newSec);
    localStorage.setItem('ssp_finnhub_key', newKey);
    localStorage.setItem('ssp_refresh_sec', String(newSec));
  };

  const sendPriceToCalc = (price) => {
    setCalcExternalEntry({ price, nonce: Date.now() });
    setActiveTab('calc');
  };

  const activePrice =
    liveTick && data?.quote?.symbol && liveTick.symbol === data.quote.symbol
      ? liveTick.price
      : data?.quote?.price;
  const activeChange =
    data?.quote && activePrice != null ? activePrice - data.quote.prevClose : data?.quote?.change;
  const activeChangePct =
    data?.quote?.prevClose > 0 && activeChange != null
      ? (activeChange / data.quote.prevClose) * 100
      : data?.quote?.changePct;
  const currency = data?.quote?.currency || 'USD';
  const sessionInfo = getSessionLabel(data?.quote?.sessionState);
  const isPinned = customPinned.includes(symbol);

  const usWatch = customPinned.filter((s) => !s.endsWith('.BK') && !s.includes('=') && !s.endsWith('-USD'));
  const thWatch = customPinned.filter((s) => s.endsWith('.BK'));
  const macroWatch = customPinned.filter((s) => s.includes('=') || s.endsWith('-USD'));

  // Unified top headline prefers trained Alpha-EA verdict when available
  const heroColor = data?.ea?.action?.color || data?.signal?.verdictColor || 'amber';
  const heroTitle = data?.ea?.action?.label || data?.signal?.verdictLabel || 'กำลังวิเคราะห์';
  const heroDesc = data?.ea?.action?.oneLiner || data?.signal?.verdictSummary || '';

  return (
    <div className="app-shell">
      {/* Slim Top Navbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Activity size={20} strokeWidth={2.5} />
          </div>
          <div>
            <div className="brand-title">StockSignal Pro</div>
            <div className="brand-sub">Alpha-EA Walk-Forward • กราฟสด • ราคาเปิดวันถัดไป</div>
          </div>
        </div>

        <div className="search-wrap" ref={searchWrapRef}>
          <form className="search-box" onSubmit={handleSearchSubmit}>
            <Search size={16} color="#64748b" />
            <input
              type="text"
              placeholder="ค้นหาหุ้น/ทอง/คริปโต เช่น MU, NVDA, PTT.BK, GC=F, BTC-USD"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
            />
          </form>

          {searchOpen && searchResults.length > 0 && (
            <div className="search-dropdown">
              {searchResults.map((item) => (
                <button
                  key={item.symbol}
                  className="search-item"
                  onClick={() => selectSymbol(item.symbol)}
                >
                  <div>
                    <span className="search-item-sym mono">{item.symbol}</span>
                    <span className="search-item-name">{item.name}</span>
                  </div>
                  <span className="search-item-ex">{item.exchange}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="topbar-actions">
          <button
            className={`badge ${mt5State?.connected ? 'badge-live' : 'badge-muted'}`}
            style={{ cursor: 'pointer', padding: '5px 11px' }}
            onClick={() => setActiveTab('mt5')}
            title="เปิดหน้าเชื่อมต่อ MetaTrader 5 สด"
          >
            {mt5State?.connected ? <span className="live-dot" /> : <PlugZap size={12} />}
            <span className="mono">
              {mt5State?.connected
                ? `MT5: ${Number(mt5State.account?.equity || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${mt5State.currency || 'USD'}`
                : 'เชื่อม MT5'}
            </span>
          </button>
          {wsConnected && (
            <span className="badge badge-live">
              <Wifi size={12} />
              <span>WS Live</span>
            </span>
          )}
          <button
            className="btn btn-ghost"
            onClick={() => loadAnalysis(symbol, timeframe, riskProfile, true)}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            <span>อัปเดต</span>
          </button>
          <button className="btn btn-ghost" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} />
            <span>ตั้งค่า</span>
          </button>
        </div>
      </header>

      <div className="workspace">
        {/* Clean Watchlist Sidebar */}
        <aside className="sidebar">
          {[
            { title: 'หุ้นอเมริกา (US)', list: usWatch, fallback: 'US Equity' },
            { title: 'หุ้นไทย (SET)', list: thWatch, fallback: 'SET Thai' },
            { title: 'ทองคำ & คริปโต', list: macroWatch, fallback: 'Commodity / Crypto' },
          ].map((group) =>
            group.list.length > 0 ? (
              <div key={group.title} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="sidebar-section-title">
                  <span>{group.title}</span>
                  <span>{group.list.length}</span>
                </div>
                <div className="watchlist-list">
                  {group.list.map((sym) => {
                    const q = watchlistQuotes[sym];
                    const isUp = (q?.changePct ?? 0) >= 0;
                    return (
                      <button
                        key={sym}
                        className={`wl-item ${sym === symbol ? 'active' : ''}`}
                        onClick={() => selectSymbol(sym)}
                      >
                        <div>
                          <div className="wl-sym mono">{getWatchlistDisplaySym(sym)}</div>
                          <div className="wl-name">{q?.name || group.fallback}</div>
                        </div>
                        <div className="wl-right mono">
                          <div className="wl-price">{q ? formatPrice(q.price, q.currency) : '—'}</div>
                          <div className={`wl-chg ${q ? (isUp ? 'up' : 'down') : 'neutral'}`}>
                            {q ? formatPercent(q.changePct) : '...'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null
          )}
        </aside>

        {/* Clean Main Content */}
        <main className="main-content">
          {error && (
            <div className="error-banner">
              <span>{error}</span>
              <button className="btn btn-ghost" onClick={() => loadAnalysis(symbol, timeframe, riskProfile, false)}>
                ลองใหม่
              </button>
            </div>
          )}

          {loading && !data ? (
            <div className="loading-box card">
              <RefreshCw size={30} className="spin" color="#10b981" />
              <div style={{ fontSize: 15, fontWeight: 600 }}>กำลังดึงข้อมูล 5 ปี และเทรนโมเดล Alpha-EA สำหรับ {symbol}...</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>ทดสอบ 360 กลยุทธ์แบบ Walk-Forward + คำนวณราคาเปิดวันถัดไป</div>
            </div>
          ) : data ? (
            <>
              {/* Level 1: Executive Hero Card (Read in 5 Seconds) */}
              <section className="hero-card">
                <div className="hero-left">
                  <div className="quote-title-row">
                    <span className="quote-symbol mono">{data.quote.symbol}</span>
                    <button
                      className="btn btn-ghost"
                      style={{ padding: '4px 8px' }}
                      onClick={() => togglePinSymbol(data.quote.symbol)}
                      title={isPinned ? 'นำออกจาก Watchlist' : 'ปักหมุดเข้า Watchlist'}
                    >
                      <Star
                        size={14}
                        fill={isPinned ? '#fbbf24' : 'none'}
                        color={isPinned ? '#fbbf24' : '#94a3b8'}
                      />
                    </button>
                    <span className={`badge ${sessionInfo.cls}`}>
                      {data.quote.sessionState === 'REGULAR' && <span className="live-dot" />}
                      <span>{sessionInfo.text}</span>
                    </span>
                    <span className="badge badge-muted">
                      Vol {formatVolume(data.quote.volume)} ({data.quote.rvol}x)
                    </span>
                  </div>

                  <div className="quote-name">
                    {data.quote.name} • อัปเดต {formatThaiTime(data.updatedAt)}
                  </div>

                  <div className="quote-price-block">
                    <span className="quote-price mono">{formatPrice(activePrice, currency)}</span>
                    <span className={`quote-delta mono ${(activeChange ?? 0) >= 0 ? 'up' : 'down'}`}>
                      {formatSignedPrice(activeChange, currency)} ({formatPercent(activeChangePct)})
                    </span>
                    {data.quote.preMarketPrice != null && (
                      <span className="badge badge-amber mono">
                        Pre-Mkt {formatPrice(data.quote.preMarketPrice, currency)}
                      </span>
                    )}
                    {data.quote.postMarketPrice != null && (
                      <span className="badge badge-cyan mono">
                        After-Hrs {formatPrice(data.quote.postMarketPrice, currency)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right: Unified EA Executive Verdict */}
                <div className={`hero-verdict ${heroColor}`}>
                  <div className="hero-verdict-head">
                    <div className="hero-verdict-title">{heroTitle}</div>
                    {data.ea && (
                      <button
                        className="badge badge-live mono"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setActiveTab('ea')}
                        title="ดูผล Backtest และ Export MT5 EA"
                      >
                        <Cpu size={12} />
                        <span>EA เกรด {data.ea.grade} • ความมั่นใจ {data.ea.confidence}/100</span>
                      </button>
                    )}
                  </div>

                  <div className="hero-verdict-desc">{heroDesc}</div>

                  <div className="hero-verdict-chips">
                    {data.ea && (
                      <>
                        <span className="badge badge-cyan mono">
                          ML โอกาสขึ้น 5 วัน: {data.ea.ml.upProbability5d}%
                        </span>
                        <span className="badge badge-muted">
                          OOS Win Rate {data.ea.outOfSample.winRatePct}% (PF {data.ea.outOfSample.profitFactor})
                        </span>
                        <span className={`badge badge-${data.ea.regime.color === 'emerald' ? 'live' : data.ea.regime.color}`}>
                          {data.ea.regime.label}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </section>

              {/* Level 2: 4 Big Crystal-Clear Action KPI Cards */}
              <section className="kpi-strip">
                <button
                  className="kpi-tile buy clickable"
                  onClick={() => sendPriceToCalc(data.swingPlan.idealEntry)}
                >
                  <div className="kpi-tile-label">
                    <span>โซนเข้าซื้อ (Buy Zone)</span>
                    <ArrowRight size={13} color="#34d399" />
                  </div>
                  <div className="kpi-tile-val mono up">
                    {formatPrice(data.swingPlan.buyLow, currency)} – {formatPrice(data.swingPlan.buyHigh, currency)}
                  </div>
                  <div className="kpi-tile-sub">
                    คลิกส่งเข้าคำนวณเงิน (กลางโซน {formatPrice(data.swingPlan.idealEntry, currency)})
                  </div>
                </button>

                <div className="kpi-tile sl">
                  <div className="kpi-tile-label">
                    <span>จุดตัดขาดทุน (Stop Loss)</span>
                    <span className="mono down" style={{ fontWeight: 700 }}>-{data.swingPlan.riskPct}%</span>
                  </div>
                  <div className="kpi-tile-val mono down">
                    {formatPrice(data.swingPlan.stopLoss, currency)}
                  </div>
                  <div className="kpi-tile-sub">
                    {data.ea?.trainedParams?.atrSlPrice
                      ? `EA ATR Stop: ${formatPrice(data.ea.trainedParams.atrSlPrice, currency)}`
                      : 'จุดยอมแพ้เมื่อหลุดแนวรับ'}
                  </div>
                </div>

                <div className="kpi-tile tp">
                  <div className="kpi-tile-label">
                    <span>เป้าขายทำกำไร (TP1 / TP2)</span>
                    <span className="mono" style={{ color: '#22d3ee', fontWeight: 700 }}>
                      R:R 1:{data.swingPlan.rr1}
                    </span>
                  </div>
                  <div className="kpi-tile-val mono" style={{ color: '#22d3ee' }}>
                    {formatPrice(data.swingPlan.tp1, currency)}
                  </div>
                  <div className="kpi-tile-sub mono">
                    TP2: {formatPrice(data.swingPlan.tp2, currency)} (+{data.swingPlan.tp2Pct}% | 1:{data.swingPlan.rr2})
                  </div>
                </div>

                <button
                  className="kpi-tile open clickable"
                  onClick={() => setActiveTab('open')}
                >
                  <div className="kpi-tile-label">
                    <span>คาดการณ์เปิดวันถัดไป</span>
                    <ArrowRight size={13} color="#fbbf24" />
                  </div>
                  <div className="kpi-tile-val mono" style={{ color: '#fbbf24' }}>
                    {data.nextDayOpen ? formatPrice(data.nextDayOpen.estimatedOpen, currency) : '—'}
                  </div>
                  <div className="kpi-tile-sub mono">
                    {data.nextDayOpen
                      ? `${formatPercent(data.nextDayOpen.expectedGapPct)} • โอกาสเปิดบวก ${data.nextDayOpen.gapUpProbability}%`
                      : 'รอข้อมูล'}
                  </div>
                </button>
              </section>

              {/* Level 3: Clean 4-Tab Navigation */}
              <nav className="main-tabs">
                <button
                  className={`main-tab-btn ${activeTab === 'chart' ? 'active' : ''}`}
                  onClick={() => setActiveTab('chart')}
                >
                  <CandlestickChart size={16} color="#10b981" />
                  <span>กราฟ &amp; แผนเทรด</span>
                </button>
                <button
                  className={`main-tab-btn ${activeTab === 'ea' ? 'active' : ''}`}
                  onClick={() => setActiveTab('ea')}
                >
                  <Cpu size={16} color="#22d3ee" />
                  <span>ผลเทรน EA &amp; Backtest</span>
                  {data.ea && (
                    <span className="badge badge-live mono" style={{ padding: '1px 7px', fontSize: 11 }}>
                      {data.ea.grade}
                    </span>
                  )}
                </button>
                <button
                  className={`main-tab-btn ${activeTab === 'open' ? 'active' : ''}`}
                  onClick={() => setActiveTab('open')}
                >
                  <Sunrise size={16} color="#fbbf24" />
                  <span>ราคาเปิดวันถัดไป</span>
                </button>
                <button
                  className={`main-tab-btn ${activeTab === 'calc' ? 'active' : ''}`}
                  onClick={() => setActiveTab('calc')}
                >
                  <Calculator size={16} color="#a78bfa" />
                  <span>คำนวณเงิน (Risk Calc)</span>
                </button>
                <button
                  className={`main-tab-btn ${activeTab === 'mt5' ? 'active' : ''}`}
                  onClick={() => setActiveTab('mt5')}
                >
                  <PlugZap size={16} color={mt5State?.connected ? '#34d399' : '#fbbf24'} />
                  <span>เชื่อม MT5 สด</span>
                  {mt5State?.connected && (
                    <span className="live-dot" />
                  )}
                </button>
              </nav>

              {/* Active Tab Content */}
              {activeTab === 'chart' && (
                <div className="tab-stack">
                  <div className="card">
                    <div className="card-header">
                      <div className="pill-group">
                        <button
                          className={`pill-btn ${chartTab === 'quant' ? 'active' : ''}`}
                          onClick={() => setChartTab('quant')}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        >
                          <CandlestickChart size={14} />
                          <span>กราฟวิเคราะห์ + เส้นจุดซื้อ/ขาย</span>
                        </button>
                        <button
                          className={`pill-btn ${chartTab === 'tradingview' ? 'active' : ''}`}
                          onClick={() => setChartTab('tradingview')}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        >
                          <LineChart size={14} />
                          <span>กราฟ TradingView ตัวเต็ม</span>
                        </button>
                      </div>

                      <div className="pill-group">
                        {TIMEFRAMES.map((tf) => (
                          <button
                            key={tf}
                            className={`pill-btn mono ${timeframe === tf ? 'active' : ''}`}
                            onClick={() => setTimeframe(tf)}
                          >
                            {tf}
                          </button>
                        ))}
                      </div>
                    </div>

                    {chartTab === 'quant' && (
                      <div className="chart-toolbar">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                          <button
                            className={`toggle-chip ${overlays.signals ? 'on' : ''}`}
                            onClick={() => setOverlays((o) => ({ ...o, signals: !o.signals }))}
                          >
                            <span className="dot-swatch" style={{ background: '#10b981' }} />
                            <span>{mode === 'swing' ? 'Buy / TP / SL' : 'DCA 3 ไม้'}</span>
                          </button>
                          <button
                            className={`toggle-chip ${overlays.nextOpen ? 'on' : ''}`}
                            onClick={() => setOverlays((o) => ({ ...o, nextOpen: !o.nextOpen }))}
                          >
                            <span className="dot-swatch" style={{ background: '#fbbf24' }} />
                            <span>ราคาเปิดวันถัดไป</span>
                          </button>
                          <button
                            className={`toggle-chip ${overlays.ema ? 'on' : ''}`}
                            onClick={() => setOverlays((o) => ({ ...o, ema: !o.ema }))}
                          >
                            <span className="dot-swatch" style={{ background: '#38bdf8' }} />
                            <span>EMA 20/50/200</span>
                          </button>
                          <button
                            className={`toggle-chip ${overlays.sr ? 'on' : ''}`}
                            onClick={() => setOverlays((o) => ({ ...o, sr: !o.sr }))}
                          >
                            <span className="dot-swatch" style={{ background: '#94a3b8' }} />
                            <span>แนวรับ–แนวต้าน</span>
                          </button>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div className="pill-group">
                            <button
                              className={`pill-btn ${mode === 'swing' ? 'active' : ''}`}
                              onClick={() => setMode('swing')}
                            >
                              Swing
                            </button>
                            <button
                              className={`pill-btn ${mode === 'dca' ? 'active' : ''}`}
                              onClick={() => setMode('dca')}
                            >
                              DCA
                            </button>
                          </div>
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {refreshIntervalSec > 0 ? `รีเฟรชทุก ${refreshIntervalSec} วิ` : 'อัปเดตเอง'}
                          </span>
                        </div>
                      </div>
                    )}

                    {chartTab === 'quant' ? (
                      <StockChart
                        data={data}
                        mode={mode}
                        overlays={overlays}
                        liveTick={liveTick}
                      />
                    ) : (
                      <TradingViewWidget
                        symbol={data.quote.symbol}
                        exchange={data.quote.exchange}
                        timeframe={timeframe}
                      />
                    )}
                  </div>

                  <SignalPlanPanel
                    data={data}
                    mode={mode}
                    onModeChange={setMode}
                    onPickEntry={sendPriceToCalc}
                  />
                </div>
              )}

              {activeTab === 'ea' && (
                <EADashboardTab
                  data={data}
                  riskProfile={riskProfile}
                  onProfileChange={setRiskProfile}
                  isTraining={refreshing}
                />
              )}

              {activeTab === 'open' && (
                <NextDayOpenCard
                  nextDayOpen={data.nextDayOpen}
                  currency={currency}
                  onUseInCalculator={sendPriceToCalc}
                />
              )}

              {activeTab === 'calc' && (
                <PositionCalculator
                  data={data}
                  externalEntry={calcExternalEntry}
                />
              )}

              {activeTab === 'mt5' && (
                <MT5BridgeTab
                  data={data}
                  mt5State={mt5State}
                  onRefreshMT5={loadMT5State}
                />
              )}

              <footer className="disclaimer">
                คำเตือน: ผลเทรน Alpha-EA, Backtest ย้อนหลัง, โซนเข้าซื้อ และการคาดการณ์ราคาเปิดวันถัดไป เป็นเครื่องมือวิเคราะห์เชิงปริมาณเพื่อช่วยวางแผนและบริหารความเสี่ยงเท่านั้น ผลตอบแทนในอดีตไม่การันตีอนาคต และไม่ใช่คำแนะนำการลงทุน
              </footer>
            </>
          ) : null}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        finnhubKey={finnhubKey}
        refreshIntervalSec={refreshIntervalSec}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
