import { useNavigate } from "react-router-dom";
import { getMaterialIcon } from "../assets/materialIcons";
import { classifyZ, formatChangePct, formatPrice, type MaterialView } from "../types";

interface Props {
  view: MaterialView;
}

export function MaterialCard({ view }: Props) {
  const navigate = useNavigate();
  const z = classifyZ(view.z_score_1y);

  return (
    <button
      onClick={() => navigate(`/material/${view.material.id}`)}
      className="flex items-center gap-3 p-3 rounded-lg border border-border bg-surface hover:bg-surface-2 transition-colors text-left cursor-pointer w-full"
    >
      <img
        src={getMaterialIcon(view.material.id)}
        alt=""
        className="w-10 h-10 opacity-80 shrink-0"
      />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{view.material.name}</div>
        <div className="text-xxs text-muted capitalize">
          {view.material.subcategory?.replace(/-/g, " ") ?? view.material.category}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-sm font-mono">
          {formatPrice(view.current_price, view.material.unit)}
        </div>
        {view.change_pct_1d !== null && (
          <div
            className={`text-xxs font-mono ${
              view.change_pct_1d >= 0 ? "text-green-400" : "text-red-400"
            }`}
          >
            {formatChangePct(view.change_pct_1d)}
          </div>
        )}
        {z !== "insufficient" && z !== "neutral" && (
          <div
            className={`text-xxs mt-0.5 ${
              z.includes("cheap") ? "text-green-400" : "text-red-400"
            }`}
          >
            {z.replace("_", " ")}
          </div>
        )}
      </div>
    </button>
  );
}
