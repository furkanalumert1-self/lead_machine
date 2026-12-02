import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
export { Button } from "./button";

// ---------------------------------------------------------------- surfaces
export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[16px] border border-border bg-card text-card-foreground shadow-card", className)} {...p} />;
}
export function CardHeader({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1 px-5 pb-2 pt-4", className)} {...p} />;
}
export function CardTitle({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("font-display text-[15px] font-semibold", className)} {...p} />;
}
export function CardContent({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5 pt-2", className)} {...p} />;
}

// ---------------------------------------------------------------- badges
const badge: Record<string, string> = {
  default: "bg-muted text-foreground border-transparent",
  green: "bg-success-soft text-success-fg border-transparent",
  red: "bg-error-soft text-error-fg border-transparent",
  amber: "bg-warning-soft text-warning-fg border-transparent",
  blue: "bg-info-soft text-info-fg border-transparent",
  teal: "bg-accent-soft text-accent-foreground border-transparent",
  gray: "bg-muted text-muted-foreground border-transparent",
  outline: "bg-transparent text-muted-foreground border-border",
};
export function Badge({ tone = "default", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof badge | string }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium", badge[tone] ?? badge.default, className)} {...p} />;
}

// ---------------------------------------------------------------- form controls
const field = "w-full rounded-[10px] border border-input bg-card px-3 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/80 focus:border-accent focus:ring-[3px] focus:ring-accent/20 disabled:opacity-60";
export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(field, "h-9", className)} {...p} />;
}
export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(field, "py-2", className)} {...p} />;
}
export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(field, "h-9 w-auto pr-8", className)} {...p} />;
}
export function Label({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1 block text-xs font-medium text-muted-foreground", className)} {...p} />;
}

// ---------------------------------------------------------------- table
export function Table({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <div className="w-full overflow-x-auto"><table className={cn("w-full border-separate border-spacing-0 text-[13px]", className)} {...p} /></div>;
}
export function Th({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn("sticky top-0 border-b border-border bg-muted/60 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap first:rounded-tl-[12px] last:rounded-tr-[12px]", className)} {...p} />;
}
export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-border px-3 py-2.5 align-middle", className)} {...p} />;
}

// ---------------------------------------------------------------- headers
export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent-foreground">{eyebrow}</div>}
        <h1 className="font-display text-[26px] font-bold leading-tight tracking-tight md:text-[28px]">{title}</h1>
        {description && <div className="mt-1.5 max-w-3xl text-[13.5px] text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export function SectionHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div><h2 className="font-display text-[17px] font-semibold">{title}</h2>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
      {actions}
    </div>
  );
}

