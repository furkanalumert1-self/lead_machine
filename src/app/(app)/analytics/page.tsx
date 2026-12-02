import Form from "next/form";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, Select, Button, Badge, Notice, Input } from "@/components/ui";
import { loadOutcomeRows } from "@/lib/outcomes";
import { breakdown, RATE_DEFINITIONS, MIN_SAMPLE } from "@/lib/analytics";
import { usd } from "@/lib/utils";

export const dynamic = "force-dynamic";
const DIMS = ["campaign", "industry", "country", "employee_range", "job_title", "seniority", "technology", "lead_source", "segment"];

export default async function Analytics({ searchParams }: { searchParams: Promise<{ dim?: string; product?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const dim = DIMS.includes(sp.dim ?? "") ? sp.dim! : "industry";
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const rows = await loadOutcomeRows(sb, workspaceId, { productId: sp.product || undefined });
  const table = breakdown(rows, dim);
  let uq = sb.from("api_usage").select("provider, cost_usd, credits, cost_is_estimate, created_at").eq("workspace_id", workspaceId);
  if (sp.from) uq = uq.gte("created_at", sp.from);
  if (sp.to) uq = uq.lte("created_at", sp.to);
  const { data: usage } = await uq.limit(50000);
  const byProv = new Map<string, { cost: number; credits: number; est: boolean }>();
  for (const u of usage ?? []) { const e = byProv.get(u.provider) ?? { cost: 0, credits: 0, est: false }; e.cost += Number(u.cost_usd); e.credits += Number(u.credits ?? 0); e.est ||= u.cost_is_estimate; byProv.set(u.provider, e); }
  const { data: jobs } = await sb.from("research_jobs").select("id, kind, created_at, estimated_cost_usd, actual_cost_usd, credits_consumed, companies_researched, contacts_enriched, qualified_leads").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(20);
  return (
    <div className="space-y-4">
      <PageHeader title="Analytics" description="Gerçek verilerden kırılımlar. Korelasyon ≠ nedensellik. Geçmiş kampanyalar için sonradan yapılan araştırma, kampanya anındaki durum olarak kabul edilmez." />
      <Card><CardContent className="p-3"><Form action="/analytics" className="flex flex-wrap gap-2">
        <Select name="dim" defaultValue={dim}>{DIMS.map((d) => <option key={d}>{d}</option>)}</Select>
        <Select name="product" defaultValue={sp.product ?? ""}><option value="">Tüm ürünler</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Input type="date" name="from" defaultValue={sp.from} className="w-40" /><Input type="date" name="to" defaultValue={sp.to} className="w-40" />
        <Button size="sm">Uygula</Button></Form></CardContent></Card>
      <Card><CardHeader><CardTitle>Kırılım: {dim} ({rows.filter((r) => r.contacted).length} contacted lead)</CardTitle></CardHeader><CardContent>
        {!table.length ? <Notice tone="blue">Veri yok.</Notice> : <Table><thead><tr><Th>{dim}</Th><Th>n</Th><Th>Yanıt %</Th><Th>Olumlu %</Th><Th>Toplantı %</Th><Th>Bounce %</Th><Th>Kazanılan</Th></tr></thead>
          <tbody>{table.slice(0, 50).map((r) => <tr key={r.key}><Td className="max-w-xs truncate">{r.key}{r.small_sample && <Badge tone="amber" className="ml-1">n&lt;{MIN_SAMPLE}</Badge>}</Td><Td>{r.n}</Td><Td>{r.reply_rate ?? "—"}</Td><Td>{r.positive_rate ?? "—"}</Td><Td>{r.meeting_rate ?? "—"}</Td><Td>{r.bounce_rate ?? "—"}</Td><Td>{r.wins}</Td></tr>)}</tbody></Table>}
      </CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Maliyetler (sağlayıcı bazında)</CardTitle></CardHeader><CardContent>
          <Table><thead><tr><Th>Sağlayıcı</Th><Th>Maliyet</Th><Th>Kredi</Th></tr></thead><tbody>{[...byProv.entries()].map(([p, v]) => <tr key={p}><Td>{p}{v.est && <Badge className="ml-1">tahmini içerir</Badge>}</Td><Td>{usd(v.cost)}</Td><Td>{v.credits}</Td></tr>)}</tbody></Table>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Hesaplama yöntemleri</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-xs">{Object.entries(RATE_DEFINITIONS).map(([k, v]) => <li key={k}><b>{k}</b>: {v}</li>)}</ul></CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle>İş bazında maliyet</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>İş</Th><Th>Tahmini</Th><Th>Gerçek</Th><Th>Kredi</Th><Th>Firma</Th><Th>Kişi</Th><Th>Nitelikli</Th><Th>Nitelikli lead başı</Th></tr></thead>
          <tbody>{(jobs ?? []).map((j) => <tr key={j.id}><Td className="text-xs">{j.kind} · {new Date(j.created_at).toLocaleDateString("tr-TR")}</Td><Td>{usd(j.estimated_cost_usd)}</Td><Td>{usd(j.actual_cost_usd)}</Td><Td className="text-xs">{JSON.stringify(j.credits_consumed)}</Td><Td>{j.companies_researched}</Td><Td>{j.contacts_enriched}</Td><Td>{j.qualified_leads}</Td><Td>{j.qualified_leads ? usd(Number(j.actual_cost_usd) / j.qualified_leads) : "—"}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
    </div>
  );
}
