import { memo, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { classifyZ, type MaterialView, type ZBucket } from "../types";
import { symbolFor, symbolParts } from "../symbols";

/** Tile background for a market-traded material, by price vs. its past year. */
export const HEAT: Record<ZBucket, string> = {
  strong_cheap: "bg-z-strong-cheap border-z-strong-cheap",
  cheap: "bg-z-cheap border-z-cheap",
  neutral: "bg-z-neutral border-border",
  expensive: "bg-z-expensive border-z-expensive",
  strong_expensive: "bg-z-strong-expensive border-z-strong-expensive",
  insufficient: "bg-z-neutral border-border",
};

export function isMarketPriced(view: MaterialView): boolean {
  return view.material.source_type !== "static" && view.material.source_type !== "manual";
}

/** Shrink factor so 3-, 4- and 5-letter codes fit the box a 2-letter symbol fills. */
const LENGTH_SCALE = [1, 1, 1, 0.83, 0.69, 0.6];

/** An element-style symbol; `size` is the font size, in rem, of a 1–2 letter symbol. */
export function ElementSymbol({ id, name, size = 1.75 }: { id: string; name: string; size?: number }) {
  const parts = symbolParts(symbolFor(id, name));
  // Subscript digits take about 60% of a letter's width.
  const width = Math.floor(parts.reduce((w, p) => w + p.text.length * (p.sub ? 0.6 : 1), 0));
  const scale = LENGTH_SCALE[Math.min(width, LENGTH_SCALE.length - 1)];
  return (
    <span
      className="font-semibold leading-none tracking-tight whitespace-nowrap"
      style={{ fontStretch: "112%", fontSize: `${size * scale}rem` }}
    >
      {parts.map((p, i) =>
        p.sub ? (
          <sub key={i} className="text-[0.6em] align-baseline relative top-[0.25em]">
            {p.text}
          </sub>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  );
}

export function formatTilePrice(price: number): string {
  if (price >= 100000) return `$${(price / 1000).toFixed(0)}k`;
  if (price >= 10000) return `$${(price / 1000).toFixed(1)}k`;
  if (price >= 1000) return `$${Math.round(price).toLocaleString("en-US")}`;
  if (price >= 100) return `$${price.toFixed(0)}`;
  if (price >= 1) return `$${price.toFixed(2)}`;
  if (price >= 0.01) return `$${price.toFixed(3)}`;
  return `$${price.toFixed(4)}`;
}

export function ChangeFigure({ pct, className }: { pct: number | null; className?: string }) {
  if (pct === null || Math.abs(pct) < 0.005) return null;
  return (
    <span className={`figures ${className ?? ""}`}>
      {pct > 0 ? "▲" : "▼"}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

export const MaterialTile = memo(function MaterialTile({ view }: { view: MaterialView }) {
  const { material, current_price } = view;
  const market = isMarketPriced(view);
  const heat = market ? HEAT[classifyZ(view.z_score_1y)] : "bg-transparent border-border border-dashed";

  // Light the tile up once when a live update changes its price.
  const previous = useRef(current_price);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (previous.current !== null && current_price !== null && previous.current !== current_price) {
      setFlash(true);
    }
    previous.current = current_price;
  }, [current_price]);

  const zText =
    view.z_score_1y === null
      ? market
        ? "not enough history to compare"
        : "reference price, not market-traded"
      : `${Math.abs(view.z_score_1y).toFixed(1)} standard deviations ${view.z_score_1y < 0 ? "below" : "above"} its 1-year average`;

  return (
    <Link
      to={`/material/${material.id}`}
      title={`${material.name}: ${zText}`}
      onAnimationEnd={() => setFlash(false)}
      className={`group relative flex flex-col justify-between h-[5.75rem] p-2 rounded-[3px] border text-ink transition-colors hover:border-ink ${heat} ${flash ? "tile-flash" : ""}`}
    >
      <div className="flex items-start justify-between gap-1">
        <ElementSymbol id={material.id} name={material.name} />
        <ChangeFigure pct={view.change_pct_1d} className="text-[0.625rem] text-ink-dim mt-0.5" />
      </div>
      <div className="min-w-0">
        <div className="text-[0.6875rem] text-ink-dim truncate">{material.name}</div>
        <div className="flex items-baseline gap-1 min-w-0">
          <span className="figures text-[0.9375rem] font-semibold">
            {current_price === null ? "—" : formatTilePrice(current_price)}
          </span>
          <span className="text-[0.625rem] text-muted truncate">/{material.unit}</span>
        </div>
      </div>
      {!view.last_refresh_ok && market && (
        <span
          className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-garnet"
          title={`Last update failed: ${view.last_refresh_error ?? "unknown error"}`}
        />
      )}
    </Link>
  );
});
