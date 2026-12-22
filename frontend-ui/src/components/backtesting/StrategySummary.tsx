"use client";

import type { StrategyConfig } from "@/types/backtesting";
import {
  OPERATOR_LABELS,
  POSITION_SIZING_LABELS,
  STOP_LOSS_LABELS,
  TAKE_PROFIT_LABELS,
} from "@/types/backtesting";

interface Props {
  config: StrategyConfig;
  className?: string;
}

export default function StrategySummary({ config, className = "" }: Props) {
  const formatCondition = (group: typeof config.entryConditions, verb: string) => {
    if (!group.rules.length) return null;
    const parts = group.rules.map((rule) => {
      const right =
        rule.rightType === "NUMBER"
          ? String(rule.rightValue)
          : String(rule.rightValue);
      return `${rule.leftOperand} ${OPERATOR_LABELS[rule.operator]} ${right}`;
    });
    const joiner = group.logic === "AND" ? " and " : " or ";
    return `${verb} when ${parts.join(joiner)}`;
  };

  const entry = formatCondition(config.entryConditions, "Enter");
  const exit = formatCondition(config.exitConditions, "Exit");
  const direction = config.tradeDirection === "LONG" ? "Long only" : config.tradeDirection === "SHORT" ? "Short only" : "Long & Short";

  const term = "text-xs text-muted";
  const detail = "text-sm text-ink-2 min-w-0 break-words";

  return (
    <section
      className={`panel p-5 flex flex-col gap-3 ${className}`}
    >
      <h3 className="panel-title">
        Strategy summary
      </h3>

      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2">
        <dt className={term}>Direction</dt>
        <dd className={detail}>{direction}</dd>

        {config.indicators.length > 0 && (
          <>
            <dt className={term}>Indicators</dt>
            <dd className={`${detail} tabular-nums`}>
              {config.indicators
                .map(
                  (i) =>
                    `${i.type}(${Object.values(i.params).join(",")})`
                )
                .join(", ")}
            </dd>
          </>
        )}

        {entry && (
          <>
            <dt className={term}>Buy</dt>
            <dd className={detail}>{entry.replace("Enter when ", "")}</dd>
          </>
        )}

        {exit && (
          <>
            <dt className={term}>Sell</dt>
            <dd className={detail}>{exit.replace("Exit when ", "")}</dd>
          </>
        )}

        <dt className={term}>Size</dt>
        <dd className={`${detail} tabular-nums`}>
          {POSITION_SIZING_LABELS[config.positionSizing.method]}
          {config.positionSizing.method !== "KELLY_CRITERION" &&
            (config.positionSizing.method === "FIXED_AMOUNT"
              ? `: ${config.positionSizing.value.toLocaleString()} a trade`
              : `: ${config.positionSizing.value}%`)}
        </dd>

        {config.stopLoss && (
          <>
            <dt className={term}>S/L</dt>
            <dd className={`${detail} tabular-nums`}>
              {STOP_LOSS_LABELS[config.stopLoss.type]}: {config.stopLoss.value}
              {config.stopLoss.type === "ATR_MULTIPLE" ? "x" : "%"}
            </dd>
          </>
        )}

        {config.takeProfit && (
          <>
            <dt className={term}>T/P</dt>
            <dd className={`${detail} tabular-nums`}>
              {TAKE_PROFIT_LABELS[config.takeProfit.type]}:{" "}
              {config.takeProfit.value}
              {config.takeProfit.type === "RISK_REWARD_RATIO" ? ":1" : "%"}
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}
