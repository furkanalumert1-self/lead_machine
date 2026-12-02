import Form from "next/form";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Table, Th, Td, StatusBadge, Badge, Select, Button } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SyncHistory({ searchParams }: { searchParams: Promise<{ resource?: string; status?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("sync_runs").select("*").eq("workspace_id", workspaceId).order("started_at", { ascending: false }).limit(300);
  if (sp.resource) q = q.eq("resource_type", sp.resource);
  if (sp.status) q = q.eq("status", sp.status);
  const { data } = await q;
  return (
    <div>
      <PageHeader title="Senkronizasyon Geçmişi" description="Instantly API polling çalışmalarının geçmişi: işlenen/yeni/güncellenen kayıt, istek sayısı ve 429 (rate limit) sayısı." />
      <Form action="/sync" className="mb-3 flex gap-2">
        <Select name="resource" defaultValue={sp.resource ?? ""}><option value="">Tüm kaynaklar</option>{["capabilities", "campaigns", "campaign_leads", "replies", "bounces_unsubscribes", "analytics"].map((r) => <option key={r}>{r}</option>)}</Select>
        <Select name="status" defaultValue={sp.status ?? ""}><option value="">Tüm durumlar</option>{["running", "succeeded", "partial", "failed"].map((r) => <option key={r}>{r}</option>)}</Select>
        <Button size="sm" variant="outline">Filtrele</Button>
      </Form>
      <Card><CardContent className="p-3"><Table><thead><tr><Th>Başlangıç</Th><Th>Kaynak</Th><Th>Tetikleyici</Th><Th>Durum</Th><Th>İşlenen</Th><Th>Yeni</Th><Th>Güncellenen</Th><Th>İstek</Th><Th>429</Th><Th>Süre</Th><Th>Hata</Th></tr></thead>
        <tbody>{(data ?? []).map((r) => <tr key={r.id}><Td className="text-xs">{fmtDate(r.started_at)}</Td><Td className="font-mono text-xs">{r.resource_type}</Td><Td><Badge>{r.trigger}</Badge></Td><Td><StatusBadge status={r.status === "succeeded" ? "ok" : r.status === "partial" ? "partial" : r.status} /></Td>
          <Td>{r.records_processed}</Td><Td>{r.records_created}</Td><Td>{r.records_updated}</Td><Td>{r.request_count}</Td><Td>{r.rate_limited_count || ""}</Td>
          <Td className="text-xs">{r.finished_at ? `${Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000)} sn` : "—"}</Td><Td className="max-w-sm truncate text-xs text-red-600" title={r.error ?? ""}>{r.error}</Td></tr>)}</tbody></Table></CardContent></Card>
    </div>
  );
}
