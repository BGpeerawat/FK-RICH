import React from 'react';
import { Target, ShieldAlert, TrendingUp, Layers } from 'lucide-react';
import { formatPrice, formatPercent } from '../utils/format.js';

export default function SignalPlanPanel({ data, mode, onModeChange, onPickEntry }) {
  if (!data) return null;
  const { quote, signal, swingPlan, dcaPlan, indicators, levels, ea } = data;
  const currency = quote.currency || 'USD';

  const rrBadge = (rr) => {
    if (rr >= 2.2) return { text: 'คุ้มมาก', cls: 'up' };
    if (rr >= 1.5) return { text: 'ดี', cls: 'up' };
    if (rr >= 1.1) return { text: 'พอใช้', cls: 'neutral' };
    return { text: 'ไม่คุ้มเสี่ยง', cls: 'down' };
  };

  const zoneRRInfo = rrBadge(swingPlan.rr1);
  const marketRRInfo = rrBadge(swingPlan.marketRR1);

  const rsiStatus =
    indicators.rsi >= 70
      ? { text: 'ซื้อเยอะเกิน (ระวังย่อ)', cls: 'down' }
      : indicators.rsi <= 35
        ? { text: 'ขายเยอะเกิน (ลุ้นเด้ง)', cls: 'up' }
        : { text: 'สมดุลพร้อมไปต่อ', cls: 'neutral' };

  return (
    <div className="two-col-grid">
      {/* Left Card: Actionable Swing / DCA Plan + Plain-Thai Checklist */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <Target size={18} color="#10b981" />
            <span>แผนเข้าซื้อ–ออกอย่างละเอียด</span>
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
              DCA ถือยาว (3 ไม้)
            </button>
          </div>
        </div>

        <div className="card-body">
          {mode === 'swing' ? (
            <>
              <div className="plan-grid">
                <div
                  className="plan-cell buy"
                  style={{ cursor: 'pointer' }}
                  onClick={() => onPickEntry && onPickEntry(swingPlan.idealEntry)}
                  title="คลิกเพื่อส่งเข้าเครื่องคำนวณเงิน"
                >
                  <div className="plan-label">โซนเข้าซื้อ (Buy Zone)</div>
                  <div className="plan-val mono up">
                    {formatPrice(swingPlan.buyLow, currency)} – {formatPrice(swingPlan.buyHigh, currency)}
                  </div>
                  <div className="plan-sub">
                    จุดเข้าเฉลี่ย {formatPrice(swingPlan.idealEntry, currency)} (คลิกคำนวณเงิน)
                  </div>
                </div>

                <div className="plan-cell sl">
                  <div className="plan-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <ShieldAlert size={13} color="#f43f5e" />
                    <span>จุดตัดขาดทุน (Stop Loss)</span>
                  </div>
                  <div className="plan-val mono down">{formatPrice(swingPlan.stopLoss, currency)}</div>
                  <div className="plan-sub">ระยะเสี่ยง -{swingPlan.riskPct}% จากจุดเข้าโซน</div>
                </div>

                <div className="plan-cell tp1">
                  <div className="plan-label">เป้าทำกำไร 1 (TP1)</div>
                  <div className="plan-val mono" style={{ color: '#22d3ee' }}>
                    {formatPrice(swingPlan.tp1, currency)}
                  </div>
                  <div className="plan-sub">+{swingPlan.tp1Pct}% | Risk:Reward 1:{swingPlan.rr1}</div>
                </div>

                <div className="plan-cell tp2">
                  <div className="plan-label">เป้าทำกำไร 2 (TP2)</div>
                  <div className="plan-val mono" style={{ color: '#a5b4fc' }}>
                    {formatPrice(swingPlan.tp2, currency)}
                  </div>
                  <div className="plan-sub">+{swingPlan.tp2Pct}% | Risk:Reward 1:{swingPlan.rr2}</div>
                </div>
              </div>

              <div className="rr-compare">
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>ถ้ารอรับใน Buy Zone</div>
                  <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                    R:R 1:{swingPlan.rr1}{' '}
                    <span className={zoneRRInfo.cls}>({zoneRRInfo.text})</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>ถ้าซื้อราคาตลาดตอนนี้เลย</div>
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
                  padding: '10px 12px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  marginBottom: 10,
                  fontSize: 12.5,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Layers size={15} color="#34d399" />
                  <span>เทียบจุดสูงสุดรอบ 52 สัปดาห์ ({formatPrice(dcaPlan.high52w, currency)})</span>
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
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{tr.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        สัดส่วน {tr.weightPct}% ของงบ | เทียบราคาตอนนี้ {formatPercent(tr.discountPct)}
                      </div>
                    </div>
                    <div className="mono up" style={{ fontWeight: 700, fontSize: 16 }}>
                      {formatPrice(tr.price, currency)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="rr-compare">
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>ต้นทุนเฉลี่ยครบ 3 ไม้</div>
                  <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                    {formatPrice(dcaPlan.blendedAvgCost, currency)}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>เป้าระยะยาว / Upside</div>
                  <div className="mono up" style={{ fontWeight: 700, marginTop: 2 }}>
                    {formatPrice(dcaPlan.longTermTarget, currency)} (+{dcaPlan.upsidePct}%)
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Reasons List */}
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 4 }}>
            สรุปเหตุผลทางเทคนิค ({signal.score}/100):
          </div>
          <div className="reason-list">
            {signal.reasons?.map((r, i) => (
              <div className="reason-item" key={i}>
                <div className={`reason-dot ${r.type}`} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{r.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{r.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Card: Crystal-Clear Indicators & Support/Resistance Map */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <TrendingUp size={18} color="#06b6d4" />
            <span>สรุปอินดิเคเตอร์ &amp; แนวรับ–แนวต้าน</span>
          </div>
          {ea?.regime && (
            <span className={`badge badge-${ea.regime.color === 'emerald' ? 'live' : ea.regime.color}`}>
              {ea.regime.label}
            </span>
          )}
        </div>

        <div className="card-body">
          <div className="ind-grid-2">
            <div className="ind-box">
              <div className="ind-label">RSI (14) แรงซื้อ–ขาย</div>
              <div className={`ind-val mono ${rsiStatus.cls}`} style={{ fontSize: 16 }}>
                {indicators.rsi}
              </div>
              <div className="ind-sub">{rsiStatus.text}</div>
            </div>

            <div className="ind-box">
              <div className="ind-label">MACD โมเมนตัม</div>
              <div className={`ind-val mono ${indicators.macd >= indicators.macdSignal ? 'up' : 'down'}`} style={{ fontSize: 16 }}>
                {indicators.macd >= indicators.macdSignal ? 'ฝั่งซื้อ (+)' : 'ฝั่งขาย (-)'}
              </div>
              <div className="ind-sub mono">
                {indicators.macd} vs {indicators.macdSignal}
              </div>
            </div>

            <div className="ind-box">
              <div className="ind-label">ความผันผวน ATR (14)</div>
              <div className="ind-val mono" style={{ fontSize: 16 }}>
                {formatPrice(indicators.atr, currency)}
              </div>
              <div className="ind-sub">แกว่งเฉลี่ยวันละ ~{indicators.atrPct}%</div>
            </div>

            <div className="ind-box">
              <div className="ind-label">ความแรงเทรนด์ ADX (14)</div>
              <div className="ind-val mono" style={{ fontSize: 16 }}>
                {ea?.regime?.adx ?? '—'}
              </div>
              <div className="ind-sub">
                {(ea?.regime?.adx ?? 0) >= 25 ? 'เทรนด์วิ่งแรงชัดเจน' : (ea?.regime?.adx ?? 0) >= 18 ? 'เริ่มมีเทรนด์' : 'แกว่งออกข้าง'}
              </div>
            </div>
          </div>

          {/* Moving Averages */}
          <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
              เส้นค่าเฉลี่ยสำคัญ (Moving Averages)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[
                { label: 'EMA 20 (สั้น)', val: indicators.ema20, color: '#38bdf8' },
                { label: 'EMA 50 (กลาง)', val: indicators.ema50, color: '#f59e0b' },
                { label: 'EMA 200 (ยาว)', val: indicators.ema200, color: '#a78bfa' },
              ].map((m) => {
                const above = quote.price >= m.val;
                return (
                  <div key={m.label}>
                    <div style={{ fontSize: 11, color: m.color, fontWeight: 600 }}>{m.label}</div>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>
                      {formatPrice(m.val, currency)}
                    </div>
                    <div style={{ fontSize: 11 }} className={above ? 'up' : 'down'}>
                      {above ? 'ราคาอยู่เหนือเส้น' : 'ราคาอยู่ใต้เส้น'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Support & Resistance Ladder */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', marginBottom: 8 }}>
                แนวรับสำคัญ (Support)
              </div>
              {levels.supports.slice(0, 3).map((s, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '5px 0',
                    borderBottom: idx < 2 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>แนวรับ S{idx + 1}</span>
                  <strong className="mono up">{formatPrice(s.price, currency)}</strong>
                </div>
              ))}
            </div>

            <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#fb7185', marginBottom: 8 }}>
                แนวต้านสำคัญ (Resistance)
              </div>
              {levels.resistances.slice(0, 3).map((r, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '5px 0',
                    borderBottom: idx < 2 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>แนวต้าน R{idx + 1}</span>
                  <strong className="mono down">{formatPrice(r.price, currency)}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
