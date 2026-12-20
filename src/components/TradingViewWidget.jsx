import React, { useEffect, useRef } from 'react';
import { mapToTradingViewSymbol, mapToTradingViewInterval } from '../utils/format.js';

export default function TradingViewWidget({ symbol, exchange, timeframe }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = '';

    const widgetWrapper = document.createElement('div');
    widgetWrapper.className = 'tradingview-widget-container__widget';
    widgetWrapper.style.height = '100%';
    widgetWrapper.style.width = '100%';
    el.appendChild(widgetWrapper);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: mapToTradingViewSymbol(symbol, exchange),
      interval: mapToTradingViewInterval(timeframe),
      timezone: 'Asia/Bangkok',
      theme: 'dark',
      style: '1',
      locale: 'th_TH',
      backgroundColor: '#0a0f1c',
      gridColor: 'rgba(32, 45, 72, 0.45)',
      allow_symbol_change: true,
      calendar: false,
      studies: ['STD;EMA', 'STD;RSI'],
      support_host: 'https://www.tradingview.com',
    });

    el.appendChild(script);

    return () => {
      el.innerHTML = '';
    };
  }, [symbol, exchange, timeframe]);

  return (
    <div
      ref={containerRef}
      className="tradingview-widget-container"
      style={{ width: '100%', height: 505 }}
    />
  );
}
