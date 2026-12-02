import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, Table, Th, Td, StatusBadge, Empty, Button } from "@/components/ui";
import { fmtDate, usd } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Research jobs with REAL progress (companies researched / companies in job, queued sub-jobs). No fake progress bars. */
export default async function ResearchJobs() {
  const { sb, workspaceId } = await requireSession();
  const { data: jobs } = await sb.from("research_jobs").select("id, kind, status, params, companies_researched, qualified_leads, estimated_cost_usd, actual_cost_usd, error, created_at, finished_at")
    .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50);
  const ids = (jobs ?? []).map((j) => j.id);
  const { data: sub } = ids.length ? await sb.from("jobs").select("research_job_id, status").in("research_job_id", ids) : { data: [] as Array<{ research_job_id: string; status: string }> };
  const subFor = (id: string) => (sub ?? []).filter((x) => x.research_job_id === id);
  return (
    <div>
      <PageHeader title="Araştırma İşleri" description="Apify web sitesi araştırmaları arka planda çalışır; bu sayfadan ayrılabilirsiniz. İlerleme gerçek kayıt sayılarından hesaplanır." actions={<Link href="/research"><Button type="button">Yeni araştırma</Button></Link>} />
      {!jobs?.length ? <Empty title="Henüz araştırma işi yok">CSV/LeadMash importu tamamlanınca araştırma otomatik başlar.</Empty> : (
        <Card className="overflow-hidden"><Table>
          <thead><tr><Th>Başlangıç</Th><Th>Tür</Th><Th>Durum</Th><Th>İlerleme</Th><Th className="text-right">Nitelikli</Th><Th className="text-right">Tahmini</Th><Th className="text-right">Gerçek</Th><Th>Bitiş</Th></tr></thead>
          <tbody>{jobs.map((j) => {
            const total = Number((j.params as Record<string, unknown>)?.companies ?? 0) || null;
            const pct = total ? Math.min(100, Math.round((j.companies_researched / total) * 100)) : null;
            const s = subFor(j.id); const waiting = s.filter((x) => ["queued", "running"].includes(x.status)).length;
            return (
              <tr key={j.id} className="hover:bg-accent-bg/60">
                <Td className="text-xs">{fmtDate(j.created_at)}</Td><Td className="text-xs">{j.kind === "website_research" ? "Web sitesi" : j.kind}</Td>
                <Td><StatusBadge status={j.status} />{j.error && <div className="mt-1 max-w-56 truncate text-[11px] text-error" title={j.error}>{j.error}</div>}</Td>
                <Td className="min-w-48">{pct != null ? <div><div className="flex justify-between text-[11px] text-muted-foreground"><span>{j.companies_researched}/{total} firma</span><span>%{pct}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-brand" style={{ width: `${pct}%` }} /></div></div>
                  : <span className="text-xs text-muted-foreground">{j.companies_researched} firma araştırıldı</span>}
                  {waiting > 0 && <div className="mt-1 text-[11px] text-info-fg">{waiting} alt iş kuyrukta/çalışıyor</div>}</Td>
                <Td className="tabular text-right">{j.qualified_leads}</Td><Td className="tabular text-right">{usd(j.estimated_cost_usd)}</Td><Td className="tabular text-right">{usd(Number(j.actual_cost_usd))}</Td>
                <Td className="text-xs">{fmtDate(j.finished_at)}</Td>
              </tr>);
          })}</tbody></Table></Card>)}
    </div>
  );
}
