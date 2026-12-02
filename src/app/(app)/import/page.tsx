import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Label, Table, Th, Td, StatusBadge, Notice } from "@/components/ui";
import { Stepper } from "@/components/app/blocks";
import { Dropzone } from "@/components/app/dropzone";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { TARGET_FIELDS } from "@/lib/import/mapping";
import type { DryRun } from "@/lib/import/dry-run";
import { fmtDate } from "@/lib/utils";
import { uploadImport, confirmImport } from "../actions";

export const dynamic = "force-dynamic";

const FIELD_TR: Record<string, string> = {
  first_name: "Ad", last_name: "Soyad", full_name: "Ad Soyad", email: "E-posta", job_title: "Pozisyon", seniority: "Kıdem", department: "Departman", phone: "Telefon",
  linkedin_url: "LinkedIn", company_name: "Firma adı", brand_name: "Marka", domain: "Domain", website: "Web sitesi", industry: "Sektör", sub_industry: "Alt sektör",
  country: "Ülke", city: "Şehir", employee_count: "Çalışan sayısı", revenue_range: "Ciro aralığı", technologies: "Teknolojiler", company_linkedin_url: "Firma LinkedIn",
  salutation: "Hitap", email_status: "E-posta durumu",
};
const STEPS = [{ label: "Dosya", href: "/import" }, { label: "Eşleştirme ve önizleme" }, { label: "İçe aktarma" }, { label: "Sonuç" }];

