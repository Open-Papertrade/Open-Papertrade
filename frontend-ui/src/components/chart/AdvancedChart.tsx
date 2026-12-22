"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  createChart,
  IChartApi,
  ISeriesApi,
  SeriesType,
  Time,
  CandlestickData,
  BarData,
  LineData,
  AreaData,
  HistogramData,
  ColorType,
  CrosshairMode,
  CandlestickSeries,
  BarSeries,
  LineSeries,
  AreaSeries,
  HistogramSeries,
  MouseEventParams,
  LineStyle,
  IPriceLine,
  SeriesMarker,
  createSeriesMarkers,
  ISeriesMarkersPluginApi,
  ChartOptions,
  DeepPartial,
} from "lightweight-charts";
import { ChartColors, chartColors, color, useChartColors } from "@/lib/theme";
import {
  BarChart3,
  CandlestickChart,
  LineChart,
  AreaChart,
  Mountain,
  TrendingUp,
  Minus,
  Square,
  Activity,
  Type,
  MousePointer2,
  Trash2,
  Eye,
  EyeOff,
  ChevronDown,
  Loader2,
  Camera,
  Play,
  GitCompare,
  Bell,
  Scan,
  Newspaper,
  BarChartHorizontal,
  X,
  Plus,
  Target,
  ArrowRight,
} from "lucide-react";
import Link from "next/link";
import { stockAPI, userAPI, HistoricalBar, TimeRange, PriceAlert, NewsArticle } from "@/lib/api";
import { detectPatterns, DetectedPattern } from "@/lib/patterns";
import ReplayControls from "./ReplayControls";
import VolumeProfile from "./VolumeProfile";
import {
  sma,
  ema,
  bollinger,
  vwap,
  rsi,
  macd,
  stochastic,
  atr,
  obv,
  toHeikinAshi,
  Bar as IndicatorBar,
} from "@/lib/indicators";
import { INDICATOR_CATALOG, IndicatorId, ChartMode, Drawing, DrawingTool, resolveColor } from "./types";
import DrawingCanvas from "./DrawingCanvas";
import ModelSignal from "./ModelSignal";

const TIME_RANGES: TimeRange[] = ["1D", "1W", "1M", "6M", "1Y", "5Y"];

const CHART_MODES: { id: ChartMode; icon: typeof BarChart3; label: string }[] = [
  { id: "candlestick", icon: CandlestickChart, label: "Candles" },
  { id: "bar", icon: BarChart3, label: "OHLC Bars" },
  { id: "line", icon: LineChart, label: "Line" },
  { id: "area", icon: AreaChart, label: "Area" },
  { id: "heikinAshi", icon: Mountain, label: "Heikin-Ashi" },
];

const DRAWING_TOOLS: { id: DrawingTool; icon: typeof MousePointer2; label: string }[] = [
  { id: "cursor", icon: MousePointer2, label: "Cursor" },
  { id: "trendline", icon: TrendingUp, label: "Trendline" },
  { id: "horizontalLine", icon: Minus, label: "Horizontal Line" },
  { id: "rectangle", icon: Square, label: "Rectangle" },
  { id: "fibonacci", icon: Activity, label: "Fibonacci" },
  { id: "text", icon: Type, label: "Text Note" },
];

interface AdvancedChartProps {
  symbol: string;
  symbolName?: string;
  initialState?: Partial<{
    timeframe: TimeRange;
    mode: ChartMode;
    indicators: IndicatorId[];
    drawings: Drawing[];
    logScale: boolean;
    compareSymbols: string[];
    showVolumeProfile: boolean;
    showNews: boolean;
  }>;
  onStateChange?: (state: {
    timeframe: TimeRange;
    mode: ChartMode;
    indicators: IndicatorId[];
    drawings: Drawing[];
    logScale: boolean;
    compareSymbols: string[];
    showVolumeProfile: boolean;
    showNews: boolean;
  }) => void;
  height?: number;
}

// Token names for the compare overlays. They take the series ramp from its far end, so the first
// symbols compared do not share a colour with MA20 and MA50, the overlays that are on by default.
const COMPARE_COLORS = ["series-6", "series-5", "series-4", "series-3", "series-2"];
const REPLAY_BAR_HEIGHT = 56;

/** The chart's own colours for the current mode: axis text, pane rules, gridlines, crosshair. */
function chartThemeOptions(c: ChartColors): DeepPartial<ChartOptions> {
  return {
    layout: {
      textColor: c.muted,
      panes: { separatorColor: c.rule, separatorHoverColor: c.ruleStrong },
    },
    grid: {
      vertLines: { color: c.rule },
      horzLines: { color: c.rule },
    },
    crosshair: {
      vertLine: { color: c.ruleStrong, labelBackgroundColor: c.ruleStrong },
      horzLine: { color: c.ruleStrong, labelBackgroundColor: c.ruleStrong },
    },
  };
}

/**
 * Colours the price series. Candles and bars take up/down; the line and area modes draw the price
 * in ink, which keeps it apart from the MA20 overlay (series-1 is the accent's own hue).
 */
function applyMainSeriesColors(series: ISeriesApi<SeriesType>, mode: ChartMode, c: ChartColors) {
  if (mode === "candlestick" || mode === "heikinAshi") {
    (series as ISeriesApi<"Candlestick">).applyOptions({
      upColor: c.up,
      downColor: c.down,
      borderUpColor: c.up,
      borderDownColor: c.down,
      wickUpColor: c.up,
      wickDownColor: c.down,
    });
  } else if (mode === "bar") {
    (series as ISeriesApi<"Bar">).applyOptions({ upColor: c.up, downColor: c.down });
  } else if (mode === "line") {
    (series as ISeriesApi<"Line">).applyOptions({ color: c.ink });
  } else {
    (series as ISeriesApi<"Area">).applyOptions({
      lineColor: c.ink,
      topColor: color("ink", 0.16),
      bottomColor: color("ink", 0.01),
    });
  }
}

