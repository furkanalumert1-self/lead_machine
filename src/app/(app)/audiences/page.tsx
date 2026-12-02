import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Button, Badge, Empty, Notice, Select, Stat } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { acceptRecommendation, dismissRecommendation, runWeeklyAudienceNow } from "../apollo/actions";

export const dynamic = "force-dynamic";

export default async function Audiences({ searchParams }: { searchParams: Promise<{ status?: string; product?: string; highlight?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const status = sp.status ?? "suggested";
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  let q = sb.from("audience_recommendations").select("*").eq("workspace_id", workspaceId).eq("status", status).order("created_at", { ascending: false }).limit(200);
  if (sp.product) q = q.eq("product_id", sp.product);
  const { data: recs } = await q;
  const [{ count: saved }, { count: pendingExports }, { data: weekly }] = await Promise.all([
    sb.from("apollo_searches").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
    sb.from("apollo_searches").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active").eq("workflow_status", "awaiting_leadmash_export"),
    sb.from("scheduled_jobs").select("next_run_at, enabled").eq("workspace_id", workspaceId).eq("job_type", "audience.weekly").maybeSingle(),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Audience Recommendations" description="Instantly sonuçlarından ve ürün preset'lerinden üretilen hedef kitle önerileri. Her öneri bir Apollo URL'idir; gerçek leadler yalnızca LeadMash CSV'si yüklendiğinde oluşur."
        actions={<>
          <form action={runWeeklyAudienceNow}><Button size="sm" variant="outline">Şimdi öneri üret</Button></form>
          <Link href="/apollo?mode=campaign"><Button size="sm" variant="outline">Kampanyadan üret</Button></Link>
          <Link href="/apollo?mode=reference"><Button size="sm" variant="outline">Referans firmalardan üret</Button></Link>
        </>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Yeni öneriler" value={status === "suggested" ? recs?.length ?? 0 : "—"} />
        <Stat label="Kayıtlı aramalar" value={saved ?? 0} />
        <Stat label="LeadMash export bekleyen" value={pendingExports ?? 0} />
        <Stat label="Haftalık otomasyon" value={weekly?.enabled ? "açık" : "kapalı"} hint={weekly?.next_run_at ? `sonraki: ${fmtDate(weekly.next_run_at)}` : "Instantly senkronizasyonu başlayınca kurulur"} />
      </div>
      <Form action="/audiences" className="flex gap-2"><Select name="status" defaultValue={status}><option value="suggested">Yeni</option><option value="accepted">Kabul edilen</option><option value="dismissed">Reddedilen</option></Select>
        <Select name="product" defaultValue={sp.product ?? ""}><option value="">Tüm ürünler</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Button size="sm" variant="outline">Filtrele</Button></Form>
      {!recs?.length ? <Empty>Öneri yok. &quot;Şimdi öneri üret&quot; ile başlatın (işler worker/pg_cron ile çalışır).</Empty> : recs.map((r) => (
        <Card key={r.id} className={sp.highlight === r.id ? "border-primary" : ""}><CardContent className="space-y-2 p-4">
          <div className="flex flex-wrap items-center gap-2"><b>{r.title}</b><Badge>{r.source}</Badge><Badge tone="gray">{products?.find((p) => p.id === r.product_id)?.name ?? "—"}</Badge><span className="text-xs text-muted-foreground">{fmtDate(r.created_at)}</span></div>
          {r.rationale && <p className="text-sm text-muted-foreground">{r.rationale}</p>}
          <div className="flex flex-wrap gap-1 text-[11px]">{(["personTitles", "qOrganizationKeywordTags", "organizationNumEmployeesRanges", "personLocations"] as const).map((k) => ((r.filters as Record<string, string[]>)[k] ?? []).length ? <span key={k} className="rounded bg-muted px-1.5 py-0.5"><b>{k}</b>: {((r.filters as Record<string, string[]>)[k]).join(", ")}</span> : null)}</div>
          <div className="truncate font-mono text-[10px] text-muted-foreground" title={r.apollo_url}>{r.apollo_url}</div>
          {r.status === "suggested" && <div className="flex flex-wrap gap-2">
            <form action={acceptRecommendation}><input type="hidden" name="id" value={r.id} /><Button size="sm">Kabul et → Saved Search</Button></form>
            <Link href={`/apollo?rec=${r.id}`}><Button size="sm" variant="outline">Düzenle</Button></Link>
            <a href={r.apollo_url} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="outline">Open in Apollo ↗</Button></a>
            <form action={dismissRecommendation}><input type="hidden" name="id" value={r.id} /><Button size="sm" variant="ghost">Reddet</Button></form>
          </div>}
          {r.apollo_search_id && <Link className="text-xs underline" href={`/searches/${r.apollo_search_id}`}>Kayıtlı aramaya git →</Link>}
        </CardContent></Card>
      ))}
      <Notice tone="blue">Öneriler korelasyona dayanır; küçük örneklemli segmentler öneriye dahil edilmez. Aynı hedef kitle iki kez önerilmez (mevcut aramalar ve önceki öneriler kontrol edilir).</Notice>
    </div>
  );
}
