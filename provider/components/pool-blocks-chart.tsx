'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CrosshairPoint, FerroChart as FerroChartInstance, Series } from '@ferrochart/core';
import type { PoolBlock } from '@/lib/pool';

type ChartStyle = 'histogram' | 'area';
type MetricKey = 'credit' | 'providers' | 'interval' | 'reward';

interface ChartPoint {
  time: number;
  height: number;
  value: number;
  status: string;
  providers: number;
  rewardBomx: number;
  creditBomx: number;
  intervalSec: number | null;
  hasRealTime: boolean;
}

type FerroModule = typeof import('@ferrochart/core');

let ferroPromise: Promise<FerroModule> | null = null;

function loadFerro(): Promise<FerroModule> {
  if (!ferroPromise) {
    ferroPromise = (async () => {
      const mod = await import('@ferrochart/core');
      await mod.default({ module_or_path: '/wasm/ferrochart_wasm_bg.wasm' });
      return mod;
    })().catch((err) => {
      ferroPromise = null;
      throw err;
    });
  }
  return ferroPromise;
}

function atomsToBomx(atoms: string | undefined): number {
  if (!atoms || !/^\d+$/.test(atoms)) return 0;
  return Number(BigInt(atoms)) / 1e8;
}

function formatMetric(metric: MetricKey, value: number): string {
  if (metric === 'providers') return `${Math.round(value)} ${Math.round(value) === 1 ? 'provider' : 'providers'}`;
  if (metric === 'interval') return `${value.toFixed(0)} s`;
  return `${value.toFixed(4)} BOMX`;
}

