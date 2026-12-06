import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { openExternal } from "../platform";
import { getMaterialDetail } from "../api";
import { classifyZ, formatPrice, type MaterialDetailResponse } from "../types";
import { useAppStore } from "../store";
import { ChangeFigure, ElementSymbol, HEAT } from "../components/MaterialTile";
import { Breadcrumb } from "../components/Breadcrumb";
import { SpecsTable } from "../components/SpecsTable";
import { PriceChart } from "../components/PriceChart";
import { PriceTierTable } from "../components/PriceTierTable";
import { SupplierTable } from "../components/SupplierTable";
import { CertificationList } from "../components/CertificationList";
import { CostCalculator } from "../components/CostCalculator";
import { KnowledgeSheet } from "../components/KnowledgeSheet";

export function MaterialDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<MaterialDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setDetail(null);
    setError(null);
    getMaterialDetail(id)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") navigate(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  if (!id) return null;

  if (error) {
    return (
      <div className="p-6">
        <div className="text-garnet text-sm">Couldn't load this material: {error}</div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="h-full flex flex-col">
        <div className="px-6 py-4 border-b border-border shrink-0">
          <div className="h-4 w-48 bg-surface-2 rounded animate-pulse" />
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-muted text-sm">Loading…</div>
        </div>
      </div>
    );
  }

  return <DetailContent detail={detail} />;
}

