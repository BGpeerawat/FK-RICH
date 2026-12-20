import React, { useEffect, useRef, useState } from 'react';
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  ColorType,
} from 'lightweight-charts';
import { formatPrice, formatVolume } from '../utils/format.js';

function dedupeByTime(rows) {
  const map = new Map();
  for (const r of rows || []) {
    if (r && Number.isFinite(r.time)) {
      map.set(Number(r.time), r);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

export default function StockChart({
  data,
  mode,
  overlays,
  liveTick,
}) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const ema20Ref = useRef(null);
  const ema50Ref = useRef(null);
  const ema200Ref = useRef(null);
  const priceLinesRef = useRef([]);
  const lastCandleRef = useRef(null);

  const [hovered, setHovered] = useState(null);
  const [latestBar, setLatestBar] = useState(null);

  const currency = data?.quote?.currency || 'USD';

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0a0f1c' },
        textColor: '#94a3b8',
        fontFamily: "'JetBrains Mono', 'Inter', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)' },
      },
      crosshair: {
        mode: 0,
        vertLine: {
          color: 'rgba(148, 163, 184, 0.45)',
          labelBackgroundColor: '#1e293b',
        },
        horzLine: {
          color: 'rgba(148, 163, 184, 0.45)',
          labelBackgroundColor: '#1e293b',
        },
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        scaleMargins: { top: 0.08, bottom: 0.2 },
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
      },
      width: el.clientWidth,
      height: el.clientHeight || 485,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#f43f5e',
      borderUpColor: '#10b981',
      borderDownColor: '#f43f5e',
      wickUpColor: '#10b981',
      wickDownColor: '#f43f5e',
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const ema20 = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema50 = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema200 = chart.addSeries(LineSeries, {
      color: '#a78bfa',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;
    ema200Ref.current = ema200;

    const handleCrosshair = (param) => {
      if (!param || !param.time) {
        setHovered(null);
        return;
      }
      const cVal = param.seriesData.get(candleSeries);
      const vVal = param.seriesData.get(volumeSeries);
      if (cVal) {
        setHovered({
          open: cVal.open,
          high: cVal.high,
          low: cVal.low,
          close: cVal.close,
          volume: vVal?.value ?? null,
        });
      }
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!candleSeries || !volumeSeries || !data?.candles?.length) return;

    const cleanCandles = dedupeByTime(data.candles);
    candleSeries.setData(
      cleanCandles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    volumeSeries.setData(
      cleanCandles.map((c) => ({
        time: c.time,
        value: c.volume || 0,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(244, 63, 94, 0.25)',
      }))
    );

    const last = cleanCandles[cleanCandles.length - 1]
      ? { ...cleanCandles[cleanCandles.length - 1] }
      : null;
    lastCandleRef.current = last;
    setLatestBar(last);
    setHovered(null);

    const showEma = overlays?.ema;
    ema20Ref.current?.setData(showEma ? dedupeByTime(data.emaSeries?.ema20) : []);
    ema50Ref.current?.setData(showEma ? dedupeByTime(data.emaSeries?.ema50) : []);
    ema200Ref.current?.setData(showEma ? dedupeByTime(data.emaSeries?.ema200) : []);

    const ts = chartRef.current?.timeScale();
    if (ts) {
      if (cleanCandles.length > 120) {
        ts.setVisibleLogicalRange({
          from: cleanCandles.length - 110,
          to: cleanCandles.length + 8,
        });
      } else {
        ts.fitContent();
      }
    }
  }, [data?.candles, data?.emaSeries, overlays?.ema]);

  // Crisp non-overlapping Price Lines
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series || !data) return;

    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];

    const addLine = (opts) => {
      if (!Number.isFinite(opts.price) || opts.price <= 0) return;
      const handle = series.createPriceLine({
        axisLabelVisible: true,
        lineWidth: 1,
        ...opts,
      });
      priceLinesRef.current.push(handle);
    };

    if (overlays?.signals) {
      if (mode === 'swing' && data.swingPlan) {
        const sp = data.swingPlan;
        addLine({ price: sp.tp2, color: '#818cf8', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'TP2' });
        addLine({ price: sp.tp1, color: '#06b6d4', lineWidth: 2, lineStyle: LineStyle.Dashed, title: 'TP1' });
        addLine({ price: sp.buyHigh, color: '#10b981', lineWidth: 2, lineStyle: LineStyle.Solid, title: 'BUY' });
        addLine({ price: sp.buyLow, color: '#34d399', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'BUY LOW' });
        addLine({ price: sp.stopLoss, color: '#f43f5e', lineWidth: 2, lineStyle: LineStyle.Dashed, title: 'SL' });
      } else if (mode === 'dca' && data.dcaPlan) {
        const dp = data.dcaPlan;
        addLine({ price: dp.longTermTarget, color: '#06b6d4', lineWidth: 2, lineStyle: LineStyle.Dashed, title: 'TARGET' });
        dp.tranches.forEach((tr) => {
          addLine({
            price: tr.price,
            color: tr.step === 1 ? '#34d399' : tr.step === 2 ? '#10b981' : '#059669',
            lineWidth: tr.step === 1 ? 2 : 1,
            lineStyle: tr.step === 1 ? LineStyle.Solid : LineStyle.Dashed,
            title: `DCA ${tr.step}`,
          });
        });
      }
    }

    if (overlays?.nextOpen && data.nextDayOpen?.estimatedOpen) {
      addLine({
        price: data.nextDayOpen.estimatedOpen,
        color: '#fbbf24',
        lineWidth: 2,
        lineStyle: LineStyle.Dotted,
        title: 'NEXT OPEN',
      });
    }

    if (overlays?.sr && data.levels) {
      data.levels.supports.slice(0, 2).forEach((s, idx) => {
        addLine({
          price: s.price,
          color: 'rgba(52, 211, 153, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          title: `S${idx + 1}`,
        });
      });
      data.levels.resistances.slice(0, 2).forEach((r, idx) => {
        addLine({
          price: r.price,
          color: 'rgba(251, 113, 133, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          title: `R${idx + 1}`,
        });
      });
    }
  }, [data, mode, overlays?.signals, overlays?.nextOpen, overlays?.sr]);

  useEffect(() => {
    if (!liveTick || !candleSeriesRef.current || !lastCandleRef.current) return;
    if (liveTick.symbol !== data?.quote?.symbol) return;
    const price = Number(liveTick.price);
    if (!Number.isFinite(price)) return;

    const updated = {
      ...lastCandleRef.current,
      close: price,
      high: Math.max(lastCandleRef.current.high, price),
      low: Math.min(lastCandleRef.current.low, price),
    };
    lastCandleRef.current = updated;
    setLatestBar(updated);
    try {
      candleSeriesRef.current.update({
        time: updated.time,
        open: updated.open,
        high: updated.high,
        low: updated.low,
        close: updated.close,
      });
    } catch {
      // ignore
    }
  }, [liveTick, data?.quote?.symbol]);

  const activeBar = hovered || latestBar;

  return (
    <div>
      <div className="chart-legend-bar mono">
        {activeBar ? (
          <>
            <span>O: <strong style={{ color: '#f1f5f9' }}>{formatPrice(activeBar.open, currency)}</strong></span>
            <span>H: <strong className="up">{formatPrice(activeBar.high, currency)}</strong></span>
            <span>L: <strong className="down">{formatPrice(activeBar.low, currency)}</strong></span>
            <span>C: <strong style={{ color: '#f1f5f9' }}>{formatPrice(activeBar.close, currency)}</strong></span>
            {activeBar.volume != null && (
              <span>Vol: <strong style={{ color: '#cbd5e1' }}>{formatVolume(activeBar.volume)}</strong></span>
            )}
          </>
        ) : (
          <span>เลื่อนเมาส์บนกราฟเพื่อดูรายละเอียดแท่งเทียน</span>
        )}
        {overlays?.ema && (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 12 }}>
            <span style={{ color: '#38bdf8' }}>EMA20</span>
            <span style={{ color: '#f59e0b' }}>EMA50</span>
            <span style={{ color: '#a78bfa' }}>EMA200</span>
          </span>
        )}
      </div>
      <div ref={containerRef} className="chart-container" />
    </div>
  );
}
