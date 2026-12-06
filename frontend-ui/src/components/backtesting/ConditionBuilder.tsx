"use client";

import { Plus, X } from "lucide-react";
import type {
  ConditionGroup,
  ConditionRule,
  ConditionOperator,
  IndicatorConfig,
} from "@/types/backtesting";
import { OPERATOR_LABELS } from "@/types/backtesting";
import { getIndicatorKeys } from "@/types/backtesting";

interface Props {
  label: string;
  group: ConditionGroup;
  indicators: IndicatorConfig[];
  onChange: (group: ConditionGroup) => void;
}

const OPERATORS: ConditionOperator[] = [
  "LESS_THAN",
  "GREATER_THAN",
  "LESS_EQUAL",
  "GREATER_EQUAL",
  "CROSSES_ABOVE",
  "CROSSES_BELOW",
  "EQUALS",
];

// Compact fields that sit beside 32px controls.
const compactField = "field h-8 min-h-8 px-2 text-xs min-w-0";

export default function ConditionBuilder({
  label,
  group,
  indicators,
  onChange,
}: Props) {
  // Build available operand keys from indicators
  const operandKeys = [
    "PRICE",
    "OPEN",
    "HIGH",
    "LOW",
    "VOLUME",
    ...indicators.flatMap((i) => getIndicatorKeys(i)),
  ];

  const addRule = () => {
    const newRule: ConditionRule = {
      id: `rule_${Date.now()}`,
      leftOperand: operandKeys[0] || "PRICE",
      operator: "GREATER_THAN",
      rightType: "NUMBER",
      rightValue: 0,
    };
    onChange({ ...group, rules: [...group.rules, newRule] });
  };

  const removeRule = (id: string) => {
    onChange({ ...group, rules: group.rules.filter((r) => r.id !== id) });
  };

  const updateRule = (id: string, updates: Partial<ConditionRule>) => {
    onChange({
      ...group,
      rules: group.rules.map((r) =>
        r.id === id ? { ...r, ...updates } : r
      ),
    });
  };

  const toggleLogic = () => {
    onChange({ ...group, logic: group.logic === "AND" ? "OR" : "AND" });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="panel-title">
          {label}
        </h3>
        <div className="flex items-center gap-2">
          {group.rules.length > 1 && (
            <button
              type="button"
              onClick={toggleLogic}
              title={`Switch to ${group.logic === "AND" ? "OR" : "AND"}`}
              className="btn btn-secondary btn-sm"
            >
              {group.logic}
            </button>
          )}
          <button
            type="button"
            onClick={addRule}
            className="btn btn-secondary btn-sm"
          >
            <Plus size={14} aria-hidden="true" /> Rule
          </button>
        </div>
      </div>

      {group.rules.length === 0 && (
        <p className="well empty py-6">
          No conditions set. Add rules to define when to {label.toLowerCase().includes("entry") ? "enter" : "exit"} trades.
        </p>
      )}

      <div className="flex flex-col gap-2">
        {group.rules.map((rule, idx) => (
          <div key={rule.id} className="flex flex-col gap-2">
            {idx > 0 && (
              <div className="flex justify-center">
                <span className="tag">
                  {group.logic}
                </span>
              </div>
            )}
            {/* Phone: operand, then operator + compare-with, then value + remove. One row from sm up. */}
            <div className="well flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 group">
              {/* Left operand */}
              <select
                value={rule.leftOperand}
                onChange={(e) =>
                  updateRule(rule.id, { leftOperand: e.target.value })
                }
                aria-label="Left operand"
                className={`${compactField} w-full sm:w-auto sm:flex-1 tabular-nums`}
              >
                {operandKeys.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>

              {/* Operator */}
              <select
                value={rule.operator}
                onChange={(e) =>
                  updateRule(rule.id, {
                    operator: e.target.value as ConditionOperator,
                  })
                }
                aria-label="Operator"
                className={`${compactField} w-auto grow basis-[calc(50%-0.25rem)] sm:grow-0 sm:basis-auto sm:w-[120px]`}
              >
                {OPERATORS.map((op) => (
                  <option key={op} value={op}>
                    {OPERATOR_LABELS[op]}
                  </option>
                ))}
              </select>

              {/* Right value type toggle + value */}
              <select
                value={rule.rightType}
                onChange={(e) => {
                  const rightType = e.target.value as ConditionRule["rightType"];
                  updateRule(rule.id, {
                    rightType,
                    rightValue:
                      rightType === "NUMBER"
                        ? 0
                        : rightType === "PRICE"
                        ? "PRICE"
                        : operandKeys[0] || "PRICE",
                  });
                }}
                aria-label="Compare with"
                className={`${compactField} w-auto grow basis-[calc(50%-0.25rem)] sm:grow-0 sm:basis-auto sm:w-24 text-ink-2`}
              >
                <option value="NUMBER">Value</option>
                <option value="INDICATOR">Indicator</option>
                <option value="PRICE">Price</option>
              </select>

              {rule.rightType === "NUMBER" ? (
                <input
                  type="number"
                  value={rule.rightValue}
                  onChange={(e) =>
                    updateRule(rule.id, {
                      rightValue: parseFloat(e.target.value) || 0,
                    })
                  }
                  aria-label="Value"
                  className={`${compactField} w-auto flex-1 sm:flex-none sm:w-20 tabular-nums`}
                />
              ) : (
                <select
                  value={String(rule.rightValue)}
                  onChange={(e) =>
                    updateRule(rule.id, { rightValue: e.target.value })
                  }
                  aria-label="Right operand"
                  className={`${compactField} w-auto flex-1 tabular-nums`}
                >
                  {operandKeys.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => removeRule(rule.id)}
                aria-label="Remove rule"
                title="Remove rule"
                className="btn btn-ghost btn-icon shrink-0 hover:text-error opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
