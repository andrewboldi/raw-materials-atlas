import { openExternal } from "../platform";
import type { Supplier } from "../types";

interface Props {
  suppliers: Supplier[];
}

export function SupplierTable({ suppliers }: Props) {
  if (suppliers.length === 0) return null;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xxs text-muted uppercase tracking-wider">
          <th className="py-1.5 font-medium">Supplier</th>
          <th className="py-1.5 font-medium text-right">Min Order</th>
          <th className="py-1.5 font-medium text-right">Min $</th>
          <th className="py-1.5 font-medium text-right">Lead Time</th>
          <th className="py-1.5 font-medium"></th>
        </tr>
      </thead>
      <tbody>
        {suppliers.map((s) => (
          <tr key={s.id} className="border-t border-border/50">
            <td className="py-1.5">{s.name}</td>
            <td className="py-1.5 text-right text-muted">
              {s.min_order_qty !== null
                ? `${s.min_order_qty} ${s.min_order_unit ?? ""}`
                : "—"}
            </td>
            <td className="py-1.5 text-right font-mono">
              {s.min_order_usd !== null ? `$${s.min_order_usd.toFixed(2)}` : "—"}
            </td>
            <td className="py-1.5 text-right text-muted text-xxs">
              {s.lead_time_days !== null
                ? `${s.lead_time_days}d`
                : s.lead_time_notes ?? "—"}
            </td>
            <td className="py-1.5 text-right">
              <button
                onClick={() => openExternal(s.url)}
                className="text-blue-400 hover:text-blue-300 text-xxs cursor-pointer"
              >
                Visit →
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
