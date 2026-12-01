import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, Table, Th, Td, Empty } from "@/components/ui";
import { pct, ratio } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function Compare({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  const sp = await searchParams;
  const ids = (Array.isArray(sp.ids) ? sp.ids : sp.ids ? [sp.ids] : []).slice(0, 6);
  const { sb, workspaceId } = await requireSession();
  if (!ids.length) return <Empty>Karşılaştırmak için arşivden kampanya seçin.</Empty>;
  const { data } = await sb.from("campaigns").select("id, name, status, personalization_variables, campaign_metrics(*), campaign_sequences(step_index, subject, is_current)").in("id", ids).eq("workspace_id", workspaceId);
  const rows: Array<[string, (c: NonNullable<typeof data>[number]) => React.ReactNode]> = [
    ["Durum", (c) => c.status],
    ["Lead", (c) => m(c).leads_count ?? "unavailable"],
    ["Contacted", (c) => m(c).contacted_count ?? "unavailable"],
    ["Gönderilen e-posta", (c) => m(c).emails_sent_count ?? "unavailable"],
    ["Yanıt oranı", (c) => pct(ratio(m(c).reply_count, m(c).contacted_count))],
    ["Olumlu yanıt oranı", (c) => pct(ratio(m(c).positive_reply_count, m(c).contacted_count))],
    ["Bounce oranı", (c) => pct(ratio(m(c).bounced_count, m(c).contacted_count))],
    ["Toplantı", (c) => m(c).meetings_booked_count ?? "unavailable"],
    ["İlk konu satırı", (c) => (c.campaign_sequences ?? []).find((s) => s.is_current && s.step_index === 0)?.subject ?? "—"],
    ["Değişkenler", (c) => (c.personalization_variables ?? []).join(", ") || "—"],
  ];
  return (
    <div>
      <PageHeader title="Kampanya karşılaştırma" description="Korelasyonlar nedensellik değildir; küçük örneklemlerde dikkatli yorumlayın." />
      <Card><Table><thead><tr><Th></Th>{data?.map((c) => <Th key={c.id}><Link href={`/campaigns/${c.id}`} className="hover:underline">{c.name}</Link></Th>)}</tr></thead>
        <tbody>{rows.map(([label, f]) => <tr key={label}><Td className="text-xs text-muted-foreground">{label}</Td>{data?.map((c) => <Td key={c.id}>{f(c)}</Td>)}</tr>)}</tbody></Table></Card>
    </div>
  );
}
function m(c: { campaign_metrics: unknown }) {
  const x = Array.isArray(c.campaign_metrics) ? c.campaign_metrics[0] : c.campaign_metrics;
  return (x ?? {}) as Record<string, number | null>;
}
