import Link from "next/link";
import { requireSession } from "@/lib/session";
import { getT } from "@/lib/i18n";
import { PageHeader, Stat, Card, CardHeader, CardTitle, CardContent, Notice, Button, StatusBadge } from "@/components/ui";
import { RATE_DEFINITIONS } from "@/lib/analytics";
import { ratio, pct, usd, fmtDate } from "@/lib/utils";
import { isConfigured } from "@/lib/env";
import { isStale } from "@/lib/sync/polling";
import { markNotificationsRead } from "./actions";

export const dynamic = "force-dynamic";
const POSITIVE = ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request", "referral"];

export default async function Overview() {
  const { sb, workspaceId } = await requireSession();
  const { t } = await getT();
  const c = async (table: string, f?: (q: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = sb.from(table).select("*", { count: "exact", head: true }).eq("workspace_id", workspaceId);
    if (f) q = f(q);
    return (await q).count ?? 0;
  };
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const [totalCamps, activeCamps, archivedCamps, contacts, companies, newReplies, positive, meetings, ready, pendingResearch, pendingReview, recs, savedSearches, pendingExports, pendingJobs, failedJobs, won] = await Promise.all([
    c("campaigns"),
    c("campaigns", (q) => q.in("status", ["active", "running_subsequences"])),
    c("campaigns", (q) => q.or("status.in.(completed,paused,draft),remote_state.eq.deleted_remotely")),
    c("contacts"), c("companies"),
    c("replies", (q) => q.gte("received_at", weekAgo).eq("is_auto_reply", false)),
    c("replies", (q) => q.in("current_category", POSITIVE)),
    c("sales_opportunities", (q) => q.in("stage", ["meeting_booked", "demo_completed", "proposal_sent", "closed_won"])),
    c("review_queue", (q) => q.eq("bucket", "approved")),
    c("companies", (q) => q.in("research_status", ["pending", "queued", "in_progress"])),
    c("review_queue", (q) => q.in("bucket", ["ready_for_approval", "low_confidence", "needs_research"])),
    c("audience_recommendations", (q) => q.eq("status", "suggested")),
    c("apollo_searches", (q) => q.eq("status", "active")),
    c("apollo_searches", (q) => q.eq("status", "active").eq("workflow_status", "awaiting_leadmash_export")),
    c("jobs", (q) => q.in("status", ["queued", "running"])),
    c("jobs", (q) => q.in("status", ["failed", "dead"])),
    c("sales_opportunities", (q) => q.eq("stage", "closed_won")),
  ]);
  const { data: metrics } = await sb.from("campaign_metrics").select("contacted_count, reply_count, bounced_count").eq("workspace_id", workspaceId);
  const sum = (k: "contacted_count" | "reply_count" | "bounced_count") => (metrics ?? []).every((m) => m[k] == null) ? null : (metrics ?? []).reduce((a, m) => a + (m[k] ?? 0), 0);
  const contacted = sum("contacted_count");
  const { data: usage } = await sb.from("api_usage").select("provider, cost_usd").eq("workspace_id", workspaceId);
  const totalCost = (usage ?? []).reduce((a, u) => a + Number(u.cost_usd), 0);
  const researchCost = (usage ?? []).filter((u) => u.provider === "apify").reduce((a, u) => a + Number(u.cost_usd), 0);
  const { count: qualified } = await sb.from("review_queue").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).in("bucket", ["ready_for_approval", "approved"]);
  const { data: notes } = await sb.from("notifications").select("*").eq("workspace_id", workspaceId).is("read_at", null).order("created_at", { ascending: false }).limit(5);
  const { data: conn } = await sb.from("integration_connections").select("status, last_error").eq("workspace_id", workspaceId).eq("provider", "instantly").maybeSingle();
  const { data: cps } = await sb.from("sync_checkpoints").select("scope, last_successful_sync").eq("workspace_id", workspaceId).eq("provider", "instantly").in("scope", ["emails:received", "campaigns", "bounces_unsubscribes"]);
  const { data: nextSched } = await sb.from("scheduled_jobs").select("next_run_at").eq("workspace_id", workspaceId).eq("enabled", true).like("job_type", "instantly.%").order("next_run_at").limit(1).maybeSingle();
  const lastSuccess = (cps ?? []).map((x) => x.last_successful_sync).filter(Boolean).sort().at(-1) ?? null;
  const repliesSync = cps?.find((x) => x.scope === "emails:received")?.last_successful_sync ?? null;
  const instantlyOk = isConfigured("instantly");
  const stale = instantlyOk && isStale(repliesSync, 5);

  return (
    <div className="space-y-6">
      <PageHeader title={t("overview")} description="Gerçek verilerden hesaplanır. API'nin sağlamadığı metrikler 'unavailable' olarak gösterilir." />
      {!instantlyOk && <Notice>Instantly entegrasyonu bağlı değil. <Link className="underline" href="/integrations">Entegrasyon Ayarları</Link> sayfasından bağlayın (yalnızca API anahtarı gerekir).</Notice>}
      <Card><CardHeader className="flex-row flex-wrap items-center justify-between gap-2"><CardTitle>Instantly senkronizasyonu — periyodik (near-real-time) API polling</CardTitle><StatusBadge status={instantlyOk ? conn?.status ?? "not_connected" : "not_connected"} /></CardHeader>
        <CardContent className="grid gap-2 text-sm md:grid-cols-5">
          <div><div className="text-xs text-muted-foreground">Son başarılı senkronizasyon</div>{fmtDate(lastSuccess)}</div>
          <div><div className="text-xs text-muted-foreground">Sonraki planlı</div>{fmtDate(nextSched?.next_run_at)}</div>
          <div><div className="text-xs text-muted-foreground">Bekleyen işler</div>{pendingJobs}</div>
          <div><div className="text-xs text-muted-foreground">Başarısız işler</div>{failedJobs ? <Link className="text-red-600 underline" href="/jobs?status=failed">{failedJobs}</Link> : 0}</div>
          <div><Link href="/sync"><Button size="sm" variant="outline">Sync History</Button></Link></div>
          {stale && <div className="md:col-span-5"><Notice>Veri gecikmiş olabilir (stale): yanıtlar son {repliesSync ? `${Math.round((Date.now() - new Date(repliesSync).getTime()) / 60000)} dakikadır` : "hiç"} senkronize edilmedi. Arka plan çalıştırıcısını (pg_cron / worker) kontrol edin.</Notice></div>}
          {conn?.last_error && <div className="md:col-span-5"><Notice tone="red">{conn.last_error}</Notice></div>}
        </CardContent></Card>
      {!!notes?.length && (
        <Card><CardHeader><CardTitle>Bildirimler</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          {notes.map((n) => <div key={n.id}><b>{n.title}</b> {n.body && <span className="text-muted-foreground">— {n.body}</span>}</div>)}
          <form action={markNotificationsRead}><Button size="sm" variant="outline">Okundu işaretle</Button></form>
        </CardContent></Card>
      )}
      <div>
        <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Kampanyalar & yanıtlar</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          <Stat label="Total campaigns" value={totalCamps} />
          <Stat label="Active campaigns" value={activeCamps} />
          <Stat label="Archived campaigns" value={archivedCamps} />
          <Stat label="New replies (7 gün)" value={newReplies} hint="Otomatik yanıtlar hariç" />
          <Stat label="Positive replies" value={positive} />
          <Stat label="Meetings" value={meetings} hint={`Closed-won: ${won} (manuel)`} />
          <Stat label="Reply rate" value={pct(ratio(sum("reply_count"), contacted))} />
          <Stat label="Positive reply rate" value={pct(ratio(positive, contacted))} />
          <Stat label="Bounce rate" value={pct(ratio(sum("bounced_count"), contacted))} hint="Hedef < %2 (garanti değil)" />
        </div>
      </div>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Leadler & keşif</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          <Stat label="Total leads" value={contacts} />
          <Stat label="Unique companies" value={companies} />
          <Stat label="Campaign-ready leads" value={ready} />
          <Stat label="Pending research" value={pendingResearch} />
          <Stat label="Pending review" value={pendingReview} />
          <Stat label="New audience recommendations" value={<Link className="hover:underline" href="/audiences">{recs}</Link>} />
          <Stat label="Saved Apollo searches" value={<Link className="hover:underline" href="/searches">{savedSearches}</Link>} />
          <Stat label="Pending LeadMash exports" value={<Link className="hover:underline" href="/leadmash">{pendingExports}</Link>} />
          <Stat label="Research cost" value={usd(researchCost)} hint="Apify" />
          <Stat label="Cost per qualified lead" value={qualified ? usd(totalCost / qualified) : "—"} />
        </div>
      </div>
      <Card>
        <CardHeader><CardTitle>Hesaplama yöntemleri</CardTitle></CardHeader>
        <CardContent><ul className="space-y-1 text-xs text-muted-foreground">{Object.entries(RATE_DEFINITIONS).map(([k, v]) => <li key={k}><b className="text-foreground">{k}</b>: {v}</li>)}</ul></CardContent>
      </Card>
    </div>
  );
}