function PreviewStat({ label, value, tone }: { label: string; value: number | string | undefined; tone?: "warn" | "bad" }) {
  return (
    <div className="rounded-[12px] border border-border bg-card p-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 font-display text-xl font-bold tabular ${tone === "bad" ? "text-error" : tone === "warn" ? "text-warning" : ""}`}>{value ?? "—"}</div>
    </div>
  );
}

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ job?: string; search?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: job } = sp.job ? await sb.from("import_jobs").select("*").eq("id", sp.job).eq("workspace_id", workspaceId).single() : { data: null };
  const [{ data: products }, { data: searches }, { data: campaignsList }, { data: history }] = await Promise.all([
    sb.from("products").select("id, name").eq("workspace_id", workspaceId),
    job ? Promise.resolve({ data: null }) : sb.from("apollo_searches").select("id, name, product_id, apollo_search_versions!apollo_search_versions_search_id_fkey(id, version)").eq("workspace_id", workspaceId).eq("status", "active").order("created_at", { ascending: false }).limit(100),
    job ? Promise.resolve({ data: null }) : sb.from("campaigns").select("id, name, status").eq("workspace_id", workspaceId).eq("remote_state", "present").order("created_at", { ascending: false }).limit(200),
    sb.from("import_jobs").select("id, file_name, status, created_at, stats").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(10),
  ]);
  const preSearch = searches?.find((x) => x.id === sp.search);
  const stats = (job?.stats ?? {}) as Record<string, unknown>;
  const preview = (stats.preview_rows ?? []) as Array<Record<string, string>>;
  const dry = stats.dry_run as DryRun | null | undefined;
  const step = !job ? 0 : job.status === "mapping" ? 1 : job.status === "processing" || job.status === "queued" ? 2 : 3;
  const total = Number(stats.total_rows ?? 0), done = Number(stats.processed_rows ?? 0);
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Kaynaklar" title="Lead İçe Aktar" description="CSV veya XLSX (LeadMash, Apollo exportu, satın alınan listeler). Orijinal dosya ve tüm sütunlar saklanır; eşlenmeyen sütunlar özel alan olarak korunur."
        actions={<Link href="/leadmash"><Button size="sm" variant="outline">LeadMash içe aktarımları</Button></Link>} />
      <Stepper steps={STEPS} current={step} />

      {step === 0 && (
        <Card><CardContent className="p-5">
          <form action={uploadImport} className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2"><Dropzone name="file" /></div>
            <div><Label>Apollo araması (opsiyonel)</Label><Select name="apollo_search_id" className="w-full" defaultValue={preSearch?.id ?? ""}><option value="">Bağımsız dosya</option>{searches?.map((x) => <option key={x.id} value={x.id}>{x.name} (v{Math.max(0, ...((x.apollo_search_versions ?? []) as Array<{ version: number }>).map((v) => v.version))})</option>)}</Select></div>
            <div><Label>Ürün</Label><Select name="product_id" className="w-full" defaultValue={preSearch?.product_id ?? ""}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
            <div><Label>Kaynak</Label><Select name="lead_source" className="w-full" defaultValue={preSearch ? "leadmash" : "csv"}><option value="leadmash">LeadMash</option><option value="csv">CSV / satın alınan liste</option><option value="apollo_export">Apollo exportu</option><option value="manual">Manuel</option></Select></div>
            <div><Label>Hedef kampanya (opsiyonel)</Label><Select name="target_campaign_id" className="w-full"><option value="">Seçilmedi</option>{campaignsList?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
            <div className="flex flex-wrap items-center gap-3 md:col-span-2">
              <Button variant="gradient">Yükle ve analiz et</Button>
              <p className="text-xs text-muted-foreground">Bu adımda hiçbir lead oluşturulmaz: önce eşleştirme ve kuru çalıştırma önizlemesi gösterilir.</p>
            </div>
          </form>
        </CardContent></Card>
      )}

      {step === 1 && job && (
        <form action={confirmImport} className="space-y-4">
          <input type="hidden" name="importJobId" value={job.id} />
          {dry ? (
            <Card><CardHeader><CardTitle>Kuru çalıştırma önizlemesi: {job.file_name}</CardTitle></CardHeader><CardContent>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <PreviewStat label="Satır" value={dry.rows} /><PreviewStat label="E-postası olan" value={dry.with_email} />
                <PreviewStat label="Dosya içi duplicate" value={dry.file_duplicates} tone={dry.file_duplicates ? "warn" : undefined} />
                <PreviewStat label="Veritabanında zaten var" value={dry.existing_contacts} />
                <PreviewStat label="Önceden iletişim kurulmuş" value={dry.previously_contacted} tone={dry.previously_contacted ? "warn" : undefined} />
                <PreviewStat label="Suppression / hariç" value={dry.suppressed} tone={dry.suppressed ? "bad" : undefined} />
                <PreviewStat label="Zorunlu suppression" value={dry.suppressed_mandatory} tone={dry.suppressed_mandatory ? "bad" : undefined} />
                <PreviewStat label="Web sitesi eksik" value={dry.missing_website} tone={dry.missing_website ? "warn" : undefined} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Otomatik eşleştirmeye göre hesaplandı ({fmtDate(dry.computed_at)}). Hariç tutulan ve önceden iletişim kurulan kişiler yeni soğuk e-postaya eklenmez.</p>
            </CardContent></Card>
          ) : <Notice tone="blue">Bu dosya için önizleme hesaplanamadı; içe aktarım sırasında aynı kontroller yine uygulanır.</Notice>}
          <Card><CardHeader><CardTitle>Sütun eşleştirme ({String(stats.total_rows ?? "?")} satır)</CardTitle></CardHeader><CardContent>
            <div className="overflow-x-auto"><Table><thead><tr><Th>Dosyadaki sütun</Th><Th>Alan</Th><Th>Örnek değerler</Th></tr></thead><tbody>
              {job.headers.map((h: string) => (
                <tr key={h}><Td className="font-medium">{h}</Td>
                  <Td><Select name={`map:${h}`} defaultValue={(job.column_mapping as Record<string, string | null>)[h] ?? ""}><option value="">Özel alan olarak sakla</option>{TARGET_FIELDS.map((f) => <option key={f} value={f}>{FIELD_TR[f] ?? f}</option>)}</Select></Td>
                  <Td className="max-w-md truncate text-xs text-muted-foreground">{preview.map((r) => r[h]).filter(Boolean).slice(0, 3).join(" · ")}</Td></tr>))}
            </tbody></Table></div>
          </CardContent></Card>
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-4 rounded-[14px] border border-border bg-card/95 p-3 shadow-pop backdrop-blur">
            <div className="flex items-center gap-2"><Label className="mb-0">Ürün</Label><Select name="product_id" defaultValue={job.product_id ?? ""}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="research" defaultChecked /> İçe aktarımdan sonra web sitesi araştırmasını başlat</label>
            <Button variant="gradient" className="ml-auto">İçe aktarımı başlat</Button>
          </div>
          <p className="text-xs text-muted-foreground">Hitap (Bey/Hanım) yalnızca dosyada açıkça varsa kaydedilir; isimden tahmin edilmez.</p>
        </form>
      )}

      {step === 2 && job && (
        <Card><CardContent className="space-y-3 p-5">
          <AutoRefresh />
          <div className="flex items-center justify-between gap-3"><div className="font-semibold">{job.file_name}</div><StatusBadge status={job.status} /></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total || undefined} aria-valuenow={done}>
            <div className="h-full rounded-full bg-gradient-brand transition-[width] duration-500" style={{ width: total ? `${Math.min(100, (done / total) * 100)}%` : "0%" }} /></div>
          <p className="text-sm tabular text-muted-foreground">{total ? `${done.toLocaleString("tr-TR")} / ${total.toLocaleString("tr-TR")} satır işlendi` : "Kuyrukta, işleyici bekleniyor…"}</p>
          <p className="text-xs text-muted-foreground">İşlem arka planda devam eder; sayfadan ayrılabilirsin. Bu ekran her birkaç saniyede gerçek durumu okur.</p>
        </CardContent></Card>
      )}

      {step === 3 && job && (
        <Card><CardHeader><CardTitle>{job.file_name}</CardTitle><StatusBadge status={job.status} /></CardHeader><CardContent>
          {job.error && <Notice tone="red">{job.error}</Notice>}
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
            {([["total_rows", "Toplam satır"], ["unique_contacts", "Tekil kişi"], ["unique_companies", "Tekil firma"], ["duplicate_records", "Duplicate"], ["previously_contacted", "Önceden iletişim"], ["excluded", "Hariç tutulan"], ["missing_websites", "Web sitesi eksik"], ["missing_emails", "E-posta eksik"], ["research_pending", "Araştırma bekliyor"], ["ready_for_enrichment", "Zenginleştirmeye hazır"]] as const).map(([k, l]) =>
              <PreviewStat key={k} label={l} value={stats[k] == null ? "—" : Number(stats[k])} />)}
          </div>
          <div className="mt-4 flex flex-wrap gap-2"><Link href="/research/jobs"><Button size="sm" variant="outline">Araştırma işlerini gör</Button></Link><Link href="/review"><Button size="sm" variant="outline">Onay kuyruğuna git</Button></Link><Link href="/import"><Button size="sm">Yeni dosya yükle</Button></Link></div>
        </CardContent></Card>
      )}

      <Card><CardHeader><CardTitle>Son içe aktarımlar</CardTitle></CardHeader><CardContent>
        {!history?.length ? <p className="text-sm text-muted-foreground">Henüz içe aktarım yok.</p> :
          <Table><thead><tr><Th>Dosya</Th><Th>Durum</Th><Th>Satır</Th><Th>Tarih</Th></tr></thead><tbody>{history.map((h) => <tr key={h.id}><Td><Link className="hover:underline" href={`/import?job=${h.id}`}>{h.file_name}</Link></Td><Td><StatusBadge status={h.status} /></Td><Td className="tabular">{String((h.stats as Record<string, unknown>)?.total_rows ?? "—")}</Td><Td className="text-xs">{fmtDate(h.created_at)}</Td></tr>)}</tbody></Table>}
      </CardContent></Card>
    </div>
  );
}
