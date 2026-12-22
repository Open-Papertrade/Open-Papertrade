"use client";

import { useEffect, useRef } from "react";
import type { IChartApi, ISeriesApi, ISeriesMarkersPluginApi, Time } from "lightweight-charts";
import type { EquityPoint, BacktestTradeEntry } from "@/types/backtesting";
import { chartColors, color, onThemeChange, token } from "@/lib/theme";

/**
 * lightweight-charts v5 expects `time` as either "YYYY-MM-DD", a UNIX seconds
 * number, or a {year,month,day} object. Anything else (null, undefined, empty
 * string, ISO datetime with time+Z) makes it crash with
 * "Cannot read properties of undefined (reading 'year')".
 */
function normalizeTime(input: unknown): string | null {
  if (typeof input === "number" && Number.isFinite(input)) {
    // treat as UNIX seconds — return as-is (chart accepts number directly, but for
    // consistency across series we stringify only if the caller wants a string)
    return String(input);
  }
  if (typeof input !== "string" || !input.trim()) return null;
  // "2024-01-15T00:00:00Z" or "2024-01-15T00:00:00.000+05:30" → "2024-01-15"
  const m = input.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * The chart's colours, read from the design tokens (src/lib/theme.ts) so they follow
 * html.light: the equity line in the accent, the benchmark in muted, drawdown in down.
 */
function palette() {
  const c = chartColors();
  return {
    ...c,
    drawdownTop: color("down", 0.02),
    drawdownBottom: color("down", 0.25),
    drawdownLine: color("down", 0.6),
  };
}

interface Props {
  equityCurve: EquityPoint[];
  trades?: BacktestTradeEntry[];
  initialCapital: number;
  height?: number;
  showDrawdown?: boolean;
  comparisonCurve?: EquityPoint[];
  comparisonLabel?: string;
}

export default function EquityCurveChart({
  equityCurve,
  trades,
  initialCapital,
  height = 380,
  showDrawdown = true,
  comparisonCurve,
  comparisonLabel,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // Unsubscribes the theme listener that re-colours the live chart.
  const themeUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!containerRef.current || equityCurve.length === 0) return;

    let cancelled = false;

    import("lightweight-charts").then(
      ({ createChart, ColorType, CrosshairMode, LineSeries, AreaSeries, createSeriesMarkers }) => {
        if (cancelled || !containerRef.current) return;

        // Cleanup previous chart
        if (chartRef.current) {
          chartRef.current.remove();
          chartRef.current = null;
        }
        themeUnsubRef.current?.();
        themeUnsubRef.current = null;

        let c = palette();
        const fontFamily = `${token("--font-archivo") || "ui-sans-serif"}, ui-sans-serif, system-ui, sans-serif`;

        const chart = createChart(containerRef.current, {
          width: containerRef.current.clientWidth,
          height,
          layout: {
            background: { type: ColorType.Solid, color: "transparent" },
            textColor: c.muted,
            fontFamily,
            fontSize: 12,
          },
          grid: {
            vertLines: { color: c.rule },
            horzLines: { color: c.rule },
          },
          crosshair: {
            mode: CrosshairMode.Magnet,
            vertLine: { color: c.muted, width: 1, style: 2, labelBackgroundColor: c.ruleStrong },
            horzLine: { color: c.muted, width: 1, style: 2, labelBackgroundColor: c.ruleStrong },
          },
          rightPriceScale: {
            borderVisible: false,
            scaleMargins: { top: 0.1, bottom: showDrawdown ? 0.35 : 0.1 },
          },
          timeScale: { borderVisible: false },
          handleScroll: { mouseWheel: true, pressedMouseMove: true },
          handleScale: { mouseWheel: true, pinch: true },
        });

        chartRef.current = chart;

        // Main equity curve
        const equitySeries = chart.addSeries(AreaSeries, {
          topColor: c.accentArea,
          bottomColor: c.accentFade,
          lineColor: c.accent,
          lineWidth: 2,
          priceLineVisible: false,
        });

        equitySeries.setData(
          equityCurve
            .map((p) => {
              const time = normalizeTime(p.date);
              return time && Number.isFinite(p.equity) ? { time, value: p.equity } : null;
            })
            .filter((x): x is { time: string; value: number } => x !== null)
        );

        // Comparison curve (if provided)
        let compSeries: ISeriesApi<"Line"> | null = null;
        if (comparisonCurve && comparisonCurve.length > 0) {
          compSeries = chart.addSeries(LineSeries, {
            color: c.muted,
            lineWidth: 2,
            priceLineVisible: false,
            title: comparisonLabel || "Manual",
          });
          compSeries.setData(
            comparisonCurve
              .map((p) => {
                const time = normalizeTime(p.date);
                return time && Number.isFinite(p.equity) ? { time, value: p.equity } : null;
              })
              .filter((x): x is { time: string; value: number } => x !== null)
          );
        }

        // Initial capital reference line
        const initialLine = equitySeries.createPriceLine({
          price: initialCapital,
          color: c.ruleStrong,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "Initial",
        });

        // Trade markers — v5 uses createSeriesMarkers(series, markers) (moved off the series API).
        type Marker = {
          time: string;
          position: "belowBar" | "aboveBar";
          color: string;
          shape: "arrowUp" | "arrowDown";
          text: string;
        };
        // Entries and signal exits are neutral; only stop-loss and take-profit exits carry the P/L colours.
        const buildMarkers = (): Marker[] => {
          if (!trades || trades.length === 0) return [];
          const markers: Marker[] = trades.flatMap((t) => {
            const result: Marker[] = [];
            const entryTime = normalizeTime(t.entryDate);
            if (entryTime) {
              result.push({
                time: entryTime,
                position: "belowBar",
                color: c.ink2,
                shape: "arrowUp",
                text: "B",
              });
            }
            const exitTime = normalizeTime(t.exitDate);
            if (exitTime) {
              result.push({
                time: exitTime,
                position: "aboveBar",
                color:
                  t.exitReason === "STOP_LOSS"
                    ? c.down
                    : t.exitReason === "TAKE_PROFIT"
                    ? c.up
                    : c.ink2,
                shape: "arrowDown",
                text:
                  t.exitReason === "STOP_LOSS"
                    ? "SL"
                    : t.exitReason === "TAKE_PROFIT"
                    ? "TP"
                    : "S",
              });
            }
            return result;
          });
          markers.sort((a, b) => a.time.localeCompare(b.time));
          return markers;
        };
        let seriesMarkers: ISeriesMarkersPluginApi<Time> | null = null;
        const markers = buildMarkers();
        if (markers.length > 0) {
          seriesMarkers = createSeriesMarkers(equitySeries, markers);
        }

        // Drawdown area (on separate price scale)
        let drawdownSeries: ISeriesApi<"Area"> | null = null;
        if (showDrawdown) {
          drawdownSeries = chart.addSeries(AreaSeries, {
            topColor: c.drawdownTop,
            bottomColor: c.drawdownBottom,
            lineColor: c.drawdownLine,
            lineWidth: 1,
            priceScaleId: "drawdown",
            priceLineVisible: false,
          });

          chart.priceScale("drawdown").applyOptions({
            scaleMargins: { top: 0.7, bottom: 0 },
          });

          drawdownSeries.setData(
            equityCurve
              .map((p) => {
                const time = normalizeTime(p.date);
                return time && Number.isFinite(p.drawdownPercent)
                  ? { time, value: -p.drawdownPercent }
                  : null;
              })
              .filter((x): x is { time: string; value: number } => x !== null)
          );
        }

        chart.timeScale().fitContent();

        // Re-colour the live chart when html.light flips, without rebuilding it.
        themeUnsubRef.current = onThemeChange(() => {
          c = palette();
          chart.applyOptions({
            layout: { textColor: c.muted },
            grid: { vertLines: { color: c.rule }, horzLines: { color: c.rule } },
            crosshair: {
              vertLine: { color: c.muted, labelBackgroundColor: c.ruleStrong },
              horzLine: { color: c.muted, labelBackgroundColor: c.ruleStrong },
            },
          });
          equitySeries.applyOptions({ topColor: c.accentArea, bottomColor: c.accentFade, lineColor: c.accent });
          compSeries?.applyOptions({ color: c.muted });
          initialLine.applyOptions({ color: c.ruleStrong });
          seriesMarkers?.setMarkers(buildMarkers());
          drawdownSeries?.applyOptions({
            topColor: c.drawdownTop,
            bottomColor: c.drawdownBottom,
            lineColor: c.drawdownLine,
          });
        });

        const handleResize = () => {
          if (containerRef.current) {
            chart.applyOptions({ width: containerRef.current.clientWidth });
          }
        };
        window.addEventListener("resize", handleResize);

        return () => {
          window.removeEventListener("resize", handleResize);
        };
      }
    );

    return () => {
      cancelled = true;
      themeUnsubRef.current?.();
      themeUnsubRef.current = null;
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, [equityCurve, trades, initialCapital, height, showDrawdown, comparisonCurve, comparisonLabel]);

  const label = `Equity curve${showDrawdown ? " with drawdown" : ""}${
    comparisonCurve && comparisonCurve.length > 0 ? `, compared with ${comparisonLabel || "Manual"}` : ""
  }`;

  return <div ref={containerRef} role="img" aria-label={label} />;
}
