import Link from "next/link";
import { requireSession } from "@/lib/session";
import { getT } from "@/lib/i18n";
import { PageHeader, Stat, Card, CardHeader, CardTitle, CardContent, Notice, Button } from "@/components/ui";
import { RATE_DEFINITIONS } from "@/lib/analytics";
import { ratio, pct, usd } from "@/lib/utils";
import { isConfigured } from "@/lib/env";
import { markNotificationsRead } from "./actions";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const { sb, workspaceId } = await requireSession();
  const { t } = await getT();
  const c = async (table: string, f?: (q: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = sb.from(table).select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
    if (f) q = f(q);
    return (await q).count ?? 0;
  };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [companies, contacts, activeCamps, archivedCamps, newToday, researched, ready, positive, meetings, won] = await Promise.all([
    c("companies"), c("contacts"),
    c("campaigns", (q) => q.in("status", ["active", "running_subsequences"])),
    c("campaigns", (q) => q.or("status.in.(completed,paused,draft),remote_state.eq.deleted_remotely")),
    c("contacts", (q) => q.gte("created_at", today.toISOString())),
    c("companies", (q) => q.eq("research_status", "completed")),
    c("review_queue", (q) => q.in("bucket", ["ready_for_approval", "approved"])),
    c("replies", (q) => q.in("current_category", ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request", "referral"])),
    c("sales_opportunities", (q) => q.in("stage", ["meeting_booked", "demo_completed", "proposal_sent", "closed_won"])),
    c("sales_opportunities", (q) => q.eq("stage", "closed_won")),
  ]);
  const { data: metrics } = await sb.from("campaign_metrics").select("contacted_count, reply_count, bounced_count").eq("workspace_id", workspaceId);
  const sum = (k: "contacted_count" | "reply_count" | "bounced_count") => (metrics ?? []).every((m) => m[k] == null) ? null : (metrics ?? []).reduce((a, m) => a + (m[k] ?? 0), 0);
  const contacted = sum("contacted_count");
  const { data: usage } = await sb.from("api_usage").select("cost_usd").eq("workspace_id", workspaceId);
  const totalCost = (usage ?? []).reduce((a, u) => a + Number(u.cost_usd), 0);
  const { data: notes } = await sb.from("notifications").select("*").eq("workspace_id", workspaceId).is("read_at", null).order("created_at", { ascending: false }).limit(5);
  const instantlyOk = isConfigured("instantly");

  return (
    <div className="space-y-6">
      <PageHeader title={t("overview")} description="Gerçek verilerden hesaplanır. API'nin sağlamadığı metrikler 'unavailable' olarak gösterilir." />
      {!instantlyOk && <Notice>Instantly entegrasyonu bağlı değil. <Link className="underline" href="/integrations">Entegrasyon Ayarları</Link> sayfasından bağlayın.</Notice>}
      {!!notes?.length && (
        <Card><CardHeader><CardTitle>Bildirimler</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          {notes.map((n) => <div key={n.id}><b>{n.title}</b> {n.body && <span className="text-muted-foreground">— {n.body}</span>}</div>)}
          <form action={markNotificationsRead}><Button size="sm" variant="outline">Okundu işaretle</Button></form>
        </CardContent></Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label="Total companies" value={companies} />
        <Stat label="Total contacts" value={contacts} hint="Unique by email / LinkedIn" />
        <Stat label="Active campaigns" value={activeCamps} />
        <Stat label="Archived campaigns" value={archivedCamps} />
        <Stat label="New leads today" value={newToday} />
        <Stat label="Research completed" value={researched} />
        <Stat label="Campaign-ready leads" value={ready} />
        <Stat label="Positive replies" value={positive} hint="Reply classification" />
        <Stat label="Meetings booked" value={meetings} />
        <Stat label="Closed-won deals" value={won} hint="Manual pipeline only" />
        <Stat label="Reply rate" value={pct(ratio(sum("reply_count"), contacted))} hint="Instantly analytics" />
        <Stat label="Positive reply rate" value={pct(ratio(positive, contacted))} />
        <Stat label="Bounce rate" value={pct(ratio(sum("bounced_count"), contacted))} hint="Hedef < %2 (garanti değil)" />
        <Stat label="Cost per qualified lead" value={ready ? usd(totalCost / ready) : "—"} />
        <Stat label="Cost per positive reply" value={positive ? usd(totalCost / positive) : "—"} />
        <Stat label="Cost per meeting" value={meetings ? usd(totalCost / meetings) : "—"} />
      </div>
      <Card>
        <CardHeader><CardTitle>Hesaplama yöntemleri</CardTitle></CardHeader>
        <CardContent><ul className="space-y-1 text-xs text-muted-foreground">{Object.entries(RATE_DEFINITIONS).map(([k, v]) => <li key={k}><b className="text-foreground">{k}</b>: {v}</li>)}</ul></CardContent>
      </Card>
    </div>
  );
}
