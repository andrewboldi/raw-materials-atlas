import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { openExternal } from "../platform";
import { getMaterialDetail } from "../api";
import {
  classifyZ,
  formatChangePct,
  formatPrice,
  type MaterialDetailResponse,
} from "../types";
import { getMaterialIcon } from "../assets/materialIcons";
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
        <div className="text-red-400 text-sm">Error loading material: {error}</div>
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
  const zLabel = z.replace("_", " ");
  const lastPrice = history.length > 0 ? history[history.length - 1] : null;
  const subcategoryLabel = material.subcategory?.replace(/-/g, " ") ?? "";

  const crumbs = [
    { label: "Catalog", to: "/" },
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
        <div className="px-6 py-6 border-b border-border">
          <div className="flex items-start gap-6">
            <img
              src={getMaterialIcon(material.id)}
              alt={material.name}
              className="w-20 h-20 opacity-80 shrink-0"
            />
            <div className="flex-1">
              <h1 className="text-2xl font-bold">{material.name}</h1>
              <div className="flex items-center gap-3 mt-1 text-sm text-muted">
                <span className="capitalize">{material.category}</span>
                {lastPrice && (
                  <span className="font-mono text-ink text-lg">
                    {formatPrice(lastPrice.price_usd, material.unit)}
                  </span>
                )}
                {detail.change_pct_1d !== null && (
                  <span className={detail.change_pct_1d >= 0 ? "text-green-400" : "text-red-400"}>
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
                  {detail.z_score_1y !== null && ` (${detail.z_score_1y.toFixed(2)}σ)`}
                </span>
              </div>
              {tags.length > 0 && (
                <div className="flex gap-1 mt-2">
                  {tags.map((t) => (
                    <span key={t} className="px-1.5 py-0.5 text-xxs rounded bg-surface-2 text-muted">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {material.description && (
                <p className="mt-3 text-sm text-ink-dim">{material.description}</p>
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
          <Section title="Price History">
            <PriceChart history={history} unit={material.unit} />
          </Section>
        )}

        {/* Price tiers */}
        {detail.price_tiers.length > 0 && (
          <Section title="Volume Pricing">
            <PriceTierTable tiers={detail.price_tiers} unit={material.unit} />
          </Section>
        )}

        {/* Form variants */}
        {variants.length > 0 && (
          <Section title="Form Variants">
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
          <Section title="Industry Applications">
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
                      className="text-blue-400 hover:text-blue-300 text-xxs cursor-pointer"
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
          <Section title="Cost Calculator">
            <CostCalculator pricePerUnit={lastPrice.price_usd} unit={material.unit} />
          </Section>
        )}

        {/* Knowledge sheet */}
        {material.knowledge_path && (
          <KnowledgeSheet knowledgePath={material.knowledge_path} />
        )}

        {/* Certifications */}
        {detail.certifications.length > 0 && (
          <Section title="Certifications & Standards">
            <CertificationList certifications={detail.certifications} />
          </Section>
        )}

        {/* Related materials */}
        {related.length > 0 && (
          <Section title="Related Materials">
            <div className="flex gap-2 flex-wrap">
              {related.map((r) => (
                <button
                  key={`${r.material_id}-${r.related_id}`}
                  onClick={() => navigate(`/material/${r.related_id}`)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-surface-2 border border-border hover:bg-surface-3 cursor-pointer transition-colors"
                >
                  <img
                    src={getMaterialIcon(r.related_id)}
                    alt=""
                    className="w-5 h-5 opacity-70"
                  />
                  <span className="text-xs text-ink-dim">{r.related_id}</span>
                  <span className="text-xxs text-muted">({r.relation})</span>
                </button>
              ))}
            </div>
          </Section>
        )}

        {/* Footer metadata */}
        <div className="px-6 py-3 border-t border-border text-xxs text-muted flex justify-between">
          <span>
            Source: {material.source_type} | {detail.history.length} price points
          </span>
          {detail.last_refresh_at && (
            <span>
              Last refresh: {new Date(detail.last_refresh_at).toLocaleString()}
              {!detail.last_refresh_ok && detail.last_refresh_error && (
                <span className="text-red-400 ml-2">{detail.last_refresh_error}</span>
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
    <div className="px-6 py-4 border-b border-border">
      <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
        {title}
      </h3>
      {children}
    </div>
  );
}
