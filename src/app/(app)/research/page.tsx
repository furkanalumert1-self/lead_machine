import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import Link from "next/link";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Table, Th, Td, StatusBadge, Notice, Empty } from "@/components/ui";
import { fmtDate, usd } from "@/lib/utils";
import { startWebsiteResearch } from "../actions";

export const dynamic = "force-dynamic";

export default async function Research() {
  const { sb, workspaceId } = await requireSession();
  const STATES = ["pending", "queued", "in_progress", "completed", "incomplete", "failed"] as const;
  // all independent → one parallel round trip instead of 8 sequential ones
  const [{ data: products }, { data: jobs }, ...countRes] = await Promise.all([
    sb.from("products").select("id, name").eq("workspace_id", workspaceId),
    sb.from("research_jobs").select("*").eq("workspace_id", workspaceId).eq("kind", "website_research").order("created_at", { ascending: false }).limit(20),
    ...STATES.map((st) => sb.from("companies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("research_status", st)),
  ]);
  const counts = Object.fromEntries(STATES.map((st, i) => [st, (countRes[i] as { count: number | null }).count ?? 0])) as Record<string, number>;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Zeka" title="Web Sitesi Araştırması" actions={<Link href="/research/jobs"><Button size="sm" variant="outline">İlerlemeyi izle</Button></Link>} description="CSV/LeadMash importundan sonra otomatik başlar. Apify ile önce yalnızca ana sayfa (ham HTML, script'ler korunur). Sinyaller yetersizse kontrollü ikinci tur (en fazla 4 sayfa), JS ile yüklenen sitelerde tarayıcı tabanlı tarama. Aynı domain cache süresi içinde tekrar taranmaz." />
      {!isConfigured("apify") && <Notice>Apify bağlı değil (APIFY_TOKEN). Araştırma işleri başlatılamaz.</Notice>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{STATES.map((k) => <Link key={k} href={`/companies?research=${k}`}><Card className="transition-shadow hover:shadow-pop"><CardContent className="space-y-2 p-4"><StatusBadge status={k} /><div className="font-display text-2xl font-bold tabular">{counts[k].toLocaleString("tr-TR")}</div><div className="text-[11px] text-muted-foreground">firma</div></CardContent></Card></Link>)}</div>
      <Card><CardHeader><CardTitle>Araştırma başlat</CardTitle></CardHeader><CardContent>
        <form action={startWebsiteResearch} className="grid gap-3 md:grid-cols-4">
          <div><Label>Ürün (sinyal kuralları)</Label><Select name="product_id" className="w-full">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div><Label>Firma sayısı (bekleyenlerden)</Label><Input name="limit" type="number" defaultValue={50} min={1} max={2000} /></div>
          <div className="md:col-span-2"><Label>Belirli firma ID&apos;leri (opsiyonel, virgülle)</Label><Input name="company_ids" /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="force" /> Cache&apos;i yok say (yeniden tara)</label>
          <div className="text-xs text-muted-foreground md:col-span-2">Tahmini maliyet: firma başına ≈ $0.0008–0.001 (referans: 250 sayfa ≈ $0.17; garanti değildir). Bütçe limitleri Otomasyonlar sayfasından.</div>
          <Button variant="gradient" disabled={!isConfigured("apify")} successText="Araştırma kuyruğa alındı">Araştırmayı başlat</Button>
        </form>
      </CardContent></Card>
      <Card id="jobs"><CardHeader><CardTitle>Araştırma işleri</CardTitle></CardHeader><CardContent className="overflow-x-auto">
        {!jobs?.length ? <Empty title="Henüz araştırma işi yok">İçe aktarım sonrası araştırma otomatik başlar veya yukarıdan elle başlatabilirsin.</Empty> : <Table><thead><tr><Th>Oluşturma</Th><Th>Durum</Th><Th>Firma</Th><Th>Araştırılan</Th><Th>Tahmini</Th><Th>Gerçek</Th><Th>Hata</Th></tr></thead>
          <tbody>{(jobs ?? []).map((j) => <tr key={j.id}><Td className="text-xs">{fmtDate(j.created_at)}</Td><Td><StatusBadge status={j.status} /></Td><Td>{(j.params as { companies?: number }).companies ?? "—"}</Td><Td className="tabular">{j.companies_researched}</Td><Td>{usd(j.estimated_cost_usd)}</Td><Td>{usd(j.actual_cost_usd)}</Td><Td className="max-w-xs truncate text-xs text-error" title={j.error ?? ""}>{j.error}</Td></tr>)}</tbody></Table>}
      </CardContent></Card>
    </div>
  );
}
