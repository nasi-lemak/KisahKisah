"use client";

import { useEffect, useState } from "react";

export type FoundFilm = { id: number; slug: string; title: string; original_title: string | null; year: number; country: string; flag: string; kind: string };

/** Search titles as the user types (debounced; stale responses ignored). Empty query → popular titles. */
export function useFilmSearch(q: string, { limit = 8, enabled = true }: { limit?: number; enabled?: boolean } = {}): FoundFilm[] {
  const [results, setResults] = useState<FoundFilm[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/films/suggest?q=${encodeURIComponent(q.trim())}&limit=${limit}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then(setResults)
        .catch(() => {});
    }, q ? 150 : 0);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [q, limit, enabled]);
  return results;
}

/** Text box that picks one title; submits its id (or slug) in a hidden field. */
export function FilmPicker({ name, initial, valueKey = "id", label, placeholder }: { name: string; initial?: { id: number; slug: string; title: string; year: number } | null; valueKey?: "id" | "slug"; label: string; placeholder?: string }) {
  const [picked, setPicked] = useState(initial ?? null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const results = useFilmSearch(q, { enabled: open });
  return (
    <div className="relative">
      <input type="hidden" name={name} value={picked ? String(picked[valueKey]) : ""} />
      <input
        className="input" aria-label={label} placeholder={placeholder} role="combobox" aria-expanded={open && results.length > 0} aria-autocomplete="list"
        value={open ? q : picked ? `${picked.title} (${picked.year})` : ""}
        onFocus={() => { setOpen(true); setQ(""); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
      />
      {open && results.length > 0 && (
        <ul role="listbox" className="card absolute z-30 mt-1 max-h-64 w-full overflow-auto p-1 text-sm shadow-2xl">
          {results.map((f) => (
            <li key={f.id} role="option" aria-selected={picked?.id === f.id}>
              <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-raised" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPicked(f); setOpen(false); }}>
                <span>{f.flag}</span>
                <span className="flex-1">{f.title} <span className="text-muted">({f.year}){f.original_title && f.original_title !== f.title ? ` · ${f.original_title}` : ""}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Free-text slug box with live suggestions (campaign forms): the value stays an editable slug. */
export function SlugSuggest({ id, name, defaultValue, placeholder }: { id: string; name: string; defaultValue?: string | null; placeholder?: string }) {
  const [v, setV] = useState(defaultValue ?? "");
  const results = useFilmSearch(v.includes("-") && /\d{4}$/.test(v) ? "" : v, { enabled: v.length >= 2 });
  return (
    <>
      <input id={id} name={name} list={`${id}-list`} className="input" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} autoComplete="off" />
      <datalist id={`${id}-list`}>{results.map((f) => <option key={f.id} value={f.slug}>{f.title} ({f.year})</option>)}</datalist>
    </>
  );
}
