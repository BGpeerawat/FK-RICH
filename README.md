# StockSignal Pro — Alpha-EA Edition

เว็บแอปแดชบอร์ดวิเคราะห์หุ้น ทองคำ และคริปโตแบบครบวงจร พร้อมระบบ **เทรน EA แบบ Walk-Forward Machine Learning (Zero Lookahead)**, Backtest Out-of-Sample จริง, กราฟแท่งเทียนสด, โซนเข้าซื้อ/TP/SL, โหมด DCA 3 ไม้, คำนวณราคาเปิดวันถัดไป และส่งออกโค้ดบอท **MetaTrader 5 (`.mq5`)** + **TradingView Pine Script v5** ได้ในคลิกเดียว

## ฟีเจอร์หลัก
- **Alpha-EA Pro (Walk-Forward ML + 360-Config Strategy Optimizer):**
  - เทรนบนข้อมูลย้อนหลัง 5 ปี โดยแบ่งสัดส่วน 65% เทรน / 35% ทดสอบจริง (Out-of-Sample) แบบหักค่าคอมมิชชันและ Slippage (0.20%/รอบ)
  - โมเดล Machine Learning (Recency-Weighted L2 Logistic Regression รีเทรนทุกไตรมาส) คาดการณ์โอกาสปรับขึ้นใน 5 วัน พร้อมแสดงปัจจัยขับเคลื่อน 5 อันดับแรก
  - แข่งขัน 3 กลยุทธ์หลักอัตโนมัติ: `Trend Rider (Chandelier Trailing)`, `Pullback Sniper` และ `Adaptive Regime Hybrid`
  - กราฟ Equity Curve เทียบ EA vs Buy & Hold + ตารางประวัติไม้เทรดจริง + เลือกโหมดความเสี่ยง (`ปลอดภัย` / `สมดุล` / `ลุยเทรนด์`)
- **Export บอทใช้งานจริงใน 1 คลิก:**
  - ดาวน์โหลดไฟล์ **MetaTrader 5 Expert Advisor (`.mq5`)** พร้อมพารามิเตอร์ที่เทรนชนะและระบบ ATR Trailing Stop + Dynamic Lot Sizing
  - คัดลอก/ดาวน์โหลด **TradingView Pine Script v5 (`.pine`)** ไปแปะรันใน Strategy Tester ได้ทันที
- **คาดการณ์ราคาตลาดเปิดวันถัดไป (Next-Day Open Estimator):** ผสมราคา Pre-Market / After-Hours สด + สถิติ Gap ข้ามคืน 120 วัน + แรงปิดตลาด CLV + กรอบความน่าจะเป็น ±1σ
- **กราฟเทรดสด & หน้าจออ่านง่าย 4 แท็บ:** สลับได้ระหว่างกราฟวิเคราะห์ (Lightweight Charts) และ TradingView ตัวเต็ม รองรับ US (`MU`, `NVDA`, `AAPL`), หุ้นไทย (`PTT.BK`, `DELTA.BK`), ทองคำ (`GC=F`) และคริปโต (`BTC-USD`)

## วิธีติดตั้งและรันใช้งาน

```bash
npm install
npm run build
npm start
```

เปิดใช้งานที่ `http://localhost:3456` (หรือ Deploy ขึ้น Vercel ได้ทันทีผ่าน `vercel.json` + `/api/*.js`)

> **คำเตือน:** ข้อมูล การเทรน EA และผล Backtest เป็นเครื่องมือเชิงปริมาณเพื่อช่วยวางแผนและคุมความเสี่ยงเท่านั้น ผลตอบแทนในอดีตไม่การันตีอนาคต และไม่ใช่คำแนะนำการลงทุน
