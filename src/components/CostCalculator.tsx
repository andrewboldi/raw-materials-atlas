import { useState } from "react";

interface Props {
  pricePerUnit: number;
  unit: string;
}

export function CostCalculator({ pricePerUnit, unit }: Props) {
  const [qty, setQty] = useState("");

  const qtyNum = parseFloat(qty);
  const total = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum * pricePerUnit : null;

  return (
    <div className="flex items-center gap-3 text-sm">
      <label className="text-muted shrink-0">Qty:</label>
      <input
        type="number"
        min="0"
        step="any"
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        placeholder="0"
        className="w-24 px-2 py-1 rounded bg-surface-2 border border-border text-ink font-mono text-right focus:outline-none focus:border-blue-500"
      />
      <span className="text-muted">× ${pricePerUnit.toFixed(4)}/{unit}</span>
      <span className="text-muted">=</span>
      <span className="font-mono font-semibold">
        {total !== null ? `$${total.toFixed(2)}` : "—"}
      </span>
    </div>
  );
}
