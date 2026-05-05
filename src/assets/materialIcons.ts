import type { Category } from "../types";

const materialIcons = import.meta.glob<string>("./materials/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const categoryIcons = import.meta.glob<string>("./categories/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const defaultIcon = materialIcons["./materials/default.svg"] ?? "";

export function getMaterialIcon(id: string): string {
  return materialIcons[`./materials/${id}.svg`] ?? defaultIcon;
}

export function getCategoryIcon(category: Category): string {
  return categoryIcons[`./categories/${category}.svg`] ?? defaultIcon;
}
