import React, { useEffect, useState } from 'react';
import { Calculator, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatPrice, getCurrencySymbol } from '../utils/format.js';

export default function PositionCalculator({ data, externalEntry }) {
  const currency = data?.quote?.currency || 'USD';
  const sym = getCurrencySymbol(currency);

  const [capital, setCapital] = useState(currency === 'THB' ? 100000 : 10000);
  const [riskPct, setRiskPct] = useState(1.5);
  const [entryPrice, setEntryPrice] = useState(data?.swingPlan?.idealEntry || data?.quote?.price || 0);
  const [stopLoss, setStopLoss] = useState(data?.swingPlan?.stopLoss || 0);
  const [tp1, setTp1] = useState(data?.swingPlan?.tp1 || 0);
  const [tp2, setTp2] = useState(data?.swingPlan?.tp2 || 0);

  useEffect(() => {
    if (!data) return;
    setCapital((prev) => {
      if (currency === 'THB' && prev === 10000) return 100000;
      if (currency !== 'THB' && prev === 100000) return 10000;
      return prev;
    });
    setEntryPrice(data.swingPlan?.idealEntry || data.quote?.price || 0);
    setStopLoss(data.swingPlan?.stopLoss || 0);
    setTp1(data.swingPlan?.tp1 || 0);
    setTp2(data.swingPlan?.tp2 || 0);
  }, [data?.quote?.symbol]);

  useEffect(() => {
    if (externalEntry && Number.isFinite(Number(externalEntry.price))) {
      setEntryPrice(Number(externalEntry.price));
    }
  }, [externalEntry]);

  const capNum = Math.max(0, Number(capital) || 0);
  const riskNum = Math.max(0.1, Number(riskPct) || 1);
  const entryNum = Number(entryPrice) || 0;
  const slNum = Number(stopLoss) || 0;
  const tp1Num = Number(tp1) || 0;
  const tp2Num = Number(tp2) || 0;

  const isInvalidSL = entryNum <= 0 || slNum <= 0 || slNum >= entryNum;
  const riskPerShare = isInvalidSL ? 0 : entryNum - slNum;
  const targetMaxLoss = (capNum * riskNum) / 100;

  const rawShares = riskPerShare > 0 ? targetMaxLoss / riskPerShare : 0;
  const maxAffordableShares = entryNum > 0 ? capNum / entryNum : 0;
  const isCapitalCapped = rawShares > maxAffordableShares && maxAffordableShares > 0;

  const effectiveShares = isInvalidSL ? 0 : Math.min(rawShares, maxAffordableShares);
  const displayShares =
    currency === 'THB'
      ? Math.floor(effectiveShares / 100) * 100 || Math.floor(effectiveShares)
      : effectiveShares >= 10
        ? Math.floor(effectiveShares)
        : Math.floor(effectiveShares * 100) / 100;

  const positionValue = displayShares * entryNum;
  const portfolioPct = capNum > 0 ? (positionValue / capNum) * 100 : 0;
  const actualMaxLoss = displayShares * riskPerShare;
  const profitTp1 = displayShares * Math.max(0, tp1Num - entryNum);
  const profitTp2 = displayShares * Math.max(0, tp2Num - entryNum);
  const rr1 = riskPerShare > 0 && tp1Num > entryNum ? (tp1Num - entryNum) / riskPerShare : 0;
  const rr2 = riskPerShare > 0 && tp2Num > entryNum ? (tp2Num - entryNum) / riskPerShare : 0;

  const applyEAPlan = () => {
    if (!data?.ea?.trainedParams || !data?.quote?.price) return;
    setEntryPrice(data.quote.price);
    setStopLoss(data.ea.trainedParams.atrSlPrice);
    setTp1(data.swingPlan?.tp1 || data.ea.trainedParams.atrTpPrice);
    setTp2(data.ea.trainedParams.atrTpPrice);
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <Calculator size={18} color="#06b6d4" />
          <span>คำนวณจำนวนหุ้น &amp; คุมความเสี่ยง (Position Sizing)</span>
        </div>
        <span className="badge badge-cyan">สกุลเงิน {currency} ({sym})</span>
      </div>

      <div className="card-body">
        <div className="quick-fill-row">
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', alignSelf: 'center', marginRight: 4 }}>
            ดึงราคาเข้าซื้ออัตโนมัติ:
          </span>
          <button
            className="btn btn-ghost"
            onClick={() => data?.quote?.price && setEntryPrice(data.quote.price)}
          >
            ราคาปัจจุบัน ({formatPrice(data?.quote?.price, currency)})
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              if (data?.swingPlan) {
                setEntryPrice(data.swingPlan.idealEntry);
                setStopLoss(data.swingPlan.stopLoss);
                setTp1(data.swingPlan.tp1);
                setTp2(data.swingPlan.tp2);
              }
            }}
          >
            ตาม Buy Zone ({formatPrice(data?.swingPlan?.idealEntry, currency)})
          </button>
          {data?.nextDayOpen?.estimatedOpen && (
            <button
              className="btn btn-amber"
              onClick={() => setEntryPrice(data.nextDayOpen.estimatedOpen)}
            >
              ราคาเปิดวันถัดไป ({formatPrice(data.nextDayOpen.estimatedOpen, currency)})
            </button>
          )}
          {data?.ea?.trainedParams && (
            <button className="btn btn-primary" onClick={applyEAPlan}>
              ใช้แผน ATR ของ EA (SL {formatPrice(data.ea.trainedParams.atrSlPrice, currency)})
            </button>
          )}
        </div>

        <div className="calc-grid">
          <div className="field">
            <label><span>เงินทุนทั้งหมดในพอร์ต ({sym})</span></label>
            <input
              type="number"
              className="mono"
              min="0"
              step={currency === 'THB' ? '1000' : '100'}
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
            />
          </div>

          <div className="field">
            <label>
              <span>ความเสี่ยงที่ยอมเสียได้ต่อไม้</span>
              <strong className="mono" style={{ color: riskPct > 2.5 ? '#fb7185' : '#fbbf24' }}>
                {riskPct}% ({formatPrice(targetMaxLoss, currency)})
              </strong>
            </label>
            <input
              type="range"
              min="0.5"
              max="5"
              step="0.25"
              value={riskPct}
              onChange={(e) => setRiskPct(Number(e.target.value))}
            />
          </div>

          <div className="field">
            <label><span>ราคาเข้าซื้อ (Entry {sym})</span></label>
            <input
              type="number"
              className="mono"
              step="0.01"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
            />
          </div>

          <div className="field">
            <label><span>จุดตัดขาดทุน (Stop Loss {sym})</span></label>
            <input
              type="number"
              className="mono"
              step="0.01"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
            />
          </div>

          <div className="field">
            <label><span>เป้าทำกำไร 1 (TP1 {sym})</span></label>
            <input
              type="number"
              className="mono"
              step="0.01"
              value={tp1}
              onChange={(e) => setTp1(e.target.value)}
            />
          </div>

          <div className="field">
            <label><span>เป้าทำกำไร 2 (TP2 {sym})</span></label>
            <input
              type="number"
              className="mono"
              step="0.01"
              value={tp2}
              onChange={(e) => setTp2(e.target.value)}
            />
          </div>
        </div>

        {isInvalidSL ? (
          <div className="error-banner" style={{ marginTop: 14 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={16} />
              <span>Stop Loss ต้องต่ำกว่าราคาเข้าซื้อ (Entry) จึงจะคำนวณขนาดไม้ได้</span>
            </span>
          </div>
        ) : (
          <div
            style={{
              marginTop: 14,
              padding: '10px 13px',
              borderRadius: 10,
              background: rr1 >= 1.5 && riskPct <= 2.5 ? 'var(--emerald-soft)' : 'var(--amber-soft)',
              border: `1px solid ${rr1 >= 1.5 && riskPct <= 2.5 ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}`,
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {rr1 >= 1.5 && riskPct <= 2.5 ? (
              <>
                <CheckCircle2 size={16} color="#34d399" />
                <span>แผนความเสี่ยงผ่านเกณฑ์มาตรฐาน (Risk ≤ 2.5% และ R:R 1:{rr1.toFixed(2)} คุ้มเสี่ยง)</span>
              </>
            ) : (
              <>
                <AlertTriangle size={16} color="#fbbf24" />
                <span>
                  {riskPct > 2.5
                    ? 'คำเตือน: ความเสี่ยงต่อไม้เกิน 2.5% แนะนำลด Risk ให้อยู่ที่ 1–2% เพื่อรักษาวินัยพอร์ต'
                    : `คำเตือน: ราคานี้ให้ R:R แค่ 1:${rr1.toFixed(2)} — ถ้ารอย่อเข้า Buy Zone จะได้ R:R คุ้มกว่ามาก`}
                </span>
              </>
            )}
          </div>
        )}

        {isCapitalCapped && !isInvalidSL && (
          <div style={{ marginTop: 8, fontSize: 12, color: '#fde68a' }}>
            * ระยะ SL แคบจนจำนวนหุ้นเกินงบ ระบบปรับลดให้ไม่เกิน 100% ของเงินทุนที่มี
          </div>
        )}

        <div className="calc-outputs">
          <div className="calc-out-box">
            <div className="calc-out-label">จำนวนหุ้นที่ควรซื้อ</div>
            <div className="calc-out-val mono" style={{ color: '#f1f5f9' }}>
              {displayShares.toLocaleString('en-US')} หุ้น
            </div>
            <div className="calc-out-sub">
              ใช้เงิน {formatPrice(positionValue, currency)} ({portfolioPct.toFixed(1)}% พอร์ต)
            </div>
          </div>

          <div className="calc-out-box">
            <div className="calc-out-label">ขาดทุนสูงสุดถ้าโดน SL</div>
            <div className="calc-out-val mono down">
              -{formatPrice(actualMaxLoss, currency)}
            </div>
            <div className="calc-out-sub">เสี่ยง {formatPrice(riskPerShare, currency)} / หุ้น</div>
          </div>

          <div className="calc-out-box">
            <div className="calc-out-label">กำไรคาดหวังที่ TP1</div>
            <div className="calc-out-val mono up">+{formatPrice(profitTp1, currency)}</div>
            <div className="calc-out-sub">R:R = 1:{rr1.toFixed(2)}</div>
          </div>

          <div className="calc-out-box">
            <div className="calc-out-label">กำไรคาดหวังที่ TP2</div>
            <div className="calc-out-val mono" style={{ color: '#a5b4fc' }}>
              +{formatPrice(profitTp2, currency)}
            </div>
            <div className="calc-out-sub">R:R = 1:{rr2.toFixed(2)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