export default function AdvancedChart({
  symbol,
  symbolName,
  initialState,
  onStateChange,
  height = 640,
}: AdvancedChartProps) {
  const [timeframe, setTimeframe] = useState<TimeRange>(initialState?.timeframe ?? "1M");
  const [mode, setMode] = useState<ChartMode>(initialState?.mode ?? "candlestick");
  const [logScale, setLogScale] = useState<boolean>(initialState?.logScale ?? false);
  const [activeIndicators, setActiveIndicators] = useState<Set<IndicatorId>>(
    new Set(initialState?.indicators ?? ["ma20", "ma50", "volume"])
  );
  const [drawings, setDrawings] = useState<Drawing[]>(initialState?.drawings ?? []);
  const [activeTool, setActiveTool] = useState<DrawingTool>("cursor");
  const [bars, setBars] = useState<HistoricalBar[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showIndicatorMenu, setShowIndicatorMenu] = useState(false);
  const [hoverOHLC, setHoverOHLC] = useState<{
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    time: string;
  } | null>(null);

  // Phase 2/3/4 state
  const [replayActive, setReplayActive] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [compareSymbols, setCompareSymbols] = useState<string[]>(initialState?.compareSymbols ?? []);
  const [showCompareMenu, setShowCompareMenu] = useState(false);
  const [compareInput, setCompareInput] = useState("");
  const [compareBars, setCompareBars] = useState<Record<string, HistoricalBar[]>>({});
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [patterns, setPatterns] = useState<DetectedPattern[]>([]);
  const [showPatterns, setShowPatterns] = useState(false);
  const [showVolumeProfile, setShowVolumeProfile] = useState(initialState?.showVolumeProfile ?? false);
  const [showNews, setShowNews] = useState(initialState?.showNews ?? false);
  const [newsArticles, setNewsArticles] = useState<NewsArticle[]>([]);
  const [indicatorValues, setIndicatorValues] = useState<Record<string, number | null>>({});

  // The theme's chart palette; a new object each time html.light flips, which the colour
  // effects below take as their cue to re-apply every chart, series and marker colour.
  const themeColors = useChartColors();

  // Shrink the chart area when the replay bar is visible so the whole card
  // keeps its total height constant and the replay controls don't get clipped.
  const chartHeight = replayActive ? Math.max(200, height - REPLAY_BAR_HEIGHT) : height;

  const containerRef = useRef<HTMLDivElement>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const indicatorSeriesRef = useRef<Map<string, ISeriesApi<SeriesType>>>(new Map());
  const horizontalLineRefs = useRef<Map<string, IPriceLine>>(new Map());
  const compareSeriesRef = useRef<Map<string, ISeriesApi<SeriesType>>>(new Map());
  const alertLineRefs = useRef<Map<string, IPriceLine>>(new Map());
  const patternSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  // Notify parent on state change
  useEffect(() => {
    onStateChange?.({
      timeframe,
      mode,
      indicators: Array.from(activeIndicators),
      drawings,
      logScale,
      compareSymbols,
      showVolumeProfile,
      showNews,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframe, mode, activeIndicators, drawings, logScale, compareSymbols, showVolumeProfile, showNews]);

  // Fetch bars
  useEffect(() => {
    let cancelled = false;
    setBars([]);
    setIsLoading(true);
    stockAPI
      .getHistory(symbol, timeframe)
      .then((res) => {
        if (!cancelled && res.success) setBars(res.bars);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe]);

  // Normalise bars into indicator-ready form
  const normalisedBars: IndicatorBar[] = useMemo(
    () =>
      bars.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      })),
    [bars]
  );

  // When replay is active, slice bars up to the current index
  const effectiveBars = useMemo(
    () => (replayActive ? normalisedBars.slice(0, replayIndex + 1) : normalisedBars),
    [normalisedBars, replayActive, replayIndex]
  );

  const displayBars = useMemo(
    () => (mode === "heikinAshi" ? toHeikinAshi(effectiveBars) : effectiveBars),
    [effectiveBars, mode]
  );

  const isIntraday = useMemo(
    () => bars.length > 0 && /^\d+$/.test(bars[0].time),
    [bars]
  );

  const formatTime = useCallback(
    (time: string | number): Time => {
      return isIntraday ? (Number(time) as Time) : (String(time) as Time);
    },
    [isIntraday]
  );

  // --- Chart creation + main series ---
  // Rebuilds only when mode or height change, NOT when bars change.
  // This keeps replay/data updates cheap and avoids disposing series that
  // other effects (alerts, compare, patterns) hold references to.
  useEffect(() => {
    if (!chartContainerRef.current) return;
    const container = chartContainerRef.current;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        // The app's body face, as the page has resolved it
        fontFamily: getComputedStyle(container).fontFamily,
        fontSize: 12,
        panes: {
          enableResize: true,
        },
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: { width: 1, style: LineStyle.Dashed },
        horzLine: { width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
        mode: logScale ? 1 : 0,
      },
      timeScale: {
        borderVisible: false,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    // Colours are read from the theme now; the theme effect below re-applies them on a flip.
    const palette = chartColors();
    chart.applyOptions(chartThemeOptions(palette));

    let main: ISeriesApi<SeriesType>;
    if (mode === "candlestick" || mode === "heikinAshi") {
      main = chart.addSeries(CandlestickSeries);
    } else if (mode === "bar") {
      main = chart.addSeries(BarSeries);
    } else if (mode === "line") {
      main = chart.addSeries(LineSeries, { lineWidth: 2 });
    } else {
      main = chart.addSeries(AreaSeries, { lineWidth: 2 });
    }
    applyMainSeriesColors(main, mode, palette);
    mainSeriesRef.current = main;

    // Crosshair readout. Uses refs so it always reads the latest data.
    const crosshairHandler = (param: MouseEventParams) => {
      if (!param.time || !param.seriesData) {
        setHoverOHLC(null);
        setIndicatorValues({});
        return;
      }
      const mainData = param.seriesData.get(main);
      if (mainData && "close" in mainData) {
        const bar = mainData as CandlestickData;
        setHoverOHLC({
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: 0,
          time: String(param.time),
        });
      } else if (mainData && "value" in mainData) {
        const ld = mainData as LineData;
        setHoverOHLC({
          open: ld.value,
          high: ld.value,
          low: ld.value,
          close: ld.value,
          volume: 0,
          time: String(param.time),
        });
      }

      const vals: Record<string, number | null> = {};
      indicatorSeriesRef.current.forEach((series, key) => {
        const d = param.seriesData.get(series) as { value?: number } | undefined;
        vals[key] = d && typeof d.value === "number" ? d.value : null;
      });
      setIndicatorValues(vals);
    };
    chart.subscribeCrosshairMove(crosshairHandler);

    const ro = new ResizeObserver((entries) => {
      for (const e of entries) chart.applyOptions({ width: e.contentRect.width });
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      try {
        chart.unsubscribeCrosshairMove(crosshairHandler);
      } catch {
        /* already disposed */
      }
      try {
        chart.remove();
      } catch {
        /* already removed */
      }
      chartRef.current = null;
      mainSeriesRef.current = null;
      indicatorSeriesRef.current.clear();
      horizontalLineRefs.current.clear();
      compareSeriesRef.current.clear();
      alertLineRefs.current.clear();
      markersPluginRef.current = null;
      patternSeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, chartHeight]);

  // --- Theme: re-colour the chart and the price series in place when html.light flips ---
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!themeColors || !chart || !main) return;
    chart.applyOptions(chartThemeOptions(themeColors));
    applyMainSeriesColors(main, mode, themeColors);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeColors]);

  // --- Data update: push new bars to the existing main series ---
  useEffect(() => {
    const main = mainSeriesRef.current;
    const chart = chartRef.current;
    if (!main || !chart || displayBars.length === 0) return;

    if (mode === "candlestick" || mode === "heikinAshi") {
      (main as ISeriesApi<"Candlestick">).setData(
        displayBars.map((b) => ({
          time: formatTime(b.time),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })) as CandlestickData[]
      );
    } else if (mode === "bar") {
      (main as ISeriesApi<"Bar">).setData(
        displayBars.map((b) => ({
          time: formatTime(b.time),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })) as BarData[]
      );
    } else if (mode === "line") {
      (main as ISeriesApi<"Line">).setData(
        displayBars.map((b) => ({
          time: formatTime(b.time),
          value: b.close,
        })) as LineData[]
      );
    } else {
      (main as ISeriesApi<"Area">).setData(
        displayBars.map((b) => ({
          time: formatTime(b.time),
          value: b.close,
        })) as AreaData[]
      );
    }

    chart.applyOptions({ timeScale: { timeVisible: isIntraday, secondsVisible: false } });
  }, [displayBars, mode, formatTime, isIntraday]);

  // Apply log/linear scale change without full re-init
  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.priceScale("right").applyOptions({ mode: logScale ? 1 : 0 });
  }, [logScale]);

  // Manage indicator series
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !mainSeriesRef.current || normalisedBars.length === 0) return;

    // Only render indicators that have enough bars to compute
    const renderableIndicators = new Set<IndicatorId>();
    activeIndicators.forEach((id) => {
      if (normalisedBars.length >= INDICATOR_CATALOG[id].minBars) {
        renderableIndicators.add(id);
      }
    });

    // Remove series no longer active (or no longer renderable)
    const activeKeys = new Set<string>();
    renderableIndicators.forEach((id) => {
      const meta = INDICATOR_CATALOG[id];
      // Some indicators add multiple series (bollinger = 3, macd = 2 lines + histogram, etc.)
      if (meta.id === "bollinger") {
        activeKeys.add("bollinger:upper");
        activeKeys.add("bollinger:middle");
        activeKeys.add("bollinger:lower");
      } else if (meta.id === "macd") {
        activeKeys.add("macd:line");
        activeKeys.add("macd:signal");
        activeKeys.add("macd:hist");
      } else if (meta.id === "stochastic") {
        activeKeys.add("stochastic:k");
        activeKeys.add("stochastic:d");
      } else {
        activeKeys.add(meta.id);
      }
    });

    // Remove stale series
    indicatorSeriesRef.current.forEach((series, key) => {
      if (!activeKeys.has(key)) {
        try {
          chart.removeSeries(series);
        } catch {
          /* ignore */
        }
        indicatorSeriesRef.current.delete(key);
      }
    });

    // Track pane indices — one per sub indicator group
    const subPanes = {
      volume: 1,
      rsi: 2,
      macd: 3,
      stochastic: 4,
      atr: 5,
      obv: 6,
    };
    // Calculate which sub-pane indicators are active so we can pack panes tightly
    const activeSubOrder: string[] = [];
    (["volume", "rsi", "macd", "stochastic", "atr", "obv"] as const).forEach((k) => {
      if (renderableIndicators.has(k)) activeSubOrder.push(k);
    });
    const paneIndex = (key: keyof typeof subPanes) => activeSubOrder.indexOf(key) + 1;

    // Line colours arrive as theme token names and are resolved here, on every run, so a
    // theme flip re-applies them to the existing series through applyOptions below.
    const addOrUpdateLine = (
      key: string,
      data: { time: Time; value: number }[],
      colorToken: string,
      paneIdx = 0,
      lineWidth = 1.5
    ) => {
      const lineColor = color(colorToken);
      let series = indicatorSeriesRef.current.get(key);
      if (!series) {
        series = chart.addSeries(LineSeries, { color: lineColor, lineWidth: lineWidth as 1 | 2 | 3 | 4, priceLineVisible: false, lastValueVisible: false }, paneIdx);
        indicatorSeriesRef.current.set(key, series);
      } else {
        series.applyOptions({ color: lineColor, lineWidth: lineWidth as 1 | 2 | 3 | 4 });
      }
      (series as ISeriesApi<"Line">).setData(data as LineData[]);
    };

    // Signed bars (volume, the MACD histogram) take up/down, faded; resolved once per run.
    const volumeUp = color("up", 0.5);
    const volumeDown = color("down", 0.5);
    const histogramUp = color("up", 0.6);
    const histogramDown = color("down", 0.6);

    const addOrUpdateHistogram = (
      key: string,
      data: HistogramData[],
      paneIdx = 0
    ) => {
      let series = indicatorSeriesRef.current.get(key);
      if (!series) {
        series = chart.addSeries(
          HistogramSeries,
          { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "volume" } },
          paneIdx
        );
        indicatorSeriesRef.current.set(key, series);
      }
      (series as ISeriesApi<"Histogram">).setData(data);
    };

    // Overlays
    if (renderableIndicators.has("ma20")) {
      addOrUpdateLine(
        "ma20",
        sma(effectiveBars, 20).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.ma20.color
      );
    }
    if (renderableIndicators.has("ma50")) {
      addOrUpdateLine(
        "ma50",
        sma(effectiveBars, 50).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.ma50.color
      );
    }
    if (renderableIndicators.has("ma200")) {
      addOrUpdateLine(
        "ma200",
        sma(effectiveBars, 200).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.ma200.color
      );
    }
    if (renderableIndicators.has("ema9")) {
      addOrUpdateLine(
        "ema9",
        ema(effectiveBars, 9).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.ema9.color
      );
    }
    if (renderableIndicators.has("ema21")) {
      addOrUpdateLine(
        "ema21",
        ema(effectiveBars, 21).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.ema21.color
      );
    }
    if (renderableIndicators.has("bollinger")) {
      const b = bollinger(effectiveBars);
      addOrUpdateLine(
        "bollinger:upper",
        b.map((p) => ({ time: formatTime(p.time), value: p.upper })),
        INDICATOR_CATALOG.bollinger.color,
        0,
        1
      );
      addOrUpdateLine(
        "bollinger:middle",
        b.map((p) => ({ time: formatTime(p.time), value: p.middle })),
        INDICATOR_CATALOG.bollinger.color,
        0,
        1
      );
      addOrUpdateLine(
        "bollinger:lower",
        b.map((p) => ({ time: formatTime(p.time), value: p.lower })),
        INDICATOR_CATALOG.bollinger.color,
        0,
        1
      );
    }
    if (renderableIndicators.has("vwap")) {
      addOrUpdateLine(
        "vwap",
        vwap(effectiveBars).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.vwap.color
      );
    }

    // Sub-pane indicators
    if (renderableIndicators.has("volume")) {
      const data: HistogramData[] = normalisedBars.map((b) => ({
        time: formatTime(b.time),
        value: b.volume,
        color: b.close >= b.open ? volumeUp : volumeDown,
      }));
      addOrUpdateHistogram("volume", data, paneIndex("volume"));
    }
    if (renderableIndicators.has("rsi")) {
      addOrUpdateLine(
        "rsi",
        rsi(effectiveBars).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.rsi.color,
        paneIndex("rsi")
      );
    }
    if (renderableIndicators.has("macd")) {
      const m = macd(effectiveBars);
      addOrUpdateLine(
        "macd:line",
        m.map((p) => ({ time: formatTime(p.time), value: p.macd })),
        "series-1",
        paneIndex("macd")
      );
      addOrUpdateLine(
        "macd:signal",
        m.map((p) => ({ time: formatTime(p.time), value: p.signal })),
        "series-2",
        paneIndex("macd")
      );
      const histData: HistogramData[] = m.map((p) => ({
        time: formatTime(p.time),
        value: p.histogram,
        color: p.histogram >= 0 ? histogramUp : histogramDown,
      }));
      addOrUpdateHistogram("macd:hist", histData, paneIndex("macd"));
    }
    if (renderableIndicators.has("stochastic")) {
      const s = stochastic(effectiveBars);
      addOrUpdateLine(
        "stochastic:k",
        s.map((p) => ({ time: formatTime(p.time), value: p.k })),
        "series-1",
        paneIndex("stochastic")
      );
      addOrUpdateLine(
        "stochastic:d",
        s.map((p) => ({ time: formatTime(p.time), value: p.d })),
        "series-2",
        paneIndex("stochastic")
      );
    }
    if (renderableIndicators.has("atr")) {
      addOrUpdateLine(
        "atr",
        atr(effectiveBars).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.atr.color,
        paneIndex("atr")
      );
    }
    if (renderableIndicators.has("obv")) {
      addOrUpdateLine(
        "obv",
        obv(effectiveBars).map((p) => ({ time: formatTime(p.time), value: p.value })),
        INDICATOR_CATALOG.obv.color,
        paneIndex("obv")
      );
    }
  }, [activeIndicators, effectiveBars, formatTime, mode, themeColors]);

  // Manage horizontal line drawings via createPriceLine (native)
  useEffect(() => {
    const main = mainSeriesRef.current;
    if (!main) return;

    const activeHorizontalIds = new Set(
      drawings.filter((d) => d.tool === "horizontalLine").map((d) => d.id)
    );
    horizontalLineRefs.current.forEach((line, id) => {
      if (!activeHorizontalIds.has(id)) {
        try {
          main.removePriceLine(line);
        } catch {
          /* ignore */
        }
        horizontalLineRefs.current.delete(id);
      }
    });

    drawings.forEach((d) => {
      if (d.tool !== "horizontalLine") return;
      const lineColor = resolveColor(d.color);
      const existing = horizontalLineRefs.current.get(d.id);
      if (existing) {
        // Already drawn: only its colour can have changed (a theme flip)
        existing.applyOptions({ color: lineColor });
        return;
      }
      const line = main.createPriceLine({
        price: d.price,
        color: lineColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: d.price.toFixed(2),
      });
      horizontalLineRefs.current.set(d.id, line);
    });
  }, [drawings, themeColors]);

  // --- Phase 2: Compare symbols — fetch bars for each ---
  useEffect(() => {
    let cancelled = false;
    compareSymbols.forEach((sym) => {
      if (compareBars[sym]) return;
      stockAPI
        .getHistory(sym, timeframe)
        .then((res) => {
          if (!cancelled && res.success) {
            setCompareBars((prev) => ({ ...prev, [sym]: res.bars }));
          }
        })
        .catch(() => {});
    });
    // Drop stale
    setCompareBars((prev) => {
      const next: Record<string, HistoricalBar[]> = {};
      compareSymbols.forEach((s) => {
        if (prev[s]) next[s] = prev[s];
      });
      return next;
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareSymbols, timeframe]);

  // Render compare series as normalised % change overlays on the main pane
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main || bars.length === 0) return;

    const basePrice = bars[0].close;

    // Remove stale series
    compareSeriesRef.current.forEach((series, sym) => {
      if (!compareSymbols.includes(sym)) {
        try {
          chart.removeSeries(series);
        } catch {
          /* ignore */
        }
        compareSeriesRef.current.delete(sym);
      }
    });

    compareSymbols.forEach((sym, i) => {
      const symBars = compareBars[sym];
      if (!symBars || symBars.length === 0) return;

      // Project compare % onto primary symbol's price for visual overlay
      const compareBase = symBars[0].close;
      const lineColor = color(COMPARE_COLORS[i % COMPARE_COLORS.length]);

      let series = compareSeriesRef.current.get(sym);
      if (!series) {
        series = chart.addSeries(LineSeries, {
          color: lineColor,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          title: sym,
        });
        compareSeriesRef.current.set(sym, series);
      } else {
        // Re-colour in place: after a theme flip, or when a removal moves this symbol up the list
        series.applyOptions({ color: lineColor });
      }

      const data: LineData[] = symBars.map((b) => {
        const pct = (b.close - compareBase) / compareBase;
        return {
          time: formatTime(b.time),
          value: basePrice * (1 + pct),
        };
      });
      (series as ISeriesApi<"Line">).setData(data);
    });
  }, [compareSymbols, compareBars, bars, formatTime, themeColors]);

  // --- Phase 2: Alerts — fetch & render ---
  const fetchAlerts = useCallback(async () => {
    try {
      const list = await userAPI.getAlerts();
      setAlerts(list.filter((a) => a.symbol === symbol));
    } catch {
      /* ignore */
    }
  }, [symbol]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    const main = mainSeriesRef.current;
    if (!main) return;

    const activeIds = new Set(alerts.map((a) => a.id));
    alertLineRefs.current.forEach((line, id) => {
      if (!activeIds.has(id)) {
        try {
          main.removePriceLine(line);
        } catch {
          /* ignore */
        }
        alertLineRefs.current.delete(id);
      }
    });

    // An armed alert is a state, not a signed figure, so its line takes warn; the title
    // already says which way it triggers.
    const alertColor = color("warn");
    alerts.forEach((a) => {
      const existing = alertLineRefs.current.get(a.id);
      if (existing) {
        existing.applyOptions({ color: alertColor });
        return;
      }
      const line = main.createPriceLine({
        price: Number(a.targetPrice),
        color: alertColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `Alert ${a.condition} ${Number(a.targetPrice).toFixed(2)}`,
      });
      alertLineRefs.current.set(a.id, line);
    });
  }, [alerts, themeColors]);

  const handleCreateAlert = async () => {
    const last = bars[bars.length - 1]?.close;
    if (!last) return;
    const priceStr = prompt(`Create price alert for ${symbol}: target price?`, last.toFixed(2));
    if (!priceStr) return;
    const target = parseFloat(priceStr);
    if (!isFinite(target)) return;
    const condition = target > last ? "above" : "below";
    try {
      await userAPI.createAlert({ symbol, condition, targetPrice: target });
      await fetchAlerts();
    } catch (e) {
      alert(`Failed to create alert: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  // --- Phase 3: Pattern detection ---
  // Clicking the Patterns button toggles the panel. Re-scan runs detection manually.
  const togglePatterns = () => {
    setShowPatterns((v) => !v);
  };

  const rescanPatterns = () => {
    setPatterns(detectPatterns(effectiveBars));
  };

  // Auto-detect whenever the panel opens or the underlying bars change
  useEffect(() => {
    if (!showPatterns) return;
    setPatterns(detectPatterns(effectiveBars));
  }, [showPatterns, effectiveBars]);

  // Render detected patterns as shaded rectangles using markers on pivot points
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main) return;

    // Remove prior markers plugin
    if (markersPluginRef.current) {
      try {
        markersPluginRef.current.detach();
      } catch {
        /* ignore */
      }
      markersPluginRef.current = null;
    }

    const markers: SeriesMarker<Time>[] = [];

    // Marker colours for the current mode: a pattern's bias is signed (up/down, muted when
    // neutral); news is an event, not a direction, so it stays neutral.
    const palette = themeColors ?? chartColors();

    // Pattern markers
    if (showPatterns && patterns.length > 0) {
      patterns.forEach((p) => {
        p.points.forEach((idx, i) => {
          const bar = effectiveBars[idx];
          if (!bar) return;
          markers.push({
            time: formatTime(bar.time),
            position: p.bias === "bullish" ? "belowBar" : p.bias === "bearish" ? "aboveBar" : "inBar",
            color: p.bias === "bullish" ? palette.up : p.bias === "bearish" ? palette.down : palette.muted,
            shape: i === Math.floor(p.points.length / 2) ? "arrowUp" : "circle",
            text: i === 0 ? p.label : "",
            size: i === Math.floor(p.points.length / 2) ? 2 : 1,
          });
        });
      });
    }

    // News markers
    if (showNews && newsArticles.length > 0) {
      newsArticles.forEach((article) => {
        const articleDate = new Date(article.publishedAt);
        // Find closest bar
        let closest: IndicatorBar | null = null;
        let closestDiff = Infinity;
        for (const b of effectiveBars) {
          const barDate = typeof b.time === "string"
            ? new Date(b.time)
            : new Date(Number(b.time) * 1000);
          const diff = Math.abs(barDate.getTime() - articleDate.getTime());
          if (diff < closestDiff) {
            closestDiff = diff;
            closest = b;
          }
        }
        if (closest && closestDiff < 1000 * 60 * 60 * 24 * 3) {
          markers.push({
            time: formatTime(closest.time),
            position: "aboveBar",
            color: palette.ink2,
            shape: "square",
            text: "N",
            size: 1,
          });
        }
      });
    }

    if (markers.length > 0) {
      markers.sort((a, b) => {
        const aT = typeof a.time === "number" ? a.time : new Date(a.time as string).getTime();
        const bT = typeof b.time === "number" ? b.time : new Date(b.time as string).getTime();
        return aT - bT;
      });
      markersPluginRef.current = createSeriesMarkers(main, markers);
    }
  }, [patterns, showPatterns, showNews, newsArticles, effectiveBars, formatTime, themeColors]);

  // --- Phase 4: Fetch news ---
  useEffect(() => {
    if (!showNews) {
      setNewsArticles([]);
      return;
    }
    let cancelled = false;
    stockAPI
      .getNews(symbol)
      .then((res) => {
        if (!cancelled) setNewsArticles(res.articles || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showNews, symbol]);

  // --- Replay: reset index when replay exits or bars change ---
  useEffect(() => {
    if (!replayActive) return;
    if (replayIndex >= normalisedBars.length) {
      setReplayIndex(Math.max(0, normalisedBars.length - 1));
    }
  }, [replayActive, replayIndex, normalisedBars.length]);

  const startReplay = () => {
    if (normalisedBars.length === 0) return;
    setReplayActive(true);
    setReplayIndex(Math.floor(normalisedBars.length * 0.3)); // start at 30%
    setReplayPlaying(false);
  };

  const exitReplay = () => {
    setReplayActive(false);
    setReplayPlaying(false);
  };

  const addCompareSymbol = () => {
    const sym = compareInput.trim().toUpperCase();
    if (!sym) return;
    if (compareSymbols.includes(sym) || sym === symbol) return;
    if (compareSymbols.length >= 5) {
      alert("Max 5 compare symbols");
      return;
    }
    setCompareSymbols((prev) => [...prev, sym]);
    setCompareInput("");
  };

  const removeCompareSymbol = (sym: string) => {
    setCompareSymbols((prev) => prev.filter((s) => s !== sym));
  };

  // Drawing handlers
  const handleDrawingComplete = useCallback((d: Drawing) => {
    setDrawings((prev) => [...prev, d]);
    setActiveTool("cursor");
  }, []);

  const clearAllDrawings = () => {
    if (drawings.length === 0) return;
    if (!confirm("Clear all drawings?")) return;
    setDrawings([]);
  };

  const toggleIndicator = (id: IndicatorId) => {
    setActiveIndicators((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const takeSnapshot = () => {
    const container = chartContainerRef.current;
    if (!container) return;
    const canvas = container.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `${symbol}_${timeframe}_${Date.now()}.png`;
    link.href = (canvas as HTMLCanvasElement).toDataURL("image/png");
    link.click();
  };

  // Group indicators by category for the menu
  const indicatorsByCategory = useMemo(() => {
    const groups: Record<string, IndicatorId[]> = {};
    Object.values(INDICATOR_CATALOG).forEach((m) => {
      if (!groups[m.category]) groups[m.category] = [];
      groups[m.category].push(m.id);
    });
    return groups;
  }, []);

  const lastPrice = bars[bars.length - 1]?.close;
  const firstPrice = bars[0]?.close;
  const priceChange = lastPrice && firstPrice ? lastPrice - firstPrice : 0;
  const priceChangePct = firstPrice ? (priceChange / firstPrice) * 100 : 0;

  // Sentence case for lower-case data shown as a label ("trend" -> "Trend"); the data itself is untouched
  const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  return (
    <div ref={containerRef} className="panel overflow-hidden flex flex-col">
      {/* --- Header: symbol + price + timeframe + chart type + indicators + scale + snapshot --- */}
      <div className="relative flex items-center gap-3 px-4 py-3 border-b border-rule flex-wrap">
        {/* Symbol + price */}
        <div className="flex items-center gap-3 min-w-[180px]">
          <div className="min-w-0">
            <div className="ticker text-sm">{symbol}</div>
            {symbolName && (
              <div className="text-xs text-muted truncate max-w-[200px]">{symbolName}</div>
            )}
          </div>
          {lastPrice !== undefined && (
            <div className="flex flex-col items-end tabular-nums">
              <div className="text-sm font-semibold text-ink">
                ${lastPrice.toFixed(2)}
              </div>
              <div className={`text-xs font-medium ${priceChange >= 0 ? "up" : "down"}`}>
                {priceChange >= 0 ? "+" : ""}
                {priceChange.toFixed(2)} ({priceChangePct >= 0 ? "+" : ""}
                {priceChangePct.toFixed(2)}%)
              </div>
            </div>
          )}
        </div>

        <div className="hidden sm:block w-px h-8 bg-rule" aria-hidden="true" />

        {/* Timeframe */}
        <div className="seg" role="group" aria-label="Timeframe">
          {TIME_RANGES.map((tf) => (
            <button
              type="button"
              key={tf}
              onClick={() => setTimeframe(tf)}
              aria-pressed={timeframe === tf}
              className={`seg-item ${timeframe === tf ? "is-active" : ""}`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="hidden sm:block w-px h-8 bg-rule" aria-hidden="true" />

        {/* Chart mode */}
        <div className="seg" role="group" aria-label="Chart type">
          {CHART_MODES.map(({ id, icon: Icon, label }) => (
            <button
              type="button"
              key={id}
              onClick={() => setMode(id)}
              title={label}
              aria-label={label}
              aria-pressed={mode === id}
              className={`seg-item px-2 ${mode === id ? "is-active" : ""}`}
            >
              <Icon size={15} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="hidden sm:block w-px h-8 bg-rule" aria-hidden="true" />

        {/* Indicators menu. On phones the menu spans the toolbar instead of hanging off the button. */}
        <div className="sm:relative">
          <button
            type="button"
            onClick={() => setShowIndicatorMenu((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={showIndicatorMenu}
            className="btn btn-secondary btn-sm"
          >
            <Activity size={14} aria-hidden="true" />
            Indicators
            <span className="text-muted tabular-nums">({activeIndicators.size})</span>
            <ChevronDown size={12} aria-hidden="true" className="text-muted" />
          </button>
          {showIndicatorMenu && (
            <div
              role="menu"
              aria-label="Indicators"
              className="popover absolute inset-x-4 top-full mt-1 sm:inset-x-auto sm:left-0 sm:w-[360px] max-h-[440px] overflow-auto p-1 z-50"
            >
              {Object.entries(indicatorsByCategory).map(([category, ids]) => (
                <div
                  key={category}
                  role="group"
                  aria-label={sentence(category)}
                  className="py-1 border-b border-rule last:border-b-0"
                >
                  <div className="label px-2 pt-1 pb-1.5">{sentence(category)}</div>
                  {ids.map((id) => {
                    const meta = INDICATOR_CATALOG[id];
                    const active = activeIndicators.has(id);
                    const available = normalisedBars.length >= meta.minBars;
                    return (
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={active && available}
                        key={id}
                        onClick={() => available && toggleIndicator(id)}
                        disabled={!available}
                        title={
                          available
                            ? meta.description
                            : `Needs ${meta.minBars} bars, you have ${normalisedBars.length}. Switch to a longer timeframe.`
                        }
                        className="menu-item items-start justify-between gap-3 py-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:bg-transparent"
                      >
                        <span className="flex items-start gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                            style={{ backgroundColor: `var(--color-${meta.color})` }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink">
                              {meta.label}
                              {!available && (
                                <span className="tag tag-warn tabular-nums">≥{meta.minBars} bars</span>
                              )}
                            </span>
                            <span className="block text-xs text-muted">{meta.description}</span>
                          </span>
                        </span>
                        {active && available ? (
                          <Eye size={14} aria-hidden="true" className="text-accent shrink-0 mt-0.5" />
                        ) : (
                          <EyeOff size={14} aria-hidden="true" className="text-muted shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Feature buttons */}
        <div className="flex flex-wrap items-center gap-1">
          <FeatureButton
            icon={Play}
            label="Replay"
            active={replayActive}
            onClick={() => (replayActive ? exitReplay() : startReplay())}
          />
          <div className="sm:relative">
            <FeatureButton
              icon={GitCompare}
              label="Compare"
              active={compareSymbols.length > 0}
              expanded={showCompareMenu}
              badge={compareSymbols.length || undefined}
              onClick={() => setShowCompareMenu((v) => !v)}
            />
            {showCompareMenu && (
              <div
                role="dialog"
                aria-label="Compare symbols"
                className="popover absolute inset-x-4 top-full mt-1 sm:inset-x-auto sm:left-0 sm:w-64 p-3 z-50"
              >
                <div className="label mb-2 tabular-nums">
                  Overlay Symbols ({compareSymbols.length}/5)
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addCompareSymbol();
                  }}
                  className="flex gap-1 mb-2"
                >
                  <input
                    value={compareInput}
                    onChange={(e) => setCompareInput(e.target.value)}
                    placeholder="Symbol…"
                    aria-label="Symbol to compare"
                    className="field flex-1 min-w-0 min-h-8"
                  />
                  <button
                    type="submit"
                    aria-label="Add compare symbol"
                    className="btn btn-primary btn-icon"
                  >
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </form>
                {compareSymbols.length === 0 ? (
                  <div className="text-xs text-muted text-center py-2">
                    No compare symbols
                  </div>
                ) : (
                  <div className="flex flex-col">
                    {compareSymbols.map((s, i) => (
                      <div key={s} className="flex items-center gap-2 min-h-8 pl-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: `var(--color-${COMPARE_COLORS[i % COMPARE_COLORS.length]})` }}
                          aria-hidden="true"
                        />
                        <span className="ticker text-xs flex-1">{s}</span>
                        <button
                          type="button"
                          onClick={() => removeCompareSymbol(s)}
                          aria-label={`Remove ${s}`}
                          className="btn btn-ghost btn-icon hover:text-down"
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <FeatureButton
            icon={Bell}
            label="Alert"
            badge={alerts.length || undefined}
            onClick={handleCreateAlert}
          />
          <FeatureButton
            icon={Scan}
            label="Patterns"
            active={showPatterns}
            badge={showPatterns ? patterns.length || undefined : undefined}
            onClick={togglePatterns}
          />
          <FeatureButton
            icon={BarChartHorizontal}
            label="V.Profile"
            active={showVolumeProfile}
            onClick={() => setShowVolumeProfile((v) => !v)}
          />
          <FeatureButton
            icon={Newspaper}
            label="News"
            active={showNews}
            onClick={() => setShowNews((v) => !v)}
          />
          <Link
            href={`/backtesting?symbol=${symbol}`}
            title="Backtest this chart"
            className="btn btn-secondary btn-sm ml-1"
          >
            <Target size={14} aria-hidden="true" />
            Backtest
          </Link>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLogScale((v) => !v)}
            title={logScale ? "Linear scale" : "Log scale"}
            aria-label="Log scale"
            aria-pressed={logScale}
            className={`btn btn-ghost btn-sm ${logScale ? "is-active bg-paper-3 text-ink" : "text-muted hover:text-ink"}`}
          >
            Log
          </button>
          <button
            type="button"
            onClick={takeSnapshot}
            title="Snapshot (PNG)"
            aria-label="Snapshot (PNG)"
            className="btn btn-ghost btn-icon text-muted hover:text-ink"
          >
            <Camera size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* --- Legend strip: active indicator readouts --- */}
      {(hoverOHLC || activeIndicators.size > 0) && (
        <div className="flex items-center gap-x-4 gap-y-1 px-4 py-2 border-b border-rule flex-wrap text-xs tabular-nums">
          {hoverOHLC && (
            <>
              <span className="text-muted">
                O <span className="text-ink">{hoverOHLC.open.toFixed(2)}</span>
              </span>
              <span className="text-muted">
                H <span className="text-ink">{hoverOHLC.high.toFixed(2)}</span>
              </span>
              <span className="text-muted">
                L <span className="text-ink">{hoverOHLC.low.toFixed(2)}</span>
              </span>
              <span className="text-muted">
                C <span className="text-ink">{hoverOHLC.close.toFixed(2)}</span>
              </span>
              <span className="text-muted">
                V <span className="text-ink">{hoverOHLC.volume.toLocaleString()}</span>
              </span>
              <div className="w-px h-3 bg-rule" aria-hidden="true" />
            </>
          )}
          {Array.from(activeIndicators).map((id) => {
            const meta = INDICATOR_CATALOG[id];
            const available = normalisedBars.length >= meta.minBars;
            const val = indicatorValues[id];
            return (
              <span
                key={id}
                className={`flex items-center gap-1 ${!available ? "opacity-40" : ""}`}
                title={
                  !available
                    ? `${meta.label} needs ${meta.minBars} bars (have ${normalisedBars.length})`
                    : undefined
                }
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: `var(--color-${meta.color})` }}
                  aria-hidden="true"
                />
                <span className="text-muted">{meta.shortLabel}</span>
                {!available ? (
                  <span className="text-warn text-xs font-semibold">n/a</span>
                ) : (
                  val !== null && val !== undefined && (
                    <span className="text-ink">{val.toFixed(2)}</span>
                  )
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* --- Body: left toolbar + chart area --- */}
      <div className="relative flex flex-1" style={{ minHeight: chartHeight }}>
        {/* Drawing toolbar (vertical) */}
        <div className="flex flex-col gap-1 p-2 border-r border-rule bg-paper-2" role="group" aria-label="Drawing tools">
          {DRAWING_TOOLS.map(({ id, icon: Icon, label }) => (
            <button
              type="button"
              key={id}
              onClick={() => setActiveTool(id)}
              title={label}
              aria-label={label}
              aria-pressed={activeTool === id}
              className={`btn btn-ghost btn-icon ${
                activeTool === id ? "is-active bg-paper-3 text-ink" : "text-muted hover:text-ink"
              }`}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
          <div className="h-px bg-rule my-1" aria-hidden="true" />
          <button
            type="button"
            onClick={clearAllDrawings}
            title="Clear all drawings"
            aria-label="Clear all drawings"
            disabled={drawings.length === 0}
            className="btn btn-ghost btn-icon text-muted enabled:hover:text-down"
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
          {drawings.length > 0 && (
            <div className="mt-auto px-1">
              <div className="text-xs tabular-nums text-center text-muted">
                {drawings.length}
              </div>
            </div>
          )}
        </div>

        {/* Chart area */}
        <div className="flex-1 relative min-w-0">
          {/* Chart container is always mounted so the ref is available
              when the chart-creation effect runs on mount. */}
          <div ref={chartContainerRef} className="w-full h-full" style={{ height: chartHeight }} />
          <ModelSignal symbol={symbol} />
          {showVolumeProfile && bars.length > 0 && (
            <VolumeProfile
              chart={chartRef.current}
              priceSeries={mainSeriesRef.current}
              containerRef={chartContainerRef}
              bars={effectiveBars}
            />
          )}
          {bars.length > 0 && (
            <DrawingCanvas
              chart={chartRef.current}
              priceSeries={mainSeriesRef.current}
              containerRef={chartContainerRef}
              activeTool={activeTool}
              drawings={drawings}
              onDrawingComplete={handleDrawingComplete}
            />
          )}
          {isLoading && (
            <div
              role="status"
              aria-label="Loading chart"
              className="absolute inset-0 flex items-center justify-center bg-paper-2/60 z-20"
            >
              <Loader2 size={28} aria-hidden="true" className="text-accent animate-spin motion-reduce:animate-none" />
            </div>
          )}
          {!isLoading && bars.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-muted pointer-events-none">
              No chart data available
            </div>
          )}
        </div>

        {/* Patterns side panel. On phones it lies over the chart instead of squeezing it. */}
        {showPatterns && (
          <aside
            aria-labelledby="chart-patterns-title"
            className="absolute inset-y-0 right-0 z-30 w-[min(280px,85%)] sm:static sm:z-auto sm:w-[280px] shrink-0 border-l border-rule bg-paper-2 overflow-auto flex flex-col"
          >
            <div className="panel-head sticky top-0 bg-paper-2 z-10">
              <div className="flex items-center gap-2 min-w-0">
                <Scan size={14} aria-hidden="true" className="text-muted shrink-0" />
                <h2 id="chart-patterns-title" className="panel-title">
                  Detected Patterns
                </h2>
                <span className="text-xs text-muted tabular-nums">({patterns.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPatterns(false)}
                aria-label="Close patterns"
                className="btn btn-ghost btn-icon"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            {patterns.length === 0 ? (
              <div className="empty flex-1 justify-center">
                <Scan size={22} aria-hidden="true" className="text-muted" />
                <span className="empty-title">No patterns detected</span>
                <p className="text-xs text-muted leading-relaxed">
                  {effectiveBars.length < 20 ? (
                    <>
                      Not enough bars to analyse ({effectiveBars.length}/20 minimum).
                      Try a longer timeframe like <span className="font-semibold text-ink-2">6M</span> or <span className="font-semibold text-ink-2">1Y</span>.
                    </>
                  ) : (
                    <>
                      The current {effectiveBars.length} bars don&apos;t match any of the 7 classical patterns.
                      Try a different symbol, a longer timeframe, or a different date range via replay mode.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={rescanPatterns}
                  className="btn btn-secondary btn-sm mt-2"
                >
                  Re-scan
                </button>
              </div>
            ) : (
              <div className="flex-1 divide-y divide-rule">
                {patterns.map((p, i) => (
                  <div key={i} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold text-ink">
                        {p.label}
                      </span>
                      <span
                        className="tag"
                      >
                        {sentence(p.bias)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted tabular-nums">
                      <span>
                        Bars {p.startIndex} to {p.endIndex}
                      </span>
                      <span>
                        {(p.confidence * 100).toFixed(0)}% conf.
                      </span>
                    </div>
                    <div className="mt-2 h-1 rounded-full bg-paper-3" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-series-1"
                        style={{ width: `${p.confidence * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="px-4 py-2 border-t border-rule text-xs text-muted">
              Heuristic detection. Always verify visually.
            </div>
          </aside>
        )}

        {/* News side panel. On phones it lies over the chart instead of squeezing it. */}
        {showNews && (
          <aside
            aria-labelledby="chart-news-title"
            className="absolute inset-y-0 right-0 z-30 w-[min(300px,85%)] sm:static sm:z-auto sm:w-[300px] shrink-0 border-l border-rule bg-paper-2 overflow-auto flex flex-col"
          >
            <div className="panel-head sticky top-0 bg-paper-2 z-10">
              <div className="flex items-center gap-2 min-w-0">
                <Newspaper size={14} aria-hidden="true" className="text-muted shrink-0" />
                <h2 id="chart-news-title" className="panel-title">
                  Recent News
                </h2>
                <span className="text-xs text-muted tabular-nums">({newsArticles.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNews(false)}
                aria-label="Close news"
                className="btn btn-ghost btn-icon"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            {newsArticles.length === 0 ? (
              <div className="empty flex-1 justify-center">
                <Newspaper size={22} aria-hidden="true" className="text-muted" />
                <span className="empty-title">No recent news</span>
                <p className="text-xs text-muted">
                  No articles available for {symbol}. Try a different symbol.
                </p>
              </div>
            ) : (
              <div className="flex-1 divide-y divide-rule">
                {newsArticles.map((article, i) => (
                  <NewsItem
                    key={i}
                    article={article}
                    onJumpToBar={() => {
                      const chart = chartRef.current;
                      if (!chart) return;
                      const articleDate = new Date(article.publishedAt);
                      // Find closest bar index
                      let closestIdx = -1;
                      let closestDiff = Infinity;
                      normalisedBars.forEach((b, idx) => {
                        const barDate =
                          typeof b.time === "string"
                            ? new Date(b.time)
                            : new Date(Number(b.time) * 1000);
                        const diff = Math.abs(barDate.getTime() - articleDate.getTime());
                        if (diff < closestDiff) {
                          closestDiff = diff;
                          closestIdx = idx;
                        }
                      });
                      if (closestIdx >= 0) {
                        // Center the bar in view
                        const span = 20;
                        chart.timeScale().setVisibleLogicalRange({
                          from: Math.max(0, closestIdx - span),
                          to: Math.min(normalisedBars.length - 1, closestIdx + span),
                        });
                      }
                    }}
                  />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-4 py-2 border-t border-rule text-xs text-muted">
              <span>Click article to open</span>
              <span>Click arrow to jump on chart</span>
            </div>
          </aside>
        )}
      </div>

      {/* Replay controls */}
      {replayActive && (
        <ReplayControls
          totalBars={normalisedBars.length}
          currentIndex={replayIndex}
          onIndexChange={setReplayIndex}
          isPlaying={replayPlaying}
          onPlayPause={() => setReplayPlaying((v) => !v)}
          speed={replaySpeed}
          onSpeedChange={setReplaySpeed}
          onExit={exitReplay}
          currentTime={
            normalisedBars[replayIndex]
              ? String(normalisedBars[replayIndex].time)
              : undefined
          }
        />
      )}
    </div>
  );
}

// --- Small helper component for the header feature buttons ---
interface FeatureButtonProps {
  icon: typeof Bell;
  label: string;
  active?: boolean;
  /** For a button that opens a popover: whether it is open. Toggles leave it out and report aria-pressed. */
  expanded?: boolean;
  badge?: number;
  onClick: () => void;
}

function FeatureButton({ icon: Icon, label, active, expanded, badge, onClick }: FeatureButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={badge !== undefined ? `${label} (${badge})` : label}
      aria-pressed={expanded === undefined ? active : undefined}
      aria-expanded={expanded}
      aria-haspopup={expanded === undefined ? undefined : "dialog"}
      className={`btn btn-ghost btn-sm px-2 xl:px-3 ${active ? "is-active bg-paper-3 text-ink" : "text-muted hover:text-ink"}`}
    >
      <Icon size={14} aria-hidden="true" />
      <span className="hidden xl:inline">{label}</span>
      {badge !== undefined && <span className="text-muted tabular-nums">{badge}</span>}
    </button>
  );
}

// --- News article card ---
function NewsItem({
  article,
  onJumpToBar,
}: {
  article: NewsArticle;
  onJumpToBar: () => void;
}) {
  const date = new Date(article.publishedAt);
  const isValid = !isNaN(date.getTime());
  // The age is measured from when the card mounted, so re-renders don't change it.
  const [now] = useState(() => Date.now());
  const ageMs = isValid ? now - date.getTime() : 0;
  const ageLabel = !isValid
    ? ""
    : ageMs < 3600_000
    ? `${Math.max(1, Math.floor(ageMs / 60_000))}m ago`
    : ageMs < 86400_000
    ? `${Math.floor(ageMs / 3600_000)}h ago`
    : ageMs < 604800_000
    ? `${Math.floor(ageMs / 86400_000)}d ago`
    : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className="group relative flex gap-3 px-4 py-3 hover:bg-paper-3/40 transition-colors">
      {article.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={article.thumbnail}
          alt=""
          className="w-14 h-14 rounded-md object-cover shrink-0 bg-paper-3"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <div className="w-14 h-14 rounded-md bg-paper-3 shrink-0 flex items-center justify-center" aria-hidden="true">
          <Newspaper size={18} className="text-muted" />
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-semibold text-ink leading-snug line-clamp-3 hover:underline underline-offset-4 rounded-sm"
        >
          {article.title}
        </a>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="font-semibold truncate max-w-[120px]">
            {article.source}
          </span>
          <span className="tabular-nums">{ageLabel}</span>
        </div>
        <button
          type="button"
          onClick={onJumpToBar}
          className="inline-flex items-center gap-1 self-start mt-0.5 text-xs font-medium text-ink-2 hover:text-ink hover:underline underline-offset-4 rounded-sm transition-colors"
        >
          <ArrowRight size={12} aria-hidden="true" />
          Jump to chart
        </button>
      </div>
    </div>
  );
}
