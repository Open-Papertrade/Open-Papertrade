"use client";

interface BarData {
  label: string;
  value1: number;
  value2: number;
  isActive?: boolean;
}

const chartData: BarData[] = [
  { label: "Mon", value1: 80, value2: 50 },
  { label: "Tue", value1: 110, value2: 70 },
  { label: "Wed", value1: 90, value2: 60 },
  { label: "Thu", value1: 130, value2: 85 },
  { label: "Fri", value1: 100, value2: 75, isActive: true },
  { label: "Sat", value1: 70, value2: 45 },
  { label: "Sun", value1: 55, value2: 35 },
];

// Two series, so they take the first two colours of the chart series ramp, flat (no gradient).
export default function ChartCard() {
  return (
    <div className="panel flex-1 p-6 flex flex-col gap-5 h-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="panel-title">
          Weekly Performance
        </span>
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-xs bg-series-1" aria-hidden="true" />
            <span className="text-xs text-ink-2">Revenue</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-xs bg-series-2" aria-hidden="true" />
            <span className="text-xs text-ink-2">Expenses</span>
          </div>
        </div>
      </div>

      {/* Chart Area */}
      <div className="flex-1 flex items-end justify-around gap-3 pt-5 border-t border-rule">
        {chartData.map((bar, index) => (
          <div key={index} className="flex flex-col items-center gap-2.5">
            {/* Bars container */}
            <div className="flex items-end gap-1 h-[140px]">
              {/* Revenue bar */}
              <div
                className="w-5 rounded-t-xs bg-series-1"
                style={{ height: bar.value1 }}
              />
              {/* Expenses bar */}
              <div
                className="w-5 rounded-t-xs bg-series-2"
                style={{ height: bar.value2 }}
              />
            </div>
            {/* Label */}
            <span
              className={`text-xs ${
                bar.isActive ? "font-medium text-ink" : "text-muted"
              }`}
            >
              {bar.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
