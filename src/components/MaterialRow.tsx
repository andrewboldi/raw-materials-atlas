import { memo } from "react";
import { useAppStore } from "../store";
import {
  classifyZ,
  formatChangePct,
  Z_COLORS,
  type MaterialView,
} from "../types";

interface Props {
  view: MaterialView;
}

export const MaterialRow = memo(function MaterialRow({ view }: Props) {
  const selectMaterial = useAppStore((s) => s.selectMaterial);
  const z = classifyZ(view.z_score_1y);
  const bgClass = Z_COLORS[z];
  const changePct = formatChangePct(view.change_pct_1d);
  const changeColor =
    view.change_pct_1d === null
      ? "text-muted"
      : view.change_pct_1d > 0
        ? "text-green-400"
        : view.change_pct_1d < 0
          ? "text-red-400"
          : "text-muted";

  return (
    <tr
      className={`${bgClass} hover:bg-surface-2 cursor-pointer transition-colors border-b border-border/50`}
      onClick={() => selectMaterial(view.material.id)}
      title={`${view.material.name} — Z-score: ${view.z_score_1y?.toFixed(2) ?? "N/A"}`}
    >
      <td className="pl-3 pr-1 py-[3px] truncate max-w-[140px] font-medium">
        {view.material.name}
      </td>
      <td className="px-1 py-[3px] text-right font-mono tabular-nums">
        {view.current_price !== null
          ? formatPriceShort(view.current_price)
          : "—"}
      </td>
      <td className="px-1 py-[3px] text-right text-muted">
        /{view.material.unit}
      </td>
      <td
        className={`pr-3 pl-1 py-[3px] text-right font-mono tabular-nums text-xxs ${changeColor}`}
      >
        {changePct}
      </td>
    </tr>
  );
});

function formatPriceShort(price: number): string {
  if (price >= 100000) return `$${(price / 1000).toFixed(0)}k`;
  if (price >= 10000) return `$${(price / 1000).toFixed(1)}k`;
  if (price >= 1000) return `$${price.toFixed(0)}`;
  if (price >= 100) return `$${price.toFixed(1)}`;
  if (price >= 1) return `$${price.toFixed(2)}`;
  if (price >= 0.01) return `$${price.toFixed(3)}`;
  return `$${price.toFixed(4)}`;
}
