"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X, ChevronLeft, ChevronRight, Columns3 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared pending state for a list: the table stays visible (dimmed) while new results stream in. */
const ListPending = React.createContext<{ pending: boolean; push: (patch: Record<string, string | null>) => void }>({ pending: false, push: () => {} });

export function ListProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter(), pathname = usePathname(), sp = useSearchParams();
  const [pending, start] = React.useTransition();
  const push = React.useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v == null || v === "") next.delete(k); else next.set(k, v); }
    if (!("page" in patch)) next.delete("page");
    start(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }, [router, pathname, sp]);
  return <ListPending.Provider value={{ pending, push }}>{children}</ListPending.Provider>;
}
export function useList() { return React.useContext(ListPending); }

export function PendingArea({ children, className }: { children: React.ReactNode; className?: string }) {
  const { pending } = useList();
  return <div aria-busy={pending} className={cn("transition-opacity duration-150", pending && "pointer-events-none opacity-60", className)}>{children}</div>;
}

/** Debounced (300 ms) search; a newer keystroke supersedes the older navigation (transition), so stale requests never win. */
export function SearchInput({ param = "q", placeholder }: { param?: string; placeholder: string }) {
  const sp = useSearchParams();
  const { push, pending } = useList();
  const [v, setV] = React.useState(sp.get(param) ?? "");
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = setTimeout(() => push({ [param]: v.trim() || null }), 300);
    return () => clearTimeout(id);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="relative block w-full max-w-sm">
      <span className="sr-only">{placeholder}</span>
      <Search size={15} className={cn("pointer-events-none absolute left-3 top-1/2 -translate-y-1/2", pending ? "animate-pulse text-accent" : "text-muted-foreground")} />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder}
        className="h-9 w-full rounded-[10px] border border-input bg-card pl-9 pr-8 text-[13px] outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/20" />
      {v && <button type="button" aria-label="Temizle" onClick={() => setV("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"><X size={14} /></button>}
    </label>
  );
}

export function FilterSelect({ param, options, placeholder }: { param: string; options: Array<{ value: string; label: string }>; placeholder: string }) {
  const sp = useSearchParams(); const { push } = useList();
  return (
    <select aria-label={placeholder} value={sp.get(param) ?? ""} onChange={(e) => push({ [param]: e.target.value || null })}
      className="h-9 rounded-[10px] border border-input bg-card px-2.5 text-[13px] outline-none focus:border-accent">
      <option value="">{placeholder}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Pagination({ page, size, total, label }: { page: number; size: number; total: number | null; label: string }) {
  const sp = useSearchParams(); const pathname = usePathname(); const { push } = useList();
  const href = (p: number) => { const n = new URLSearchParams(sp.toString()); n.set("page", String(p)); return `${pathname}?${n.toString()}`; };
  const pages = total != null ? Math.max(1, Math.ceil(total / size)) : null;
  const from = total === 0 ? 0 : (page - 1) * size + 1, to = total != null ? Math.min(total, page * size) : page * size;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <div className="tabular">{from}–{to}{total != null && ` / ${total.toLocaleString()}`}</div>
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5">{label}
          <select value={size} onChange={(e) => push({ size: e.target.value })} className="h-8 rounded-md border border-input bg-card px-1.5 text-xs">{[25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select></label>
        <div className="flex gap-1">
          <Link aria-label="Önceki sayfa" scroll={false} href={href(page - 1)} aria-disabled={page <= 1} className={cn("grid size-8 place-items-center rounded-md border border-border hover:bg-muted", page <= 1 && "pointer-events-none opacity-40")}><ChevronLeft size={15} /></Link>
          <span className="grid h-8 min-w-12 place-items-center tabular">{page}{pages ? ` / ${pages}` : ""}</span>
          <Link aria-label="Sonraki sayfa" scroll={false} href={href(page + 1)} aria-disabled={pages != null && page >= pages} className={cn("grid size-8 place-items-center rounded-md border border-border hover:bg-muted", pages != null && page >= pages && "pointer-events-none opacity-40")}><ChevronRight size={15} /></Link>
        </div>
      </div>
    </div>
  );
}

/** Column visibility, remembered per table in localStorage. Columns are marked with data-col on <th>/<td>. */
export function ColumnToggle({ tableId, columns }: { tableId: string; columns: Array<{ key: string; label: string }> }) {
  const [hidden, setHidden] = React.useState<string[]>([]);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => { try { setHidden(JSON.parse(localStorage.getItem(`cols:${tableId}`) ?? "[]")); } catch { /* ignore */ } }, [tableId]);
  React.useEffect(() => {
    const el = document.getElementById(tableId); if (!el) return;
    el.querySelectorAll<HTMLElement>("[data-col]").forEach((c) => { c.style.display = hidden.includes(c.dataset.col!) ? "none" : ""; });
    try { localStorage.setItem(`cols:${tableId}`, JSON.stringify(hidden)); } catch { /* ignore */ }
  });
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-input bg-card px-3 text-[13px] hover:bg-muted"><Columns3 size={15} />Kolonlar</button>
      {open && <div className="anim-up absolute right-0 top-11 z-30 w-52 rounded-[12px] border border-border bg-popover p-2 shadow-pop">
        {columns.map((c) => <label key={c.key} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-muted"><input type="checkbox" checked={!hidden.includes(c.key)} onChange={(e) => setHidden(e.target.checked ? hidden.filter((h) => h !== c.key) : [...hidden, c.key])} />{c.label}</label>)}
      </div>}
    </div>
  );
}
