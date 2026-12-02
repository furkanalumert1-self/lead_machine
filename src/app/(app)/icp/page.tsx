import Form from "next/form";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Textarea, StatusBadge, Badge, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { saveIcpVersion, activateIcpVersion, rejectIcpVersion, requestIcpRecommendation } from "../actions";

export const dynamic = "force-dynamic";
const SIGNALS = ["recent_funding", "headcount_growth", "job_changes", "hiring_activity", "new_market_expansion", "new_ecommerce_infrastructure", "advertising_activity", "export_activity", "distributor_recruitment", "international_exhibitions"];
const SIGNAL_SUPPORT: Record<string, string> = {
  recent_funding: "Apollo/Prospeo funding filtreleri (plana bağlı)", headcount_growth: "Apollo/Prospeo headcount growth (plana bağlı)", job_changes: "unknown — sağlayıcı desteği doğrulanmadı",
  hiring_activity: "Apollo job postings (plana bağlı)", new_market_expansion: "unknown — web araştırması gerekir", new_ecommerce_infrastructure: "Web sitesi platform tespiti",
  advertising_activity: "Meta Pixel / Google Ads tag (aktif harcamayı kanıtlamaz)", export_activity: "Web sitesi ihracat sinyalleri", distributor_recruitment: "Web sitesi bayi başvuru sayfası", international_exhibitions: "Web sitesi fuar sinyalleri",
};

export default async function Icp({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const productId = sp.product ?? products?.[0]?.id;
  const { data: profiles } = await sb.from("icp_profiles").select("id, name, active_version_id").eq("product_id", productId);
  const pids = (profiles ?? []).map((p) => p.id);
  const { data: versions } = pids.length ? await sb.from("icp_versions").select("*").in("icp_profile_id", pids).order("version", { ascending: false }) : { data: [] };
  const active = versions?.find((v) => v.status === "active");
  const cf = (active?.company_filters ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const pf = (active?.person_filters ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const j = (v: unknown): string => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));
  return (
    <div className="space-y-4">
      <PageHeader title="ICP Profilleri" description="Her ürün için bağımsız ve versiyonlu ICP. AI önerileri onayınız olmadan aktif olmaz." actions={
        <Form action="/icp" className="flex gap-2"><Select name="product" defaultValue={productId}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Button size="sm" variant="outline">Seç</Button></Form>} />
      <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Versiyonlar</CardTitle>
        <form action={requestIcpRecommendation}><input type="hidden" name="product_id" value={productId} /><Button size="sm" variant="outline">Kampanya sonuçlarından öneri üret</Button></form></CardHeader>
        <CardContent className="space-y-3">
          {!versions?.length && <div className="text-sm text-muted-foreground">Henüz ICP yok.</div>}
          {versions?.map((v) => (
            <div key={v.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><b>v{v.version}</b> <StatusBadge status={v.status} /> <Badge>{v.origin}</Badge> <span className="text-xs text-muted-foreground">{fmtDate(v.created_at)}</span>
                {["draft", "proposed"].includes(v.status) && <><form action={activateIcpVersion}><input type="hidden" name="id" value={v.id} /><Button size="sm">Onayla ve aktif et</Button></form>
                  <form action={rejectIcpVersion}><input type="hidden" name="id" value={v.id} /><Button size="sm" variant="ghost">Reddet</Button></form></>}</div>
              {v.rationale && <Notice tone="blue">{v.rationale}</Notice>}
              <pre className="mt-2 overflow-x-auto rounded bg-muted p-2 text-xs">{JSON.stringify({ company: v.company_filters, person: v.person_filters }, null, 1)}</pre>
            </div>))}
        </CardContent></Card>
      <Card><CardHeader><CardTitle>Yeni versiyon (aktif versiyondan başlar)</CardTitle></CardHeader><CardContent>
        <form action={saveIcpVersion} className="grid gap-3 md:grid-cols-3">
          <input type="hidden" name="product_id" value={productId} />
          <div className="md:col-span-3 text-xs font-semibold uppercase text-muted-foreground">Company filters</div>
          <div><Label>Industry</Label><Input name="industries" defaultValue={j(cf.industries)} /></div>
          <div><Label>Kategori (site içeriği)</Label><Input name="categories" defaultValue={j(cf.categories)} placeholder="cosmetics, food" /></div>
          <div><Label>Country</Label><Input name="countries" defaultValue={j(cf.countries)} /></div>
          <div><Label>Employee min / max</Label><div className="flex gap-1"><Input name="employee_min" type="number" defaultValue={cf.employee_min ?? ""} /><Input name="employee_max" type="number" defaultValue={cf.employee_max ?? ""} /></div></div>
          <div><Label>Technologies</Label><Input name="technologies" defaultValue={j(cf.technologies)} /></div>
          <div><Label>Keywords</Label><Input name="keywords" defaultValue={j(cf.keywords)} /></div>
          <div><Label>Business model / B2B-B2C</Label><Select name="business_model" defaultValue={cf.business_model ?? ""} className="w-full"><option value="">—</option><option>b2b</option><option>b2c</option><option>b2b2c</option></Select></div>
          <div><Label>Company type</Label><Input name="company_type" defaultValue={cf.company_type ?? ""} placeholder="manufacturer, brand, retailer" /></div>
          <div><Label>Export activity</Label><Select name="export_activity" defaultValue={cf.export_activity ?? ""} className="w-full"><option value="">—</option><option value="required">gerekli</option><option value="preferred">tercih</option></Select></div>
          <div className="md:col-span-3 text-xs font-semibold uppercase text-muted-foreground">Person filters</div>
          <div><Label>Job titles</Label><Input name="job_titles" defaultValue={j(pf.job_titles)} /></div>
          <div><Label>Departments</Label><Input name="departments" defaultValue={j(pf.departments)} /></div>
          <div><Label>Seniority</Label><Input name="seniorities" defaultValue={j(pf.seniorities)} /></div>
          <div><Label>Roller</Label><Input name="personas" defaultValue={j(pf.personas)} placeholder="decision_maker, end_user, internal_champion" /></div>
          <div className="md:col-span-3 text-xs font-semibold uppercase text-muted-foreground">Buying signals</div>
          <div className="grid gap-1 md:col-span-3 md:grid-cols-2">{SIGNALS.map((s) => <label key={s} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`sig:${s}`} defaultChecked={!!(active?.buying_signals as Record<string, boolean>)?.[s]} /> {s} <span className="text-[11px] text-muted-foreground">— {SIGNAL_SUPPORT[s]}</span></label>)}</div>
          <div className="md:col-span-3"><Label>Gerekçe / not</Label><Textarea name="rationale" rows={2} /></div>
          <Button>Taslak olarak kaydet</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}
