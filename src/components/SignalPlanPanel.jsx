import React from 'react';
import { Target, ShieldAlert, TrendingUp, Layers } from 'lucide-react';
import { formatPrice, formatPercent } from '../utils/format.js';

export default function SignalPlanPanel({ data, mode, onModeChange, onPickEntry }) {
  if (!data) return null;
  const { quote, signal, swingPlan, dcaPlan, indicators, levels } = data;
  const currency = quote.currency || 'USD';

  const rrBadge = (rr) => {
    if (rr >= 2.2) return { text: 'คุ้มมาก', cls: 'up' };
    if (rr >= 1.5) return { text: 'ดี', cls: 'up' };
    if (rr >= 1.1) return { text: 'พอใช้', cls: 'neutral' };
    return { text: 'ไม่คุ้มเสี่ยง', cls: 'down' };
  };

  const zoneRRInfo = rrBadge(swingPlan.rr1);
  const marketRRInfo = rrBadge(swingPlan.marketRR1);

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <Target size={18} color="#10b981" />
          <span>แผนเข้าซื้อ / ขาย / ตัดขาดทุน</span>
        </div>

        <div className="pill-group">
          <button
            className={`pill-btn ${mode === 'swing' ? 'active' : ''}`}
            onClick={() => onModeChange('swing')}
          >
            Swing Trade
          </button>
          <button
            className={`pill-btn ${mode === 'dca' ? 'active' : ''}`}
            onClick={() => onModeChange('dca')}
          >
            DCA ถือยาว
          </button>
        </div>
      </div>

      <div className="card-body">
        {/* Verdict Box */}
        <div className={`verdict-box ${signal.verdictColor}`}>
          <div className="verdict-top">
            <div className="verdict-title">{signal.verdictLabel}</div>
            <div className="score-pill mono">
              <span>Signal</span>
              <span
                style={{
                  color:
                    signal.score >= 65
                      ? '#34d399'
                      : signal.score <= 40
                        ? '#fb7185'
                        : '#fbbf24',
                }}
              >
                {signal.score}/100
              </span>
            </div>
          </div>
          <div className="verdict-summary">{signal.verdictSummary}</div>
        </div>

        {mode === 'swing' ? (
          <>
            <div className="plan-grid">
              <div
                className="plan-cell buy"
                style={{ cursor: 'pointer' }}
                onClick={() => onPickEntry && onPickEntry(swingPlan.idealEntry)}
                title="คลิกเพื่อใช้ราคากลางโซนซื้อในเครื่องคำนวณ"
              >
                <div className="plan-label">โซนเข้าซื้อ (Buy Zone)</div>
                <div className="plan-val mono up">
                  {formatPrice(swingPlan.buyLow, currency)} – {formatPrice(swingPlan.buyHigh, currency)}
                </div>
                <div className="plan-sub">
                  จุดเข้าเฉลี่ย {formatPrice(swingPlan.idealEntry, currency)} (คลิกส่งไปคำนวณ)
                </div>
              </div>

              <div className="plan-cell sl">
                <div className="plan-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <ShieldAlert size={13} color="#f43f5e" />
                  <span>จุดตัดขาดทุน (Stop Loss)</span>
                </div>
                <div className="plan-val mono down">{formatPrice(swingPlan.stopLoss, currency)}</div>
                <div className="plan-sub">
                  ระยะเสี่ยง -{swingPlan.riskPct}% จากจุดเข้าโซน
                </div>
              </div>

              <div className="plan-cell tp1">
                <div className="plan-label">เป้าทำกำไร 1 (TP1)</div>
                <div className="plan-val mono" style={{ color: '#22d3ee' }}>
                  {formatPrice(swingPlan.tp1, currency)}
                </div>
                <div className="plan-sub">
                  +{swingPlan.tp1Pct}% | Risk:Reward 1:{swingPlan.rr1}
                </div>
              </div>

              <div className="plan-cell tp2">
                <div className="plan-label">เป้าทำกำไร 2 (TP2)</div>
                <div className="plan-val mono" style={{ color: '#a5b4fc' }}>
                  {formatPrice(swingPlan.tp2, currency)}
                </div>
                <div className="plan-sub">
                  +{swingPlan.tp2Pct}% | Risk:Reward 1:{swingPlan.rr2}
                </div>
              </div>
            </div>

            <div className="rr-compare">
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>ถ้ารอเข้าใน Buy Zone</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  R:R 1:{swingPlan.rr1}{' '}
                  <span className={zoneRRInfo.cls}>({zoneRRInfo.text})</span>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>ถ้าเคาะซื้อราคาปัจจุบันเลย</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  R:R 1:{swingPlan.marketRR1}{' '}
                  <span className={marketRRInfo.cls}>({marketRRInfo.text})</span>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '9px 12px',
                background: 'var(--bg-card)',
                border: '1px solid var(--border)',
                borderRadius: 9,
                marginBottom: 10,
                fontSize: 12,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Layers size={14} color="#34d399" />
                <span>เทียบจุดสูงสุด 52 สัปดาห์ ({formatPrice(dcaPlan.high52w, currency)})</span>
              </span>
              <strong className={`mono ${dcaPlan.drawdownFrom52wHighPct < -10 ? 'up' : 'neutral'}`}>
                {formatPercent(dcaPlan.drawdownFrom52wHighPct)}
              </strong>
            </div>

            <div className="tranche-list">
              {dcaPlan.tranches.map((tr) => (
                <div
                  className="tranche-row"
                  key={tr.step}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onPickEntry && onPickEntry(tr.price)}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{tr.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      สัดส่วนเงิน {tr.weightPct}% | เทียบราคาปัจจุบัน {formatPercent(tr.discountPct)}
                    </div>
                  </div>
                  <div className="mono up" style={{ fontWeight: 700, fontSize: 15 }}>
                    {formatPrice(tr.price, currency)}
                  </div>
                </div>
              ))}
            </div>

            <div className="rr-compare">
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>ต้นทุนเฉลี่ยครบ 3 ไม้</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  {formatPrice(dcaPlan.blendedAvgCost, currency)}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>เป้าระยะยาว / Upside</div>
                <div className="mono up" style={{ fontWeight: 700, marginTop: 2 }}>
                  {formatPrice(dcaPlan.longTermTarget, currency)} (+{dcaPlan.upsidePct}%)
                </div>
              </div>
            </div>
          </>
        )}

        {/* Key Indicators Grid */}
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
          <TrendingUp size={14} color="#06b6d4" />
          <span>อินดิเคเตอร์ &amp; แนวรับ–แนวต้านสำคัญ</span>
        </div>

        <div className="ind-grid">
          <div className="ind-box">
            <div className="ind-label">RSI (14)</div>
            <div
              className={`ind-val mono ${
                indicators.rsi >= 70 ? 'down' : indicators.rsi <= 35 ? 'up' : ''
              }`}
            >
              {indicators.rsi}
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">MACD / Signal</div>
            <div className={`ind-val mono ${indicators.macd >= indicators.macdSignal ? 'up' : 'down'}`}>
              {indicators.macd} / {indicators.macdSignal}
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">ATR (14) ผันผวน</div>
            <div className="ind-val mono">
              {formatPrice(indicators.atr, currency)} ({indicators.atrPct}%)
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">EMA 20 / 50</div>
            <div className="ind-val mono" style={{ fontSize: 12 }}>
              {formatPrice(indicators.ema20, currency)} / {formatPrice(indicators.ema50, currency)}
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">แนวรับ S1 / S2</div>
            <div className="ind-val mono up" style={{ fontSize: 12 }}>
              {formatPrice(levels.supports[0]?.price, currency)} / {formatPrice(levels.supports[1]?.price, currency)}
            </div>
          </div>
          <div className="ind-box">
            <div className="ind-label">แนวต้าน R1 / R2</div>
            <div className="ind-val mono down" style={{ fontSize: 12 }}>
              {formatPrice(levels.resistances[0]?.price, currency)} / {formatPrice(levels.resistances[1]?.price, currency)}
            </div>
          </div>
        </div>

        {/* Technical Checklist */}
        <div className="reason-list">
          {signal.reasons?.map((r, i) => (
            <div className="reason-item" key={i}>
              <div className={`reason-dot ${r.type}`} />
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{r.title}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{r.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
