import React, { useEffect, useMemo, useState } from 'react';
import {
  PlugZap,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Send,
  RefreshCw,
  AlertTriangle,
  Trash2,
  Zap,
} from 'lucide-react';
import { formatPrice } from '../utils/format.js';

function matchBrokerSymbol(webSym, quotes = []) {
  if (!quotes.length) return '';
  const up = String(webSym || '').toUpperCase();
  const findStarts = (prefixes) => {
    for (const p of prefixes) {
      const exact = quotes.find((q) => q.symbol.toUpperCase() === p);
      if (exact) return exact.symbol;
    }
    for (const p of prefixes) {
      const hit = quotes.find((q) => q.symbol.toUpperCase().startsWith(p));
      if (hit) return hit.symbol;
    }
    return null;
  };

  if (up === 'GC=F' || up === 'GOLD' || up === 'XAUUSD') {
    return findStarts(['XAUUSD', 'GOLD']) || quotes[0].symbol;
  }
  if (up === 'BTC-USD' || up === 'BTCUSD') {
    return findStarts(['BTCUSD', 'BITCOIN']) || quotes[0].symbol;
  }
  if (up === 'ETH-USD' || up === 'ETHUSD') {
    return findStarts(['ETHUSD']) || quotes[0].symbol;
  }
  const clean = up.replace(/=X$/, '').replace(/-USD$/, 'USD').replace(/\.BK$/, '');
  return findStarts([up, clean]) || quotes[0].symbol;
}