function SvgFallback({ points, style }: { points: ChartPoint[]; style: ChartStyle }) {
  if (points.length === 0) return null;
  const maxVal = Math.max(1e-6, ...points.map((p) => p.value));
  const w = 640;
  const h = 180;
  if (style === 'histogram') {
    const step = w / Math.max(1, points.length);
    const barW = Math.max(2, step * 0.68);
    return (
      <svg className="ferro-fallback-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Pool blocks chart">
        {points.map((p, i) => {
          const barH = Math.max(2, (p.value / maxVal) * (h - 18));
          const x = i * step + (step - barW) / 2;
          return <rect key={p.height} x={x} y={h - barH} width={barW} height={barH} rx="1.5" fill="rgba(232, 182, 90, 0.72)" />;
        })}
      </svg>
    );
  }
  const coords = points
    .map((p, i) => {
      const x = points.length === 1 ? w / 2 : (i * w) / (points.length - 1);
      const y = h - 10 - (p.value / maxVal) * (h - 24);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg className="ferro-fallback-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Pool blocks chart">
      <polygon points={`0,${h} ${coords} ${w},${h}`} fill="rgba(232, 182, 90, 0.16)" />
      <polyline points={coords} fill="none" stroke="#E8B65A" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function PoolBlocksChart({
  blocks,
  highlightAddress,
  loading = false,
  title = 'Pool block distribution',
  subtitle = 'Recent pool blocks credited across active providers',
}: {
  blocks: PoolBlock[];
  highlightAddress?: string;
  loading?: boolean;
  title?: string;
  subtitle?: string;
}) {
  const hasCredit = Boolean(highlightAddress);
  const [metric, setMetric] = useState<MetricKey>(hasCredit ? 'credit' : 'providers');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('histogram');
  const [hovered, setHovered] = useState<ChartPoint | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setMetric((prev) => {
      if (hasCredit && prev === 'providers') return 'credit';
      if (!hasCredit && prev === 'credit') return 'providers';
      return prev;
    });
  }, [hasCredit]);

  const points = useMemo<ChartPoint[]>(() => {
    if (!blocks.length) return [];
    const sorted = [...blocks].sort((a, b) => Number(a.height) - Number(b.height));
    const fallbackBase = Date.now() - sorted.length * 60_000;
    let prevTimeMs = 0;
    let prevRawSec: number | null = null;

    return sorted.map((b, idx) => {
      const rawSec = Number(b.time);
      const hasRealTime = Number.isFinite(rawSec) && rawSec > 1_000_000_000;
      const baseMs = hasRealTime ? rawSec * 1000 : fallbackBase + idx * 60_000;
      const time = baseMs > prevTimeMs ? baseMs : prevTimeMs + 1000;
      prevTimeMs = time;

      const intervalSec = hasRealTime && prevRawSec !== null && rawSec >= prevRawSec ? rawSec - prevRawSec : null;
      if (hasRealTime) prevRawSec = rawSec;

      const rewardBomx = atomsToBomx(b.coinbase_atoms);
      const creditBomx = highlightAddress
        ? atomsToBomx(b.credits.find((c) => c.address === highlightAddress)?.amount_atoms)
        : 0;
      const providers = b.credits.length;
      const value =
        metric === 'credit'
          ? creditBomx
          : metric === 'interval'
            ? (intervalSec ?? 0)
            : metric === 'reward'
              ? rewardBomx
              : providers;

      return {
        time,
        height: Number(b.height),
        value,
        status: b.status,
        providers,
        rewardBomx,
        creditBomx,
        intervalSec,
        hasRealTime,
      };
    });
  }, [blocks, highlightAddress, metric]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<FerroChartInstance | null>(null);
  const seriesRef = useRef<Series | null>(null);
  const pointsRef = useRef<ChartPoint[]>(points);
  pointsRef.current = points;

  const precision = metric === 'credit' || metric === 'reward' ? 4 : 0;
  const accentColor = metric === 'credit' ? '#9bc49a' : '#E8B65A';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let chart: FerroChartInstance | null = null;

    const onCrosshair = (ev: { point: CrosshairPoint | null }) => {
      if (!ev.point) {
        setHovered(null);
        return;
      }
      const list = pointsRef.current;
      if (!list.length) return;
      const idx = Math.max(0, Math.min(list.length - 1, Math.round(ev.point.logicalIndex)));
      setHovered(list[idx]);
    };

    (async () => {
      try {
        const mod = await loadFerro();
        if (cancelled) return;
        chart = await mod.FerroChart.create(canvas, {
          theme: {
            base: 'dark',
            background: '#0e0e0f',
            text: '#97948c',
            grid: '#1d1c1a',
            axisLine: '#29292a',
            crosshair: accentColor,
            crosshairLabelBg: '#1e1d1b',
            crosshairLabelText: '#f3efe6',
            line: accentColor,
            fontSize: 11,
          },
          renderer: 'auto',
          attributionLogo: false,
          touchScroll: 'page',
          grid: { horizontal: true, vertical: false },
          padding: { top: 12, right: 8, bottom: 4, left: 6 },
          crosshairStyle: {
            vertical: true,
            horizontal: true,
            labels: true,
            dot: { radius: 4, color: accentColor },
          },
        });
        if (cancelled) {
          chart.destroy();
          return;
        }
        const series =
          chartStyle === 'histogram'
            ? chart.addSeries('histogram', {
                color: accentColor,
                pricePrecision: precision,
                lastValueVisible: true,
                priceLineVisible: false,
              })
            : chart.addSeries('area', {
                color: accentColor,
                topFill: metric === 'credit' ? 'rgba(155, 196, 154, 0.28)' : 'rgba(232, 182, 90, 0.26)',
                bottomFill: metric === 'credit' ? 'rgba(155, 196, 154, 0.02)' : 'rgba(232, 182, 90, 0.02)',
                lineWidth: 2,
                pricePrecision: precision,
                lastValueVisible: true,
                priceLineVisible: true,
              });
        chartRef.current = chart;
        seriesRef.current = series;
        chart.on('crosshairMove', onCrosshair);
        setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      setReady(false);
      if (chart) {
        try {
          chart.off('crosshairMove', onCrosshair);
          chart.destroy();
        } catch {
          // Ignore teardown errors when context is lost.
        }
      }
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [chartStyle, accentColor, precision, metric]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!ready || !chart || !series || !points.length) return;
    const times = new Float64Array(points.length);
    const values = new Float64Array(points.length);
    for (let i = 0; i < points.length; i += 1) {
      times[i] = points[i].time;
      values[i] = points[i].value;
    }
    series.setData({ time: times, value: values });
    chart.fitContent();
  }, [ready, points]);

  const active = hovered ?? points.at(-1) ?? null;
  const avgVal = points.length ? points.reduce((sum, p) => sum + p.value, 0) / points.length : 0;

  const metricButtons: { key: MetricKey; label: string }[] = hasCredit
    ? [
        { key: 'credit', label: 'Provider credit' },
        { key: 'providers', label: 'Credited providers' },
        { key: 'interval', label: 'Block interval' },
      ]
    : [
        { key: 'providers', label: 'Credited providers' },
        { key: 'interval', label: 'Block interval' },
        { key: 'reward', label: 'Block reward' },
      ];

  return (
    <section className="panel telemetry ferro-panel" aria-label={title}>
      <div className="panel-heading ferro-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="ferro-controls">
          <div className="segmented ferro-segmented" role="group" aria-label="Chart metric">
            {metricButtons.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={metric === item.key}
                onClick={() => setMetric(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="segmented ferro-segmented" role="group" aria-label="Chart style">
            <button
              type="button"
              aria-pressed={chartStyle === 'histogram'}
              onClick={() => setChartStyle('histogram')}
            >
              Histogram
            </button>
            <button
              type="button"
              aria-pressed={chartStyle === 'area'}
              onClick={() => setChartStyle('area')}
            >
              Area
            </button>
          </div>
        </div>
      </div>

      <div className="ferro-summary">
        {active ? (
          <>
            <span>
              <strong>Block #{active.height}</strong> · {formatMetric(metric, active.value)}
            </span>
            <span className="ferro-meta">
              {active.status} · {active.providers} credited · avg {formatMetric(metric, avgVal)} ({points.length} blocks)
            </span>
          </>
        ) : (
          <span>{loading ? 'Loading pool blocks…' : 'No recent pool blocks yet.'}</span>
        )}
      </div>

      <div className="ferro-stage">
        {!points.length ? (
          <div className="ferro-empty">{loading ? 'Reading recent pool blocks…' : 'Waiting for pool blocks.'}</div>
        ) : failed ? (
          <SvgFallback points={points} style={chartStyle} />
        ) : (
          <canvas ref={canvasRef} className="ferro-canvas" aria-label={`${title} (${metric})`} />
        )}
      </div>

      <div className="ferro-footer">
        <span>
          {points.length > 0
            ? `Range: #${points[0].height} → #${points[points.length - 1].height}`
            : 'Read-only pool telemetry'}
        </span>
        <a
          className="ferro-credit"
          href="https://ferrochart.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          FerroChart ↗
        </a>
      </div>
    </section>
  );
}
