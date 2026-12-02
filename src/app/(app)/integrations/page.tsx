import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isConfigured, env, supabaseConfigured } from "@/lib/env";
import { IconBadge } from "@/components/app/blocks";
import { Send, Globe, Brain, Database, MailCheck, FileSpreadsheet, type LucideIcon } from "lucide-react";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, StatusBadge, Notice, Table, Th, Td, Input, Badge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { POLLING_RESOURCES, isStale } from "@/lib/sync/polling";
import { PROBES } from "@/lib/jobs/handlers/instantly";
import { startInstantlySync, testInstantly, registerInstantlyWebhook, syncInstantlyNow, resumeFailedSync, fullResync, setAutoSync, updateSchedule } from "../actions";

export const dynamic = "force-dynamic";

const OTHER = [
  { key: "prospeo", name: "Prospeo (opsiyonel)", env: "PROSPEO_API_KEY", where: "Gerekli değil; lead keşfi Apollo URL + LeadMash ile yapılır." },
  { key: "apollo", name: "Apollo API (opsiyonel)", env: "APOLLO_API_KEY", where: "Gerekli değil; Apollo URL Oluşturucu API anahtarı kullanmaz." },
] as const;

function ServiceCard({ icon, name, status, statusLabel, desc, env: envName, children }: { icon: LucideIcon; name: string; status: string; statusLabel?: string; desc: string; env?: string; children?: React.ReactNode }) {
  return (
    <Card className="flex flex-col transition-shadow hover:shadow-pop"><CardContent className="flex flex-1 flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3"><IconBadge icon={icon} /><StatusBadge status={status} label={statusLabel} /></div>
      <div><div className="font-display text-[15px] font-semibold">{name}</div><p className="mt-1 text-[13px] text-muted-foreground">{desc}</p></div>
      {envName && <div className="text-[11px] text-muted-foreground">Ortam değişkeni: <code className="rounded bg-muted px-1 py-0.5">{envName}</code></div>}
      {children && <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">{children}</div>}
    </CardContent></Card>
  );
}

const CAP_LABEL: Record<string, string> = Object.fromEntries(PROBES.map((p) => [p.capability, p.label]));

export default async function Integrations() {
  const { sb, workspaceId } = await requireSession();
  const since = new Date(Date.now() - 86400_000).toISOString();
  const [{ data: conns }, { data: caps }, { data: cps }, { data: schedules }, { data: usage }, { data: runs }, { count: pendingJobs }, { count: failedJobs }] = await Promise.all([
    sb.from("integration_connections").select("*").eq("workspace_id", workspaceId),
    sb.from("integration_capabilities").select("*").eq("workspace_id", workspaceId).eq("provider", "instantly"),
    sb.from("sync_checkpoints").select("*").eq("workspace_id", workspaceId).eq("provider", "instantly").order("updated_at", { ascending: false }).limit(50),
    sb.from("scheduled_jobs").select("*").eq("workspace_id", workspaceId),
    sb.from("sync_runs").select("request_count, rate_limited_count").eq("workspace_id", workspaceId).gte("started_at", since),
    sb.from("sync_runs").select("resource_type, status, error, started_at").eq("workspace_id", workspaceId).eq("status", "failed").order("started_at", { ascending: false }).limit(5),
    sb.from("jobs").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).like("type", "instantly.%").in("status", ["queued", "running"]),
    sb.from("jobs").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).like("type", "instantly.%").in("status", ["failed", "dead"]),
  ]);
  const inst = conns?.find((c) => c.provider === "instantly");
  const configured = isConfigured("instantly");
  const autoSync = (inst?.settings as { auto_sync?: boolean } | undefined)?.auto_sync !== false;
  const requests24h = (usage ?? []).reduce((a, r) => a + r.request_count, 0);
  const limited24h = (usage ?? []).reduce((a, r) => a + r.rate_limited_count, 0);
  const sched = (t: string) => schedules?.find((s) => s.job_type === t);
  const cp = (scope?: string) => (scope ? cps?.find((c) => c.scope === scope) : undefined);
  const leadCps = (cps ?? []).filter((c) => c.scope.startsWith("leads:"));
  const errored = (cps ?? []).filter((c) => c.status === "error");

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Sistem" title="Entegrasyonlar" description="API anahtarları yalnızca sunucu ortam değişkenlerinde tutulur; bu sayfada ve tarayıcıda asla gösterilmez." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <ServiceCard icon={Send} name="Instantly" status={!configured ? "not_connected" : inst?.status ?? "not_connected"} env="INSTANTLY_API_KEY" desc="Kampanyalar, leadler, yanıtlar ve metrikler API polling ile senkronize edilir. Webhook gerekmez.">
          {configured && <form action={syncInstantlyNow}><Button size="sm" successText="Senkronizasyon kuyruğa alındı">Şimdi senkronize et</Button></form>}
          <a href="#instantly"><Button size="sm" variant="outline">Ayrıntılar</Button></a>
        </ServiceCard>
        <ServiceCard icon={Globe} name="Apify" status={isConfigured("apify") ? "connected" : "not_connected"} env="APIFY_TOKEN" desc="Web sitesi araştırması: ana sayfa ham HTML, gerekirse kontrollü ikinci tur ve tarayıcı tabanlı tarama.">
          <Link href="/research"><Button size="sm" variant="outline">Araştırma</Button></Link><Link href="/usage"><Button size="sm" variant="ghost">Maliyetler</Button></Link>
        </ServiceCard>
        <ServiceCard icon={Brain} name="LLM" status={isConfigured("llm") ? "connected" : "not_connected"} statusLabel={isConfigured("llm") ? `Bağlı (${env.llmProvider})` : "Kurallar kullanılıyor"} env="LLM_PROVIDER + ANTHROPIC_API_KEY / OPENAI_API_KEY" desc="Filtre önerisi, yanıt sınıflandırma ve kişiselleştirme. Anahtar yoksa deterministik kurallar kullanılır.">
          <Link href="/usage"><Button size="sm" variant="outline">Kullanım ve bütçe</Button></Link>
        </ServiceCard>
        <ServiceCard icon={Database} name="Supabase" status={supabaseConfigured() ? "connected" : "not_connected"} env="NEXT_PUBLIC_SUPABASE_URL + ANON / SERVICE_ROLE" desc="Uygulamanın tek veri kaynağı. Arayüz yalnızca Supabase'i okur; dış API'ler arka plan işlerinde çağrılır.">
          <Link href="/jobs"><Button size="sm" variant="outline">Arka plan işleri</Button></Link>
        </ServiceCard>
        <ServiceCard icon={MailCheck} name="E-posta doğrulama" status={configured ? "active" : "not_connected"} statusLabel={configured ? "Instantly üzerinden" : "Instantly gerekli"} desc="Ayrı servis yok: aktarım sırasında isteğe bağlı olarak Instantly verify_leads_on_import kullanılır (Instantly kredisi harcayabilir). Kaynak dosyadaki e-posta durumu da saklanır." />
        <ServiceCard icon={FileSpreadsheet} name="LeadMash" status="active" statusLabel="Manuel CSV/XLSX" desc="API gerekmez. Apollo URL'ini LeadMash'e yapıştırıp indirdiğin dosyayı içe aktarırsın.">
          <Link href="/leadmash"><Button size="sm" variant="outline">LeadMash içe aktarımları</Button></Link>
        </ServiceCard>
      </div>

      <Card id="instantly" className="scroll-mt-20">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Instantly API V2 · senkronizasyon yöntemi: <Badge tone="teal">API polling</Badge></CardTitle>
          <StatusBadge status={!configured ? "not_connected" : inst?.status ?? "not_connected"} />
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-2 md:grid-cols-4">
            <Info k="API anahtarı" v={configured ? "Tanımlı (sunucu tarafında)" : "Tanımlı değil"} />
            <Info k="Otomatik senkronizasyon" v={autoSync ? "Açık" : "Duraklatıldı"} />
            <Info k="API istekleri (24 saat)" v={String(requests24h)} />
            <Info k="Rate limit (24 saat)" v={limited24h ? `${limited24h} kez 429; otomatik bekleme uygulandı` : "429 yok"} />
            <Info k="Bekleyen Instantly işleri" v={String(pendingJobs ?? 0)} />
            <Info k="Başarısız Instantly işleri" v={String(failedJobs ?? 0)} />
            <Info k="Son kontrol" v={fmtDate(inst?.last_checked_at)} />
            <Info k="Webhook" v="Kullanılmıyor (opsiyonel)" />
          </div>
          {!configured && <Notice>Vercel → Settings → Environment Variables bölümüne <code>INSTANTLY_API_KEY</code> ekleyip Redeploy edin. Webhook veya ek abonelik gerekmez.</Notice>}
          {inst?.last_error && <Notice tone="red">{inst.last_error}</Notice>}
          {configured && (
            <div className="flex flex-wrap gap-2">
              <form action={testInstantly}><Button size="sm" variant="outline" successText="Bağlantı testi tamamlandı">Bağlantıyı test et</Button></form>
              <form action={startInstantlySync}><Button size="sm" successText="İlk senkronizasyon başlatıldı">İlk senkronizasyonu başlat</Button></form>
              <form action={syncInstantlyNow}><Button size="sm" variant="outline" successText="Senkronizasyon kuyruğa alındı">Şimdi senkronize et</Button></form>
              <form action={resumeFailedSync}><Button size="sm" variant="outline" disabled={!errored.length && !failedJobs} successText="Başarısız işler yeniden kuyruğa alındı">Başarısızları sürdür</Button></form>
              <form action={setAutoSync}><input type="hidden" name="enabled" value={autoSync ? "false" : "true"} /><Button size="sm" variant="outline">{autoSync ? "Otomatik senkronizasyonu duraklat" : "Otomatik senkronizasyonu sürdür"}</Button></form>
              <Link href="/sync"><Button size="sm" variant="ghost">Senkronizasyon geçmişi →</Button></Link>
            </div>
          )}
          {configured && (
            <form action={fullResync} className="flex items-center gap-2 text-xs"><label className="flex items-center gap-1"><input type="checkbox" name="confirm" value="yes" /> Tüm cursor&apos;ları sıfırla ve her şeyi yeniden oku (veri silinmez)</label><Button size="sm" variant="ghost">Tam yeniden senkronizasyon</Button></form>
          )}

          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">API izinleri / erişilebilir endpointler</div>
            {!caps?.length ? <div className="text-xs text-muted-foreground">Henüz test edilmedi; &quot;Bağlantıyı test et&quot; butonuna bas.</div> : (
              <Table><thead><tr><Th>Veri</Th><Th>Endpoint</Th><Th>Durum</Th><Th>HTTP</Th><Th>Kontrol</Th></tr></thead><tbody>{caps.map((c) => (
                <tr key={c.capability}><Td className="text-xs">{CAP_LABEL[c.capability] ?? c.capability}</Td><Td className="font-mono text-[11px]">{c.endpoint}</Td>
                  <Td><StatusBadge status={c.status === "available" ? "ok" : c.status === "not_used" ? "paused" : "error"} /> <span className="text-xs">{c.status}</span></Td><Td>{c.http_status}</Td><Td className="text-xs">{fmtDate(c.checked_at)}</Td></tr>))}
                <tr><Td className="text-xs">Lead ekleme / kampanya oluşturma</Td><Td className="font-mono text-[11px]">POST /leads/add, POST /campaigns</Td><Td className="text-xs text-muted-foreground" colSpan={3}>Yan etkisi olduğu için test edilmez; ilk onaylı aktarımda doğrulanır.</Td></tr>
              </tbody></Table>)}
            <p className="mt-1 text-[11px] text-muted-foreground">403 = anahtarın bu scope&apos;u yok · 402 = ücretli plan gerekli · 401 = anahtar geçersiz. Erişilemeyen veriler uygulamada &quot;—&quot; olarak görünür.</p>
          </div>

          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Polling aralıkları (öneri başlangıç değerleri; API limiti değildir)</div>
            <Table><thead><tr><Th>Veri</Th><Th>Aralık (dk)</Th><Th>Aktif</Th><Th>Son başarılı</Th><Th>Sonraki</Th><Th>Durum</Th><Th></Th></tr></thead><tbody>
              {POLLING_RESOURCES.map((r) => {
                const s = sched(r.jobType); const c = cp(r.checkpointScope);
                const stale = r.checkpointScope ? isStale(c?.last_successful_sync ?? null, s?.interval_minutes ?? r.defaultMinutes) : false;
                return (
                  <tr key={r.jobType}><Td className="text-xs">{r.label}<div className="font-mono text-[10px] text-muted-foreground">{r.jobType}</div></Td>
                    {s ? <Td colSpan={2}><form action={updateSchedule} className="flex items-center gap-2"><input type="hidden" name="id" value={s.id} /><Input name="interval_minutes" type="number" min={5} defaultValue={s.interval_minutes} className="h-8 w-24" /><input type="checkbox" name="enabled" defaultChecked={s.enabled} /><Button size="sm" variant="ghost">Kaydet</Button></form></Td>
                      : <Td colSpan={2} className="text-xs text-muted-foreground">{r.defaultMinutes} dk (ilk senkronizasyonla oluşturulur)</Td>}
                    <Td className="text-xs">{r.checkpointScope ? fmtDate(c?.last_successful_sync) : "—"}</Td><Td className="text-xs">{fmtDate(s?.next_run_at)}</Td>
                    <Td>{r.checkpointScope ? (stale && s ? <Badge tone="amber">gecikmiş</Badge> : c?.status ? <StatusBadge status={c.status === "completed" ? "ok" : c.status} /> : "—") : ""}</Td><Td></Td></tr>
                );
              })}
            </tbody></Table>
            <p className="mt-1 text-[11px] text-muted-foreground">Yanıtlar son başarılı senkronizasyondan 30 dk geriye örtüşen pencereyle çekilir (geç gelen kayıtlar kaçmaz). Haftalık öneri işi varsayılan olarak pazartesi 06:00 UTC çalışır.</p>
          </div>

          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Kampanya lead checkpoint&apos;leri ({leadCps.length})</div>
            {!leadCps.length ? <div className="text-xs text-muted-foreground">—</div> : (
              <Table><thead><tr><Th>Scope</Th><Th>Durum</Th><Th>İşlenen</Th><Th>Son başarılı</Th><Th>Deneme</Th><Th>Hata</Th></tr></thead><tbody>{leadCps.slice(0, 20).map((c) => (
                <tr key={c.id}><Td className="font-mono text-[11px]">{c.scope}</Td><Td><StatusBadge status={c.status === "completed" ? "ok" : c.status} /></Td><Td>{c.items_processed}</Td><Td className="text-xs">{fmtDate(c.last_successful_sync)}</Td><Td>{c.retry_count}</Td><Td className="max-w-xs truncate text-xs text-error">{c.last_error}</Td></tr>))}</tbody></Table>)}
          </div>
          {!!runs?.length && <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Son senkronizasyon hataları</div>{runs.map((r, i) => <div key={i} className="text-xs"><b>{r.resource_type}</b> {fmtDate(r.started_at)} — <span className="text-error">{r.error}</span></div>)}</div>}

          <details className="rounded border border-border p-2 text-xs">
            <summary className="cursor-pointer">Gelişmiş: Webhook (opsiyonel, Instantly planın destekliyorsa)</summary>
            <p className="mt-2 text-muted-foreground">Uygulama webhook olmadan tamamen çalışır. Planınız webhook içeriyorsa olaylar ek olarak anında işlenebilir (WebhookSyncProvider).</p>
            <form action={registerInstantlyWebhook} className="mt-2"><Button size="sm" variant="outline" disabled={!env.instantlyWebhookSecret || !env.appUrl}>Webhook kaydet</Button></form>
          </details>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {OTHER.map((p) => {
          const ok = isConfigured(p.key as never);
          return (
            <Card key={p.key}><CardHeader className="flex-row items-center justify-between"><CardTitle>{p.name}</CardTitle><StatusBadge status={ok ? "connected" : "not_connected"} /></CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground"><div>Env: <code>{p.env}</code></div><div>{p.where}</div></CardContent></Card>
          );
        })}
      </div>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div className="rounded border border-border p-2"><div className="text-[11px] text-muted-foreground">{k}</div><div className="text-sm">{v}</div></div>;
}
