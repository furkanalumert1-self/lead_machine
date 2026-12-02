import * as React from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, CheckCircle2, Circle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui";

type IconT = React.ComponentType<{ size?: number; className?: string }>;

/** KPI card: soft turquoise icon, large tabular value, short explanation, optional link. Never fakes a trend. */
export function KpiCard({ icon: Icon, label, value, hint, href, state }: { icon: IconT; label: string; value: React.ReactNode; hint?: string; href?: string; state?: string }) {
  const body = (
    <Card className={cn("h-full p-5 transition-[border-color,box-shadow,transform] duration-150", href && "hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-pop")}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid size-10 place-items-center rounded-[12px] bg-accent-soft text-accent-foreground"><Icon size={19} /></div>
        {href && <ArrowRight size={15} className="text-muted-foreground" aria-hidden />}
      </div>
      <div className="mt-4 text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {state ? <div className="mt-1 text-sm font-medium text-muted-foreground">{state}</div>
        : <div className="tabular mt-0.5 font-display text-[28px] font-bold leading-tight">{value}</div>}
      {hint && <div className="mt-1 text-[11.5px] text-muted-foreground">{hint}</div>}
    </Card>
  );
  return href ? <Link href={href} className="block rounded-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link> : body;
}

export function HeroCard({ tag, title, description, stats, action }: { tag: string; title: string; description: string; stats: Array<{ label: string; value: React.ReactNode }>; action?: React.ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-[24px] bg-gradient-hero p-6 text-white shadow-pop md:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-accent-bright/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 right-40 size-64 rounded-full bg-white/10 blur-3xl" />
      <div className="relative grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#ccfbf1] ring-1 ring-white/15">✦ {tag}</span>
          <h2 className="mt-3 font-display text-[26px] font-bold leading-tight md:text-[32px]">{title}</h2>
          <p className="mt-2 max-w-xl text-[14px] text-white/80">{description}</p>
          {action && <div className="mt-5">{action}</div>}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {stats.map((s) => (
            <div key={s.label} className="rounded-[16px] bg-white/10 p-3.5 ring-1 ring-white/15 backdrop-blur-sm">
              <div className="tabular font-display text-[26px] font-bold leading-tight">{s.value}</div>
              <div className="mt-0.5 text-[11.5px] text-white/75">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ActionCenter({ title, items, empty }: { title: string; items: Array<{ label: string; count: number; href: string; tone?: "warn" | "error" | "info" }>; empty: string }) {
  const shown = items.filter((i) => i.count > 0);
  return (
    <Card className="flex h-full flex-col">
      <div className="px-5 pb-2 pt-4 font-display text-[15px] font-semibold">{title}</div>
      <div className="flex-1 px-2 pb-3">
        {!shown.length ? <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="text-success" size={22} />{empty}</div>
          : shown.map((i) => (
            <Link key={i.href + i.label} href={i.href} className="group flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors duration-150 hover:bg-accent-bg">
              <span className={cn("grid min-w-9 place-items-center rounded-[10px] px-2 py-1 font-display text-sm font-bold tabular",
                i.tone === "error" ? "bg-error-soft text-error-fg" : i.tone === "warn" ? "bg-warning-soft text-warning-fg" : "bg-accent-soft text-accent-foreground")}>{i.count}</span>
              <span className="flex-1 text-[13px]">{i.label}</span>
              <ChevronRight size={15} className="text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          ))}
      </div>
    </Card>
  );
}

export function PipelineStages({ title, stages }: { title: string; stages: Array<{ label: string; count: number; href: string }> }) {
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <Card className="p-5">
      <div className="mb-4 font-display text-[15px] font-semibold">{title}</div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {stages.map((s, i) => (
          <li key={s.label} className="relative">
            <Link href={s.href} className="block h-full rounded-[14px] border border-border bg-background p-3 transition-[border-color,background-color] duration-150 hover:border-accent hover:bg-accent-bg">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><span className="grid size-4 place-items-center rounded-full bg-accent-soft text-[9px] font-bold text-accent-foreground">{i + 1}</span>{s.label}</div>
              <div className="tabular mt-1.5 font-display text-[22px] font-bold">{s.count.toLocaleString()}</div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-brand" style={{ width: `${Math.round((s.count / max) * 100)}%` }} /></div>
            </Link>
            {i < stages.length - 1 && <ChevronRight aria-hidden size={14} className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 text-muted-foreground/60 xl:block" />}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function ActivityTimeline({ items, empty }: { items: Array<{ at: string; title: string; detail?: string; href?: string; tone?: "ok" | "warn" | "error" }>; empty: string }) {
  if (!items.length) return <div className="py-6 text-center text-sm text-muted-foreground">{empty}</div>;
  return (
    <ol className="relative space-y-4 pl-5 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-border">
      {items.map((a, i) => (
        <li key={i} className="relative">
          <span className={cn("absolute -left-5 top-1 size-[11px] rounded-full border-2 border-card", a.tone === "error" ? "bg-error" : a.tone === "warn" ? "bg-warning" : "bg-primary")} aria-hidden />
          <div className="text-[13px] font-medium">{a.href ? <Link href={a.href} className="hover:underline">{a.title}</Link> : a.title}</div>
          {a.detail && <div className="text-xs text-muted-foreground">{a.detail}</div>}
          <div className="text-[11px] text-muted-foreground">{new Date(a.at).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}</div>
        </li>
      ))}
    </ol>
  );
}

export function Checklist({ title, steps, action }: { title: string; steps: Array<{ label: string; done: boolean; href: string }>; action?: React.ReactNode }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-[15px] font-semibold">{title}</div>
        <div className="flex items-center gap-3"><span className="text-xs text-muted-foreground tabular">{done}/{steps.length}</span>{action}</div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-gradient-brand transition-[width]" style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      <ol className="mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.label}><Link href={s.href} className="flex items-center gap-2 rounded-[10px] px-2 py-2 text-[13px] hover:bg-accent-bg">
            {s.done ? <CheckCircle2 size={17} className="shrink-0 text-success" /> : <Circle size={17} className="shrink-0 text-muted-foreground" />}
            <span className={cn(s.done && "text-muted-foreground line-through")}>{i + 1}. {s.label}</span></Link></li>
        ))}
      </ol>
    </Card>
  );
}

export function IconBadge({ icon: Icon, className }: { icon: IconT; className?: string }) {
  return <div className={cn("grid size-10 place-items-center rounded-[12px] bg-accent-soft text-accent-foreground", className)}><Icon size={19} /></div>;
}

/** Lead score 0–100 with a mini progress bar (number + bar, not colour alone). */
export function LeadScore({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="text-xs text-muted-foreground">—</span>;
  const tone = score >= 75 ? "bg-success" : score >= 50 ? "bg-warning" : "bg-muted-foreground/40";
  return (
    <span className="inline-flex items-center gap-2"><span className="tabular w-6 text-right text-[13px] font-semibold">{score}</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden><span className={cn("block h-full rounded-full", tone)} style={{ width: `${Math.max(4, score)}%` }} /></span></span>
  );
}

export function Initials({ name }: { name: string | null | undefined }) {
  const t = (name ?? "?").trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase() || "?";
  return <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-bold text-accent-foreground" aria-hidden>{t}</span>;
}

/** Horizontal stepper (wizard progress). Steps before `current` are done. Optional href per step. */
export function Stepper({ steps, current }: { steps: Array<{ label: string; href?: string }>; current: number }) {
  return (
    <ol className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-2" aria-label="Adımlar">
      {steps.map((s, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        const inner = (<>
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold tabular",
            state === "done" ? "bg-primary text-primary-foreground" : state === "current" ? "bg-accent-soft text-accent-foreground ring-2 ring-primary" : "bg-muted text-muted-foreground")}>
            {state === "done" ? <CheckCircle2 size={14} /> : i + 1}</span>
          <span className={cn("text-[13px]", state === "current" ? "font-semibold text-foreground" : "text-muted-foreground")}>{s.label}</span></>);
        return (
          <li key={i} className="flex items-center gap-2" aria-current={state === "current" ? "step" : undefined}>
            {s.href && state === "done" ? <Link href={s.href} className="flex items-center gap-2 hover:underline">{inner}</Link> : <span className="flex items-center gap-2">{inner}</span>}
            {i < steps.length - 1 && <span className={cn("h-px w-6 sm:w-10", i < current ? "bg-primary" : "bg-border")} aria-hidden />}
          </li>);
      })}
    </ol>
  );
}
