import type { PriceTier } from "../types";

interface Props {
  tiers: PriceTier[];
  unit: string;
}

export function PriceTierTable({ tiers, unit }: Props) {
  if (tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xxs text-muted uppercase tracking-wider">
          <th className="py-1.5 font-medium">Quantity</th>
          <th className="py-1.5 font-medium text-right">Price</th>
          <th className="py-1.5 font-medium">Notes</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((t, i) => (
          <tr key={i} className="border-t border-border/50">
            <td className="py-1.5 font-mono">
              {t.min_qty.toLocaleString()}
              {t.max_qty !== null ? `–${t.max_qty.toLocaleString()}` : "+"}{" "}
              <span className="text-muted">{t.unit}</span>
            </td>
            <td className="py-1.5 text-right font-mono">
              ${t.price_usd.toFixed(2)}/{unit}
            </td>
            <td className="py-1.5 text-muted text-xxs">{t.notes ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
