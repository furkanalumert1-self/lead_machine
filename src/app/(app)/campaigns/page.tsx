import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Input, Select, Button, Table, Th, Td, StatusBadge, Empty, Badge } from "@/components/ui";
import { KpiCard } from "@/components/app/blocks";
import { Megaphone, PlayCircle, Send, MessageSquareReply, ThumbsUp, CalendarCheck, RefreshCw, Sparkles } from "lucide-react";
import { syncInstantlyNow } from "../actions";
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
  // Summary over the rows on screen (no extra query). Sums skip campaigns whose metric is unavailable.
  const sum = (k: string) => enriched.reduce((a, r) => a + (r.m?.[k] ?? 0), 0);
  const contacted = sum("contacted_count"), replies = sum("reply_count"), positives = sum("positive_reply_count"), meetings = sum("meetings_booked_count");
  const lastSync = enriched.reduce<string | null>((a, r) => (r.last_synced_at && (!a || r.last_synced_at > a) ? r.last_synced_at : a), null);

  return (
    <div>
      <PageHeader eyebrow="Kampanyalar" title="Kampanya Arşivi" description="Instantly'deki tüm kampanyaların bağımsız arşivi. Instantly'de silinen kampanyalar burada silinmez, 'Instantly'de silinmiş' olarak işaretlenir."
        actions={<>
          <form action={syncInstantlyNow}><Button size="sm" variant="outline" successText="Senkronizasyon kuyruğa alındı"><RefreshCw size={14} />Senkronize et</Button></form>
          <Link href="/apollo?mode=campaign"><Button size="sm" variant="gradient"><Sparkles size={14} />Yeni hedef kitle oluştur</Button></Link>
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard icon={Megaphone} label="Kampanya" value={enriched.length.toLocaleString("tr-TR")} />
        <KpiCard icon={PlayCircle} label="Aktif" value={enriched.filter((r) => r.status === "active").length.toLocaleString("tr-TR")} />
        <KpiCard icon={Send} label="İletişim kurulan" value={contacted.toLocaleString("tr-TR")} />
        <KpiCard icon={MessageSquareReply} label="Yanıt oranı" value={pct(ratio(replies, contacted))} hint={`${replies.toLocaleString("tr-TR")} yanıt`} />
        <KpiCard icon={ThumbsUp} label="Olumlu yanıt" value={positives.toLocaleString("tr-TR")} hint={pct(ratio(positives, contacted))} />
        <KpiCard icon={CalendarCheck} label="Toplantı" value={meetings.toLocaleString("tr-TR")} hint={lastSync ? `Son senkronizasyon: ${fmtDate(lastSync)}` : "Henüz senkronize edilmedi"} />
      </div>
      <Card className="mb-4"><CardContent className="p-3">
        <Form action="/campaigns" className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Input name="q" placeholder="Kampanya adı" defaultValue={sp.q} />
          <Select name="product" defaultValue={sp.product ?? ""}><option value="">Ürün (tümü)</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Select name="status" defaultValue={sp.status ?? ""}><option value="">Durum (tümü)</option>{[["active", "Aktif"], ["paused", "Duraklatıldı"], ["completed", "Tamamlandı"], ["draft", "Taslak"], ["running_subsequences", "Alt sekans"], ["deleted_remotely", "Instantly'de silinmiş"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          <Input name="country" placeholder="Ülke" defaultValue={sp.country} />
          <Input name="industry" placeholder="Sektör" defaultValue={sp.industry} />
          <div className="flex gap-1"><Input type="date" name="from" defaultValue={sp.from} /><Input type="date" name="to" defaultValue={sp.to} /></div>
          <Input name="min_rr" placeholder="Min yanıt %" defaultValue={sp.min_rr} />
          <Input name="min_prr" placeholder="Min olumlu yanıt %" defaultValue={sp.min_prr} />
          <Input name="max_br" placeholder="Maks bounce %" defaultValue={sp.max_br} />
          <Button variant="outline">Filtrele</Button>
        </Form>
      </CardContent></Card>
      {!enriched.length ? <Empty title="Kampanya yok" action={<form action={syncInstantlyNow}><Button size="sm" variant="gradient">İlk senkronizasyonu başlat</Button></form>}>Instantly kampanyalarını arşive almak için senkronizasyonu başlat.</Empty> : (
        <Form action="/campaigns/compare">
          <div className="mb-2 flex justify-end"><Button size="sm" variant="outline">Seçilenleri karşılaştır</Button></div>
          <Card className="overflow-x-auto"><Table>
            <thead><tr><Th></Th><Th>Kampanya</Th><Th>Durum</Th><Th>Ürün</Th><Th>Lead</Th><Th>İletişim</Th><Th>Yanıt %</Th><Th>Olumlu %</Th><Th>Bounce %</Th><Th>Oluşturma</Th><Th>Son senk.</Th></tr></thead>
            <tbody>{enriched.map((r) => (
              <tr key={r.id} className="transition-colors hover:bg-accent-soft/40">
                <Td><input type="checkbox" name="ids" value={r.id} /></Td>
                <Td><Link className="font-medium hover:underline" href={`/campaigns/${r.id}`}>{r.name}</Link>{r.remote_state === "deleted_remotely" && <Badge tone="red" className="ml-2">Instantly&apos;de silinmiş</Badge>}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="text-xs">{pname(r.product_id)}</Td>
                <Td className="tabular">{r.m?.leads_count?.toLocaleString("tr-TR") ?? "—"}</Td>
                <Td className="tabular">{r.m?.contacted_count?.toLocaleString("tr-TR") ?? "—"}</Td>
                <Td className="tabular">{pct(r.rr)}</Td><Td className="tabular">{pct(r.prr)}</Td><Td className="tabular">{pct(r.br)}</Td>
                <Td className="text-xs">{fmtDate(r.created_remote_at)}</Td>
                <Td className="text-xs"><StatusBadge status={r.sync_status} /><div>{fmtDate(r.last_synced_at)}</div>{r.sync_error && <div className="max-w-48 truncate text-error" title={r.sync_error}>{r.sync_error}</div>}</Td>
              </tr>))}</tbody>
          </Table></Card>
        </Form>
      )}
    </div>
  );
}