function fmtNum(val, digits = 2) {
  if (val == null || !Number.isFinite(Number(val))) return '—';
  return Number(val).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export default function MT5BridgeTab({ data, mt5State, onRefreshMT5 }) {
  const quotes = mt5State?.quotes || [];
  const positions = mt5State?.positions || [];
  const orders = mt5State?.orders || [];
  const account = mt5State?.account || null;
  const connected = Boolean(mt5State?.connected);
  const accCurrency = mt5State?.currency || 'USD';

  const [selectedSym, setSelectedSym] = useState('');
  const [orderType, setOrderType] = useState('BUY'); // BUY | BUY_LIMIT | SELL | SELL_LIMIT
  const [volume, setVolume] = useState('0.01');
  const [limitPrice, setLimitPrice] = useState('');
  const [sl, setSl] = useState('');
  const [tp, setTp] = useState('');

  const [confirmPayload, setConfirmPayload] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { ok, text }

  // Auto-select matching MT5 symbol when quotes arrive or web symbol changes
  useEffect(() => {
    if (!quotes.length) return;
    const matched = matchBrokerSymbol(data?.quote?.symbol, quotes);
    setSelectedSym((prev) => (prev && quotes.some((q) => q.symbol === prev) ? prev : matched));
  }, [quotes.length, data?.quote?.symbol]);

  // Fast 1.5s polling while MT5 tab is active
  useEffect(() => {
    const id = setInterval(() => {
      onRefreshMT5();
    }, 1500);
    return () => clearInterval(id);
  }, [onRefreshMT5]);

  const activeQuote = useMemo(
    () => quotes.find((q) => q.symbol === selectedSym) || quotes[0] || null,
    [quotes, selectedSym]
  );

  // Check if selected MT5 symbol roughly matches current web symbol price scale
  const priceScaleMatches = useMemo(() => {
    if (!activeQuote || !data?.quote?.price) return false;
    const ratio = activeQuote.ask / Math.max(data.quote.price, 0.0001);
    return ratio >= 0.8 && ratio <= 1.25;
  }, [activeQuote, data?.quote?.price]);

  const digits = activeQuote?.digits ?? 2;

  const fillFromBuyZone = () => {
    if (!data?.swingPlan) return;
    setOrderType('BUY_LIMIT');
    const px = data.swingPlan.idealEntry;
    setLimitPrice(String(Number(px).toFixed(digits)));
    setSl(String(Number(data.swingPlan.stopLoss).toFixed(digits)));
    setTp(String(Number(data.swingPlan.tp1).toFixed(digits)));
    setFeedback(null);
  };

  const fillFromNextOpen = () => {
    if (!data?.nextDayOpen) return;
    setOrderType('BUY_LIMIT');
    setLimitPrice(String(Number(data.nextDayOpen.estimatedOpen).toFixed(digits)));
    setSl(String(Number(data.swingPlan?.stopLoss || 0).toFixed(digits)));
    setTp(String(Number(data.swingPlan?.tp1 || 0).toFixed(digits)));
    setFeedback(null);
  };

  const fillFromEA = () => {
    if (!data?.ea?.trainedParams) return;
    setOrderType('BUY');
    setLimitPrice('');
    setSl(String(Number(data.ea.trainedParams.atrSlPrice).toFixed(digits)));
    setTp(String(Number(data.ea.trainedParams.atrTpPrice).toFixed(digits)));
    setFeedback(null);
  };

  const autoCalcLot = (riskPct) => {
    if (!account || !activeQuote) return;
    const entry =
      orderType === 'BUY'
        ? activeQuote.ask
        : orderType === 'SELL'
          ? activeQuote.bid
          : Number(limitPrice) || activeQuote.ask;
    const slVal = Number(sl) || 0;
    const dist = Math.abs(entry - slVal);
    if (slVal <= 0 || dist <= 0 || !activeQuote.tickValue || !activeQuote.tickSize) {
      setFeedback({ ok: false, text: 'กรุณาใส่ Stop Loss ก่อนจึงจะคำนวณ Lot ตาม % ความเสี่ยงได้' });
      return;
    }
    const riskMoney = (account.equity * riskPct) / 100;
    const moneyPerLot = (dist / activeQuote.tickSize) * activeQuote.tickValue;
    if (moneyPerLot <= 0) return;
    const step = activeQuote.lotStep || 0.01;
    const raw = riskMoney / moneyPerLot;
    const floored = Math.floor(raw / step) * step;
    const safeCap = mt5State?.maxLotSafety || 1.0;
    const clamped = Math.max(activeQuote.minLot || 0.01, Math.min(safeCap, floored));
    setVolume(clamped.toFixed(2));
    setFeedback({
      ok: true,
      text: `คำนวณ Lot จาก Equity ${fmtNum(account.equity)} ${accCurrency} (เสี่ยง ${riskPct}% ≈ ${fmtNum(riskMoney)} ${accCurrency}) -> ${clamped.toFixed(2)} Lot`,
    });
  };

  const executeCommand = async (payload) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/mt5', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.ok) {
        const ticketText = json.result?.ticket ? ` (Ticket #${json.result.ticket})` : '';
        setFeedback({
          ok: true,
          text: `ส่งคำสั่งเข้า MT5 สำเร็จ${ticketText}: ${json.result?.message || 'Done'}`,
        });
      } else {
        setFeedback({
          ok: false,
          text: json.error || json.result?.message || 'ส่งคำสั่งไม่สำเร็จ',
        });
      }
      onRefreshMT5();
    } catch (err) {
      setFeedback({ ok: false, text: err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ MT5 Bridge ได้' });
    } finally {
      setSubmitting(false);
      setConfirmPayload(null);
    }
  };

  const handleOpenConfirm = (e) => {
    e.preventDefault();
    if (!selectedSym) return;
    const isLimit = orderType === 'BUY_LIMIT' || orderType === 'SELL_LIMIT';
    const px = isLimit ? Number(limitPrice) || 0 : 0;
    if (isLimit && px <= 0) {
      setFeedback({ ok: false, text: 'กรุณาระบุราคา Pending Limit ที่ต้องการ' });
      return;
    }
    setConfirmPayload({
      action: orderType,
      symbol: selectedSym,
      volume: Number(volume) || 0.01,
      price: px,
      sl: Number(sl) || 0,
      tp: Number(tp) || 0,
      comment: `SSP_${orderType}`,
    });
  };

  // Cloud mode notice (e.g. when viewing deployed Vercel URL)
  if (mt5State?.cloudMode) {
    return (
      <div className="card">
        <div className="card-body" style={{ padding: 32, textAlign: 'center', maxWidth: 640, margin: '0 auto' }}>
          <PlugZap size={38} color="#fbbf24" style={{ marginBottom: 12 }} />
          <h3 style={{ fontSize: 18, marginBottom: 8 }}>MT5 Live Bridge ใช้งานได้บนเครื่อง Windows ของคุณ</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, marginBottom: 16 }}>
            ตอนนี้คุณกำลังเปิดเว็บเวอร์ชัน Cloud (Vercel) ซึ่งไม่สามารถเข้าถึงโปรแกรม MetaTrader 5 ในเครื่องคอมพิวเตอร์ได้โดยตรง
            หากต้องการเชื่อม MT5 สดและกดส่งออเดอร์จากหน้าเว็บ ให้เปิดแอปในเครื่องผ่าน <code className="mono">start-app.bat</code> แล้วเข้า <strong className="mono">http://localhost:3456</strong> ครับ
          </p>
        </div>
      </div>
    );
  }

  // Disconnected onboarding guide
  if (!connected) {
    return (
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <PlugZap size={18} color="#fbbf24" />
            <span>เชื่อมต่อ MetaTrader 5 แบบเรียลไทม์ (MT5 Live Bridge)</span>
          </div>
          <button className="btn btn-ghost" onClick={onRefreshMT5}>
            <RefreshCw size={14} />
            <span>เช็กการเชื่อมต่อ</span>
          </button>
        </div>
        <div className="card-body">
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 12,
              background: 'var(--amber-soft)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              marginBottom: 18,
              fontSize: 13.5,
            }}
          >
            <strong>สถานะ: รอสัญญาณจาก MT5</strong> — {mt5State?.reason || 'ยังไม่พบการเชื่อมต่อ'}
          </div>

          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>
            ติดตั้งตัวเชื่อม <span className="mono up">StockSignal_MT5_Bridge.ex5</span> ลงใน MT5 ให้เสร็จแล้ว! ทำแค่ 3 ขั้นตอนนี้:
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
            <div className="ind-box" style={{ padding: 16 }}>
              <div className="badge badge-cyan" style={{ marginBottom: 8 }}>ขั้นที่ 1</div>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Refresh ใน MT5</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                เปิด <strong>MetaTrader 5</strong> หรือ <strong>XM Global MT5</strong> → ช่อง Navigator ด้านซ้าย → คลิกขวาที่ <strong>Expert Advisors</strong> กด <strong>Refresh</strong>
              </div>
            </div>

            <div className="ind-box" style={{ padding: 16 }}>
              <div className="badge badge-cyan" style={{ marginBottom: 8 }}>ขั้นที่ 2</div>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>ลาก Bridge EA ลงกราฟ</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                ลาก <strong className="mono">StockSignal_MT5_Bridge</strong> ไปวางบนกราฟใดก็ได้ 1 กราฟ → แท็บ Common ติ๊ก <strong>Allow Algo Trading</strong> → กด OK
              </div>
            </div>

            <div className="ind-box" style={{ padding: 16 }}>
              <div className="badge badge-live" style={{ marginBottom: 8 }}>ขั้นที่ 3</div>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>เปิดปุ่ม Algo Trading ▶️</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                กดเปิดปุ่ม <strong>Algo Trading</strong> ด้านบนสุดของ MT5 ให้เป็นสีเขียว — หน้าเว็บนี้จะเด้งเชื่อมต่อและโชว์ยอดเงินใน MT5 เองอัตโนมัติใน 1 วินาที!
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // CONNECTED: Full Live MT5 Bridge Dashboard
  const isReal = mt5State.tradeMode === 'REAL';
  const floatProfit = Number(account?.profit || 0);

  return (
    <div className="tab-stack">
      {/* Account Status Banner */}
      <div className="card">
        <div className="ea-control-bar">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge badge-live">
                <span className="live-dot" />
                <span>MT5 เชื่อมต่อสดแล้ว</span>
              </span>
              {isReal ? (
                <span className="badge badge-rose">
                  <AlertTriangle size={12} />
                  <span>บัญชีเงินจริง (REAL ACCOUNT)</span>
                </span>
              ) : (
                <span className="badge badge-cyan">บัญชีทดลอง ({mt5State.tradeMode})</span>
              )}
              {mt5State.algoAllowed ? (
                <span className="badge badge-live">Algo Trading พร้อมส่งคำสั่ง</span>
              ) : (
                <span className="badge badge-rose">ยังไม่เปิดปุ่ม Algo Trading ใน MT5</span>
              )}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 5 }}>
              โบรกเกอร์: <strong style={{ color: 'var(--text-primary)' }}>{mt5State.broker}</strong> • Server: <span className="mono">{mt5State.server}</span> • Login: <span className="mono">{mt5State.login}</span> • Leverage <span className="mono">1:{account?.leverage}</span> • Max Lot Cap: <span className="mono">{mt5State.maxLotSafety}</span>
            </div>
          </div>

          <button className="btn btn-ghost" onClick={onRefreshMT5}>
            <RefreshCw size={14} />
            <span>รีเฟรช</span>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, padding: '0 18px 18px' }}>
          <div className="ind-box">
            <div className="ind-label">ยอดเงิน (Balance)</div>
            <div className="ind-val mono" style={{ fontSize: 20 }}>
              {fmtNum(account?.balance)} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{accCurrency}</span>
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">มูลค่าพอร์ต (Equity)</div>
            <div className="ind-val mono" style={{ fontSize: 20 }}>
              {fmtNum(account?.equity)} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{accCurrency}</span>
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">กำไร/ขาดทุนลอยตัว (Floating P&amp;L)</div>
            <div className={`ind-val mono ${floatProfit >= 0 ? 'up' : 'down'}`} style={{ fontSize: 20 }}>
              {floatProfit >= 0 ? '+' : ''}{fmtNum(floatProfit)} <span style={{ fontSize: 12 }}>{accCurrency}</span>
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">มาร์จิ้นคงเหลือ (Free Margin)</div>
            <div className="ind-val mono" style={{ fontSize: 20 }}>
              {fmtNum(account?.freeMargin)} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{accCurrency}</span>
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 11,
            background: feedback.ok ? 'var(--emerald-soft)' : 'var(--rose-soft)',
            border: `1px solid ${feedback.ok ? 'rgba(16,185,129,0.45)' : 'rgba(244,63,94,0.45)'}`,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            fontSize: 13,
          }}
        >
          {feedback.ok ? <CheckCircle2 size={17} color="#34d399" /> : <XCircle size={17} color="#fb7185" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main 2-Col: Trade Ticket + Open Positions/Orders */}
      <div className="two-col-grid">
        {/* Left: Send Order Ticket */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Zap size={17} color="#10b981" />
              <span>ส่งคำสั่งเทรดเข้า MT5 โดยตรง</span>
            </div>
            {activeQuote && (
              <span className="badge badge-muted mono">
                Spread {activeQuote.spread} pts
              </span>
            )}
          </div>

          <form className="card-body" onSubmit={handleOpenConfirm}>
            {/* Symbol Picker + Live Bid/Ask */}
            <div className="field" style={{ marginBottom: 12 }}>
              <label>
                <span>สินทรัพย์ในโบรกเกอร์ MT5 ของคุณ</span>
                {activeQuote && (
                  <span className="mono" style={{ fontSize: 12 }}>
                    Bid <strong className="down">{fmtNum(activeQuote.bid, digits)}</strong> | Ask{' '}
                    <strong className="up">{fmtNum(activeQuote.ask, digits)}</strong>
                  </span>
                )}
              </label>
              <select
                className="mt5-select mono"
                value={selectedSym}
                onChange={(e) => setSelectedSym(e.target.value)}
              >
                {quotes.map((q) => (
                  <option key={q.symbol} value={q.symbol}>
                    {q.symbol} — Bid {fmtNum(q.bid, q.digits)} / Ask {fmtNum(q.ask, q.digits)}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Plan Fill Buttons */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
                ดึงราคาแผนจากเว็บ ({data?.quote?.symbol}) มาใส่ในออเดอร์:
                {!priceScaleMatches && (
                  <span style={{ color: '#fbbf24', marginLeft: 6 }}>
                    (* เลือกสินทรัพย์ฝั่งซ้ายของเว็บให้ตรงกับ MT5 ก่อนดึงราคา)
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button type="button" className="btn btn-ghost" style={{ fontSize: 11.5, padding: '5px 10px' }} onClick={fillFromBuyZone}>
                  Buy Zone ({formatPrice(data?.swingPlan?.idealEntry, data?.quote?.currency)})
                </button>
                {data?.nextDayOpen && (
                  <button type="button" className="btn btn-amber" style={{ fontSize: 11.5, padding: '5px 10px' }} onClick={fillFromNextOpen}>
                    ราคาเปิดวันถัดไป ({formatPrice(data.nextDayOpen.estimatedOpen, data?.quote?.currency)})
                  </button>
                )}
                {data?.ea?.trainedParams && (
                  <button type="button" className="btn btn-ghost" style={{ fontSize: 11.5, padding: '5px 10px' }} onClick={fillFromEA}>
                    แผน EA ATR SL/TP
                  </button>
                )}
              </div>
            </div>

            {/* Order Type Selector */}
            <div className="pill-group" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 12 }}>
              {[
                { id: 'BUY', label: 'Market Buy' },
                { id: 'BUY_LIMIT', label: 'Buy Limit' },
                { id: 'SELL', label: 'Market Sell' },
                { id: 'SELL_LIMIT', label: 'Sell Limit' },
              ].map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={`pill-btn ${orderType === t.id ? 'active' : ''}`}
                  style={
                    orderType === t.id
                      ? { color: t.id.startsWith('BUY') ? '#34d399' : '#fb7185' }
                      : undefined
                  }
                  onClick={() => setOrderType(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="calc-grid">
              <div className="field">
                <label>
                  <span>ขนาด Lot (สูงสุด {mt5State.maxLotSafety})</span>
                </label>
                <input
                  type="number"
                  className="mono"
                  step={activeQuote?.lotStep || 0.01}
                  min={activeQuote?.minLot || 0.01}
                  max={mt5State.maxLotSafety || 1}
                  value={volume}
                  onChange={(e) => setVolume(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 2 }}>
                  {['0.01', '0.05', '0.10'].map((lv) => (
                    <button
                      type="button"
                      key={lv}
                      className="btn btn-ghost mono"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => setVolume(lv)}
                    >
                      {lv}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-amber"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={() => autoCalcLot(1.0)}
                  >
                    Auto 1% Risk
                  </button>
                </div>
              </div>

              {(orderType === 'BUY_LIMIT' || orderType === 'SELL_LIMIT') ? (
                <div className="field">
                  <label><span>ราคาตั้งรอ (Limit Price)</span></label>
                  <input
                    type="number"
                    className="mono"
                    step="any"
                    placeholder={activeQuote ? fmtNum(activeQuote.ask, digits) : ''}
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                  />
                </div>
              ) : (
                <div className="field">
                  <label><span>ราคาตลาดที่จะเข้าทันที</span></label>
                  <input
                    type="text"
                    className="mono"
                    readOnly
                    value={
                      activeQuote
                        ? `${orderType === 'BUY' ? 'Ask' : 'Bid'} ${fmtNum(
                            orderType === 'BUY' ? activeQuote.ask : activeQuote.bid,
                            digits
                          )}`
                        : '—'
                    }
                    style={{ opacity: 0.8 }}
                  />
                </div>
              )}

              <div className="field">
                <label><span>Stop Loss (0 = ไม่ตั้ง)</span></label>
                <input
                  type="number"
                  className="mono"
                  step="any"
                  placeholder="0"
                  value={sl}
                  onChange={(e) => setSl(e.target.value)}
                />
              </div>

              <div className="field">
                <label><span>Take Profit (0 = ไม่ตั้ง)</span></label>
                <input
                  type="number"
                  className="mono"
                  step="any"
                  placeholder="0"
                  value={tp}
                  onChange={(e) => setTp(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !mt5State.algoAllowed}
              className="btn btn-primary"
              style={{
                width: '100%',
                justifyContent: 'center',
                padding: '11px 16px',
                fontSize: 14,
                marginTop: 14,
                background: orderType.startsWith('SELL')
                  ? 'linear-gradient(135deg, #f43f5e, #e11d48)'
                  : undefined,
                color: orderType.startsWith('SELL') ? '#fff' : undefined,
              }}
            >
              <Send size={15} />
              <span>
                ส่งคำสั่ง {orderType} {volume} Lot ({selectedSym}) เข้า MT5
              </span>
            </button>
          </form>
        </div>

        {/* Right: Open Positions & Pending Orders */}
        <div className="tab-stack">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <span>ออเดอร์ที่เปิดอยู่ ({positions.length})</span>
              </div>
              {positions.length > 0 && (
                <button
                  className="btn btn-ghost"
                  style={{ color: '#fb7185', borderColor: 'rgba(244,63,94,0.4)' }}
                  onClick={() =>
                    setConfirmPayload({
                      action: 'CLOSE_ALL',
                      symbol: 'ALL',
                      volume: 0,
                      label: `ปิดออเดอร์ทั้งหมด ${positions.length} ไม้ทันที`,
                    })
                  }
                >
                  <Trash2 size={13} />
                  <span>ปิดทั้งหมด</span>
                </button>
              )}
            </div>
            <div className="table-wrap">
              {positions.length > 0 ? (
                <table className="trade-table mono">
                  <thead>
                    <tr>
                      <th>สินทรัพย์</th>
                      <th>ฝั่ง / Lot</th>
                      <th>ราคาเปิด → ตอนนี้</th>
                      <th>SL / TP</th>
                      <th>กำไร/ขาดทุน</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {positions.map((pos) => (
                      <tr key={pos.ticket}>
                        <td>
                          <strong>{pos.symbol}</strong>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>#{pos.ticket}</div>
                        </td>
                        <td>
                          <span className={`badge ${pos.type === 'BUY' ? 'badge-live' : 'badge-rose'}`}>
                            {pos.type} {pos.volume}
                          </span>
                        </td>
                        <td>
                          {pos.openPrice} → {pos.currentPrice}
                        </td>
                        <td style={{ fontSize: 11.5 }}>
                          <span className="down">{pos.sl || '—'}</span> / <span className="up">{pos.tp || '—'}</span>
                        </td>
                        <td className={pos.profit >= 0 ? 'up' : 'down'} style={{ fontWeight: 700 }}>
                          {pos.profit >= 0 ? '+' : ''}{fmtNum(pos.profit)}
                        </td>
                        <td>
                          <button
                            className="btn btn-ghost"
                            style={{ padding: '4px 8px', fontSize: 11.5, color: '#fb7185' }}
                            disabled={submitting}
                            onClick={() =>
                              executeCommand({ action: 'CLOSE_POS', ticket: pos.ticket })
                            }
                          >
                            ปิดไม้
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ padding: 22, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  ยังไม่มีออเดอร์เปิดค้างอยู่ใน MT5
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">ออเดอร์ Pending ที่ตั้งรอ ({orders.length})</div>
            </div>
            <div className="table-wrap">
              {orders.length > 0 ? (
                <table className="trade-table mono">
                  <thead>
                    <tr>
                      <th>สินทรัพย์</th>
                      <th>ประเภท</th>
                      <th>Lot / ราคาตั้งรอ</th>
                      <th>SL / TP</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((ord) => (
                      <tr key={ord.ticket}>
                        <td><strong>{ord.symbol}</strong></td>
                        <td><span className="badge badge-amber">{ord.type.replace('ORDER_TYPE_', '')}</span></td>
                        <td>{ord.volume} @ {ord.openPrice}</td>
                        <td style={{ fontSize: 11.5 }}>
                          <span className="down">{ord.sl || '—'}</span> / <span className="up">{ord.tp || '—'}</span>
                        </td>
                        <td>
                          <button
                            className="btn btn-ghost"
                            style={{ padding: '4px 8px', fontSize: 11.5, color: '#fb7185' }}
                            disabled={submitting}
                            onClick={() =>
                              executeCommand({ action: 'CANCEL_ORDER', ticket: ord.ticket })
                            }
                          >
                            ยกเลิก
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  ยังไม่มีคำสั่ง Pending Limit ค้างอยู่
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2-Step Order Safety Confirmation Modal */}
      {confirmPayload && (
        <div className="modal-backdrop" onClick={() => !submitting && setConfirmPayload(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div className="card-title">
                <ShieldAlert size={18} color={isReal ? '#f43f5e' : '#fbbf24'} />
                <span>ยืนยันส่งคำสั่งเข้า MetaTrader 5</span>
              </div>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 9,
                  background: isReal ? 'var(--rose-soft)' : 'var(--cyan-soft)',
                  border: `1px solid ${isReal ? 'rgba(244,63,94,0.45)' : 'rgba(6,182,212,0.4)'}`,
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                {isReal
                  ? `⚠️ คำเตือน: กำลังส่งคำสั่งเข้าบัญชีเงินจริง (REAL #${mt5State.login})`
                  : `บัญชีทดลอง (${mt5State.tradeMode} #${mt5State.login} — ${mt5State.broker})`}
              </div>

              {confirmPayload.action === 'CLOSE_ALL' ? (
                <div style={{ fontSize: 14, fontWeight: 600 }}>{confirmPayload.label}</div>
              ) : (
                <div className="ind-grid-2 mono">
                  <div className="ind-box">
                    <div className="ind-label">คำสั่ง / สินทรัพย์</div>
                    <div className="ind-val">{confirmPayload.action} {confirmPayload.symbol}</div>
                  </div>
                  <div className="ind-box">
                    <div className="ind-label">ขนาด Lot</div>
                    <div className="ind-val">{confirmPayload.volume} Lot</div>
                  </div>
                  <div className="ind-box">
                    <div className="ind-label">ราคาเข้า</div>
                    <div className="ind-val">
                      {confirmPayload.price > 0 ? confirmPayload.price : 'ราคาตลาด (Market)'}
                    </div>
                  </div>
                  <div className="ind-box">
                    <div className="ind-label">SL / TP</div>
                    <div className="ind-val">
                      <span className="down">{confirmPayload.sl || '—'}</span> / <span className="up">{confirmPayload.tp || '—'}</span>
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  className="btn btn-ghost"
                  disabled={submitting}
                  onClick={() => setConfirmPayload(null)}
                >
                  ยกเลิก
                </button>
                <button
                  className="btn btn-primary"
                  disabled={submitting}
                  onClick={() => executeCommand(confirmPayload)}
                >
                  {submitting ? 'กำลังส่งคำสั่ง...' : 'ยืนยันส่งเข้า MT5 ทันที'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
