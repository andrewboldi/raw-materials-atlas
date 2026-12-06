import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "../store";
import { LocalEditsNote } from "../components/LocalEditsNote";
import { setMaterialTags } from "../api";
import type { Material, Category, SourceType } from "../types";

const CATEGORIES: Category[] = [
  "metals",
  "electronics",
  "construction",
  "polymers",
  "chemicals",
];

const SOURCE_TYPES: SourceType[] = [
  "yahoo",
  "alpha_vantage",
  "westmetall",
  "trading_economics",
  "digikey",
  "mouser",
  "scrape_mcmaster",
  "scrape_home_depot",
  "static",
  "manual",
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function emptyMaterial(): Material {
  return {
    id: "",
    parent_id: null,
    name: "",
    category: "metals",
    unit: "",
    source_type: "manual",
    source_config: {},
    knowledge_path: null,
    is_active: true,
    display_order: 0,
    unit_multiplier: 1.0,
    image_path: null,
    subcategory: null,
    description: null,
  };
}

export function Catalog() {
  const allMaterials = useAppStore((s) => s.allMaterials);
  const tags = useAppStore((s) => s.tags);
  const loadAllMaterials = useAppStore((s) => s.loadAllMaterials);
  const loadTags = useAppStore((s) => s.loadTags);
  const saveMaterial = useAppStore((s) => s.saveMaterial);
  const removeMaterial = useAppStore((s) => s.removeMaterial);

  const [formOpen, setFormOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState<Material>(emptyMaterial);
  const [sourceConfigText, setSourceConfigText] = useState("{}");
  const [selectedTagIds, setSelectedTagIds] = useState<Set<string>>(new Set());
  const [formError, setFormError] = useState<string | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  useEffect(() => {
    loadAllMaterials();
    loadTags();
  }, [loadAllMaterials, loadTags]);

  const sorted = useMemo(() => {
    const list = [...allMaterials];
    list.sort((a, b) => {
      const cmp = a.name.localeCompare(b.name);
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [allMaterials, sortAsc]);

  function openCreate() {
    setForm(emptyMaterial());
    setSourceConfigText("{}");
    setSelectedTagIds(new Set());
    setEditMode(false);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(m: Material) {
    setForm({ ...m });
    setSourceConfigText(JSON.stringify(m.source_config, null, 2));
    // We don't have per-material tag info in allMaterials, so start empty.
    // The user can re-select tags when editing.
    setSelectedTagIds(new Set());
    setEditMode(true);
    setFormError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setFormError(null);
  }

  async function handleSave() {
    if (!form.name.trim()) {
      setFormError("Name is required.");
      return;
    }
    if (!form.unit.trim()) {
      setFormError("Unit is required.");
      return;
    }

    let parsedConfig: Record<string, unknown>;
    try {
      parsedConfig = JSON.parse(sourceConfigText);
      if (typeof parsedConfig !== "object" || parsedConfig === null || Array.isArray(parsedConfig)) {
        setFormError("source_config must be a JSON object.");
        return;
      }
    } catch {
      setFormError("source_config is not valid JSON.");
      return;
    }

    const materialToSave: Material = {
      ...form,
      id: editMode ? form.id : slugify(form.name),
      name: form.name.trim(),
      unit: form.unit.trim(),
      source_config: parsedConfig,
      knowledge_path: form.knowledge_path?.trim() || null,
      parent_id: form.parent_id || null,
    };

    if (!materialToSave.id) {
      setFormError("ID could not be generated from name.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await saveMaterial(materialToSave);
      if (selectedTagIds.size > 0) {
        await setMaterialTags(materialToSave.id, Array.from(selectedTagIds));
      }
      closeForm();
    } catch (e) {
      setFormError(String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(m: Material) {
    setOpError(null);
    try {
      await saveMaterial({ ...m, is_active: !m.is_active });
    } catch (e) {
      setOpError(`Failed to toggle ${m.id}: ${String(e)}`);
    }
  }

  async function handleDelete(id: string) {
    setOpError(null);
    try {
      await removeMaterial(id);
      setDeletingId(null);
    } catch (e) {
      setOpError(`Failed to delete ${id}: ${String(e)}`);
    }
  }

  function toggleTag(tagId: string) {
    setSelectedTagIds((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) {
        next.delete(tagId);
      } else {
        next.add(tagId);
      }
      return next;
    });
  }

  return (
    <div className="flex flex-col h-full">
      <LocalEditsNote />
      <header className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-border shrink-0">
        <h1 className="font-expanded text-xl font-bold tracking-tight">Edit catalog</h1>
        <button
          onClick={openCreate}
          className="px-3 py-1 text-xs font-medium bg-accent text-surface rounded-[3px] hover:bg-ink-dim transition-colors"
        >
          Add material
        </button>
      </header>

      {opError && (
        <div className="px-4 py-2 bg-garnet/10 border-b border-garnet/30 text-garnet text-xs">
          {opError}
          <button onClick={() => setOpError(null)} className="ml-2 text-garnet hover:text-ink">dismiss</button>
        </div>
      )}

      {/* Form overlay */}
      {formOpen && (
        <div className="border-b border-border bg-surface p-4 shrink-0 overflow-y-auto max-h-[60vh]">
          <h2 className="text-sm font-semibold mb-3">
            {editMode ? `Edit: ${form.name}` : "New Material"}
          </h2>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {/* ID */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">ID</span>
              <input
                type="text"
                value={editMode ? form.id : slugify(form.name)}
                readOnly
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs opacity-60"
              />
            </label>

            {/* Name */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Name *</span>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              />
            </label>

            {/* Category */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Category</span>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as Category }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            {/* Unit */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Unit *</span>
              <input
                type="text"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              />
            </label>

            {/* Parent ID */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Parent</span>
              <select
                value={form.parent_id ?? ""}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    parent_id: e.target.value || null,
                  }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              >
                <option value="">None</option>
                {allMaterials
                  .filter((m) => m.id !== form.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
              </select>
            </label>

            {/* Source Type */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Source Type</span>
              <select
                value={form.source_type}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    source_type: e.target.value as SourceType,
                  }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              >
                {SOURCE_TYPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>

            {/* Knowledge Path */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Knowledge Path</span>
              <input
                type="text"
                value={form.knowledge_path ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, knowledge_path: e.target.value }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              />
            </label>

            {/* Display Order */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Display Order</span>
              <input
                type="number"
                value={form.display_order}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    display_order: parseInt(e.target.value, 10) || 0,
                  }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              />
            </label>

            {/* Unit Multiplier */}
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Unit Multiplier</span>
              <input
                type="number"
                step="0.01"
                value={form.unit_multiplier}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    unit_multiplier: parseFloat(e.target.value) || 1.0,
                  }))
                }
                className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs"
              />
            </label>

            {/* Active */}
            <label className="flex items-center gap-2 pt-4">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) =>
                  setForm((f) => ({ ...f, is_active: e.target.checked }))
                }
                className="accent-accent"
              />
              <span className="text-muted">Active</span>
            </label>
          </div>

          {/* Source Config */}
          <label className="flex flex-col gap-0.5 mt-2 text-xs">
            <span className="text-muted">Source Config (JSON)</span>
            <textarea
              value={sourceConfigText}
              onChange={(e) => setSourceConfigText(e.target.value)}
              rows={3}
              className="bg-surface-2 border border-border rounded px-2 py-1 text-ink text-xs font-mono"
            />
          </label>

          {/* Tags */}
          {tags.length > 0 && (
            <div className="mt-2 text-xs">
              <span className="text-muted">Tags</span>
              <div className="flex flex-wrap gap-2 mt-1">
                {tags.map((t) => (
                  <label key={t.id} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={selectedTagIds.has(t.id)}
                      onChange={() => toggleTag(t.id)}
                      className="accent-accent"
                    />
                    <span
                      className="px-1.5 py-0.5 rounded text-xxs"
                      style={{ backgroundColor: t.color, color: "#fff" }}
                    >
                      {t.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {formError && (
            <p className="mt-2 text-xs text-garnet">{formError}</p>
          )}

          <div className="flex gap-2 mt-3">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-3 py-1 text-xs font-medium bg-accent text-surface rounded-[3px] hover:bg-ink-dim transition-colors disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save"}
            </button>
            <button
              onClick={closeForm}
              className="px-3 py-1 text-xs font-medium bg-surface-2 text-muted border border-border rounded hover:text-ink transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-y-auto min-h-0">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-2 z-10">
            <tr className="text-left text-xs text-muted">
              <th
                className="pl-4 pr-2 py-1.5 font-medium cursor-pointer select-none hover:text-ink transition-colors"
                onClick={() => setSortAsc((v) => !v)}
              >
                Name {sortAsc ? "▲" : "▼"}
              </th>
              <th className="px-2 py-1.5 font-medium">Category</th>
              <th className="px-2 py-1.5 font-medium">Unit</th>
              <th className="px-2 py-1.5 font-medium">Source</th>
              <th className="px-2 py-1.5 font-medium text-center">Active</th>
              <th className="px-2 py-1.5 font-medium text-right pr-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((m) => (
              <tr
                key={m.id}
                className="border-b border-border hover:bg-surface transition-colors"
              >
                <td className="pl-4 pr-2 py-1.5 font-medium text-ink">
                  {m.name}
                  {m.parent_id && (
                    <span className="ml-1 text-muted text-xs">
                      ({m.parent_id})
                    </span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-muted">{m.category}</td>
                <td className="px-2 py-1.5 text-muted">{m.unit}</td>
                <td className="px-2 py-1.5 text-muted">{m.source_type}</td>
                <td className="px-2 py-1.5 text-center">
                  <button
                    onClick={() => handleToggleActive(m)}
                    className={`w-8 h-4 rounded-full relative transition-colors ${
                      m.is_active ? "bg-verdigris" : "bg-surface-2 border border-border"
                    }`}
                    title={m.is_active ? "Active — click to deactivate" : "Inactive — click to activate"}
                  >
                    <span
                      className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${
                        m.is_active ? "left-4" : "left-0.5"
                      }`}
                    />
                  </button>
                </td>
                <td className="px-2 py-1.5 text-right pr-4">
                  {deletingId === m.id ? (
                    <span className="inline-flex items-center gap-1">
                      <span className="text-xs text-garnet">Delete?</span>
                      <button
                        onClick={() => handleDelete(m.id)}
                        className="text-xs text-garnet hover:text-ink font-medium"
                      >
                        Yes
                      </button>
                      <button
                        onClick={() => setDeletingId(null)}
                        className="text-xs text-muted hover:text-ink font-medium"
                      >
                        No
                      </button>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <button
                        onClick={() => openEdit(m)}
                        className="text-xs text-accent hover:text-accent/80 font-medium"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => setDeletingId(m.id)}
                        className="text-xs text-garnet hover:text-ink font-medium"
                      >
                        Delete
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center py-8 text-muted text-xs">
                  No materials yet. Use "Add material" to create one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
