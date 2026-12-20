import React from 'react';
import { Sunrise, ArrowUpRight, ArrowDownRight, Calculator } from 'lucide-react';
import { formatPrice, formatSignedPrice, formatPercent } from '../utils/format.js';

export default function NextDayOpenCard({ nextDayOpen, currency, onUseInCalculator }) {
  if (!nextDayOpen) return null;

  const {
    anchorClose,
    estimatedOpen,
    expectedGapAbs,
    expectedGapPct,
    bullishOpen,
    bearishOpen,
    rangePct,
    gapUpProbability,
    gapDownProbability,
    direction,
    anchorModeLabel,
    confidenceLabel,
    factors,
  } = nextDayOpen;

  const isUp = expectedGapPct >= 0;

  // Position pins on visual range track
  const minVal = Math.min(bearishOpen, anchorClose, estimatedOpen);
  const maxVal = Math.max(bullishOpen, anchorClose, estimatedOpen);
  const span = Math.max(0.0001, maxVal - minVal);
  const closePos = Math.min(96, Math.max(4, ((anchorClose - minVal) / span) * 100));
  const openPos = Math.min(96, Math.max(4, ((estimatedOpen - minVal) / span) * 100));

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <Sunrise size={18} color="#fbbf24" />
          <span>คาดการณ์ราคาตลาดเปิดวันถัดไป (Next-Day Open Estimator)</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge badge-amber">{confidenceLabel}</span>
          {onUseInCalculator && (
            <button
              className="btn btn-amber"
              onClick={() => onUseInCalculator(estimatedOpen)}
              title="นำราคาเปิดคาดการณ์ไปใส่ในช่องคำนวณซื้อ"
            >
              <Calculator size={14} />
              <span>ใช้ราคานี้คำนวณซื้อ</span>
            </button>
          )}
        </div>
      </div>

      <div className="card-body">
        <div className="open-hero">
          <div className="open-metric highlight">
            <div className="open-metric-label">ราคาเปิดคาดการณ์ (Base Case)</div>
            <div className="open-metric-value mono" style={{ color: '#fbbf24' }}>
              {formatPrice(estimatedOpen, currency)}
            </div>
            <div className={`open-metric-sub mono ${isUp ? 'up' : 'down'}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {isUp ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
              <span>
                {formatSignedPrice(expectedGapAbs, currency)} ({formatPercent(expectedGapPct)})
              </span>
            </div>
          </div>

          <div className="open-metric">
            <div className="open-metric-label">กรณีเปิดลบ (Bearish -1σ)</div>
            <div className="open-metric-value mono down">
              {formatPrice(bearishOpen, currency)}
            </div>
            <div className="open-metric-sub" style={{ color: 'var(--text-muted)' }}>
              กรอบล่างความน่าจะเป็น ~68%
            </div>
          </div>

          <div className="open-metric">
            <div className="open-metric-label">กรณีเปิดบวก (Bullish +1σ)</div>
            <div className="open-metric-value mono up">
              {formatPrice(bullishOpen, currency)}
            </div>
            <div className="open-metric-sub" style={{ color: 'var(--text-muted)' }}>
              ความผันผวน Gap ±{rangePct}%
            </div>
          </div>
        </div>

        {/* Visual Range Bar */}
        <div className="range-visual">
          <div className="range-labels">
            <span>
              ต่ำสุดคาดการณ์: <strong className="mono down">{formatPrice(bearishOpen, currency)}</strong>
            </span>
            <span>
              ปิดล่าสุด: <strong className="mono">{formatPrice(anchorClose, currency)}</strong>
            </span>
            <span>
              สูงสุดคาดการณ์: <strong className="mono up">{formatPrice(bullishOpen, currency)}</strong>
            </span>
          </div>

          <div className="range-track">
            <div
              className="range-marker close-pin"
              style={{ left: `${closePos}%` }}
              title={`ราคาปิดล่าสุด: ${formatPrice(anchorClose, currency)}`}
            />
            <div
              className="range-marker open-pin"
              style={{ left: `${openPos}%` }}
              title={`คาดการณ์ราคาเปิด: ${formatPrice(estimatedOpen, currency)}`}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
            <span>จุดเทา = ปิดล่าสุด | จุดทอง = คาดการณ์เปิดตลาด</span>
            <span>{anchorModeLabel}</span>
          </div>
        </div>

        {/* Gap Up vs Gap Down Probability */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
            <span className="up">โอกาสเปิด Gap Up: {gapUpProbability}%</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
              แนวโน้ม: {direction === 'GAP_UP' ? 'โน้มเปิดบวก' : direction === 'GAP_DOWN' ? 'โน้มเปิดลบ' : 'เปิดใกล้ราคาปิดเดิม'}
            </span>
            <span className="down">โอกาสเปิด Gap Down: {gapDownProbability}%</span>
          </div>
          <div className="prob-bar">
            <div className="prob-up" style={{ width: `${gapUpProbability}%` }} />
            <div className="prob-down" style={{ width: `${gapDownProbability}%` }} />
          </div>
        </div>

        {/* Factor Breakdown */}
        <div className="factor-list">
          {factors?.map((f, i) => (
            <div className="factor-row" key={i}>
              <div>
                <div className="factor-title">{f.label}</div>
                <div className="factor-detail">{f.detail}</div>
              </div>
              <div
                className={`factor-val mono ${
                  f.impact === 'bullish' ? 'up' : f.impact === 'bearish' ? 'down' : 'neutral'
                }`}
              >
                {typeof f.value === 'number' ? formatPrice(f.value, currency) : f.value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