// ---------------------------------------------------------------- metrics
export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        <div className="tabular mt-1 font-display text-2xl font-bold">{value}</div>
        {hint && <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- states
export function Empty({ children, title, action }: { children?: React.ReactNode; title?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-[16px] border border-dashed border-border bg-card/60 px-6 py-10 text-center">
      <div className="mx-auto mb-3 grid size-10 place-items-center rounded-full bg-accent-soft text-accent-foreground">∅</div>
      {title && <div className="font-display text-[15px] font-semibold">{title}</div>}
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "amber", children }: { tone?: "amber" | "blue" | "red" | "green"; children: React.ReactNode }) {
  const c = { red: "border-error/30 bg-error-soft text-error-fg", blue: "border-info/30 bg-info-soft text-info-fg", green: "border-success/30 bg-success-soft text-success-fg", amber: "border-warning/30 bg-warning-soft text-warning-fg" }[tone];
  const icon = { red: "⛔", blue: "ℹ", green: "✓", amber: "⚠" }[tone];
  return <div role={tone === "red" ? "alert" : "status"} className={cn("flex gap-2 rounded-[12px] border px-3.5 py-2.5 text-[13px]", c)}><span aria-hidden>{icon}</span><div className="min-w-0 flex-1">{children}</div></div>;
}

export function Tabs({ tabs, active, base, param = "tab" }: { tabs: Array<{ key: string; label: string; count?: number }>; active: string; base: string; param?: string }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-border" role="tablist">
      {tabs.map((t) => (
        <Link key={t.key} role="tab" aria-selected={t.key === active} scroll={false} href={`${base}${base.includes("?") ? "&" : "?"}${param}=${t.key}`}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] transition-colors duration-150", t.key === active ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {t.label}{t.count != null && <span className={cn("ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] tabular", t.key === active ? "bg-accent-soft text-accent-foreground" : "bg-muted")}>{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}

/** Status → tone + human label (icon + text; never colour alone). */
const STATUS: Record<string, { tone: string; label: string }> = {
  ok: { tone: "green", label: "OK" }, connected: { tone: "green", label: "Bağlı" }, completed: { tone: "green", label: "Tamamlandı" }, succeeded: { tone: "green", label: "Başarılı" },
  active: { tone: "teal", label: "Aktif" }, detected: { tone: "green", label: "Tespit edildi" }, verified: { tone: "green", label: "Doğrulandı" },
  approved: { tone: "green", label: "Onaylandı" }, ready_for_approval: { tone: "teal", label: "Onaya hazır" }, present: { tone: "green", label: "Mevcut" },
  error: { tone: "red", label: "Hata" }, failed: { tone: "red", label: "Başarısız" }, dead: { tone: "red", label: "Başarısız" }, invalid_email: { tone: "red", label: "Geçersiz e-posta" },
  rejected: { tone: "red", label: "Reddedildi" }, deleted_remotely: { tone: "red", label: "Instantly'de silinmiş" }, budget_stopped: { tone: "red", label: "Bütçe limiti" },
  running: { tone: "blue", label: "Çalışıyor" }, queued: { tone: "blue", label: "Kuyrukta" }, in_progress: { tone: "blue", label: "Araştırılıyor" },
  pending: { tone: "gray", label: "Bekliyor" }, requires_review: { tone: "amber", label: "İnceleme gerekli" }, low_confidence: { tone: "amber", label: "Düşük güven" },
  needs_research: { tone: "amber", label: "Ek araştırma gerekli" }, paused: { tone: "amber", label: "Duraklatıldı" }, incomplete: { tone: "amber", label: "Eksik" },
  partial: { tone: "amber", label: "Kısmi" }, not_connected: { tone: "gray", label: "Bağlı değil" }, draft: { tone: "gray", label: "Taslak" },
  not_observed: { tone: "gray", label: "Gözlemlenmedi" }, unknown: { tone: "gray", label: "Bilinmiyor" }, never: { tone: "gray", label: "Hiç çalışmadı" },
  A: { tone: "green", label: "A" }, B: { tone: "amber", label: "B" }, C: { tone: "gray", label: "C" },
  running_subsequences: { tone: "teal", label: "Alt sekans" }, pending_approval: { tone: "amber", label: "Onay bekliyor" }, skipped: { tone: "gray", label: "Atlandı" },
  excluded: { tone: "red", label: "Hariç tutuldu" }, duplicate: { tone: "gray", label: "Duplicate" }, previously_contacted: { tone: "gray", label: "Önceden iletişim" },
  unverified: { tone: "amber", label: "Doğrulanmamış" }, likely_to_engage: { tone: "amber", label: "Likely to engage" }, catch_all: { tone: "amber", label: "Catch-all" }, invalid: { tone: "red", label: "Geçersiz" },
  cancelled: { tone: "gray", label: "İptal" }, mapping: { tone: "blue", label: "Eşleştirme" }, processing: { tone: "blue", label: "İşleniyor" }, uploaded: { tone: "gray", label: "Yüklendi" },
  none: { tone: "gray", label: "Yok" }, replied: { tone: "teal", label: "Yanıtladı" }, interested: { tone: "green", label: "İlgili" }, not_interested: { tone: "red", label: "İlgisiz" },
  meeting_booked: { tone: "green", label: "Toplantı" }, bounced: { tone: "red", label: "Bounce" }, unsubscribed: { tone: "red", label: "Abonelikten çıktı" },
  contacted: { tone: "blue", label: "İletişime geçildi" }, new: { tone: "gray", label: "Yeni" }, generated: { tone: "teal", label: "Üretildi" }, edited: { tone: "teal", label: "Düzenlendi" },
  needs_review: { tone: "amber", label: "İnceleme gerekli" }, ready: { tone: "teal", label: "Hazır" }, pushed: { tone: "green", label: "Aktarıldı" }, completed_sub: { tone: "green", label: "Tamamlandı" },
  out_of_office: { tone: "gray", label: "Ofis dışı" }, wrong_person: { tone: "amber", label: "Yanlış kişi" }, positive: { tone: "green", label: "Olumlu" }, negative: { tone: "red", label: "Olumsuz" },
  valid: { tone: "green", label: "Geçerli" }, risky: { tone: "amber", label: "Riskli" }, done: { tone: "green", label: "Tamamlandı" }, open: { tone: "blue", label: "Açık" },
};
export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  const s = status ?? "unknown";
  const m = STATUS[s] ?? { tone: "gray", label: s.replace(/_/g, " ") };
  const dot = { green: "bg-success", red: "bg-error", amber: "bg-warning", blue: "bg-info", teal: "bg-primary", gray: "bg-muted-foreground/50" }[m.tone] ?? "bg-muted-foreground/50";
  return <Badge tone={m.tone} title={s}><span className={cn("size-1.5 rounded-full", dot)} aria-hidden />{label ?? m.label}</Badge>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton h-4", className)} aria-hidden />;
}
