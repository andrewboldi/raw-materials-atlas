import { useMemo, useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { PricePoint } from "../types";

interface Props {
  history: PricePoint[];
  unit: string;
}

type TimeRange = "1m" | "3m" | "6m" | "1y" | "all";

const RANGE_DAYS: Record<TimeRange, number> = {
  "1m": 30,
  "3m": 90,
  "6m": 180,
  "1y": 365,
  all: Infinity,
};

export function PriceChart({ history, unit }: Props) {
  const [range, setRange] = useState<TimeRange>("1y");

  const data = useMemo(() => {
    const maxDays = RANGE_DAYS[range];
    const cutoff =
      maxDays === Infinity
        ? null
        : new Date(Date.now() - maxDays * 86400_000)
            .toISOString()
            .slice(0, 10);
    return history
      .filter((p) => cutoff === null || p.observed_at >= cutoff)
      .map((p) => ({
        date: p.observed_at,
        price: p.price_usd,
      }));
  }, [history, range]);

  if (data.length < 2) {
    return <div className="text-muted text-sm py-4">Not enough data</div>;
  }

  const prices = data.map((d) => d.price);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const pad = (maxP - minP) * 0.05 || 1;

  return (
    <div>
      <div className="flex gap-1 mb-2">
        {(["1m", "3m", "6m", "1y", "all"] as TimeRange[]).map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={`px-2 py-0.5 text-xxs rounded transition-colors ${
              r === range
                ? "bg-surface-2 text-ink font-semibold"
                : "text-muted hover:text-ink"
            }`}
          >
            {r.toUpperCase()}
          </button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={data}>
          <defs>
            <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="date"
            tick={{ fill: "#6b7280", fontSize: 10 }}
            axisLine={{ stroke: "#2a2a2a" }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={60}
          />
          <YAxis
            domain={[minP - pad, maxP + pad]}
            tick={{ fill: "#6b7280", fontSize: 10 }}
            axisLine={{ stroke: "#2a2a2a" }}
            tickLine={false}
            tickFormatter={(v: number) =>
              v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(2)}`
            }
            width={65}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#1c1c1c",
              border: "1px solid #2a2a2a",
              borderRadius: 6,
              fontSize: 12,
            }}
            formatter={(value: number) => [
              `$${value.toFixed(2)}/${unit}`,
              "Price",
            ]}
            labelStyle={{ color: "#6b7280" }}
          />
          <Area
            type="monotone"
            dataKey="price"
            stroke="#3b82f6"
            strokeWidth={1.5}
            fill="url(#priceFill)"
            dot={false}
            activeDot={{ r: 3, fill: "#3b82f6" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
