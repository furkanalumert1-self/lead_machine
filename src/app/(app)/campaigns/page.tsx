import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Input, Select, Button, Table, Th, Td, StatusBadge, Empty, Badge } from "@/components/ui";
import { fmtDate, pct, ratio } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | undefined>;

export default async function CampaignArchive({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  let q = sb.from("campaigns").select("id, name, status, remote_state, country, industry, product_id, created_remote_at, last_synced_at, sync_status, sync_error, campaign_metrics(leads_count, contacted_count, reply_count, positive_reply_count, bounced_count, meetings_booked_count)")
    .eq("workspace_id", workspaceId).order("created_remote_at", { ascending: false, nullsFirst: false }).limit(500);
  if (sp.q) q = q.ilike("name", `%${sp.q}%`);
  if (sp.status) q = sp.status === "deleted_remotely" ? q.eq("remote_state", "deleted_remotely") : q.eq("status", sp.status);
  if (sp.product) q = q.eq("product_id", sp.product);
  if (sp.country) q = q.ilike("country", `%${sp.country}%`);
  if (sp.industry) q = q.ilike("industry", `%${sp.industry}%`);
  if (sp.from) q = q.gte("created_remote_at", sp.from);
  if (sp.to) q = q.lte("created_remote_at", sp.to);
  const { data: rows } = await q;
  const enriched = (rows ?? []).map((r) => {
    const m = (Array.isArray(r.campaign_metrics) ? r.campaign_metrics[0] : r.campaign_metrics) as Record<string, number | null> | null;
    return { ...r, m, rr: ratio(m?.reply_count, m?.contacted_count), prr: ratio(m?.positive_reply_count, m?.contacted_count), br: ratio(m?.bounced_count, m?.contacted_count) };
  }).filter((r) =>
    (!sp.min_rr || (r.rr ?? -1) >= Number(sp.min_rr)) && (!sp.min_prr || (r.prr ?? -1) >= Number(sp.min_prr)) && (!sp.max_br || (r.br ?? 999) <= Number(sp.max_br)));
  const pname = (id: string | null) => products?.find((p) => p.id === id)?.name ?? "—";

  return (
    <div>
      <PageHeader title="Campaign Archive" description="Instantly'deki tüm kampanyaların bağımsız arşivi. Instantly'de silinenler yerelde silinmez, 'deleted_remotely' olarak işaretlenir." />
      <Card className="mb-4"><CardContent className="p-3">
        <Form action="/campaigns" className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Input name="q" placeholder="Kampanya adı" defaultValue={sp.q} />
          <Select name="product" defaultValue={sp.product ?? ""}><option value="">Ürün (tümü)</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Select name="status" defaultValue={sp.status ?? ""}><option value="">Durum (tümü)</option>{["active", "paused", "completed", "draft", "running_subsequences", "deleted_remotely"].map((s) => <option key={s}>{s}</option>)}</Select>
          <Input name="country" placeholder="Ülke" defaultValue={sp.country} />
          <Input name="industry" placeholder="Sektör" defaultValue={sp.industry} />
          <div className="flex gap-1"><Input type="date" name="from" defaultValue={sp.from} /><Input type="date" name="to" defaultValue={sp.to} /></div>
          <Input name="min_rr" placeholder="Min yanıt %" defaultValue={sp.min_rr} />
          <Input name="min_prr" placeholder="Min olumlu yanıt %" defaultValue={sp.min_prr} />
          <Input name="max_br" placeholder="Maks bounce %" defaultValue={sp.max_br} />
          <Button>Filtrele</Button>
        </Form>
      </CardContent></Card>
      {!enriched.length ? <Empty>Kampanya yok. Entegrasyon Ayarları&apos;ndan Instantly senkronizasyonunu başlatın.</Empty> : (
        <Form action="/campaigns/compare">
          <div className="mb-2 flex justify-end"><Button size="sm" variant="outline">Seçilenleri karşılaştır</Button></div>
          <Card><Table>
            <thead><tr><Th></Th><Th>Kampanya</Th><Th>Durum</Th><Th>Ürün</Th><Th>Lead</Th><Th>Contacted</Th><Th>Yanıt %</Th><Th>Olumlu %</Th><Th>Bounce %</Th><Th>Oluşturma</Th><Th>Son senk.</Th></tr></thead>
            <tbody>{enriched.map((r) => (
              <tr key={r.id} className="hover:bg-muted/50">
                <Td><input type="checkbox" name="ids" value={r.id} /></Td>
                <Td><Link className="font-medium hover:underline" href={`/campaigns/${r.id}`}>{r.name}</Link>{r.remote_state === "deleted_remotely" && <Badge tone="red" className="ml-2">deleted remotely</Badge>}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="text-xs">{pname(r.product_id)}</Td>
                <Td className="tabular-nums">{r.m?.leads_count ?? "unavailable"}</Td>
                <Td className="tabular-nums">{r.m?.contacted_count ?? "unavailable"}</Td>
                <Td>{pct(r.rr)}</Td><Td>{pct(r.prr)}</Td><Td>{pct(r.br)}</Td>
                <Td className="text-xs">{fmtDate(r.created_remote_at)}</Td>
                <Td className="text-xs"><StatusBadge status={r.sync_status} /><div>{fmtDate(r.last_synced_at)}</div>{r.sync_error && <div className="max-w-48 truncate text-red-600" title={r.sync_error}>{r.sync_error}</div>}</Td>
              </tr>))}</tbody>
          </Table></Card>
        </Form>
      )}
    </div>
  );
}
