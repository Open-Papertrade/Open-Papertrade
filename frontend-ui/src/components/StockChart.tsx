"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Loader2, BarChart3, LineChart, AreaChart } from "lucide-react";
import { stockAPI, HistoricalBar, HistoryCoverage, TimeRange } from "@/lib/api";
import RangeUnavailable, { readableDate } from "@/components/chart/RangeUnavailable";
import { chartColors, onThemeChange, token, type ChartColors } from "@/lib/theme";
import ModelSignal from "@/components/chart/ModelSignal";
import {
  createChart,
  IChartApi,
  ISeriesApi,
  CandlestickData,
  LineData,
  AreaData,
  CandlestickSeries,
  LineSeries,
  AreaSeries,
  ColorType,
  CrosshairMode,
  Time,
  SeriesType,
} from "lightweight-charts";

type ChartType = "candlestick" | "line" | "area";

const TIME_RANGES: TimeRange[] = ["1D", "1W", "1M", "6M", "1Y", "5Y"];

// Every colour the chart draws comes from the design tokens (src/lib/theme.ts), so the
// same chart reads in dark and light mode. These are re-applied when html.light flips.
const chromeColors = (c: ChartColors) => ({
  layout: { textColor: c.muted },
  grid: { vertLines: { color: c.rule }, horzLines: { color: c.rule } },
  crosshair: {
    vertLine: { color: c.muted, labelBackgroundColor: c.ruleStrong },
    horzLine: { color: c.muted, labelBackgroundColor: c.ruleStrong },
  },
});

const candleColors = (c: ChartColors) => ({
  upColor: c.up,
  downColor: c.down,
  borderUpColor: c.up,
  borderDownColor: c.down,
  wickUpColor: c.up,
  wickDownColor: c.down,
});

const lineColors = (c: ChartColors) => ({
  color: c.accent,
  crosshairMarkerBackgroundColor: c.accent,
});

const areaColors = (c: ChartColors) => ({
  topColor: c.accentArea,
  bottomColor: c.accentFade,
  lineColor: c.accent,
  crosshairMarkerBackgroundColor: c.accent,
});

interface StockChartProps {
  symbol: string;
  /** Called when Buy or Sell is picked from the connected model's chances on the chart. */
  onPickSide?: (side: "BUY" | "SELL") => void;
}

