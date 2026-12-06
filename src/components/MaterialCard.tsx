import { useNavigate } from "react-router-dom";
import { classifyZ, formatPrice, isMarketPriced, type MaterialView } from "../types";
import { ChangeFigure, ElementSymbol, HEAT } from "./MaterialTile";

interface Props {
  view: MaterialView;
}

export function MaterialCard({ view }: Props) {
  const navigate = useNavigate();
  const z = classifyZ(view.z_score_1y);
  const market = isMarketPriced(view);

  return (
    <button
      onClick={() => navigate(`/material/${view.material.id}`)}
      className="flex items-center gap-3 p-2.5 rounded-[3px] border border-border bg-surface hover:border-ink transition-colors text-left w-full"
    >
      <span
        className={`w-14 h-14 shrink-0 flex items-center justify-center rounded-[2px] border ${
          market ? HEAT[z] : "border-dashed border-border"
        }`}
      >
        <ElementSymbol id={view.material.id} name={view.material.name} size={1.3} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{view.material.name}</div>
        <div className="text-xxs text-muted capitalize">
          {view.material.subcategory?.replace(/-/g, " ") ?? view.material.category}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-sm figures font-semibold">
          {formatPrice(view.current_price, view.material.unit)}
        </div>
        <ChangeFigure pct={view.change_pct_1d} className="block text-xxs text-ink-dim" />
        {(z.includes("cheap") || z.includes("expensive")) && (
          <div className={`text-xxs mt-0.5 ${z.includes("cheap") ? "text-verdigris" : "text-garnet"}`}>
            {z.includes("cheap") ? "Cheaper than usual" : "Pricier than usual"}
          </div>
        )}
      </div>
    </button>
  );
}
