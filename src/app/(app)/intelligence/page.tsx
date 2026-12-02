import Form from "next/form";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, Select, Button, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Intelligence({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const productId = sp.product ?? products?.[0]?.id;
  const { data: sigs } = await sb.from("company_signals").select("signal_type, status, detected_value").eq("workspace_id", workspaceId).eq("is_current", true).limit(20000);
  const dist = new Map<string, Record<string, number>>();
  const values = new Map<string, Map<string, number>>();
  for (const s of sigs ?? []) {
    const d = dist.get(s.signal_type) ?? {};
    d[s.status] = (d[s.status] ?? 0) + 1;
    dist.set(s.signal_type, d);
    if (s.status === "detected" && ["ecommerce_platform", "product_category"].includes(s.signal_type) && s.detected_value) {
      const v = values.get(s.signal_type) ?? new Map();
      v.set(s.detected_value, (v.get(s.detected_value) ?? 0) + 1);
      values.set(s.signal_type, v);
    }
  }
  const { data: recs } = productId ? await sb.from("personalization_records").select("variable_name, rule_id, status").eq("workspace_id", workspaceId).eq("product_id", productId).eq("is_current", true).limit(20000) : { data: [] };
  const rules = new Map<string, number>();
  for (const r of recs ?? []) rules.set(`${r.variable_name} · ${r.rule_id}`, (rules.get(`${r.variable_name} · ${r.rule_id}`) ?? 0) + 1);
  const { data: segs } = await sb.from("contacts").select("segment").eq("workspace_id", workspaceId).not("segment", "is", null).limit(50000);
  const segCount = { A: 0, B: 0, C: 0 } as Record<string, number>;
  (segs ?? []).forEach((s) => (segCount[s.segment] = (segCount[s.segment] ?? 0) + 1));
  return (
    <div className="space-y-4">
      <PageHeader title="Lead Intelligence" description="Sinyal dağılımı, kişiselleştirme kural kullanımı ve segmentler. Deterministik kurallar önce; LLM yalnızca belirsiz durumlarda." />
      <div className="grid grid-cols-3 gap-3">{Object.entries(segCount).map(([k, v]) => <Card key={k}><CardContent className="p-4"><div className="text-xs text-muted-foreground">Segment {k}</div><div className="text-2xl font-semibold">{v}</div></CardContent></Card>)}</div>
      {!sigs?.length && <Notice tone="blue">Henüz web sitesi araştırması yapılmadı.</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Sinyal dağılımı</CardTitle></CardHeader><CardContent>
          <Table><thead><tr><Th>Sinyal</Th><Th>detected</Th><Th>not_observed</Th><Th>requires_review</Th><Th>unknown</Th></tr></thead>
            <tbody>{[...dist.entries()].sort().map(([k, d]) => <tr key={k}><Td className="font-mono text-xs">{k}</Td><Td>{d.detected ?? 0}</Td><Td>{d.not_observed ?? 0}</Td><Td>{d.requires_review ?? 0}</Td><Td>{d.unknown ?? 0}</Td></tr>)}</tbody></Table>
        </CardContent></Card>
        <div className="space-y-4">
          {[...values.entries()].map(([k, v]) => <Card key={k}><CardHeader><CardTitle>{k}</CardTitle></CardHeader><CardContent>{[...v.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([val, n]) => <div key={val} className="flex justify-between text-sm"><span>{val}</span><span className="tabular-nums">{n}</span></div>)}</CardContent></Card>)}
          <Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Kişiselleştirme kuralları</CardTitle>
            <Form action="/intelligence" className="flex gap-2"><Select name="product" defaultValue={productId}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Button size="sm" variant="outline">Göster</Button></Form></CardHeader>
            <CardContent>{[...rules.entries()].sort().map(([k, n]) => <div key={k} className="flex justify-between text-sm"><span className="font-mono text-xs">{k}</span><span>{n}</span></div>)}</CardContent></Card>
        </div>
      </div>
    </div>
  );
}
