import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../store";
import { LocalEditsNote } from "../components/LocalEditsNote";
import {
  cloneBomTemplate,
  createBomTemplate,
  addBomItem,
  updateBomItem,
  removeBomItem,
} from "../api";
import type { BomItemView } from "../types";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function fmtPrice(price: number | null): string {
  if (price === null) return "—";
  return `$${price.toFixed(2)}`;
}

export function BomTemplates() {
  const bomTemplates = useAppStore((s) => s.bomTemplates);
  const selectedBomId = useAppStore((s) => s.selectedBomId);
  const bomDetail = useAppStore((s) => s.bomDetail);
  const loadBomTemplates = useAppStore((s) => s.loadBomTemplates);
  const selectBom = useAppStore((s) => s.selectBom);
  const loadBomDetail = useAppStore((s) => s.loadBomDetail);
  const removeBomTemplate = useAppStore((s) => s.removeBomTemplate);
  const navigate = useNavigate();
  const allMaterials = useAppStore((s) => s.allMaterials);
  const loadAllMaterials = useAppStore((s) => s.loadAllMaterials);

  const [editing, setEditing] = useState(false);
  const [editQtys, setEditQtys] = useState<Record<string, number>>({});
  const [newItemMaterialId, setNewItemMaterialId] = useState("");
  const [newItemQty, setNewItemQty] = useState(1);
  const [newItemUnit, setNewItemUnit] = useState("ea");
  const [opError, setOpError] = useState<string | null>(null);

  useEffect(() => {
    loadBomTemplates();
  }, [loadBomTemplates]);

  useEffect(() => {
    if (editing && allMaterials.length === 0) {
      loadAllMaterials();
    }
  }, [editing, allMaterials.length, loadAllMaterials]);

  function startEditing() {
    if (!bomDetail) return;
    const qtys: Record<string, number> = {};
    for (const item of bomDetail.items) {
      qtys[item.material_id] = item.qty;
    }
    setEditQtys(qtys);
    setNewItemMaterialId("");
    setNewItemQty(1);
    setNewItemUnit("ea");
    setEditing(true);
  }

  async function saveEdits() {
    if (!bomDetail) return;
    setOpError(null);
    try {
      for (const item of bomDetail.items) {
        const newQty = editQtys[item.material_id];
        if (newQty !== undefined && newQty !== item.qty) {
          await updateBomItem({
            bom_id: item.bom_id,
            material_id: item.material_id,
            qty: newQty,
            unit: item.unit,
            notes: item.notes,
          });
        }
      }
      setEditing(false);
      await loadBomDetail(bomDetail.template.id);
    } catch (e) {
      setOpError(String(e));
    }
  }

  async function handleAddItem() {
    if (!bomDetail || !newItemMaterialId) return;
    setOpError(null);
    try {
      await addBomItem({
        bom_id: bomDetail.template.id,
        material_id: newItemMaterialId,
        qty: newItemQty,
        unit: newItemUnit,
        notes: null,
      });
      setNewItemMaterialId("");
      setNewItemQty(1);
      setNewItemUnit("ea");
      await loadBomDetail(bomDetail.template.id);
    } catch (e) {
      setOpError(String(e));
    }
  }

  async function handleRemoveItem(item: BomItemView) {
    if (!bomDetail) return;
    setOpError(null);
    try {
      await removeBomItem(item.bom_id, item.material_id);
      const updated = { ...editQtys };
      delete updated[item.material_id];
      setEditQtys(updated);
      await loadBomDetail(bomDetail.template.id);
    } catch (e) {
      setOpError(String(e));
    }
  }

  async function handleClone() {
    if (!bomDetail) return;
    const newName = prompt("New BOM name:", `${bomDetail.template.name} (copy)`);
    if (!newName) return;
    const newId = slugify(newName);
    if (!newId) return;
    setOpError(null);
    try {
      await cloneBomTemplate(bomDetail.template.id, newId, newName);
      await loadBomTemplates();
      selectBom(newId);
    } catch (e) {
      setOpError(String(e));
    }
  }

  async function handleDelete() {
    if (!bomDetail) return;
    const ok = confirm(`Delete "${bomDetail.template.name}"? This cannot be undone.`);
    if (!ok) return;
    setOpError(null);
    try {
      setEditing(false);
      await removeBomTemplate(bomDetail.template.id);
    } catch (e) {
      setOpError(String(e));
    }
  }

  async function handleNewBom() {
    const name = prompt("New BOM template name:");
    if (!name) return;
    const id = slugify(name);
    if (!id) return;
    setOpError(null);
    try {
      await createBomTemplate({ id, name, description: null });
      await loadBomTemplates();
      selectBom(id);
    } catch (e) {
      setOpError(String(e));
    }
  }

  const usedMaterialIds = new Set(bomDetail?.items.map((i) => i.material_id) ?? []);
  const availableMaterials = allMaterials.filter((m) => !usedMaterialIds.has(m.id));

  return (
    <div className="flex flex-col h-full">
      <LocalEditsNote />
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
      {/* Left sidebar */}
      <div className="w-full md:w-[250px] max-h-[40vh] md:max-h-none shrink-0 border-b md:border-b-0 md:border-r border-border flex flex-col bg-surface">
        <div className="px-3 py-1.5 text-xxs font-semibold text-muted border-b border-border">
          BOM templates
        </div>
        <div className="flex-1 overflow-y-auto">
          {bomTemplates.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setEditing(false);
                selectBom(t.id);
              }}
              className={`w-full text-left px-3 py-2 text-xs border-b border-border transition-colors ${
                t.id === selectedBomId
                  ? "bg-surface-2 text-ink"
                  : "text-muted hover:bg-surface-2/50"
              }`}
            >
              <div className="font-medium truncate">{t.name}</div>
              {bomDetail && bomDetail.template.id === t.id && (
                <div className="text-xxs text-muted mt-0.5">
                  {bomDetail.items.length} item{bomDetail.items.length !== 1 ? "s" : ""}
                </div>
              )}
            </button>
          ))}
          {bomTemplates.length === 0 && (
            <div className="px-3 py-6 text-xxs text-muted text-center">
              No BOM templates
            </div>
          )}
        </div>
        <div className="p-2 border-t border-border">
          <button
            onClick={handleNewBom}
            className="w-full px-3 py-1.5 text-xs bg-surface-2 hover:bg-border text-ink rounded transition-colors"
          >
            New BOM
          </button>
        </div>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex flex-col min-h-0 bg-background">
        {!selectedBomId && (
          <div className="flex-1 flex items-center justify-center text-muted text-sm">
            Pick a BOM template to see what it costs
          </div>
        )}

        {opError && (
          <div className="px-4 py-2 bg-garnet/10 border-b border-garnet/30 text-garnet text-xs">
            {opError}
            <button onClick={() => setOpError(null)} className="ml-2 text-garnet hover:text-ink">dismiss</button>
          </div>
        )}

        {selectedBomId && bomDetail && (
          <>
            {/* Header */}
            <div className="flex items-start justify-between px-4 py-3 border-b border-border shrink-0">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {bomDetail.template.name}
                </h2>
                {bomDetail.template.description && (
                  <p className="text-xs text-muted mt-0.5">
                    {bomDetail.template.description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {!editing && (
                  <button
                    onClick={startEditing}
                    className="px-2.5 py-1 text-xs bg-surface-2 hover:bg-border text-ink rounded transition-colors"
                  >
                    Edit
                  </button>
                )}
                {editing && (
                  <>
                    <button
                      onClick={saveEdits}
                      className="px-2.5 py-1 text-xs bg-ink hover:bg-ink-dim text-surface rounded transition-colors"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditing(false)}
                      className="px-2.5 py-1 text-xs bg-surface-2 hover:bg-border text-ink rounded transition-colors"
                    >
                      Cancel
                    </button>
                  </>
                )}
                <button
                  onClick={handleClone}
                  className="px-2.5 py-1 text-xs bg-surface-2 hover:bg-border text-ink rounded transition-colors"
                >
                  Clone
                </button>
                <button
                  onClick={handleDelete}
                  className="px-2.5 py-1 text-xs bg-garnet/10 hover:bg-garnet/20 text-garnet rounded transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>

            {/* Items table */}
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-background z-10">
                  <tr className="text-left text-xxs text-muted border-b border-border">
                    <th className="py-1.5 pr-2 font-medium">Material</th>
                    <th className="py-1.5 px-2 font-medium text-right w-20">Qty</th>
                    <th className="py-1.5 px-2 font-medium text-right w-16">Unit</th>
                    <th className="py-1.5 px-2 font-medium text-right w-24 font-mono">Price per unit</th>
                    <th className="py-1.5 px-2 font-medium text-right w-28 font-mono">Line total</th>
                    {editing && <th className="py-1.5 pl-2 font-medium w-16"></th>}
                  </tr>
                </thead>
                <tbody>
                  {bomDetail.items.map((item) => (
                    <tr
                      key={item.material_id}
                      className="border-b border-border/50 hover:bg-surface/30"
                    >
                      <td className="py-1.5 pr-2">
                        <button
                          onClick={() => navigate(`/material/${item.material_id}`)}
                          className="text-link hover:text-ink hover:underline text-left"
                        >
                          {item.material_name}
                        </button>
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {editing ? (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={editQtys[item.material_id] ?? item.qty}
                            onChange={(e) =>
                              setEditQtys({
                                ...editQtys,
                                [item.material_id]: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-16 bg-surface-2 border border-border rounded px-1 py-0.5 text-right text-xs font-mono text-ink"
                          />
                        ) : (
                          item.qty
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right text-muted">{item.unit}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {fmtPrice(item.current_price)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {fmtPrice(item.line_total)}
                      </td>
                      {editing && (
                        <td className="py-1.5 pl-2">
                          <button
                            onClick={() => handleRemoveItem(item)}
                            className="text-garnet hover:text-ink text-xxs"
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}

                  {/* Add item row in edit mode */}
                  {editing && (
                    <tr className="border-b border-border/50">
                      <td className="py-1.5 pr-2">
                        <select
                          value={newItemMaterialId}
                          onChange={(e) => setNewItemMaterialId(e.target.value)}
                          className="w-full bg-surface-2 border border-border rounded px-1 py-0.5 text-xs text-ink"
                        >
                          <option value="">Select material...</option>
                          {availableMaterials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={newItemQty}
                          onChange={(e) =>
                            setNewItemQty(parseFloat(e.target.value) || 0)
                          }
                          className="w-16 bg-surface-2 border border-border rounded px-1 py-0.5 text-right text-xs font-mono text-ink"
                        />
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        <input
                          type="text"
                          value={newItemUnit}
                          onChange={(e) => setNewItemUnit(e.target.value)}
                          className="w-12 bg-surface-2 border border-border rounded px-1 py-0.5 text-right text-xs text-ink"
                        />
                      </td>
                      <td className="py-1.5 px-2"></td>
                      <td className="py-1.5 px-2"></td>
                      <td className="py-1.5 pl-2">
                        <button
                          onClick={handleAddItem}
                          disabled={!newItemMaterialId}
                          className="text-verdigris hover:text-ink text-xxs disabled:text-muted disabled:cursor-not-allowed"
                        >
                          Add
                        </button>
                      </td>
                    </tr>
                  )}

                  {bomDetail.items.length === 0 && !editing && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted text-xs">
                        No items in this BOM. Click Edit to add materials.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border">
                    <td
                      colSpan={editing ? 4 : 3}
                      className="py-2 pr-2 text-right text-xs font-semibold text-muted"
                    >
                      Grand Total
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-ink">
                      {fmtPrice(bomDetail.grand_total)}
                    </td>
                    {editing && <td></td>}
                  </tr>
                </tfoot>
              </table>

              <div className="mt-3 text-xxs text-muted">
                Prices as of {new Date(bomDetail.as_of).toLocaleString()}
              </div>
            </div>
          </>
        )}

        {selectedBomId && !bomDetail && (
          <div className="flex-1 flex items-center justify-center text-muted text-sm">
            Loading...
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
