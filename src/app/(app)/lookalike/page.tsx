import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Label, Table, Th, Td, StatusBadge, Notice, Badge } from "@/components/ui";
import { sampleApprovalRate } from "@/lib/lookalike";
import { createLookalike, setLookalikeVerdict } from "../actions";

export const dynamic = "force-dynamic";

export default async function Lookalike({ searchParams }: { searchParams: Promise<{ id?: string; ref?: string | string[] }> }) {
  const sp = await searchParams;
  const preselected = new Set(Array.isArray(sp.ref) ? sp.ref : sp.ref ? [sp.ref] : []);
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  // reference candidates: positive replies, meetings, won + manual pick
  const { data: opps } = await sb.from("sales_opportunities").select("stage, companies(id, legal_name, brand_name, domain)").eq("workspace_id", workspaceId).in("stage", ["interested", "meeting_booked", "demo_completed", "proposal_sent", "closed_won"]).limit(200);
  const refs = new Map<string, { id: string; name: string; domain: string; stage: string }>();
  for (const o of opps ?? []) { const c = o.companies as unknown as { id: string; legal_name: string; brand_name: string; domain: string } | null; if (c) refs.set(c.id, { id: c.id, name: c.brand_name ?? c.legal_name, domain: c.domain, stage: o.stage }); }
  if (preselected.size) {
    const { data: extra } = await sb.from("companies").select("id, legal_name, brand_name, domain").in("id", [...preselected]);
    for (const c of extra ?? []) if (!refs.has(c.id)) refs.set(c.id, { id: c.id, name: c.brand_name ?? c.legal_name, domain: c.domain, stage: "manual" });
  }
  const { data: search } = sp.id ? await sb.from("lookalike_searches").select("*").eq("id", sp.id).single() : { data: null };
  const results = (search?.results ?? []) as Array<{ company_id: string; name: string; domain: string; similarity: number; matched_reference: string; similar: string[]; differences: string[]; reason: string; verdict: "fit" | "not_fit" | null }>;
  const rate = sampleApprovalRate(results);
  const { data: history } = await sb.from("lookalike_searches").select("id, status, created_at, approval_rate").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(10);
  return (
    <div className="space-y-4">
      <PageHeader title="AI Lookalike Company Discovery" description="1–10 referans firma seçin. Önce 50 firmalık örnek liste oluşturulur; en az %70'i 'uygun' işaretlenmeden geniş ölçekli araştırmaya geçilmez." />
      {!isConfigured("prospeo") && !isConfigured("apollo") && <Notice>Prospeo veya Apollo bağlı değil.</Notice>}
      <Card><CardHeader><CardTitle>Referans firmalar</CardTitle></CardHeader><CardContent>
        <form action={createLookalike} className="space-y-2">
          {!refs.size && <div className="text-sm text-muted-foreground">Henüz olumlu sonuç alınan firma yok. Firma Veritabanı&apos;ndan referans seçebilirsiniz (URL: /lookalike?ref=ID).</div>}
          <div className="grid gap-1 md:grid-cols-2">{[...refs.values()].map((r) => <label key={r.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="ref" value={r.id} defaultChecked={preselected.has(r.id)} /> {r.name} <span className="text-xs text-muted-foreground">{r.domain}</span> <Badge>{r.stage}</Badge></label>)}</div>
          <div className="flex flex-wrap items-end gap-2 pt-2">
            <div><Label>Ürün</Label><Select name="product_id">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
            <div><Label>Sağlayıcı</Label><Select name="provider"><option value="prospeo">Prospeo (company_lookalike filtresi)</option><option value="apollo">Apollo (lookalike_organization_ids)</option></Select></div>
            <Button>50 firmalık örnek oluştur</Button>
          </div>
        </form>
      </CardContent></Card>
      {search && (
        <Card><CardHeader><CardTitle>Örnek liste <StatusBadge status={search.status} /> · onay oranı {rate.rate == null ? "—" : `${Math.round(rate.rate * 100)}%`} ({rate.reviewed} incelendi) {rate.canScale ? <Badge tone="green">ölçeklemeye hazır</Badge> : <Badge tone="amber">%70 eşiği bekleniyor</Badge>}</CardTitle></CardHeader><CardContent>
          <Table><thead><tr><Th>Firma</Th><Th>Benzerlik</Th><Th>Referans</Th><Th>Benzer</Th><Th>Farklar</Th><Th>Neden</Th><Th>Karar</Th></tr></thead>
            <tbody>{results.map((r) => (
              <tr key={r.domain}><Td>{r.name}<div className="text-xs text-muted-foreground">{r.domain}</div></Td><Td>{Math.round(r.similarity * 100)}%</Td><Td className="text-xs">{r.matched_reference}</Td>
                <Td className="text-xs">{r.similar.join("; ")}</Td><Td className="text-xs">{r.differences.join("; ")}</Td><Td className="text-xs">{r.reason}</Td>
                <Td><form action={setLookalikeVerdict} className="flex gap-1"><input type="hidden" name="id" value={search.id} /><input type="hidden" name="domain" value={r.domain} />
                  <Button size="sm" name="verdict" value="fit" variant={r.verdict === "fit" ? "default" : "outline"}>Uygun</Button>
                  <Button size="sm" name="verdict" value="not_fit" variant={r.verdict === "not_fit" ? "destructive" : "outline"}>Değil</Button></form></Td></tr>))}</tbody></Table>
          {rate.canScale && <p className="mt-3 text-sm">Örnek doğrulandı. Lead Discovery sayfasından aynı kriterlerle geniş araştırma başlatabilirsiniz.</p>}
        </CardContent></Card>
      )}
      <Card><CardHeader><CardTitle>Geçmiş aramalar</CardTitle></CardHeader><CardContent>{(history ?? []).map((h) => <div key={h.id} className="text-sm"><Link className="hover:underline" href={`/lookalike?id=${h.id}`}>{new Date(h.created_at).toLocaleString("tr-TR")}</Link> <StatusBadge status={h.status} /> {h.approval_rate != null && `${Math.round(Number(h.approval_rate) * 100)}%`}</div>)}</CardContent></Card>
    </div>
  );
}