function DetailContent({ detail }: { detail: MaterialDetailResponse }) {
  const navigate = useNavigate();
  const { material, history, suppliers, industry_uses, related, tags, variants } = detail;
  const z = classifyZ(detail.z_score_1y);
  const market = material.source_type !== "static" && material.source_type !== "manual";
  const zTone = z.includes("cheap") ? "text-verdigris" : z.includes("expensive") ? "text-garnet" : "text-ink-dim";
  const zSentence =
    detail.z_score_1y === null
      ? "Not enough price history yet to compare with its past year."
      : `${z.includes("cheap") ? "Cheaper than usual" : z.includes("expensive") ? "Pricier than usual" : "About its usual price"}: ${Math.abs(
          detail.z_score_1y,
        ).toFixed(1)} standard deviations ${detail.z_score_1y < 0 ? "below" : "above"} its 1-year average.`;
  const allMaterials = useAppStore((s) => s.materials);
  const nameOf = (id: string) => allMaterials.find((m) => m.material.id === id)?.material.name ?? id;
  const lastPrice = history.length > 0 ? history[history.length - 1] : null;
  const subcategoryLabel = material.subcategory?.replace(/-/g, " ") ?? "";

  const crumbs = [
    { label: "Prices", to: "/" },
    { label: material.category.charAt(0).toUpperCase() + material.category.slice(1), to: `/category/${material.category}` },
    ...(subcategoryLabel ? [{ label: subcategoryLabel.charAt(0).toUpperCase() + subcategoryLabel.slice(1) }] : []),
    { label: material.name },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto">
        {/* Breadcrumb */}
        <div className="px-6 py-3 border-b border-border">
          <Breadcrumb crumbs={crumbs} />
        </div>

        {/* Hero */}
        <div className="px-6 py-8 border-b border-border">
          <div className="flex flex-col sm:flex-row sm:items-start gap-6">
            <div
              className={`w-28 h-28 shrink-0 rounded-[3px] border p-3 flex flex-col justify-between ${
                market ? HEAT[z] : "border-dashed border-border"
              }`}
            >
              <ElementSymbol id={material.id} name={material.name} size={2.6} />
              <span className="text-xxs text-ink-dim">per {material.unit}</span>
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="font-expanded text-3xl sm:text-[2.5rem] font-bold leading-[1.1] tracking-tight">
                {material.name}
              </h1>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="figures text-2xl font-semibold">
                  {lastPrice ? formatPrice(lastPrice.price_usd, material.unit) : "No price yet"}
                </span>
                <ChangeFigure pct={detail.change_pct_1d} className="text-sm text-ink-dim" />
                {lastPrice && (
                  <span className="text-sm text-muted">
                    {market ? `Close of ${formatDay(lastPrice.observed_at)}` : "Reference price, not market-traded"}
                  </span>
                )}
              </div>
              {market && lastPrice && <p className={`mt-1.5 text-sm ${zTone}`}>{zSentence}</p>}
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-3">
                  {tags.map((t) => (
                    <span key={t} className="px-1.5 py-0.5 text-xxs rounded-[3px] border border-border text-ink-dim">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {material.description && (
                <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink-dim max-w-[65ch]">
                  {material.description}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Specs */}
        {detail.specs.length > 0 && (
          <Section title="Specifications">
            <SpecsTable specs={detail.specs} />
          </Section>
        )}

        {/* Price chart */}
        {history.length > 0 && (
          <Section title="Price history">
            <PriceChart history={history} unit={material.unit} />
          </Section>
        )}

        {/* Price tiers */}
        {detail.price_tiers.length > 0 && (
          <Section title="Volume pricing">
            <PriceTierTable tiers={detail.price_tiers} unit={material.unit} />
          </Section>
        )}

        {/* Form variants */}
        {variants.length > 0 && (
          <Section title="Form variants">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xxs text-muted">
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
                    <td className="py-1 text-muted text-xxs">{v.source_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {/* Suppliers */}
        {suppliers.length > 0 && (
          <Section title="Suppliers">
            <SupplierTable suppliers={suppliers} />
          </Section>
        )}

        {/* Industry uses */}
        {industry_uses.length > 0 && (
          <Section title="Industry applications">
            <ul className="space-y-1 text-sm">
              {industry_uses.map((u) => (
                <li key={u.id} className="flex items-center gap-2">
                  {u.company && <span className="font-medium">{u.company}</span>}
                  {u.product && <span className="text-muted">— {u.product}</span>}
                  {u.role && (
                    <span className="text-xxs text-muted bg-surface-2 px-1.5 py-0.5 rounded">
                      {u.role}
                    </span>
                  )}
                  {u.reference_url && (
                    <button
                      onClick={() => openExternal(u.reference_url!)}
                      className="text-link hover:text-ink text-xxs cursor-pointer"
                    >
                      ref
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Cost calculator */}
        {lastPrice && (
          <Section title="Cost calculator">
            <CostCalculator pricePerUnit={lastPrice.price_usd} unit={material.unit} />
          </Section>
        )}

        {/* Knowledge sheet */}
        {material.knowledge_path && (
          <KnowledgeSheet knowledgePath={material.knowledge_path} />
        )}

        {/* Certifications */}
        {detail.certifications.length > 0 && (
          <Section title="Certifications and standards">
            <CertificationList certifications={detail.certifications} />
          </Section>
        )}

        {/* Related materials */}
        {related.length > 0 && (
          <Section title="Related materials">
            <div className="flex gap-2 flex-wrap">
              {related.map((r) => (
                <button
                  key={`${r.material_id}-${r.related_id}`}
                  onClick={() => navigate(`/material/${r.related_id}`)}
                  className="flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-[3px] border border-border bg-surface hover:border-ink transition-colors"
                >
                  <span className="w-11 h-11 shrink-0 flex items-center justify-center rounded-[2px] bg-surface-2">
                    <ElementSymbol id={r.related_id} name={nameOf(r.related_id)} size={1} />
                  </span>
                  <span className="text-left">
                    <span className="block text-sm text-ink">{nameOf(r.related_id)}</span>
                    <span className="block text-xxs text-muted">{r.relation}</span>
                  </span>
                </button>
              ))}
            </div>
          </Section>
        )}

        {/* Footer metadata */}
        <div className="px-6 py-4 text-xxs text-muted flex flex-wrap gap-x-6 gap-y-1 justify-between">
          <span>
            Price source: {sourceLabel(material.source_type, material.source_config)}, {detail.history.length}{" "}
            price points
          </span>
          {detail.last_refresh_at && (
            <span>
              Last checked {new Date(detail.last_refresh_at).toLocaleString()}
              {!detail.last_refresh_ok && detail.last_refresh_error && (
                <span className="text-garnet ml-2">{detail.last_refresh_error}</span>
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-6 py-6 border-b border-border">
      <h2 className="font-expanded text-[0.9375rem] font-semibold text-ink mb-3">{title}</h2>
      {children}
    </section>
  );
}

function sourceLabel(type: string, config: Record<string, unknown>): string {
  if (type === "yahoo") return `Yahoo Finance futures (${String(config.ticker ?? "")})`;
  if (type === "static") return "reference price from the catalog";
  return type;
}

function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
