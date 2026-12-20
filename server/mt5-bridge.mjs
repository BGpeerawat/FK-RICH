// Node.js <-> MetaTrader 5 FILE_COMMON IPC Bridge
// Communicates cleanly with StockSignal_MT5_Bridge.ex5 without needing WebRequest whitelisting

import fs from 'node:fs';
import path from 'node:path';

function resolveBridgeDir() {
  if (process.env.MT5_BRIDGE_DIR) {
    return process.env.MT5_BRIDGE_DIR;
  }
  if (process.env.VERCEL || process.platform !== 'win32' || !process.env.APPDATA) {
    return null;
  }
  return path.join(
    process.env.APPDATA,
    'MetaQuotes',
    'Terminal',
    'Common',
    'Files',
    'StockSignalBridge'
  );
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function getMT5State() {
  const bridgeDir = resolveBridgeDir();
  if (!bridgeDir) {
    return {
      supported: false,
      cloudMode: true,
      connected: false,
      reason: 'โหมด Cloud (Vercel) ไม่สามารถเชื่อมต่อโปรแกรม MT5 บนเครื่องได้ กรุณารันแอปในเครื่อง (http://localhost:3456) เพื่อใช้ MT5 Live Bridge',
    };
  }

  try {
    fs.mkdirSync(bridgeDir, { recursive: true });
  } catch {
    // ignore
  }

  const statePath = path.join(bridgeDir, 'state.json');
  if (!fs.existsSync(statePath)) {
    return {
      supported: true,
      cloudMode: false,
      connected: false,
      bridgeDir,
      reason: 'ยังไม่พบสัญญาณจาก StockSignal_MT5_Bridge — ลาก EA ตัวนี้ลงกราฟใดก็ได้ใน MT5 เพื่อเริ่มเชื่อมต่อ',
    };
  }

  const state = readJsonSafe(statePath);
  if (!state) {
    return {
      supported: true,
      cloudMode: false,
      connected: false,
      bridgeDir,
      reason: 'กำลังรอข้อมูลจาก MT5 Bridge...',
    };
  }

  let fileAgeSec = 999;
  try {
    const stat = fs.statSync(statePath);
    fileAgeSec = Math.max(0, (Date.now() - stat.mtimeMs) / 1000);
  } catch {
    // ignore
  }

  const tsAgeSec = Number.isFinite(state.timestamp)
    ? Math.abs(Date.now() / 1000 - Number(state.timestamp))
    : 999;

  const ageSec = Math.round(Math.min(fileAgeSec, tsAgeSec) * 10) / 10;
  const connected = ageSec <= 10;

  return {
    supported: true,
    cloudMode: false,
    connected,
    ageSec,
    bridgeDir,
    ...state,
    reason: connected
      ? null
      : `ขาดการติดต่อจาก MT5 มาแล้ว ${Math.round(ageSec)} วินาที (ตรวจสอบว่าเปิดโปรแกรม MT5 และยังมี StockSignal_MT5_Bridge อยู่บนกราฟ)`,
  };
}

const VALID_ACTIONS = new Set([
  'BUY',
  'SELL',
  'BUY_LIMIT',
  'SELL_LIMIT',
  'CLOSE_POS',
  'CANCEL_ORDER',
  'CLOSE_ALL',
  'MODIFY_SLTP',
]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendMT5Command(payload) {
  const current = getMT5State();
  if (!current.supported) {
    return { ok: false, status: 400, error: current.reason };
  }
  if (!current.connected) {
    return {
      ok: false,
      status: 503,
      error: 'ยังไม่ได้เชื่อมต่อ MT5 — กรุณาลาก StockSignal_MT5_Bridge ลงกราฟใน MT5 ก่อนส่งคำสั่งครับ',
    };
  }

  const action = String(payload?.action || '').trim().toUpperCase();
  if (!VALID_ACTIONS.has(action)) {
    return { ok: false, status: 400, error: `คำสั่งไม่ถูกต้อง: ${action}` };
  }

  const id = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const symbol = String(payload?.symbol || '').replace(/[\r\n=]/g, '').trim();
  const volume = Number.isFinite(Number(payload?.volume)) ? Number(payload.volume) : 0.01;
  const price = Number.isFinite(Number(payload?.price)) ? Number(payload.price) : 0;
  const sl = Number.isFinite(Number(payload?.sl)) ? Number(payload.sl) : 0;
  const tp = Number.isFinite(Number(payload?.tp)) ? Number(payload.tp) : 0;
  const ticket = Number.isFinite(Number(payload?.ticket)) ? Math.floor(Number(payload.ticket)) : 0;
  const comment = String(payload?.comment || 'StockSignalPro')
    .replace(/[\r\n=]/g, '')
    .slice(0, 28);

  if (['BUY', 'SELL', 'BUY_LIMIT', 'SELL_LIMIT'].includes(action)) {
    if (!symbol) return { ok: false, status: 400, error: 'กรุณาระบุชื่อสินทรัพย์ (Symbol)' };
    if (volume <= 0 || volume > 10) {
      return { ok: false, status: 400, error: 'ขนาด Lot ไม่ถูกต้อง (ต้องมากกว่า 0)' };
    }
  }

  const cmdBody = [
    `id=${id}`,
    `action=${action}`,
    `symbol=${symbol}`,
    `volume=${volume}`,
    `price=${price}`,
    `sl=${sl}`,
    `tp=${tp}`,
    `ticket=${ticket}`,
    `comment=${comment}`,
  ].join('\n');

  const bridgeDir = current.bridgeDir;
  const cmdTmp = path.join(bridgeDir, 'cmd.tmp');
  const cmdPath = path.join(bridgeDir, 'cmd.txt');
  const resPath = path.join(bridgeDir, 'result.json');

  try {
    fs.writeFileSync(cmdTmp, cmdBody, 'ascii');
    fs.renameSync(cmdTmp, cmdPath);
  } catch (err) {
    return { ok: false, status: 500, error: `เขียนคำสั่งลง MT5 ไม่สำเร็จ: ${err.message}` };
  }

  // Wait up to 5.5s for MT5 Bridge EA timer (250ms) to execute and write result.json
  const deadline = Date.now() + 5500;
  while (Date.now() < deadline) {
    await sleep(120);
    const res = readJsonSafe(resPath);
    if (res && String(res.id) === id) {
      return {
        ok: Boolean(res.ok),
        status: res.ok ? 200 : 400,
        result: res,
        state: getMT5State(),
      };
    }
  }

  return {
    ok: false,
    status: 504,
    error: 'MT5 ไม่ตอบสนองภายใน 5 วินาที (ตรวจสอบว่าเปิด MT5 และ StockSignal_MT5_Bridge กำลังรันอยู่บนกราฟ)',
    state: getMT5State(),
  };
}
