import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Table, Th, Td, StatusBadge, Notice } from "@/components/ui";
import { fmtDate, usd } from "@/lib/utils";
import { createDiscovery, approveResearchJob } from "../actions";

export const dynamic = "force-dynamic";

export default async function Discovery({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const { data: jobs } = await sb.from("research_jobs").select("*").eq("workspace_id", workspaceId).eq("kind", "discovery").order("created_at", { ascending: false }).limit(20);
  const pending = jobs?.find((j) => j.id === sp.job && j.status === "awaiting_approval");
  const est = pending?.params?.estimate as { lines: Array<{ item: string; qty: number; unitUsd: number; note?: string }>; totalUsd: number; credits: number } | undefined;
  const apollo = isConfigured("apollo"), prospeo = isConfigured("prospeo");
  return (
    <div className="space-y-4">
      <PageHeader title="Lead Discovery" description="Önce firmalar bulunur, sonra firma başına uygun kişiler (karar verici / internal champion / son kullanıcı). E-postası bulunamayan kişi için kayıt oluşturulmaz." />
      {!apollo && !prospeo && <Notice>Apollo veya Prospeo bağlı değil. APOLLO_API_KEY veya PROSPEO_API_KEY ekleyin (Faz 4). Leadmash için CSV import kullanın.</Notice>}
      {pending && est && (
        <Card className="border-primary"><CardHeader><CardTitle>Tahmini maliyet — onay bekliyor</CardTitle></CardHeader><CardContent className="space-y-3">
          <Table><thead><tr><Th>Kalem</Th><Th>Adet</Th><Th>Birim</Th><Th>Toplam</Th></tr></thead><tbody>{est.lines.map((l) => <tr key={l.item}><Td>{l.item}{l.note && <div className="text-xs text-muted-foreground">{l.note}</div>}</Td><Td>{l.qty}</Td><Td>{usd(l.unitUsd)}</Td><Td>{usd(l.qty * l.unitUsd)}</Td></tr>)}</tbody></Table>
          <div className="font-medium">Toplam tahmini: {usd(est.totalUsd)} · ~{est.credits} kredi</div>
          <p className="text-xs text-muted-foreground">Kredi birim fiyatları aboneliğinize göre değişir; tahmin garanti değildir. Bütçe limiti aşılırsa iş otomatik durur.</p>
          <form action={approveResearchJob}><input type="hidden" name="id" value={pending.id} /><Button>Onayla ve başlat</Button></form>
        </CardContent></Card>
      )}
      <Card><CardHeader><CardTitle>Yeni araştırma</CardTitle></CardHeader><CardContent>
        <form action={createDiscovery} className="grid gap-3 md:grid-cols-4">
          <div><Label>Ürün</Label><Select name="product_id" className="w-full">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div><Label>Kaynak</Label><Select name="provider" className="w-full"><option value="apollo" disabled={!apollo}>Apollo{!apollo && " (bağlı değil)"}</option><option value="prospeo" disabled={!prospeo}>Prospeo{!prospeo && " (bağlı değil)"}</option></Select></div>
          <div><Label>Ülke(ler)</Label><Input name="countries" placeholder="Turkey" /></div>
          <div><Label>Sektör(ler)</Label><Input name="industries" placeholder="machinery" /></div>
          <div><Label>Anahtar kelimeler</Label><Input name="keywords" placeholder="makine imalatı, cnc" /></div>
          <div><Label>Çalışan min–maks</Label><div className="flex gap-1"><Input name="employee_min" type="number" defaultValue={11} /><Input name="employee_max" type="number" defaultValue={200} /></div></div>
          <div><Label>Firma sayısı</Label><Input name="company_target" type="number" defaultValue={250} max={5000} /></div>
          <div><Label>Firma başına kişi</Label><Input name="contacts_per_company" type="number" defaultValue={2} max={5} /></div>
          <div><Label>Pozisyonlar</Label><Input name="titles" placeholder="export manager, genel müdür" /></div>
          <div><Label>Kıdem (Apollo: owner,founder,c_suite,director,manager…)</Label><Input name="seniorities" /></div>
          <div><Label>Minimum lead score</Label><Input name="min_score" type="number" defaultValue={75} /></div>
          <div><Label>Maks maliyet ($, opsiyonel)</Label><Input name="max_cost" type="number" step="0.01" /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="exclude_contacted" defaultChecked /> Daha önce iletişim kurulanları çıkar</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="website_research" defaultChecked /> Web sitesi araştırması</label>
          <div className="md:col-span-2"><Button disabled={!apollo && !prospeo}>Maliyeti hesapla →</Button></div>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Araştırma işleri</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Tarih</Th><Th>Durum</Th><Th>Kaynak</Th><Th>Hedef</Th><Th>Firma</Th><Th>Kişi</Th><Th>Tahmini</Th><Th>Gerçek</Th><Th>Kredi</Th><Th>Hata</Th></tr></thead>
          <tbody>{(jobs ?? []).map((j) => <tr key={j.id}><Td className="text-xs">{fmtDate(j.created_at)}</Td><Td><StatusBadge status={j.status} /></Td><Td>{j.params.provider}</Td><Td>{j.params.companyTarget}</Td><Td>{j.companies_researched}</Td><Td>{j.contacts_enriched}</Td><Td>{usd(j.estimated_cost_usd)}</Td><Td>{usd(j.actual_cost_usd)}</Td><Td className="text-xs">{JSON.stringify(j.credits_consumed)}</Td><Td className="max-w-xs truncate text-xs text-red-600">{j.error}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
    </div>
  );
}
