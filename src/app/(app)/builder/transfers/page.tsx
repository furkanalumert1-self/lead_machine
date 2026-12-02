import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, Table, Th, Td, StatusBadge, Empty, Button } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function Transfers() {
  const { sb, workspaceId } = await requireSession();
  const { data } = await sb.from("campaign_pushes").select("id, status, created_at, approved_at, contact_ids, result, campaigns(name, status)").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(100);
  return (
    <div>
      <PageHeader title="Instantly Aktarımı" description="Onaylı leadlerin Instantly kampanyalarına aktarım geçmişi. Uygulama hiçbir kampanyayı başlatmaz; başlatma Instantly'de sizin elinizdedir." actions={<Link href="/builder"><Button type="button">Yeni aktarım</Button></Link>} />
      {!data?.length ? <Empty title="Henüz aktarım yok">Kampanya Oluşturucu&apos;dan onaylı leadleri seçerek ilk aktarımı hazırlayın.</Empty> : (
        <Card className="overflow-hidden"><Table>
          <thead><tr><Th>Kampanya</Th><Th>Kampanya durumu</Th><Th>Aktarım</Th><Th className="text-right">Lead</Th><Th className="text-right">Gönderilen</Th><Th>Oluşturma</Th><Th>Onay</Th></tr></thead>
          <tbody>{data.map((p) => { const c = p.campaigns as unknown as { name: string; status: string } | null; const r = (p.result ?? {}) as Record<string, unknown>; return (
            <tr key={p.id} className="hover:bg-accent-bg/60"><Td><Link className="font-medium hover:underline" href={`/builder?push=${p.id}`}>{c?.name ?? "—"}</Link></Td><Td><StatusBadge status={c?.status} /></Td><Td><StatusBadge status={p.status} /></Td>
              <Td className="tabular text-right">{p.contact_ids.length}</Td><Td className="tabular text-right">{r.sent != null ? String(r.sent) : "—"}</Td><Td className="text-xs">{fmtDate(p.created_at)}</Td><Td className="text-xs">{fmtDate(p.approved_at)}</Td></tr>); })}</tbody>
        </Table></Card>)}
    </div>
  );
}
