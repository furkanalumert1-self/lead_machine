"use client";
import * as React from "react";
import { CheckCircle2, XCircle, Info } from "lucide-react";
import { subscribe, type ToastItem } from "./toast-bus";
import { cn } from "@/lib/utils";

/** Short, real-completion toasts (fired by Button after its form action finished, or explicitly via toast()). */
export function Toaster() {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  React.useEffect(() => subscribe((t) => {
    setItems((x) => [...x.slice(-3), t]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), 3200);
  }), []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {items.map((t) => {
        const Icon = t.tone === "error" ? XCircle : t.tone === "info" ? Info : CheckCircle2;
        return (
          <div key={t.id} className={cn("anim-up pointer-events-auto flex items-center gap-2 rounded-[12px] border bg-card px-3.5 py-2.5 text-[13px] shadow-pop",
            t.tone === "error" ? "border-error/40" : "border-border")}>
            <Icon size={16} className={t.tone === "error" ? "text-error" : t.tone === "info" ? "text-info" : "text-success"} />{t.text}
          </div>
        );
      })}
    </div>
  );
}
