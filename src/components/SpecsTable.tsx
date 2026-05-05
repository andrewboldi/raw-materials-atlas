import type { MaterialSpec } from "../types";

const SPEC_LABELS: Record<string, string> = {
  density_g_cm3: "Density (g/cm³)",
  melting_c: "Melting Point (°C)",
  boiling_c: "Boiling Point (°C)",
  youngs_modulus_gpa: "Young's Modulus (GPa)",
  tensile_strength_mpa: "Tensile Strength (MPa)",
  electrical_conductivity_ms_m: "Elec. Conductivity (MS/m)",
  thermal_conductivity_w_mk: "Thermal Cond. (W/m·K)",
  common_grades: "Common Grades",
  hardness: "Hardness",
  crystal_structure: "Crystal Structure",
  atomic_number: "Atomic Number",
  atomic_mass: "Atomic Mass",
};

interface Props {
  specs: MaterialSpec[];
}

export function SpecsTable({ specs }: Props) {
  if (specs.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
      {specs.map((s) => (
        <div key={s.spec_key} className="flex justify-between">
          <dt className="text-muted">
            {SPEC_LABELS[s.spec_key] ?? s.spec_key.replace(/_/g, " ")}
          </dt>
          <dd className="font-mono text-ink">
            {s.spec_value}
            {s.spec_unit && <span className="text-muted ml-1">{s.spec_unit}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
