import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Table, Th, Td, StatusBadge, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { saveAutomation, toggleAutomation, updateSchedule, saveBudget } from "../actions";

export const dynamic = "force-dynamic";

export default async function Automations() {
  const { sb, workspaceId } = await requireSession();
  const [{ data: products }, { data: rules }, { data: schedules }, { data: budgets }] = await Promise.all([
    sb.from("products").select("id, name").eq("workspace_id", workspaceId),
    sb.from("automation_rules").select("*, products(name)").eq("workspace_id", workspaceId).order("created_at"),
    sb.from("scheduled_jobs").select("*").eq("workspace_id", workspaceId),
    sb.from("budgets").select("*").eq("workspace_id", workspaceId),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Otomasyonlar" description="Otomasyonlar backend worker / Vercel Cron ile çalışır; açık bir terminale ihtiyaç duymaz. Instantly'ye aktarım her zaman manuel onay gerektirir. Bütçe aşılırsa otomasyon durur ve bildirim oluşur." />
      <Card><CardHeader><CardTitle>Senkronizasyon takvimi</CardTitle></CardHeader><CardContent>
        {!schedules?.length ? <Notice tone="blue">Instantly senkronizasyonu başlatıldığında varsayılan takvim oluşur (15 dk durum, 60 dk metrik, günlük mutabakat).</Notice> : (
          <Table><thead><tr><Th>İş</Th><Th>Aralık (dk)</Th><Th>Aktif</Th><Th>Son</Th><Th>Sonraki</Th><Th></Th></tr></thead><tbody>{schedules.map((s) => (
            <tr key={s.id}><Td className="font-mono text-xs">{s.job_type}</Td><Td colSpan={2}><form action={updateSchedule} className="flex items-center gap-2"><input type="hidden" name="id" value={s.id} /><Input name="interval_minutes" type="number" defaultValue={s.interval_minutes} className="w-24" /><input type="checkbox" name="enabled" defaultChecked={s.enabled} /><Button size="sm" variant="ghost">Kaydet</Button></form></Td>
              <Td className="text-xs">{fmtDate(s.last_run_at)}</Td><Td className="text-xs">{fmtDate(s.next_run_at)}</Td><Td></Td></tr>))}</tbody></Table>)}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Bütçe limitleri</CardTitle></CardHeader><CardContent className="space-y-2">
        {(budgets ?? []).map((b) => <div key={b.provider} className="text-sm">{b.provider}: günlük ${b.daily_limit_usd ?? "∞"} · aylık ${b.monthly_limit_usd ?? "∞"}</div>)}
        <form action={saveBudget} className="flex flex-wrap items-end gap-2">
          <div><Label>Sağlayıcı</Label><Select name="provider">{["all", "apify", "apollo", "prospeo", "llm", "email_verifier"].map((p) => <option key={p}>{p}</option>)}</Select></div>
          <div><Label>Günlük ($)</Label><Input name="daily" type="number" step="0.01" className="w-28" /></div>
          <div><Label>Aylık ($)</Label><Input name="monthly" type="number" step="0.01" className="w-28" /></div><Button size="sm">Kaydet</Button>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Kurallar</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Ad</Th><Th>Tür</Th><Th>Ürün</Th><Th>Yapılandırma</Th><Th>Son çalışma</Th><Th>Durum</Th><Th></Th></tr></thead><tbody>{(rules ?? []).map((r) => (
          <tr key={r.id}><Td>{r.name}</Td><Td className="text-xs">{r.kind}</Td><Td className="text-xs">{(r.products as { name: string } | null)?.name}</Td><Td className="max-w-md text-xs"><pre className="whitespace-pre-wrap">{JSON.stringify(r.config)}</pre></Td><Td className="text-xs">{fmtDate(r.last_run_at)}<div className="text-muted-foreground">{r.last_status}</div></Td>
            <Td><StatusBadge status={r.enabled ? "active" : "paused"} /></Td><Td><form action={toggleAutomation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="enabled" value={String(!r.enabled)} /><Button size="sm" variant="outline">{r.enabled ? "Durdur" : "Etkinleştir"}</Button></form></Td></tr>))}</tbody></Table>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Yeni kural</CardTitle></CardHeader><CardContent>
        <form action={saveAutomation} className="grid gap-3 md:grid-cols-4">
          <div><Label>Ad</Label><Input name="name" defaultValue="Türkiye makine üreticileri" /></div>
          <div><Label>Tür</Label><Select name="kind" className="w-full"><option value="scheduled_discovery">Zamanlanmış keşif (günlük)</option><option value="replenish_pool">Havuz yenileme (hazır lead &lt; min ise)</option></Select></div>
          <div><Label>Ürün</Label><Select name="product_id" className="w-full">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div><Label>Kaynak</Label><Select name="provider" className="w-full"><option>apollo</option><option>prospeo</option></Select></div>
          <div><Label>Ülkeler</Label><Input name="countries" defaultValue="Turkey" /></div>
          <div><Label>Sektörler</Label><Input name="industries" defaultValue="machinery" /></div>
          <div><Label>Anahtar kelimeler</Label><Input name="keywords" /></div>
          <div><Label>Çalışan min/maks</Label><div className="flex gap-1"><Input name="employee_min" type="number" defaultValue={11} /><Input name="employee_max" type="number" defaultValue={200} /></div></div>
          <div><Label>Günlük hedef firma</Label><Input name="daily_company_target" type="number" defaultValue={50} /></div>
          <div><Label>Firma başına kişi</Label><Input name="contacts_per_company" type="number" defaultValue={2} /></div>
          <div><Label>Min skor</Label><Input name="min_score" type="number" defaultValue={75} /></div>
          <div><Label>Maks günlük maliyet ($)</Label><Input name="max_daily_cost_usd" type="number" step="0.5" defaultValue={5} /></div>
          <div><Label>Havuz min (yenileme)</Label><Input name="pool_min" type="number" defaultValue={200} /></div>
          <div><Label>Yenilemede firma</Label><Input name="replenish_companies" type="number" defaultValue={300} /></div>
          <div><Label>Çalışma saati (UTC)</Label><Input name="run_hour_utc" type="number" defaultValue={6} /></div>
          <div><Label>Pozisyonlar</Label><Input name="titles" /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="weekdays_only" defaultChecked /> Yalnızca hafta içi</label>
          <div className="text-xs text-muted-foreground md:col-span-2">Instantly aktarımı: <b>manuel onay</b> (değiştirilemez)</div>
          <Button>Kuralı oluştur (kapalı başlar)</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}
