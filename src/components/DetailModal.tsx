import { useCallback, useEffect, useState } from "react";
import { useAppStore } from "../store";
import { getMaterialDetail } from "../api";
import {
  classifyZ,
  formatChangePct,
  formatPrice,
  type MaterialDetailResponse,
} from "../types";
import { PriceChart } from "./PriceChart";
import { CostCalculator } from "./CostCalculator";
import { KnowledgeSheet } from "./KnowledgeSheet";

interface Props {
  materialId: string;
}

export function DetailModal({ materialId }: Props) {
  const close = useAppStore((s) => s.selectMaterial);
  const [detail, setDetail] = useState<MaterialDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError(null);
    getMaterialDetail(materialId)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [materialId]);

  const handleBackdrop = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) close(null);
    },
    [close],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-6"
      onClick={handleBackdrop}
    >
      <div className="bg-surface rounded-lg border border-border w-[85vw] max-h-[88vh] overflow-y-auto shadow-2xl">
        {error && (
          <div className="p-6 text-red-400 text-sm">Error: {error}</div>
        )}
        {!detail && !error && (
          <div className="p-6 text-muted text-sm">Loading…</div>
        )}
        {detail && <DetailContent detail={detail} onClose={() => close(null)} />}
      </div>
    </div>
  );
}

function DetailContent({
  detail,
  onClose,
}: {
  detail: MaterialDetailResponse;
  onClose: () => void;
}) {
  const selectMaterial = useAppStore((s) => s.selectMaterial);
  const { material, history, suppliers, industry_uses, related, tags, variants } =
    detail;
  const z = classifyZ(detail.z_score_1y);
  const zLabel = z.replace("_", " ");
  const lastPrice = history.length > 0 ? history[history.length - 1] : null;

  return (
    <div className="divide-y divide-border">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <h2 className="text-xl font-bold">{material.name}</h2>
          <div className="flex items-center gap-3 mt-1 text-sm text-muted">
            <span className="capitalize">{material.category}</span>
            {lastPrice && (
              <span className="font-mono text-ink">
                {formatPrice(lastPrice.price_usd, material.unit)}
              </span>
            )}
            {detail.change_pct_1d !== null && (
              <span
                className={
                  detail.change_pct_1d >= 0 ? "text-green-400" : "text-red-400"
                }
              >
                {formatChangePct(detail.change_pct_1d)}
              </span>
            )}
            <span
              className={`px-2 py-0.5 text-xxs rounded capitalize ${
                z === "strong_cheap" || z === "cheap"
                  ? "bg-green-900/40 text-green-300"
                  : z === "strong_expensive" || z === "expensive"
                    ? "bg-red-900/40 text-red-300"
                    : "bg-surface-2 text-muted"
              }`}
            >
              {zLabel}
              {detail.z_score_1y !== null &&
                ` (${detail.z_score_1y.toFixed(2)}σ)`}
            </span>
          </div>
          {tags.length > 0 && (
            <div className="flex gap-1 mt-2">
              {tags.map((t) => (
                <span
                  key={t}
                  className="px-1.5 py-0.5 text-xxs rounded bg-surface-2 text-muted"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={onClose}
          className="text-muted hover:text-ink text-xl px-2"
        >
          ✕
        </button>
      </div>

      {/* Price chart */}
      {history.length > 0 && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Price History
          </h3>
          <PriceChart history={history} unit={material.unit} />
        </div>
      )}

      {/* Form variants */}
      {variants.length > 0 && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Form Variants
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xxs text-muted uppercase">
                <th className="py-1 font-medium">Form</th>
                <th className="py-1 font-medium">Unit</th>
                <th className="py-1 font-medium">Source</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.id} className="border-t border-border/50">
                  <td className="py-1">{v.name}</td>
                  <td className="py-1 text-muted">/{v.unit}</td>
                  <td className="py-1 text-muted text-xxs">
                    {v.source_type}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Suppliers */}
      {suppliers.length > 0 && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Suppliers
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xxs text-muted uppercase">
                <th className="py-1 font-medium">Supplier</th>
                <th className="py-1 font-medium text-right">Min Order</th>
                <th className="py-1 font-medium text-right">Min $</th>
                <th className="py-1 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="border-t border-border/50">
                  <td className="py-1">{s.name}</td>
                  <td className="py-1 text-right text-muted">
                    {s.min_order_qty !== null
                      ? `${s.min_order_qty} ${s.min_order_unit ?? ""}`
                      : "—"}
                  </td>
                  <td className="py-1 text-right font-mono">
                    {s.min_order_usd !== null
                      ? `$${s.min_order_usd.toFixed(2)}`
                      : "—"}
                  </td>
                  <td className="py-1 text-right">
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-400 hover:text-blue-300 text-xxs"
                    >
                      Visit →
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Industry uses */}
      {industry_uses.length > 0 && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Industry Applications
          </h3>
          <ul className="space-y-1 text-sm">
            {industry_uses.map((u) => (
              <li key={u.id} className="flex items-center gap-2">
                {u.company && (
                  <span className="font-medium">{u.company}</span>
                )}
                {u.product && <span className="text-muted">— {u.product}</span>}
                {u.role && (
                  <span className="text-xxs text-muted bg-surface-2 px-1.5 py-0.5 rounded">
                    {u.role}
                  </span>
                )}
                {u.reference_url && (
                  <a
                    href={u.reference_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 hover:text-blue-300 text-xxs"
                  >
                    ref
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Cost calculator */}
      {lastPrice && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Cost Calculator
          </h3>
          <CostCalculator
            pricePerUnit={lastPrice.price_usd}
            unit={material.unit}
          />
        </div>
      )}

      {/* Specs + Knowledge sheet */}
      {material.knowledge_path && (
        <KnowledgeSheet knowledgePath={material.knowledge_path} />
      )}

      {/* Related / substitutes */}
      {related.length > 0 && (
        <div className="px-6 py-4">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Related Materials
          </h3>
          <div className="flex gap-2 flex-wrap">
            {related.map((r) => (
              <button
                key={`${r.material_id}-${r.related_id}`}
                onClick={() => selectMaterial(r.related_id)}
                className="px-2 py-1 text-xs rounded bg-surface-2 text-ink-dim border border-border hover:bg-surface-3 cursor-pointer transition-colors"
              >
                {r.related_id}
                <span className="text-xxs text-muted ml-1">({r.relation})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Refresh info */}
      <div className="px-6 py-3 text-xxs text-muted flex justify-between">
        <span>
          Source: {material.source_type} | {detail.history.length} price points
        </span>
        {detail.last_refresh_at && (
          <span>
            Last refresh:{" "}
            {new Date(detail.last_refresh_at).toLocaleString()}
            {!detail.last_refresh_ok && detail.last_refresh_error && (
              <span className="text-red-400 ml-2">
                ⚠ {detail.last_refresh_error}
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
