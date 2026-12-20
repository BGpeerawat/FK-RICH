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
} from 'lucide-react';
import StockChart from './components/StockChart.jsx';
import TradingViewWidget from './components/TradingViewWidget.jsx';
import NextDayOpenCard from './components/NextDayOpenCard.jsx';
import SignalPlanPanel from './components/SignalPlanPanel.jsx';
import PositionCalculator from './components/PositionCalculator.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import {
  formatPrice,
  formatSignedPrice,
  formatPercent,
  formatVolume,
  formatThaiTime,
  getSessionLabel,
} from './utils/format.js';

const DEFAULT_US = ['MU', 'NVDA', 'AAPL', 'TSLA', 'AMD', 'MSFT', 'META', 'SPY'];
const DEFAULT_TH = ['PTT.BK', 'ADVANC.BK', 'DELTA.BK', 'KBANK.BK', 'AOT.BK'];
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '1d', '1wk'];

export default function App() {
  const [symbol, setSymbol] = useState('MU');
  const [timeframe, setTimeframe] = useState('1d');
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

  // Watchlist state
  const [customPinned, setCustomPinned] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ssp_watchlist') || 'null');
      return Array.isArray(saved) ? saved : [...DEFAULT_US, ...DEFAULT_TH];
    } catch {
      return [...DEFAULT_US, ...DEFAULT_TH];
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

  const loadAnalysis = useCallback(async (targetSymbol, targetTf, silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const res = await fetch(
        `/api/analyze?symbol=${encodeURIComponent(targetSymbol)}&tf=${encodeURIComponent(targetTf)}`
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

  // Load whenever symbol or timeframe changes
  useEffect(() => {
    loadAnalysis(symbol, timeframe, false);
  }, [symbol, timeframe, loadAnalysis]);

  // Auto-refresh timer
  useEffect(() => {
    if (!refreshIntervalSec || refreshIntervalSec <= 0) return;
    const timer = setInterval(() => {
      loadAnalysis(symbol, timeframe, true);
    }, refreshIntervalSec * 1000);
    return () => clearInterval(timer);
  }, [symbol, timeframe, refreshIntervalSec, loadAnalysis]);

  // Fetch watchlist batch prices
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

  // Live Finnhub WebSocket (optional for US stocks)
  useEffect(() => {
    if (!finnhubKey || symbol.endsWith('.BK')) {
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

  // Search autocomplete debounce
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

  // Close search dropdown on outside click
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
    if (searchQuery.trim()) {
      selectSymbol(searchQuery.trim());
    }
  };

  const togglePinSymbol = (sym) => {
    setCustomPinned((prev) => {
      const next = prev.includes(sym) ? prev.filter((s) => s !== sym) : [sym, ...prev];
      localStorage.setItem('ssp_watchlist', JSON.stringify(next));
      return next;
    });
  };

  const handleSaveSettings = ({ finnhubKey: newKey, refreshIntervalSec: newSec }) => {
    setFinnhubKey(newKey);
    setRefreshIntervalSec(newSec);
    localStorage.setItem('ssp_finnhub_key', newKey);
    localStorage.setItem('ssp_refresh_sec', String(newSec));
  };

  const injectPriceToCalc = (price) => {
    setCalcExternalEntry({ price, nonce: Date.now() });
    const el = document.getElementById('position-calc-section');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Merge live WebSocket tick if active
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

  const usWatch = customPinned.filter((s) => !s.endsWith('.BK'));
  const thWatch = customPinned.filter((s) => s.endsWith('.BK'));

  return (
    <div className="app-shell">
      {/* Top Navbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Activity size={20} strokeWidth={2.5} />
          </div>
          <div>
            <div className="brand-title">StockSignal Pro</div>
            <div className="brand-sub">กราฟสด • โซนซื้อ/TP/SL • คาดการณ์ราคาเปิดพรุ่งนี้</div>
          </div>
        </div>

        <div className="search-wrap" ref={searchWrapRef}>
          <form className="search-box" onSubmit={handleSearchSubmit}>
            <Search size={16} color="#64748b" />
            <input
              type="text"
              placeholder="ค้นหาหุ้น US หรือไทย เช่น MU, NVDA, AAPL, PTT.BK..."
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
          {wsConnected && (
            <span className="badge badge-live" title="เชื่อมต่อ Finnhub WebSocket เรียลไทม์แล้ว">
              <Wifi size={12} />
              <span>WS Live</span>
            </span>
          )}
          <button
            className="btn btn-ghost"
            onClick={() => loadAnalysis(symbol, timeframe, true)}
            title="รีเฟรชข้อมูลล่าสุด"
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            <span>รีเฟรช</span>
          </button>
          <button className="btn btn-ghost" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} />
            <span>ตั้งค่าสด</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="workspace">
        {/* Watchlist Sidebar */}
        <aside className="sidebar">
          <div className="sidebar-section-title">
            <span>หุ้นอเมริกา (US)</span>
            <span>{usWatch.length}</span>
          </div>
          <div className="watchlist-list">
            {usWatch.map((sym) => {
              const q = watchlistQuotes[sym];
              const isUp = (q?.changePct ?? 0) >= 0;
              return (
                <button
                  key={sym}
                  className={`wl-item ${sym === symbol ? 'active' : ''}`}
                  onClick={() => selectSymbol(sym)}
                >
                  <div>
                    <div className="wl-sym mono">{sym}</div>
                    <div className="wl-name">{q?.name || 'US Equity'}</div>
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

          <div className="sidebar-section-title" style={{ marginTop: 8 }}>
            <span>หุ้นไทย (SET .BK)</span>
            <span>{thWatch.length}</span>
          </div>
          <div className="watchlist-list">
            {thWatch.map((sym) => {
              const q = watchlistQuotes[sym];
              const isUp = (q?.changePct ?? 0) >= 0;
              return (
                <button
                  key={sym}
                  className={`wl-item ${sym === symbol ? 'active' : ''}`}
                  onClick={() => selectSymbol(sym)}
                >
                  <div>
                    <div className="wl-sym mono">{sym.replace('.BK', '')}</div>
                    <div className="wl-name">{q?.name || 'SET Thailand'}</div>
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
        </aside>

        {/* Main Analytical Content */}
        <main className="main-content">
          {error && (
            <div className="error-banner">
              <span>{error}</span>
              <button className="btn btn-ghost" onClick={() => loadAnalysis(symbol, timeframe, false)}>
                ลองใหม่
              </button>
            </div>
          )}

          {loading && !data ? (
            <div className="loading-box card">
              <RefreshCw size={28} className="spin" color="#10b981" />
              <div>กำลังดึงข้อมูลกราฟสดและคำนวณแผนเทรดสำหรับ {symbol}...</div>
            </div>
          ) : data ? (
            <>
              {/* Stock Quote Header */}
              <section className="quote-header">
                <div className="quote-identity">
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
                    <span className="badge badge-muted">{data.quote.exchange || currency}</span>
                  </div>

                  <div className="quote-name">
                    {data.quote.name} • อัปเดตล่าสุด {formatThaiTime(data.updatedAt)}
                  </div>

                  <div className="quote-price-block">
                    <span className="quote-price mono">{formatPrice(activePrice, currency)}</span>
                    <span className={`quote-delta mono ${(activeChange ?? 0) >= 0 ? 'up' : 'down'}`}>
                      {formatSignedPrice(activeChange, currency)} ({formatPercent(activeChangePct)})
                    </span>
                    {data.quote.preMarketPrice != null && (
                      <span className="badge badge-amber mono">
                        Pre-Mkt: {formatPrice(data.quote.preMarketPrice, currency)}
                      </span>
                    )}
                    {data.quote.postMarketPrice != null && (
                      <span className="badge badge-cyan mono">
                        After-Hrs: {formatPrice(data.quote.postMarketPrice, currency)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="quote-meta-pills">
                  <div className="meta-stat">
                    <span className="meta-stat-label">สูงสุด / ต่ำสุดวัน</span>
                    <span className="meta-stat-val mono">
                      {formatPrice(data.quote.dayHigh, currency)} / {formatPrice(data.quote.dayLow, currency)}
                    </span>
                  </div>
                  <div className="meta-stat">
                    <span className="meta-stat-label">วอลุ่ม / เทียบเฉลี่ย</span>
                    <span className="meta-stat-val mono">
                      {formatVolume(data.quote.volume)} ({data.quote.rvol}x)
                    </span>
                  </div>
                  {data.nextDayOpen && (
                    <div className="meta-stat" style={{ borderColor: 'rgba(245, 158, 11, 0.45)' }}>
                      <span className="meta-stat-label" style={{ color: '#fbbf24' }}>
                        คาดการณ์เปิดวันถัดไป
                      </span>
                      <span className="meta-stat-val mono" style={{ color: '#fbbf24' }}>
                        {formatPrice(data.nextDayOpen.estimatedOpen, currency)} (
                        {formatPercent(data.nextDayOpen.expectedGapPct)})
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* Primary Grid: Live Chart + Signal Plan */}
              <section className="primary-grid">
                {/* Chart Card */}
                <div className="card">
                  <div className="card-header">
                    <div className="pill-group">
                      <button
                        className={`pill-btn ${chartTab === 'quant' ? 'active' : ''}`}
                        onClick={() => setChartTab('quant')}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <CandlestickChart size={14} />
                        <span>กราฟวิเคราะห์ + เส้นสัญญาณ</span>
                      </button>
                      <button
                        className={`pill-btn ${chartTab === 'tradingview' ? 'active' : ''}`}
                        onClick={() => setChartTab('tradingview')}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <LineChart size={14} />
                        <span>กราฟ TradingView สด</span>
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
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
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
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {refreshIntervalSec > 0 ? `อัปเดตอัตโนมัติทุก ${refreshIntervalSec} วิ` : 'อัปเดตแบบกดเอง'}
                      </span>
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

                {/* Signal & Buy/TP/SL Plan */}
                <SignalPlanPanel
                  data={data}
                  mode={mode}
                  onModeChange={setMode}
                  onPickEntry={injectPriceToCalc}
                />
              </section>

              {/* Secondary Grid: Next-Day Open Estimator + Position Sizing */}
              <section className="secondary-grid">
                <NextDayOpenCard
                  nextDayOpen={data.nextDayOpen}
                  currency={currency}
                  onUseInCalculator={injectPriceToCalc}
                />
                <div id="position-calc-section">
                  <PositionCalculator data={data} externalEntry={calcExternalEntry} />
                </div>
              </section>

              <footer className="disclaimer">
                คำเตือน: ข้อมูลตัวบอก โซนซื้อ/ขาย และการคาดการณ์ราคาเปิดตลาดวันถัดไป คำนวณจากข้อมูลตลาดและสถิติเชิงปริมาณย้อนหลังเพื่อช่วยวางแผนและบริหารความเสี่ยงเท่านั้น ไม่ใช่คำแนะนำการลงทุนหรือการรับประกันผลตอบแทน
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
