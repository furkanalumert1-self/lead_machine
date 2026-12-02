import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { Activity, Users, Rocket, ThumbsUp, MessageSquareReply, CalendarCheck, Plus, Upload, RefreshCw, Plug } from "lucide-react";
import { requireSession } from "@/lib/session";
import { getT, getProductFilter } from "@/lib/i18n";
import { isConfigured } from "@/lib/env";
import { isStale } from "@/lib/sync/polling";
import { fmtDate } from "@/lib/utils";
import { loadDashboardSummary, loadDashboardSeries } from "@/lib/dashboard";
import { Button, Card, Notice, StatusBadge, Table, Th, Td, Skeleton, SectionHeader } from "@/components/ui";
import { KpiCard, HeroCard, ActionCenter, PipelineStages, ActivityTimeline, Checklist } from "@/components/app/blocks";
import { AreaChart } from "@/components/app/area-chart";
import { startInstantlySync, syncInstantlyNow, hideOnboarding } from "./actions";

export const dynamic = "force-dynamic";

type SP = { range?: string; from?: string; to?: string };

export default async function Overview({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const [{ t }, product, cookieStore] = await Promise.all([getT(), getProductFilter(), cookies()]);
  const [s, { data: conn }, { data: cps }, { data: nextSched }] = await Promise.all([
    loadDashboardSummary(sb, workspaceId, product),
    sb.from("integration_connections").select("status, last_error").eq("workspace_id", workspaceId).eq("provider", "instantly").maybeSingle(),
    sb.from("sync_checkpoints").select("scope, last_successful_sync").eq("workspace_id", workspaceId).eq("provider", "instantly").in("scope", ["emails:received", "campaigns", "bounces_unsubscribes"]),
    sb.from("scheduled_jobs").select("next_run_at").eq("workspace_id", workspaceId).eq("enabled", true).like("job_type", "instantly.%").order("next_run_at").limit(1).maybeSingle(),
  ]);
  const instantlyKey = isConfigured("instantly");
  const lastSuccess = (cps ?? []).map((x) => x.last_successful_sync).filter(Boolean).sort().at(-1) ?? null;
  const repliesSync = cps?.find((x) => x.scope === "emails:received")?.last_successful_sync ?? null;
  const neverSynced = !lastSuccess && s.campaigns_total === 0;
  const stale = instantlyKey && !neverSynced && isStale(repliesSync, 5);
  const posRate = s.contacted_sum ? (s.positive_total / s.contacted_sum) * 100 : null;
  const onboardingHidden = cookieStore.get("onb_hidden")?.value === "1";
  const steps = [
    { label: t("onb_1"), done: instantlyKey && conn?.status === "connected", href: "/integrations" },
    { label: t("onb_2"), done: s.campaigns_total > 0, href: "/integrations" },
    { label: t("onb_3"), done: s.recs_new > 0 || s.searches_saved > 0, href: "/audiences" },
    { label: t("onb_4"), done: s.searches_saved > 0, href: "/apollo" },
    { label: t("onb_5"), done: s.imported_contacts > 0, href: "/leadmash" },
    { label: t("onb_6"), done: s.research_done > 0, href: "/research" },
  ];
  const showChecklist = !onboardingHidden && steps.some((x) => !x.done);

  return (
    <div className="space-y-6">
      {/* 1 — welcome */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-bold leading-tight tracking-tight">{t("dash_title")}</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">{t("dash_desc")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/apollo"><Button type="button" size="lg"><Plus size={16} />{t("new_audience")}</Button></Link>
          <Link href="/import"><Button type="button" size="lg" variant="outline"><Upload size={16} />{t("upload_list")}</Button></Link>
        </div>
      </div>

      {/* empty state when nothing was ever synced */}
      {neverSynced ? (
        <section className="relative overflow-hidden rounded-[24px] bg-gradient-hero p-7 text-white shadow-pop md:p-9">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-accent-bright/20 blur-3xl" />
          <div className="relative max-w-2xl">
            <div className="mb-3 grid size-12 place-items-center rounded-[14px] bg-white/12 ring-1 ring-white/20"><RefreshCw size={22} /></div>
            <h2 className="font-display text-[26px] font-bold md:text-[30px]">{t("onb_title")}</h2>
            <p className="mt-2 text-white/80">{t("onb_desc")}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {instantlyKey
                ? <form action={startInstantlySync}><Button size="lg" className="bg-white text-[#0f766e] hover:bg-white/90" successText="Senkronizasyon kuyruğa alındı">{t("onb_start")}</Button></form>
                : <Link href="/integrations"><Button type="button" size="lg" className="bg-white text-[#0f766e] hover:bg-white/90">{t("onb_start")}</Button></Link>}
              <Link href="/integrations"><Button type="button" size="lg" variant="ghost" className="text-white hover:bg-white/10">{t("onb_settings")}</Button></Link>
            </div>
            {!instantlyKey && <p className="mt-3 text-xs text-white/70">INSTANTLY_API_KEY tanımlı değil — Entegrasyonlar sayfasındaki adımları izleyin.</p>}
          </div>
        </section>
      ) : (
        /* 2 — intelligence hero */
        <HeroCard tag={t("hero_tag")} title={t("hero_title")} description={t("hero_desc")}
          stats={[{ label: t("kpi_ready"), value: s.campaign_ready.toLocaleString() }, { label: t("kpi_positive"), value: s.positive_total.toLocaleString() }, { label: t("kpi_meetings"), value: s.meetings_total.toLocaleString() }]}
          action={<Link href="/audiences"><Button type="button" className="bg-white text-[#0f766e] hover:bg-white/90">{t("hero_cta")} →</Button></Link>} />
      )}

      {showChecklist && (
        <Checklist title={t("onb_checklist")} steps={steps}
          action={<form action={hideOnboarding}><Button size="sm" variant="ghost">{t("onb_hide")}</Button></form>} />
      )}

      {stale && <Notice>{t("stale")}: yanıtlar en son {repliesSync ? fmtDate(repliesSync) : "—"} tarihinde senkronize edildi. <Link href="/sync" className="underline">Senkronizasyon geçmişi</Link></Notice>}

      {/* 3 — KPIs (max 6) */}
      {!neverSynced && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          <KpiCard icon={Activity} label={t("kpi_active_campaigns")} value={s.campaigns_active} hint={t("kpi_active_campaigns_d")} href="/campaigns?status=active" />
          <KpiCard icon={Users} label={t("kpi_total_leads")} value={s.contacts_total.toLocaleString()} hint={t("kpi_total_leads_d")} href="/leads" />
          <KpiCard icon={Rocket} label={t("kpi_ready")} value={s.campaign_ready.toLocaleString()} hint={t("kpi_ready_d")} href="/review?tab=approved" />
          <KpiCard icon={ThumbsUp} label={t("kpi_positive_rate")} value={posRate == null ? "" : `%${posRate.toFixed(1)}`} state={posRate == null ? (s.campaigns_total ? t("not_provided") : t("awaiting_sync")) : undefined} hint={t("kpi_positive_rate_d")} href="/replies?positive=1" />
          <KpiCard icon={MessageSquareReply} label={t("kpi_new_replies")} value={s.replies_7d} hint={t("kpi_new_replies_d")} href="/replies" />
          <KpiCard icon={CalendarCheck} label={t("kpi_meetings")} value={s.meetings_total} hint={t("kpi_meetings_d")} href="/replies?tab=pipeline" />
        </div>
      )}

      {/* 4 — performance + action center */}
      <div className="grid gap-4 xl:grid-cols-[1.85fr_1fr]">
        <Suspense fallback={<Card className="p-5"><Skeleton className="mb-4 h-5 w-48" /><Skeleton className="h-60" /></Card>}>
          <PerformanceCard sp={sp} product={product} />
        </Suspense>
        <ActionCenter title={t("todo_title")} empty={t("todo_empty")} items={[
          { label: t("todo_review"), count: s.review_ready, href: "/review?tab=ready_for_approval" },
          { label: t("todo_replies"), count: s.replies_7d, href: "/replies" },
          { label: t("todo_recs"), count: s.recs_new, href: "/audiences" },
          { label: t("todo_exports"), count: s.searches_awaiting_export, href: "/leadmash" },
          { label: t("todo_research_failed"), count: s.research_failed, href: "/companies?research=failed", tone: "warn" },
          { label: t("todo_sync"), count: (conn?.status === "error" ? 1 : 0) + s.jobs_failed, href: "/integrations", tone: "error" },
        ]} />
      </div>

      {/* 5 — pipeline */}
      <PipelineStages title={t("pipe_title")} stages={[
        { label: t("pipe_imported"), count: s.imported_contacts, href: "/leadmash" },
        { label: t("pipe_research_pending"), count: s.research_pending, href: "/companies?research=pending" },
        { label: t("pipe_researched"), count: s.research_done, href: "/companies?research=completed" },
        { label: t("pipe_personalized"), count: s.personalized, href: "/intelligence" },
        { label: t("pipe_review"), count: s.review_pending, href: "/review" },
        { label: t("pipe_ready"), count: s.campaign_ready, href: "/review?tab=approved" },
        { label: t("pipe_transferred"), count: s.transferred, href: "/builder/transfers" },
      ]} />

      {/* 6/7/8 */}
      <div className="grid gap-4 xl:grid-cols-[1.85fr_1fr]">
        <Suspense fallback={<Card className="p-5"><Skeleton className="h-48" /></Card>}><RecentCampaigns product={product} /></Suspense>
        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 font-display text-[15px] font-semibold"><Plug size={16} />{t("integration_status")}</div>
              <StatusBadge status={!instantlyKey ? "not_connected" : conn?.status === "error" ? "error" : conn?.status ?? "not_connected"} label={!instantlyKey ? t("not_connected") : conn?.status === "error" ? t("connection_problem") : conn?.status === "connected" ? t("connected") : t("not_connected")} /></div>
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <div><dt className="text-xs text-muted-foreground">{t("last_sync")}</dt><dd className="font-medium">{fmtDate(lastSuccess)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t("next_sync")}</dt><dd className="font-medium">{fmtDate(nextSched?.next_run_at)}</dd></div>
            </dl>
            {conn?.status === "error" && <div className="mt-3"><Notice tone="red">Bağlantıda sorun var. Ayrıntılar Entegrasyonlar sayfasında.</Notice></div>}
            <div className="mt-4 flex gap-2">
              {instantlyKey && <form action={syncInstantlyNow}><Button size="sm" successText="Senkronizasyon kuyruğa alındı"><RefreshCw size={14} />{t("sync_now")}</Button></form>}
              <Link href="/integrations"><Button type="button" size="sm" variant="outline">{t("details")}</Button></Link>
            </div>
          </Card>
          <Card className="p-5">
            <div className="mb-4 font-display text-[15px] font-semibold">{t("recent_activity")}</div>
            <Suspense fallback={<Skeleton className="h-40" />}><RecentActivity /></Suspense>
          </Card>
        </div>
      </div>
      <p className="text-right text-[11px] text-muted-foreground">{t("metrics_as_of")}: {fmtDate(s.generated_at)}{s.metrics_synced_at ? ` · Instantly ${fmtDate(s.metrics_synced_at)}` : ""}</p>
    </div>
  );
}

async function PerformanceCard({ sp, product }: { sp: SP; product: string | null }) {
  const { sb } = await requireSession();
  const { t } = await getT();
  const range = sp.from ? "custom" : ["7", "30", "90"].includes(sp.range ?? "") ? sp.range! : "30";
  const from = sp.from ? new Date(sp.from) : null;
  const to = sp.to ? new Date(sp.to) : new Date();
  const days = range === "custom" && from ? Math.min(366, Math.max(1, Math.ceil((Date.now() - from.getTime()) / 86400_000) + 1)) : Number(range);
  let rows = await loadDashboardSeries(sb, days, product);
  if (rows && range === "custom" && from) rows = rows.filter((r) => r.day >= sp.from! && r.day <= (sp.to ?? to.toISOString().slice(0, 10)));
  const tab = (k: string, label: string) => (
    <Link key={k} scroll={false} href={k === "custom" ? "#custom" : `/?range=${k}`} className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${range === k ? "bg-card text-foreground shadow-card" : "text-muted-foreground hover:text-foreground"}`}>{label}</Link>
  );
  return (
    <Card className="p-5">
      <SectionHeader title={t("perf_title")} actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-0.5 rounded-[10px] bg-muted p-0.5">{tab("7", t("last_7"))}{tab("30", t("last_30"))}{tab("90", t("last_90"))}</div>
          <Form action="/" className="flex items-center gap-1" id="custom">
            <input type="date" name="from" defaultValue={sp.from} aria-label="Başlangıç" className="h-8 rounded-md border border-border bg-card px-2 text-xs" />
            <input type="date" name="to" defaultValue={sp.to} aria-label="Bitiş" className="h-8 rounded-md border border-border bg-card px-2 text-xs" />
            <Button size="sm" variant="outline">{t("custom_range")}</Button>
          </Form>
        </div>} />
      {rows === null ? <Notice tone="blue">Grafik için performans migration&apos;ı (20261203000001) gerekli — Supabase SQL Editor&apos;de çalıştırın.</Notice> : (
        <AreaChart days={rows.map((r) => r.day)} emptyText={t("no_data")} series={[
          { key: "sent", label: t("perf_sent"), color: "var(--chart-3)", values: rows.map((r) => r.sent) },
          { key: "replies", label: t("perf_replies"), color: "var(--chart-1)", values: rows.map((r) => r.replies) },
          { key: "positives", label: t("perf_positive"), color: "var(--chart-2)", values: rows.map((r) => r.positives) },
          { key: "meetings", label: t("perf_meetings"), color: "var(--chart-4)", values: rows.map((r) => r.meetings) },
        ]} />
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">{t("perf_note")}</p>
    </Card>
  );
}

async function RecentCampaigns({ product }: { product: string | null }) {
  const { sb, workspaceId } = await requireSession();
  const { t } = await getT();
  let q = sb.from("campaigns").select("id, name, status, last_synced_at, updated_at, products(name), campaign_metrics(leads_count, contacted_count, reply_count, positive_reply_count, meetings_booked_count)")
    .eq("workspace_id", workspaceId).order("created_remote_at", { ascending: false, nullsFirst: false }).limit(6);
  if (product) q = q.eq("product_id", product);
  const { data } = await q;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between px-5 pb-3 pt-4"><div className="font-display text-[15px] font-semibold">{t("recent_campaigns")}</div><Link href="/campaigns" className="text-xs font-medium text-accent-foreground hover:underline">{t("campaigns")} →</Link></div>
      {!data?.length ? <div className="px-5 pb-6 text-sm text-muted-foreground">{t("no_data")}</div> : (
        <Table>
          <thead><tr><Th>{t("col_campaign")}</Th><Th>{t("col_product")}</Th><Th>{t("col_status")}</Th><Th className="text-right">{t("col_leads")}</Th><Th className="text-right">{t("col_reply_rate")}</Th><Th className="text-right">{t("col_positive")}</Th><Th className="text-right">{t("col_meetings")}</Th><Th>{t("col_updated")}</Th></tr></thead>
          <tbody>{data.map((c) => {
            const m = ((Array.isArray(c.campaign_metrics) ? c.campaign_metrics[0] : c.campaign_metrics) ?? {}) as Record<string, number | null>;
            const rr = m.contacted_count ? `%${(((m.reply_count ?? 0) / m.contacted_count) * 100).toFixed(1)}` : "—";
            return (
              <tr key={c.id} className="transition-colors hover:bg-accent-bg/60">
                <Td><Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link></Td>
                <Td className="text-xs text-muted-foreground">{(c.products as unknown as { name: string } | null)?.name ?? "—"}</Td>
                <Td><StatusBadge status={c.status} /></Td>
                <Td className="tabular text-right">{m.leads_count ?? "—"}</Td><Td className="tabular text-right">{rr}</Td>
                <Td className="tabular text-right">{m.positive_reply_count ?? "—"}</Td><Td className="tabular text-right">{m.meetings_booked_count ?? "—"}</Td>
                <Td className="text-xs text-muted-foreground">{fmtDate(c.last_synced_at ?? c.updated_at)}</Td>
              </tr>);
          })}</tbody>
        </Table>
      )}
    </Card>
  );
}

const ACTION_LABELS: Record<string, string> = {
  "instantly.initial_sync_started": "İlk senkronizasyon başlatıldı", "instantly.connection_tested": "Instantly bağlantısı test edildi",
  "apollo.search_saved": "Apollo araması kaydedildi", "push.created": "Aktarım taslağı oluşturuldu", "push.approved": "Instantly aktarımı onaylandı",
  "instantly.leads_added": "Leadler Instantly'ye eklendi", "review.approve": "Leadler onaylandı", "review.reject": "Leadler reddedildi",
  "icp.activated": "ICP aktif edildi", "export.csv": "CSV dışa aktarıldı", "suppression.added": "Hariç tutma kaydı eklendi",
};
async function RecentActivity() {
  const { sb, workspaceId } = await requireSession();
  const { t } = await getT();
  const [{ data: audits }, { data: runs }, { data: imports }, { data: replies }] = await Promise.all([
    sb.from("audit_logs").select("action, created_at, details").eq("workspace_id", workspaceId).order("id", { ascending: false }).limit(6),
    sb.from("sync_runs").select("resource_type, status, records_created, started_at, error").eq("workspace_id", workspaceId).in("status", ["succeeded", "failed"]).gt("records_created", -1).order("started_at", { ascending: false }).limit(4),
    sb.from("import_jobs").select("id, file_name, status, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(3),
    sb.from("replies").select("from_email, received_at, current_category").eq("workspace_id", workspaceId).eq("is_auto_reply", false).order("received_at", { ascending: false }).limit(3),
  ]);
  const items = [
    ...(audits ?? []).map((a) => ({ at: a.created_at, title: ACTION_LABELS[a.action] ?? a.action, tone: "ok" as const })),
    ...(runs ?? []).filter((r) => r.status === "failed" || r.records_created > 0).map((r) => ({ at: r.started_at, title: r.status === "failed" ? `Senkronizasyon hatası: ${r.resource_type}` : `${r.resource_type} senkronize edildi`, detail: r.status === "failed" ? r.error ?? undefined : `${r.records_created} yeni kayıt`, href: "/sync", tone: r.status === "failed" ? "error" as const : "ok" as const })),
    ...(imports ?? []).map((i) => ({ at: i.created_at, title: "Yeni lead listesi yüklendi", detail: i.file_name, href: `/import?job=${i.id}`, tone: "ok" as const })),
    ...(replies ?? []).map((r) => ({ at: r.received_at ?? "", title: "Yeni müşteri yanıtı", detail: `${r.from_email ?? ""} · ${r.current_category ?? ""}`, href: "/replies", tone: "ok" as const })),
  ].filter((x) => x.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 7);
  return <ActivityTimeline items={items} empty={t("activity_empty")} />;
}
