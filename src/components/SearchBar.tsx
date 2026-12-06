import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../store";
import { ElementSymbol } from "./MaterialTile";
import { formatPrice } from "../types";

export function SearchBar() {
  const navigate = useNavigate();
  const searchMaterials = useAppStore((s) => s.searchMaterials);
  const searchResults = useAppStore((s) => s.searchResults);
  const clearSearch = useAppStore((s) => s.clearSearch);
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const handleChange = useCallback(
    (value: string) => {
      setInput(value);
      clearTimeout(debounceRef.current);
      if (!value.trim()) {
        clearSearch();
        setOpen(false);
        return;
      }
      debounceRef.current = setTimeout(() => {
        searchMaterials(value);
        setOpen(true);
      }, 200);
    },
    [searchMaterials, clearSearch],
  );

  const handleSelect = useCallback(
    (id: string) => {
      setInput("");
      setOpen(false);
      clearSearch();
      navigate(`/material/${id}`);
    },
    [navigate, clearSearch],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div ref={ref} className="relative">
      <input
        ref={inputRef}
        type="text"
        value={input}
        onChange={(e) => handleChange(e.target.value)}
        onFocus={() => input.trim() && searchResults.length > 0 && setOpen(true)}
        placeholder="Search materials (Ctrl+K)"
        className="w-full sm:w-60 px-3 py-1.5 text-sm rounded-[3px] bg-background border border-border text-ink placeholder:text-muted focus:outline-none focus:border-ink transition-colors"
      />
      {open && searchResults.length > 0 && (
        <div className="absolute top-full right-0 mt-1 w-80 max-h-80 overflow-y-auto bg-surface border border-border rounded-[3px] shadow-[0_8px_24px_rgba(27,35,33,0.12)] z-50">
          {searchResults.map((mv) => (
            <button
              key={mv.material.id}
              onClick={() => handleSelect(mv.material.id)}
              className="w-full flex items-center gap-3 px-3 py-2 hover:bg-surface-2 transition-colors text-left cursor-pointer"
            >
              <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-[2px] bg-surface-2">
                <ElementSymbol id={mv.material.id} name={mv.material.name} size={0.875} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium truncate">{mv.material.name}</div>
                <div className="text-xxs text-muted capitalize">{mv.material.category}</div>
              </div>
              <div className="text-xs font-mono text-muted">
                {formatPrice(mv.current_price, mv.material.unit)}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
