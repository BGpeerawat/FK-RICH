import React, { useEffect, useRef, useState } from 'react';
import {
  createChart,
  AreaSeries,
  LineSeries,
  LineStyle,
  ColorType,
} from 'lightweight-charts';
import {
  Cpu,
  Download,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  Code2,
  Sparkles,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatPrice, formatPercent } from '../utils/format.js';
import { generateMQL5, generatePineScript, downloadTextFile } from '../utils/eaExport.js';

function formatShortDate(epochSec) {
  if (!epochSec) return '—';
  return new Date(epochSec * 1000).toLocaleDateString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function EquityCurveChart({ equityCurve }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !equityCurve?.length) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0a0f1c' },
        textColor: '#94a3b8',
        fontFamily: "'JetBrains Mono', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)' },
      },
      rightPriceScale: { borderColor: '#1e293b' },
      timeScale: { borderColor: '#1e293b', timeVisible: false },
      width: el.clientWidth,
      height: 270,
    });

    const eaSeries = chart.addSeries(AreaSeries, {
      lineColor: '#10b981',
      topColor: 'rgba(16, 185, 129, 0.30)',
      bottomColor: 'rgba(16, 185, 129, 0.02)',
      lineWidth: 2,
      priceFormat: { type: 'price', precision: 0, minMove: 1 },
    });

    const bhSeries = chart.addSeries(LineSeries, {
      color: '#64748b',
      lineWidth: 1.5,
      lineStyle: LineStyle.Dashed,
      priceFormat: { type: 'price', precision: 0, minMove: 1 },
    });

    const seen = new Set();
    const clean = [];
    for (const pt of equityCurve) {
      if (!seen.has(pt.time)) {
        seen.add(pt.time);
        clean.push(pt);
      }
    }
    clean.sort((a, b) => a.time - b.time);

    eaSeries.setData(clean.map((p) => ({ time: p.time, value: p.eaEquity })));
    bhSeries.setData(clean.map((p) => ({ time: p.time, value: p.buyHoldEquity })));
    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [equityCurve]);

  return <div ref={ref} style={{ width: '100%', height: 270 }} />;
}

