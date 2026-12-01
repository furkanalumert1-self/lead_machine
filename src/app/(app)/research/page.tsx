import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Table, Th, Td, StatusBadge, Notice } from "@/components/ui";
import { fmtDate, usd } from "@/lib/utils";
import { startWebsiteResearch } from "../actions";

export const dynamic = "force-dynamic";

export default async function Research() {
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const { data: jobs } = await sb.from("research_jobs").select("*").eq("workspace_id", workspaceId).eq("kind", "website_research").order("created_at", { ascending: false }).limit(20);
  const counts: Record<string, number> = {};
  for (const s of ["pending", "queued", "in_progress", "completed", "incomplete", "failed"]) {
    const { count } = await sb.from("companies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("research_status", s);
    counts[s] = count ?? 0;
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Website Research" description="CSV/LeadMash importundan sonra otomatik başlar. Apify ile önce yalnızca ana sayfa (ham HTML, script'ler korunur). Sinyaller yetersizse kontrollü ikinci tur (en fazla 4 sayfa), JS ile yüklenen sitelerde tarayıcı tabanlı tarama. Aynı domain cache süresi içinde tekrar taranmaz." />
      {!isConfigured("apify") && <Notice>Apify bağlı değil (APIFY_TOKEN). Araştırma işleri başlatılamaz.</Notice>}
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">{Object.entries(counts).map(([k, v]) => <Card key={k}><CardContent className="p-3"><div className="text-xs text-muted-foreground">{k}</div><div className="text-xl font-semibold">{v}</div></CardContent></Card>)}</div>
      <Card><CardHeader><CardTitle>Araştırma başlat</CardTitle></CardHeader><CardContent>
        <form action={startWebsiteResearch} className="grid gap-3 md:grid-cols-4">
          <div><Label>Ürün (sinyal kuralları)</Label><Select name="product_id" className="w-full">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div><Label>Firma sayısı (bekleyenlerden)</Label><Input name="limit" type="number" defaultValue={50} min={1} max={2000} /></div>
          <div className="md:col-span-2"><Label>Belirli firma ID&apos;leri (opsiyonel, virgülle)</Label><Input name="company_ids" /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="force" /> Cache&apos;i yok say (yeniden tara)</label>
          <div className="text-xs text-muted-foreground md:col-span-2">Tahmini maliyet: firma başına ≈ $0.0008–0.001 (referans: 250 sayfa ≈ $0.17; garanti değildir). Bütçe limitleri Otomasyonlar sayfasından.</div>
          <Button disabled={!isConfigured("apify")}>Başlat</Button>
        </form>
      </CardContent></Card>
      <Card id="jobs"><CardHeader><CardTitle>Araştırma işleri (Research Jobs)</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Oluşturma</Th><Th>Durum</Th><Th>Firma</Th><Th>Araştırılan</Th><Th>Tahmini</Th><Th>Gerçek</Th><Th>Hata</Th></tr></thead>
          <tbody>{(jobs ?? []).map((j) => <tr key={j.id}><Td className="text-xs">{fmtDate(j.created_at)}</Td><Td><StatusBadge status={j.status} /></Td><Td>{(j.params as { companies?: number }).companies ?? "—"}</Td><Td>{j.companies_researched}</Td><Td>{usd(j.estimated_cost_usd)}</Td><Td>{usd(j.actual_cost_usd)}</Td><Td className="max-w-xs truncate text-xs text-red-600">{j.error}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
    </div>
  );
}