export default function StockChart({ symbol, onPickSide }: StockChartProps) {
  const [timeRange, setTimeRange] = useState<TimeRange>("1M");
  const [chartType, setChartType] = useState<ChartType>("candlestick");
  const [bars, setBars] = useState<HistoricalBar[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [uncovered, setUncovered] = useState<{ coverage: HistoryCoverage; bars: HistoricalBar[] } | null>(null);
  const [partialSince, setPartialSince] = useState<string | null>(null);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);

  // Fetch data — clear bars immediately so stale data doesn't render
  // with a new timeRange (which would cause a format mismatch → NaN times).
  const fetchHistory = useCallback(async () => {
    setBars([]);
    setLoadFailed(false);
    setUncovered(null);
    setPartialSince(null);
    setIsLoading(true);
    try {
      const result = await stockAPI.getHistory(symbol, timeRange);
      if (result.success && result.coverage && !result.coverage.complete && result.bars.length > 0) {
        // The prices start after the range does: say so rather than stretch them across it.
        setUncovered({ coverage: result.coverage, bars: result.bars });
      } else if (result.success) {
        setBars(result.bars);
      } else {
        setLoadFailed(true);
      }
    } catch (error) {
      console.error("Failed to fetch history:", error);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [symbol, timeRange]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Render chart
  useEffect(() => {
    if (!chartContainerRef.current || bars.length === 0) return;

    // Clean up previous chart
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
      seriesRef.current = null;
    }

    const container = chartContainerRef.current;

    // Detect format from the data itself (not timeRange) to avoid stale-state mismatches.
    // Intraday bars have pure-digit Unix timestamps; daily bars have "YYYY-MM-DD" strings.
    const isIntraday = bars.length > 0 && /^\d+$/.test(bars[0].time);

    const colors = chartColors();

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 420,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: colors.muted,
        fontFamily: token("--font-body") || getComputedStyle(container).fontFamily,
        fontSize: 12,
      },
      grid: {
        vertLines: { color: colors.rule },
        horzLines: { color: colors.rule },
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: { color: colors.muted, width: 1, style: 2, labelBackgroundColor: colors.ruleStrong },
        horzLine: { color: colors.muted, width: 1, style: 2, labelBackgroundColor: colors.ruleStrong },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: isIntraday,
        secondsVisible: false,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { mouseWheel: true, pinch: true },
    });

    chartRef.current = chart;

    const formatTime = (bar: HistoricalBar): Time => {
      if (isIntraday) {
        return Number(bar.time) as Time;
      }
      return bar.time as Time;
    };

    // Recolours the series in place; set per chart type below.
    let recolorSeries: (c: ChartColors) => void;

    if (chartType === "candlestick") {
      const series = chart.addSeries(CandlestickSeries, candleColors(colors));
      const data: CandlestickData[] = bars.map((bar) => ({
        time: formatTime(bar),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
      series.setData(data);
      seriesRef.current = series;
      recolorSeries = (c) => series.applyOptions(candleColors(c));
    } else if (chartType === "line") {
      const series = chart.addSeries(LineSeries, {
        ...lineColors(colors),
        lineWidth: 2,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 4,
      });
      const data: LineData[] = bars.map((bar) => ({
        time: formatTime(bar),
        value: bar.close,
      }));
      series.setData(data);
      seriesRef.current = series;
      recolorSeries = (c) => series.applyOptions(lineColors(c));
    } else {
      const series = chart.addSeries(AreaSeries, {
        ...areaColors(colors),
        lineWidth: 2,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 4,
      });
      const data: AreaData[] = bars.map((bar) => ({
        time: formatTime(bar),
        value: bar.close,
      }));
      series.setData(data);
      seriesRef.current = series;
      recolorSeries = (c) => series.applyOptions(areaColors(c));
    }

    chart.timeScale().fitContent();

    // Theme flip: re-read the tokens and recolour without rebuilding, so zoom and scroll survive.
    const stopThemeWatch = onThemeChange(() => {
      const next = chartColors();
      chart.applyOptions(chromeColors(next));
      recolorSeries(next);
    });

    // Responsive resize
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width } = entry.contentRect;
        chart.applyOptions({ width });
      }
    });
    resizeObserver.observe(container);

    return () => {
      stopThemeWatch();
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [bars, chartType]);

  return (
    <div className="panel overflow-hidden shrink-0">
      {/* Header */}
      <div className="panel-head flex-wrap gap-y-2">
        {/* Time range buttons */}
        <div className="seg" role="group" aria-label="Time range">
          {TIME_RANGES.map((range) => (
            <button
              type="button"
              key={range}
              onClick={() => setTimeRange(range)}
              aria-pressed={timeRange === range}
              className={`seg-item px-2 sm:px-3 tabular-nums focus-visible:z-10 ${timeRange === range ? "is-active" : ""}`}
            >
              {range}
            </button>
          ))}
        </div>

        {/* Chart type toggle */}
        <div className="seg ml-auto" role="group" aria-label="Chart type">
          <button
            type="button"
            onClick={() => setChartType("candlestick")}
            title="Candlestick"
            aria-label="Candlestick"
            aria-pressed={chartType === "candlestick"}
            className={`seg-item px-1.5 sm:px-2 focus-visible:z-10 ${chartType === "candlestick" ? "is-active" : ""}`}
          >
            <BarChart3 size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setChartType("line")}
            title="Line"
            aria-label="Line"
            aria-pressed={chartType === "line"}
            className={`seg-item px-1.5 sm:px-2 focus-visible:z-10 ${chartType === "line" ? "is-active" : ""}`}
          >
            <LineChart size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setChartType("area")}
            title="Area"
            aria-label="Area"
            aria-pressed={chartType === "area"}
            className={`seg-item px-1.5 sm:px-2 focus-visible:z-10 ${chartType === "area" ? "is-active" : ""}`}
          >
            <AreaChart size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Chart area */}
      <div className="relative" style={{ height: 420 }}>
        <ModelSignal symbol={symbol} onPick={onPickSide} />
        {partialSince && bars.length > 0 && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-10 tag pointer-events-none">
            Prices since {readableDate(partialSince)}
          </div>
        )}
        {isLoading && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center bg-paper-2/80"
            role="status"
            aria-label="Loading chart"
          >
            <Loader2 size={24} aria-hidden="true" className="text-muted animate-spin motion-reduce:animate-none" />
          </div>
        )}
        {!isLoading && bars.length === 0 && uncovered ? (
          <RangeUnavailable
            symbol={symbol}
            range={timeRange}
            coverage={uncovered.coverage}
            onPickRange={setTimeRange}
            onShowAnyway={() => {
              setPartialSince(uncovered.coverage.firstDate ?? uncovered.bars[0]?.time ?? null);
              setBars(uncovered.bars);
            }}
          />
        ) : !isLoading && bars.length === 0 ? (
          <div className="empty h-full justify-center" role={loadFailed ? "alert" : undefined}>
            <LineChart size={22} aria-hidden="true" className="text-muted" />
            {loadFailed ? (
              <>
                <span>The chart for {symbol} didn&apos;t load.</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={fetchHistory}>Try again</button>
              </>
            ) : (
              <span>No price history for {symbol} in this range</span>
            )}
          </div>
        ) : (
          <div
            ref={chartContainerRef}
            role="img"
            aria-label={`${symbol} price chart, ${timeRange}`}
            className="w-full h-full"
          />
        )}
      </div>
    </div>
  );
}
