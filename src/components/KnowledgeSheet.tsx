import { useEffect, useState, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { open } from "@tauri-apps/plugin-shell";
import { readKnowledgeSheet } from "../api";

interface Props {
  knowledgePath: string;
}

interface ParsedSheet {
  specs: Record<string, string>;
  body: string;
}

function parseSheet(raw: string): ParsedSheet {
  const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!fmMatch) {
    return { specs: {}, body: raw };
  }
  const yamlBlock = fmMatch[1];
  const body = fmMatch[2];
  const specs: Record<string, string> = {};
  for (const line of yamlBlock.split("\n")) {
    const m = line.match(/^(\w[\w_]*)\s*:\s*(.+)$/);
    if (m) {
      const key = m[1];
      if (["id", "name", "tags", "substitutes", "references"].includes(key)) continue;
      specs[key] = m[2].trim();
    }
  }
  return { specs, body };
}

const SPEC_LABELS: Record<string, string> = {
  density_g_cm3: "Density (g/cm³)",
  melting_c: "Melting Point (°C)",
  boiling_c: "Boiling Point (°C)",
  youngs_modulus_gpa: "Young's Modulus (GPa)",
  tensile_strength_mpa: "Tensile Strength (MPa)",
  electrical_conductivity_ms_m: "Elec. Conductivity (MS/m)",
  thermal_conductivity_w_mk: "Thermal Cond. (W/m·K)",
  common_grades: "Common Grades",
};

export function KnowledgeSheet({ knowledgePath }: Props) {
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSheet(null);
    setError(null);
    readKnowledgeSheet(knowledgePath)
      .then((raw) => {
        if (!cancelled) setSheet(parseSheet(raw));
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [knowledgePath]);

  if (error) return null;
  if (!sheet) return <div className="text-xxs text-muted">Loading sheet…</div>;

  const specEntries = Object.entries(sheet.specs);

  return (
    <>
      {specEntries.length > 0 && (
        <div className="px-6 py-4 border-t border-border">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Specifications
          </h3>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {specEntries.map(([key, val]) => (
              <div key={key} className="flex justify-between">
                <dt className="text-muted">{SPEC_LABELS[key] ?? key.replace(/_/g, " ")}</dt>
                <dd className="font-mono text-ink">{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {sheet.body.trim().length > 0 && (
        <div className="px-6 py-4 border-t border-border">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
            Knowledge Sheet
          </h3>
          <div className="prose prose-invert prose-sm max-w-none text-ink-dim">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }: ComponentProps<"a">) => (
                  <button
                    onClick={() => { if (href) open(href); }}
                    className="text-blue-400 hover:text-blue-300 hover:underline cursor-pointer"
                  >
                    {children}
                  </button>
                ),
              }}
            >
              {sheet.body}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </>
  );
}
