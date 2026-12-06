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
                ? "bg-ink text-surface font-semibold"
                : "text-muted hover:text-ink"
            }`}
          >
            {r.toUpperCase()}
          </button>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data}>
          <defs>
            <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2B7A67" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#2B7A67" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="date"
            tick={{ fill: "#5C6864", fontSize: 11 }}
            axisLine={{ stroke: "#CBD2CE" }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={60}
          />
          <YAxis
            domain={[minP - pad, maxP + pad]}
            tick={{ fill: "#5C6864", fontSize: 11 }}
            axisLine={{ stroke: "#CBD2CE" }}
            tickLine={false}
            tickFormatter={(v: number) =>
              v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(2)}`
            }
            width={65}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#F8FAF8",
              border: "1px solid #CBD2CE",
              borderRadius: 3,
              color: "#1B2321",
              fontSize: 12,
            }}
            formatter={(value: number) => [
              `$${value.toFixed(2)}/${unit}`,
              "Price",
            ]}
            labelStyle={{ color: "#5C6864" }}
          />
          <Area
            type="monotone"
            dataKey="price"
            stroke="#1B2321"
            strokeWidth={1.5}
            fill="url(#priceFill)"
            dot={false}
            activeDot={{ r: 3.5, fill: "#1B2321", stroke: "#F8FAF8", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