export default function EADashboardTab({
  data,
  riskProfile,
  onProfileChange,
  isTraining,
}) {
  const [exportModal, setExportModal] = useState(null); // null | { type: 'mq5'|'pine', code, filename }
  const [copied, setCopied] = useState(false);

  const ea = data?.ea;
  const currency = data?.quote?.currency || 'USD';
  const symbol = data?.quote?.symbol || 'SYMBOL';

  if (!ea) {
    return (
      <div className="card">
        <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
          ข้อมูลประวัติย้อนหลังของสินทรัพย์นี้มีน้อยเกินไป (ต้องมีอย่างน้อย 150 วันทำการ) จึงไม่สามารถเทรนโมเดล Walk-Forward EA ได้
        </div>
      </div>
    );
  }

  const { ml, outOfSample: oos, trainedParams: p, trainingMeta, archetype, regime, action, grade } = ea;

  const openExport = (type) => {
    const cleanSym = symbol.replace(/[^A-Za-z0-9_]/g, '_');
    if (type === 'mq5') {
      setExportModal({
        type: 'mq5',
        title: `MetaTrader 5 Expert Advisor — AlphaEA_${cleanSym}.mq5`,
        filename: `AlphaEA_${cleanSym}.mq5`,
        code: generateMQL5(data),
      });
    } else {
      setExportModal({
        type: 'pine',
        title: `TradingView Pine Script v5 — AlphaEA_${cleanSym}.pine`,
        filename: `AlphaEA_${cleanSym}.pine`,
        code: generatePineScript(data),
      });
    }
    setCopied(false);
  };

  const handleCopy = async () => {
    if (!exportModal?.code) return;
    try {
      await navigator.clipboard.writeText(exportModal.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const gradeColor =
    grade.startsWith('A') ? '#34d399' : grade.startsWith('B') ? '#22d3ee' : '#fbbf24';

  return (
    <div className="tab-stack">
      {/* Top EA Control & Export Bar */}
      <div className="card">
        <div className="ea-control-bar">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Cpu size={19} color="#10b981" />
              <strong style={{ fontSize: 15.5 }}>Alpha-EA Pro — เทรนจริงแบบ Walk-Forward ({trainingMeta.candidatesTested} กลยุทธ์)</strong>
              <span className="badge badge-live mono" style={{ color: gradeColor }}>
                เกรด EA: {grade}
              </span>
              <span className="badge badge-cyan">{archetype.shortName}</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              เทรนบนข้อมูลเก่า {trainingMeta.trainBars} วัน ({formatShortDate(trainingMeta.trainStart)} – {formatShortDate(trainingMeta.splitTime)}) และทดสอบจริงบนข้อมูลใหม่ที่ไม่เคยเห็น {trainingMeta.oosBars} วันล่าสุด (หักค่าคอมฯ + Slippage 0.20%/รอบแล้ว)
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div className="pill-group">
              {[
                { id: 'conservative', label: 'ปลอดภัย' },
                { id: 'balanced', label: 'สมดุล' },
                { id: 'aggressive', label: 'ลุยเทรนด์' },
              ].map((prof) => (
                <button
                  key={prof.id}
                  disabled={isTraining}
                  className={`pill-btn ${riskProfile === prof.id ? 'active' : ''}`}
                  onClick={() => onProfileChange(prof.id)}
                >
                  {prof.label}
                </button>
              ))}
            </div>

            <button className="btn btn-primary" onClick={() => openExport('mq5')}>
              <Download size={14} />
              <span>Export MT5 (.mq5)</span>
            </button>
            <button className="btn btn-ghost" onClick={() => openExport('pine')}>
              <Code2 size={14} />
              <span>Pine Script (TV)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Out-of-Sample Scorecard (6 Crisp Metrics) */}
      <div className="ea-kpi-grid">
        <div className="ea-kpi-card">
          <div className="ea-kpi-label">อัตราชนะ (OOS Win Rate)</div>
          <div className={`ea-kpi-val mono ${oos.winRatePct >= 50 ? 'up' : 'neutral'}`}>
            {oos.winRatePct}%
          </div>
          <div className="ea-kpi-sub">จากทั้งหมด {oos.totalTrades} ไม้ที่ทดสอบจริง</div>
        </div>

        <div className="ea-kpi-card">
          <div className="ea-kpi-label">Profit Factor (กำไร/ขาดทุน)</div>
          <div className={`ea-kpi-val mono ${oos.profitFactor >= 1.5 ? 'up' : oos.profitFactor >= 1 ? 'neutral' : 'down'}`}>
            {oos.profitFactor}
          </div>
          <div className="ea-kpi-sub">
            {oos.profitFactor >= 2 ? 'ดีเยี่ยม (≥ 2.0)' : oos.profitFactor >= 1.4 ? 'ดีมาก (≥ 1.4)' : oos.profitFactor >= 1 ? 'พอใช้' : 'กลยุทธ์ไม่เหมาะกับตัวนี้'}
          </div>
        </div>

        <div className="ea-kpi-card">
          <div className="ea-kpi-label">ผลตอบแทน EA (OOS)</div>
          <div className={`ea-kpi-val mono ${oos.totalReturnPct >= 0 ? 'up' : 'down'}`}>
            {formatPercent(oos.totalReturnPct)}
          </div>
          <div className="ea-kpi-sub">เทียบถือยาว (Buy &amp; Hold): {formatPercent(oos.buyHoldReturnPct)}</div>
        </div>

        <div className="ea-kpi-card">
          <div className="ea-kpi-label">ขาดทุนสูงสุด (Max Drawdown)</div>
          <div className="ea-kpi-val mono" style={{ color: oos.maxDrawdownPct <= oos.buyHoldMaxDrawdownPct ? '#34d399' : '#fbbf24' }}>
            -{oos.maxDrawdownPct}%
          </div>
          <div className="ea-kpi-sub">Buy &amp; Hold ดิ่งลึกสุด: -{oos.buyHoldMaxDrawdownPct}%</div>
        </div>

        <div className="ea-kpi-card">
          <div className="ea-kpi-label">Sharpe Ratio</div>
          <div className={`ea-kpi-val mono ${oos.sharpe >= 1 ? 'up' : oos.sharpe >= 0 ? 'neutral' : 'down'}`}>
            {oos.sharpe}
          </div>
          <div className="ea-kpi-sub">ความคุ้มค่าต่อความผันผวน</div>
        </div>

        <div className="ea-kpi-card">
          <div className="ea-kpi-label">เฉลี่ยต่อไม้ (Win / Loss)</div>
          <div className="ea-kpi-val mono" style={{ fontSize: 18 }}>
            <span className="up">+{oos.avgWinPct}%</span>
            <span style={{ color: 'var(--text-muted)', margin: '0 4px' }}>/</span>
            <span className="down">-{oos.avgLossPct}%</span>
          </div>
          <div className="ea-kpi-sub">คาดหวังเฉลี่ย {formatPercent(oos.expectancyPct)} / ไม้</div>
        </div>
      </div>

      {/* ML Predictor + Live EA Checklist & Trained Params */}
      <div className="two-col-grid">
        {/* ML Predictor Card */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Sparkles size={17} color="#06b6d4" />
              <span>โมเดล Machine Learning (คาดการณ์ทิศทาง 5 วัน)</span>
            </div>
            <span className="badge badge-cyan mono">ความแม่น OOS {ml.oosAccuracyPct}%</span>
          </div>
          <div className="card-body">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>โอกาสราคาปรับขึ้นใน 5 วันทำการ</div>
                <div className={`mono ${ml.upProbability5d >= 52 ? 'up' : ml.upProbability5d <= 45 ? 'down' : ''}`} style={{ fontSize: 30, fontWeight: 700 }}>
                  {ml.upProbability5d}%
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-secondary)' }}>
                <div>เทรนซ้ำทุกไตรมาส (Rolling Walk-Forward)</div>
                <div>ความแม่นเมื่อสัญญาณขึ้น ≥55%: <strong className="mono" style={{ color: '#f1f5f9' }}>{ml.oosPrecisionUpPct}%</strong></div>
              </div>
            </div>

            <div className="prob-bar" style={{ height: 10, marginBottom: 16 }}>
              <div className="prob-up" style={{ width: `${ml.upProbability5d}%` }} />
              <div className="prob-down" style={{ width: `${ml.downProbability5d}%` }} />
            </div>

            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
              5 ปัจจัยหลักที่โมเดลให้น้ำหนักกับ {symbol} ตอนนี้:
            </div>
            <div className="factor-list" style={{ marginTop: 0 }}>
              {ml.topFactors.map((f) => (
                <div className="factor-row" key={f.key} style={{ padding: '8px 11px' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 500 }}>{f.label}</span>
                  <span
                    className={`mono ${f.direction === 'bullish' ? 'up' : f.direction === 'bearish' ? 'down' : 'neutral'}`}
                    style={{ fontWeight: 700, fontSize: 12.5 }}
                  >
                    {f.direction === 'bullish' ? 'หนุนขึ้น' : f.direction === 'bearish' ? 'กดดันลง' : 'กลาง'} ({f.contribution >= 0 ? '+' : ''}{f.contribution})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Live EA Rules & Optimized Parameters */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <ShieldCheck size={17} color="#10b981" />
              <span>เงื่อนไข EA วันนี้ &amp; ค่าพารามิเตอร์ที่เทรนชนะ</span>
            </div>
            <span className={`badge badge-${regime.color === 'emerald' ? 'live' : regime.color}`}>
              ขนาดไม้แนะนำ {action.suggestedScalePct}%
            </span>
          </div>
          <div className="card-body">
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 12 }}>
              <strong style={{ color: 'var(--text-primary)' }}>{archetype.name}:</strong> {archetype.description}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 14 }}>
              {action.checklist.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 9,
                    padding: '8px 11px',
                    borderRadius: 8,
                    background: 'var(--bg-card)',
                    border: `1px solid ${item.passed ? 'rgba(16,185,129,0.35)' : 'var(--border)'}`,
                    fontSize: 12.5,
                  }}
                >
                  {item.passed ? (
                    <CheckCircle2 size={16} color="#34d399" />
                  ) : (
                    <XCircle size={16} color="#94a3b8" />
                  )}
                  <span style={{ color: item.passed ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {item.label}
                  </span>
                </div>
              ))}
            </div>

            <div className="ind-grid" style={{ marginTop: 0 }}>
              <div className="ind-box">
                <div className="ind-label">EMA เร็ว / ช้า</div>
                <div className="ind-val mono">{p.fastEma} / {p.slowEma}</div>
              </div>
              <div className="ind-box">
                <div className="ind-label">Stop Loss (ATR)</div>
                <div className="ind-val mono down">{p.slAtrMult}x ({formatPrice(p.atrSlPrice, currency)})</div>
              </div>
              <div className="ind-box">
                <div className="ind-label">Chandelier Trail</div>
                <div className="ind-val mono" style={{ color: '#22d3ee' }}>{p.trailAtrMult}x ATR</div>
              </div>
              <div className="ind-box">
                <div className="ind-label">โซน RSI พักตัว</div>
                <div className="ind-val mono">{p.rsiMin} – {p.rsiMax}</div>
              </div>
              <div className="ind-box">
                <div className="ind-label">เกณฑ์ ML ขั้นต่ำ</div>
                <div className="ind-val mono">{Math.round(p.mlMin * 100)}%</div>
              </div>
              <div className="ind-box">
                <div className="ind-label">ADX / สภาวะตลาด</div>
                <div className="ind-val mono">{regime.adx} ({regime.volPercentile}% Vol)</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Out-of-Sample Equity Curve */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">กราฟเติบโตเงินทุนทดสอบจริง (Out-of-Sample Equity Curve เริ่มต้น $10,000)</div>
          <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#34d399', fontWeight: 600 }}>
              <span className="dot-swatch" style={{ background: '#10b981' }} />
              Alpha-EA ({formatPercent(oos.totalReturnPct)})
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#94a3b8' }}>
              <span className="dot-swatch" style={{ background: '#64748b' }} />
              Buy &amp; Hold ({formatPercent(oos.buyHoldReturnPct)})
            </span>
          </div>
        </div>
        <div className="card-body" style={{ padding: '12px 16px' }}>
          <EquityCurveChart equityCurve={oos.equityCurve} />
        </div>
      </div>

      {/* Recent OOS Trade Log */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">ประวัติไม้เทรดล่าสุดจากการทดสอบจริง (Out-of-Sample Trade Log)</div>
          <span className="badge badge-muted">แสดงสูงสุด 20 ไม้ล่าสุด</span>
        </div>
        <div className="table-wrap">
          {oos.trades?.length > 0 ? (
            <table className="trade-table mono">
              <thead>
                <tr>
                  <th>วันเข้าซื้อ</th>
                  <th>ราคาเข้า</th>
                  <th>วันปิดไม้</th>
                  <th>ราคาออก</th>
                  <th>ถือ (วัน)</th>
                  <th>กำไร/ขาดทุน</th>
                  <th>สาเหตุออก</th>
                </tr>
              </thead>
              <tbody>
                {oos.trades.map((tr, i) => (
                  <tr key={i}>
                    <td>{formatShortDate(tr.entryTime)}</td>
                    <td>{formatPrice(tr.entryPrice, currency)}</td>
                    <td>{formatShortDate(tr.exitTime)}</td>
                    <td>{formatPrice(tr.exitPrice, currency)}</td>
                    <td>{tr.barsHeld}</td>
                    <td className={tr.returnPct >= 0 ? 'up' : 'down'} style={{ fontWeight: 700 }}>
                      {formatPercent(tr.returnPct)}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          tr.reason === 'Take Profit' || tr.reason === 'Trailing Stop'
                            ? 'badge-live'
                            : tr.reason === 'Stop Loss'
                              ? 'badge-rose'
                              : 'badge-muted'
                        }`}
                      >
                        {tr.reason}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              ไม่มีสัญญาณเข้าเทรดในช่วงทดสอบนี้ (ลองเปลี่ยนโหมดเป็น "ลุยเทรนด์")
            </div>
          )}
        </div>
      </div>

      {/* Export Code Modal */}
      {exportModal && (
        <div className="modal-backdrop" onClick={() => setExportModal(null)}>
          <div className="modal-card" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div className="card-title">{exportModal.title}</div>
              <button className="btn btn-ghost" style={{ padding: 6 }} onClick={() => setExportModal(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="card-body">
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                {exportModal.type === 'mq5'
                  ? 'วิธีใช้บน MetaTrader 5: ดาวน์โหลดไฟล์ .mq5 -> เปิด MT5 กด File > Open Data Folder > MQL5 > Experts -> วางไฟล์ -> เปิด MetaEditor กด Compile (F7) แล้วลากลงกราฟได้เลย (แนะนำทดสอบบนบัญชี Demo / Strategy Tester ก่อนเสมอ)'
                  : 'วิธีใช้บน TradingView: คัดลอกโค้ดด้านล่าง -> เปิด TradingView กดแท็บ Pine Editor -> วางโค้ดแล้วกด "Add to chart" เพื่อดูจุด Buy/Sell และ Strategy Tester ทันที'}
              </div>
              <pre className="code-preview mono">{exportModal.code}</pre>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button className="btn btn-ghost" onClick={handleCopy}>
                  {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
                  <span>{copied ? 'คัดลอกแล้ว!' : 'คัดลอกโค้ด'}</span>
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => downloadTextFile(exportModal.filename, exportModal.code)}
                >
                  <Download size={14} />
                  <span>ดาวน์โหลด {exportModal.filename}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
