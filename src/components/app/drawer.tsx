"use client";
import * as React from "react";
import { X } from "lucide-react";

/** Accessible right-side drawer (focus moves in, Esc closes, background inert-ish via overlay). */
export function DetailDrawer({ open, onClose, title, children, width = 560 }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; width?: number }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Detay"}>
      <div className="anim-fade absolute inset-0 bg-[#102a33]/30 backdrop-blur-[1px]" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="anim-drawer absolute inset-y-0 right-0 flex w-full flex-col border-l border-border bg-card shadow-pop outline-none" style={{ maxWidth: width }}>
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
          <div className="min-w-0 truncate font-display text-[16px] font-semibold">{title}</div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
