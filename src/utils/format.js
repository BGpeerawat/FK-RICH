export function getCurrencySymbol(currency) {
  if (currency === 'THB') return '฿';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  if (currency === 'JPY') return '¥';
  return '$';
}

export function formatPrice(value, currency = 'USD') {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const num = Number(value);
  const sym = getCurrencySymbol(currency);
  const digits = num >= 10 ? 2 : num >= 1 ? 3 : 4;
  return `${sym}${num.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatSignedPrice(value, currency = 'USD') {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const num = Number(value);
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}${formatPrice(Math.abs(num), currency)}`;
}

export function formatPercent(value, signed = true) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const num = Number(value);
  const sign = signed && num > 0 ? '+' : '';
  return `${sign}${num.toFixed(2)}%`;
}

export function formatVolume(vol) {
  if (vol == null || !Number.isFinite(Number(vol))) return '—';
  const n = Number(vol);
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

export function formatThaiTime(isoOrEpoch) {
  if (!isoOrEpoch) return '—';
  const d = typeof isoOrEpoch === 'number' ? new Date(isoOrEpoch * 1000) : new Date(isoOrEpoch);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function mapToTradingViewSymbol(symbol, exchange = '') {
  const s = String(symbol || 'MU').trim().toUpperCase();
  if (s === 'GC=F') return 'OANDA:XAUUSD';
  if (s === 'SI=F') return 'OANDA:XAGUSD';
  if (s.endsWith('=X')) return `FX:${s.replace(/=X$/, '')}`;
  if (s.endsWith('.BK')) {
    return `SET:${s.replace(/\.BK$/, '')}`;
  }
  if (s.endsWith('-USD')) {
    return `BINANCE:${s.replace(/-USD$/, 'USDT')}`;
  }
  const ex = String(exchange || '').toUpperCase();
  if (ex.includes('NMS') || ex.includes('NGM') || ex.includes('NCM') || ex.includes('NAS')) {
    return `NASDAQ:${s}`;
  }
  if (ex.includes('NYQ') || ex.includes('NYSE')) {
    return `NYSE:${s}`;
  }
  if (ex.includes('PCX') || ex.includes('ARCA')) {
    return `AMEX:${s}`;
  }
  return s;
}

export function mapToTradingViewInterval(tf) {
  switch (tf) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '1h':
      return '60';
    case '1wk':
      return 'W';
    default:
      return 'D';
  }
}

export function getSessionLabel(state) {
  switch (state) {
    case 'REGULAR':
      return { text: 'ตลาดเปิดปกติ (Live)', cls: 'badge-live' };
    case 'PRE_MARKET':
      return { text: 'ช่วง Pre-Market', cls: 'badge-amber' };
    case 'POST_MARKET':
      return { text: 'ช่วง After-Hours', cls: 'badge-cyan' };
    default:
      return { text: 'ตลาดปิดทำการ', cls: 'badge-muted' };
  }
}
