import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Button, Badge, Empty, Notice, Tabs } from "@/components/ui";
import { KpiCard, IconBadge } from "@/components/app/blocks";
import { ListProvider, FilterSelect } from "@/components/app/table-tools";
import { Sparkles, Bookmark, Hourglass, CalendarClock, Users, Building2, MapPin, Briefcase, ExternalLink } from "lucide-react";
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
    <ListProvider><div className="space-y-4">
      <PageHeader eyebrow="Kaynaklar" title="Hedef Kitle Önerileri" description="Instantly sonuçlarından ve ürün preset'lerinden üretilen hedef kitle önerileri. Her öneri bir Apollo URL'idir; gerçek leadler yalnızca LeadMash CSV'si yüklendiğinde oluşur."
        actions={<>
          <form action={runWeeklyAudienceNow}><Button size="sm" variant="gradient" successText="Öneri işi kuyruğa alındı">Şimdi öneri üret</Button></form>
          <Link href="/apollo?mode=campaign"><Button size="sm" variant="outline">Kampanyadan üret</Button></Link>
          <Link href="/apollo?mode=reference"><Button size="sm" variant="outline">Referans firmalardan üret</Button></Link>
        </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={Sparkles} label="Yeni öneriler" value={status === "suggested" ? recs?.length ?? 0 : "—"} />
        <KpiCard icon={Bookmark} label="Kayıtlı aramalar" value={saved ?? 0} href="/searches" />
        <KpiCard icon={Hourglass} label="LeadMash exportu bekleyen" value={pendingExports ?? 0} href="/leadmash" />
        <KpiCard icon={CalendarClock} label="Haftalık otomasyon" value={weekly?.enabled ? "Açık" : "Kapalı"} hint={weekly?.next_run_at ? `Sonraki: ${fmtDate(weekly.next_run_at)}` : "Instantly senkronizasyonu başlayınca kurulur"} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs base={`/audiences?${sp.product ? `product=${sp.product}&` : ""}`.slice(0, -1)} param="status" active={status} tabs={[{ key: "suggested", label: "Yeni" }, { key: "accepted", label: "Kabul edilen" }, { key: "dismissed", label: "Reddedilen" }]} />
        <FilterSelect param="product" placeholder="Tüm ürünler" options={(products ?? []).map((p) => ({ value: p.id, label: p.name }))} />
      </div>
      {!recs?.length ? <Empty title="Öneri yok">&quot;Şimdi öneri üret&quot; ile başlat; işler arka planda çalışır ve sonuç burada görünür.</Empty> : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{recs.map((r) => { const f = (r.filters ?? {}) as Record<string, string[]>; const chips: Array<[typeof Users, string[] | undefined]> = [[Briefcase, f.personTitles], [Building2, f.qOrganizationKeywordTags], [Users, f.organizationNumEmployeesRanges?.map((x) => x.replace(",", "–"))], [MapPin, f.personLocations?.length ? f.personLocations : f.organizationLocations]]; return (
          <Card key={r.id} className={`flex flex-col transition-shadow hover:shadow-pop ${sp.highlight === r.id ? "ring-2 ring-primary" : ""}`}><CardContent className="flex flex-1 flex-col gap-3 p-5">
            <div className="flex items-start gap-3"><IconBadge icon={Sparkles} /><div className="min-w-0 flex-1"><div className="font-display text-[15px] font-semibold leading-snug">{r.title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5"><Badge tone="teal">{products?.find((p) => p.id === r.product_id)?.name ?? "Ürün yok"}</Badge><Badge tone="outline">{r.source}</Badge><span className="text-[11px] text-muted-foreground">{fmtDate(r.created_at)}</span></div></div></div>
            {r.rationale && <p className="text-[13px] text-muted-foreground">{r.rationale}</p>}
            <ul className="space-y-1.5 text-[12px]">{chips.map(([Icon, v], i) => v?.length ? <li key={i} className="flex gap-2"><Icon size={14} className="mt-0.5 shrink-0 text-primary" /><span className="line-clamp-2">{v.join(", ")}</span></li> : null)}</ul>
            <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
              {r.status === "suggested" && <>
                <form action={acceptRecommendation}><input type="hidden" name="id" value={r.id} /><Button size="sm" successText="Kayıtlı aramaya eklendi">Kabul et</Button></form>
                <Link href={`/apollo?rec=${r.id}`}><Button size="sm" variant="outline">Düzenle</Button></Link>
                <a href={r.apollo_url} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="outline">Apollo&apos;da aç <ExternalLink size={13} /></Button></a>
                <form action={dismissRecommendation}><input type="hidden" name="id" value={r.id} /><Button size="sm" variant="ghost" successText="Öneri reddedildi">Reddet</Button></form>
              </>}
              {r.apollo_search_id && <Link className="text-xs text-primary hover:underline" href={`/searches/${r.apollo_search_id}`}>Kayıtlı aramaya git →</Link>}
            </div>
          </CardContent></Card>); })}</div>
      )}
      <Notice tone="blue">Öneriler korelasyona dayanır; küçük örneklemli segmentler öneriye dahil edilmez. Aynı hedef kitle iki kez önerilmez (mevcut aramalar ve önceki öneriler kontrol edilir).</Notice>
    </div></ListProvider>
  );
}
