import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Label, Table, Th, Td, StatusBadge, Stat, Notice } from "@/components/ui";
import { TARGET_FIELDS } from "@/lib/import/mapping";
import { fmtDate } from "@/lib/utils";
import { uploadImport, confirmImport } from "../actions";

export const dynamic = "force-dynamic";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const { data: job } = sp.job ? await sb.from("import_jobs").select("*").eq("id", sp.job).eq("workspace_id", workspaceId).single() : { data: null };
  const { data: history } = await sb.from("import_jobs").select("id, file_name, status, created_at, stats").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(15);
  const stats = (job?.stats ?? {}) as Record<string, unknown>;
  const preview = (stats.preview_rows ?? []) as Array<Record<string, string>>;
  return (
    <div className="space-y-4">
      <PageHeader title="Import Leads" description="CSV veya XLSX (Apollo, Leadmash, satın alınan listeler). Orijinal dosya ve tüm sütunlar saklanır; eşlenmeyen sütunlar custom_fields içinde korunur." />
      {!job && (
        <Card><CardHeader><CardTitle>1. Dosya yükle</CardTitle></CardHeader><CardContent>
          <form action={uploadImport} className="flex flex-wrap items-end gap-3">
            <div><Label>Dosya (.csv / .xlsx, maks 25 MB)</Label><input name="file" type="file" accept=".csv,.xlsx,.xls,.txt" required className="block text-sm" /></div>
            <div><Label>Ürün</Label><Select name="product_id">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
            <Button>Yükle ve analiz et</Button>
          </form>
        </CardContent></Card>
      )}
      {job?.status === "mapping" && (
        <Card><CardHeader><CardTitle>2. Sütun eşleştirme — {job.file_name} ({String(stats.total_rows ?? "?")} satır)</CardTitle></CardHeader><CardContent>
          <form action={confirmImport} className="space-y-3">
            <input type="hidden" name="importJobId" value={job.id} />
            <Table><thead><tr><Th>Dosyadaki sütun</Th><Th>Alan</Th><Th>Örnek değerler</Th></tr></thead><tbody>
              {job.headers.map((h: string) => (
                <tr key={h}><Td className="font-medium">{h}</Td>
                  <Td><Select name={`map:${h}`} defaultValue={(job.column_mapping as Record<string, string | null>)[h] ?? ""}><option value="">— özel alan olarak sakla —</option>{TARGET_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}</Select></Td>
                  <Td className="max-w-md truncate text-xs text-muted-foreground">{preview.map((r) => r[h]).filter(Boolean).slice(0, 3).join(" · ")}</Td></tr>))}
            </tbody></Table>
            <div className="flex flex-wrap items-center gap-4">
              <div><Label>Ürün</Label><Select name="product_id" defaultValue={job.product_id ?? ""}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="research" defaultChecked /> İçe aktarımdan sonra web sitesi araştırmasını kuyruğa ekle</label>
              <Button>3. İçe aktarımı başlat</Button>
            </div>
            <p className="text-xs text-muted-foreground">Hitap (Bey/Hanım) yalnızca dosyada açıkça varsa kaydedilir; isimden tahmin edilmez.</p>
          </form>
        </CardContent></Card>
      )}
      {job && job.status !== "mapping" && (
        <Card><CardHeader><CardTitle>{job.file_name} — <StatusBadge status={job.status} /></CardTitle></CardHeader><CardContent>
          {job.status === "processing" && <Notice tone="blue">İşleniyor… Bu sayfayı yenileyerek ilerlemeyi görebilirsiniz (worker veya cron çalışıyor olmalı).</Notice>}
          {job.error && <Notice tone="red">{job.error}</Notice>}
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
            {[["total_rows", "Total imported rows"], ["unique_contacts", "Unique contacts"], ["unique_companies", "Unique companies"], ["duplicate_records", "Duplicate records"], ["previously_contacted", "Previously contacted"], ["excluded", "Excluded leads"], ["missing_websites", "Missing websites"], ["missing_emails", "Missing emails"], ["research_pending", "Research pending"], ["ready_for_enrichment", "Ready for enrichment"]].map(([k, l]) => <Stat key={k} label={l} value={String(stats[k] ?? "—")} />)}
          </div>
        </CardContent></Card>
      )}
      <Card><CardHeader><CardTitle>Geçmiş içe aktarımlar</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Dosya</Th><Th>Durum</Th><Th>Satır</Th><Th>Tarih</Th></tr></thead><tbody>{(history ?? []).map((h) => <tr key={h.id}><Td><a className="hover:underline" href={`/import?job=${h.id}`}>{h.file_name}</a></Td><Td><StatusBadge status={h.status} /></Td><Td>{String((h.stats as Record<string, unknown>)?.total_rows ?? "—")}</Td><Td className="text-xs">{fmtDate(h.created_at)}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
    </div>
  );
}
