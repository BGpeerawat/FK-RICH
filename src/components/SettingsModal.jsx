import React, { useState } from 'react';
import { X, Wifi, Clock } from 'lucide-react';

export default function SettingsModal({
  open,
  onClose,
  finnhubKey,
  refreshIntervalSec,
  onSave,
}) {
  const [keyInput, setKeyInput] = useState(finnhubKey || '');
  const [intervalInput, setIntervalInput] = useState(refreshIntervalSec);

  if (!open) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      finnhubKey: keyInput.trim(),
      refreshIntervalSec: Number(intervalInput),
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <div className="card-title">ตั้งค่าการดึงข้อมูลสด (Live Data Settings)</div>
          <button className="btn btn-ghost" style={{ padding: 6 }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form className="card-body" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Clock size={14} color="#06b6d4" />
              <span>รีเฟรชกราฟและราคาอัตโนมัติ (Yahoo Finance ฟรี)</span>
            </label>
            <div className="pill-group" style={{ width: 'fit-content' }}>
              {[
                { label: '15 วิ', val: 15 },
                { label: '30 วิ', val: 30 },
                { label: '60 วิ', val: 60 },
                { label: 'ปิด', val: 0 },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.val}
                  className={`pill-btn ${intervalInput === opt.val ? 'active' : ''}`}
                  onClick={() => setIntervalInput(opt.val)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Wifi size={14} color="#10b981" />
              <span>Finnhub Free API Key (ทางเลือก — ราคาหุ้นอเมริกาสดระดับวินาที WebSocket)</span>
            </label>
            <input
              type="text"
              className="mono"
              placeholder="วาง Finnhub API Key (เว้นว่างไว้เพื่อใช้ Yahoo ฟรี)"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              สมัครคีย์ฟรีได้ที่ finnhub.io — เก็บไว้ในเบราว์เซอร์ของคุณเท่านั้น เมื่อใส่คีย์ ราคาหุ้น US จะอัปเดตสดแบบ tick-by-tick บนกราฟทันที
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              ยกเลิก
            </button>
            <button type="submit" className="btn btn-primary">
              บันทึกการตั้งค่า
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
