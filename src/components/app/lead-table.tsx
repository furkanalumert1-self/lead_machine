"use client";
import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { DetailDrawer } from "./drawer";
import { LeadScore, Initials } from "./blocks";
import { StatusBadge, Badge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export type LeadRow = {
  id: string; name: string; job_title: string | null; email: string | null; lead_score: number | null; segment: string | null;
  research_status: string | null; personalization_status: string | null; reply_status: string | null; last_contacted_at: string | null; lead_source: string | null;
  company: { id: string; name: string; sub: string } | null;
};
type Detail = {
  contact: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  memberships: Array<{ id: string; status: string | null; interest_status: string | null; campaigns: { id: string; name: string } | null }>;
  replies: Array<{ id: string; subject: string | null; received_at: string; current_category: string | null }>;
  scores: Array<{ total: number; segment: string; products: { name: string } | null }>;
};

const SEG: Record<string, "green" | "amber" | "gray"> = { A: "green", B: "amber", C: "gray" };

export function LeadTable({ rows, initialOpen }: { rows: LeadRow[]; initialOpen?: string }) {
  const [open, setOpen] = React.useState<string | null>(initialOpen ?? null);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const cache = React.useRef(new Map<string, Detail>());

  React.useEffect(() => {
    if (!open) return;
    const url = new URL(window.location.href); url.searchParams.set("open", open); window.history.replaceState(window.history.state, "", url);
    const hit = cache.current.get(open);
    setError(null); setDetail(hit ?? null);
    if (hit) return;
    const ac = new AbortController();
    fetch(`/api/leads/${open}`, { signal: ac.signal }).then(async (r) => {
      if (!r.ok) throw new Error(r.status === 404 ? "Kayıt bulunamadı." : r.status === 401 ? "Oturum süresi doldu; sayfayı yenileyip tekrar giriş yap." : `Detay yüklenemedi (HTTP ${r.status}).`);
      if (!r.headers.get("content-type")?.includes("application/json")) throw new Error("Detay yüklenemedi; oturumun sona ermiş olabilir. Sayfayı yenile.");
      const d = (await r.json()) as Detail; cache.current.set(open, d); setDetail(d);
    }).catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => ac.abort();
  }, [open]);
  const close = React.useCallback(() => {
    setOpen(null);
    const url = new URL(window.location.href); url.searchParams.delete("open"); window.history.replaceState(window.history.state, "", url);
  }, []);

  const c = detail?.contact; const co = c?.companies as Record<string, any> | null | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  const row = rows.find((r) => r.id === open);
  return (
    <>
      <table id="leads-table" className="w-full text-[13px]">
        <thead><tr className="border-b border-border bg-muted/50 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <th className="px-4 py-2.5">Kişi</th><th data-col="email" className="px-3 py-2.5">E-posta</th><th data-col="company" className="px-3 py-2.5">Firma</th>
          <th data-col="score" className="px-3 py-2.5">Skor</th><th data-col="research" className="px-3 py-2.5">Araştırma</th><th data-col="perso" className="px-3 py-2.5">Kişiselleştirme</th>
          <th data-col="reply" className="px-3 py-2.5">Yanıt</th><th data-col="last" className="px-3 py-2.5">Son temas</th><th data-col="source" className="px-3 py-2.5">Kaynak</th>
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} tabIndex={0} onClick={() => setOpen(r.id)} onKeyDown={(e) => { if (e.key === "Enter") setOpen(r.id); }}
            className={`cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-accent-soft/40 focus:bg-accent-soft/40 focus:outline-none ${open === r.id ? "bg-accent-soft/60" : ""}`}>
            <td className="px-4 py-2.5"><div className="flex items-center gap-2.5"><Initials name={r.name} /><div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="truncate text-xs text-muted-foreground">{r.job_title ?? "—"}</div></div></div></td>
            <td data-col="email" className="px-3 py-2.5 text-xs">{r.email ?? "—"}</td>
            <td data-col="company" className="px-3 py-2.5 text-xs">{r.company ? <><div className="font-medium text-foreground">{r.company.name}</div><div className="text-muted-foreground">{r.company.sub}</div></> : "—"}</td>
            <td data-col="score" className="px-3 py-2.5"><div className="flex items-center gap-2"><LeadScore score={r.lead_score} />{r.segment && <Badge tone={SEG[r.segment] ?? "gray"}>{r.segment}</Badge>}</div></td>
            <td data-col="research" className="px-3 py-2.5"><StatusBadge status={r.research_status} /></td>
            <td data-col="perso" className="px-3 py-2.5"><StatusBadge status={r.personalization_status} /></td>
            <td data-col="reply" className="px-3 py-2.5"><StatusBadge status={r.reply_status} /></td>
            <td data-col="last" className="px-3 py-2.5 text-xs tabular text-muted-foreground">{fmtDate(r.last_contacted_at)}</td>
            <td data-col="source" className="px-3 py-2.5 text-xs text-muted-foreground">{r.lead_source ?? "—"}</td>
          </tr>))}</tbody>
      </table>
      <DetailDrawer open={!!open} onClose={close} title={row?.name ?? c?.full_name ?? "Lead"}>
        {error ? <p className="text-sm text-destructive">{error}</p> : !c ? (
          <div className="space-y-3" aria-busy>{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-10 rounded-lg" />)}</div>
        ) : (
          <div className="space-y-5 text-[13px]">
            <div className="flex items-start gap-3"><Initials name={c.full_name} /><div className="min-w-0 flex-1"><div className="font-semibold">{c.full_name ?? "—"}</div><div className="text-muted-foreground">{c.job_title ?? "—"}</div><div className="mt-1 text-xs">{c.primary_email}</div></div>
              <Link href={`/leads/${c.id}`} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted">Tam sayfa <ExternalLink size={12} /></Link></div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              {([["Skor", <LeadScore key="s" score={c.lead_score} />], ["Segment", c.segment ?? "—"], ["Araştırma", <StatusBadge key="r" status={c.research_status} />], ["Kişiselleştirme", <StatusBadge key="p" status={c.personalization_status} />],
                ["Kıdem", c.seniority ?? "—"], ["Departman", c.department ?? "—"], ["Kaynak", c.lead_source ?? "—"], ["Son temas", fmtDate(c.last_contacted_at)]] as Array<[string, React.ReactNode]>).map(([k, v]) => (
                <div key={k}><dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{k}</dt><dd className="mt-0.5">{v}</dd></div>))}
            </dl>
            {co && <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Firma</h3>
              <Link href={`/companies/${co.id}`} className="block rounded-[12px] border border-border p-3 hover:bg-muted/60"><div className="font-medium">{co.brand_name ?? co.legal_name ?? co.domain}</div>
                <div className="text-xs text-muted-foreground">{[co.domain, co.category ?? co.industry, co.city, co.country, co.employee_count ? `${co.employee_count} çalışan` : null].filter(Boolean).join(" · ")}</div></Link></section>}
            {detail!.scores.length > 0 && <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ürün skorları</h3>
              <ul className="space-y-1.5">{detail!.scores.map((s, i) => <li key={i} className="flex items-center justify-between"><span>{s.products?.name ?? "—"}</span><span className="flex items-center gap-2"><LeadScore score={s.total} /><Badge tone={SEG[s.segment] ?? "gray"}>{s.segment}</Badge></span></li>)}</ul></section>}
            <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Kampanyalar ({detail!.memberships.length})</h3>
              {detail!.memberships.length === 0 ? <p className="text-muted-foreground">Henüz bir kampanyada değil.</p> :
                <ul className="space-y-1.5">{detail!.memberships.map((m) => <li key={m.id} className="flex items-center justify-between gap-2">{m.campaigns ? <Link className="truncate hover:underline" href={`/campaigns/${m.campaigns.id}`}>{m.campaigns.name}</Link> : "—"}<StatusBadge status={m.interest_status ?? m.status} /></li>)}</ul>}</section>
            <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Son yanıtlar</h3>
              {detail!.replies.length === 0 ? <p className="text-muted-foreground">Yanıt yok.</p> :
                <ul className="space-y-1.5">{detail!.replies.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><span className="truncate">{r.subject ?? "(konu yok)"}</span><span className="shrink-0 text-xs text-muted-foreground">{fmtDate(r.received_at)}</span></li>)}</ul>}</section>
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
