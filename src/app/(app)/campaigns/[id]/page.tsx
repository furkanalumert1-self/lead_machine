import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Tabs, Table, Th, Td, StatusBadge, Stat, Badge, Button, Input, Select, Notice, Empty } from "@/components/ui";
import { fmtDate, pct, ratio } from "@/lib/utils";
import { loadOutcomeRows } from "@/lib/outcomes";
import { breakdown, MIN_SAMPLE } from "@/lib/analytics";
import { syncCampaignLeads, updateCampaignMeta } from "../../actions";
import { generateAudienceFromCampaign } from "../../apollo/actions";

export const dynamic = "force-dynamic";

const TABS = ["overview", "leads", "sequences", "replies", "performance", "audience", "insights", "recommendations", "similar"];
const LABELS: Record<string, string> = { overview: "Genel bakış", leads: "Leadler", sequences: "Sekanslar", replies: "Yanıtlar", performance: "Performans", audience: "Hedef kitle analizi", insights: "İçgörüler", recommendations: "Yeni hedef kitle önerileri", similar: "Referans firmalar" };

export default async function CampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; page?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.includes(sp.tab ?? "") ? sp.tab! : "overview";
  const { sb, workspaceId } = await requireSession();
  const { data: c } = await sb.from("campaigns").select("*, campaign_metrics(*)").eq("id", id).eq("workspace_id", workspaceId).single();
  if (!c) notFound();
  const m = ((Array.isArray(c.campaign_metrics) ? c.campaign_metrics[0] : c.campaign_metrics) ?? {}) as Record<string, number | null>;
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);

  return (
    <div>
      <PageHeader title={c.name} description={<span>Instantly ID <code className="text-xs">{c.external_id}</code> · <StatusBadge status={c.status} /> {c.remote_state === "deleted_remotely" && <Badge tone="red">Instantly&apos;de silinmiş</Badge>} · Son senkronizasyon: {fmtDate(c.last_synced_at)} <StatusBadge status={c.sync_status} /></span>}
        actions={<>
          <form action={syncCampaignLeads}><input type="hidden" name="campaignId" value={c.id} /><Button size="sm" variant="outline" successText="Lead ve yanıt senkronizasyonu kuyruğa alındı">Kampanyayı senkronize et</Button></form>
          <Link href={`/campaigns/${id}?tab=insights`}><Button size="sm" variant="outline">Kampanyayı analiz et</Button></Link>
          <form action={generateAudienceFromCampaign}><input type="hidden" name="campaign_id" value={c.id} /><Button size="sm" variant="gradient" successText="Hedef kitle önerisi kuyruğa alındı">Yeni hedef kitle oluştur</Button></form>
          <Link href={`/apollo?mode=campaign&campaigns=${id}${c.product_id ? `&product=${c.product_id}` : ""}`}><Button size="sm" variant="outline">Apollo URL oluştur</Button></Link>
          <a href={`/api/export/campaign?id=${id}`}><Button size="sm" variant="outline">Leadleri dışa aktar</Button></a>
          <Link href={`/replies?campaign=${id}&positive=1`}><Button size="sm" variant="ghost">Olumlu yanıtları gör</Button></Link>
        </>} />
      {c.sync_error && <div className="mb-3"><Notice tone="red">Senkronizasyon hatası: {c.sync_error}</Notice></div>}
      <Tabs base={`/campaigns/${id}`} active={tab} tabs={TABS.map((t) => ({ key: t, label: LABELS[t] }))} />
      {tab === "overview" && <OverviewTab c={c} m={m} products={products ?? []} />}
      {tab === "leads" && <LeadsTab id={id} page={Number(sp.page ?? 1)} />}
      {tab === "sequences" && <SequencesTab id={id} />}
      {tab === "replies" && <RepliesTab id={id} />}
      {tab === "performance" && <PerformanceTab id={id} m={m} />}
      {(tab === "audience" || tab === "insights") && <AudienceTab id={id} workspaceId={workspaceId} insights={tab === "insights"} />}
      {tab === "recommendations" && <RecommendationsTab id={id} />}
      {tab === "similar" && <SimilarTab id={id} />}
    </div>
  );
}

function OverviewTab({ c, m, products }: { c: Record<string, any>; m: Record<string, number | null>; products: Array<{ id: string; name: string }> }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const ss = c.sending_settings ?? {};
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="grid grid-cols-2 gap-3 lg:col-span-2 md:grid-cols-3">
        <Stat label="Toplam lead" value={m.leads_count ?? "—"} />
        <Stat label="İletişim kurulan" value={m.contacted_count ?? "—"} />
        <Stat label="Gönderilen e-posta" value={m.emails_sent_count ?? "—"} />
        <Stat label="Yanıtlar (insan)" value={m.reply_count ?? "—"} hint={pct(ratio(m.reply_count, m.contacted_count))} />
        <Stat label="Olumlu (Instantly 'interested')" value={m.positive_reply_count ?? "—"} />
        <Stat label="Olumsuz yanıtlar" value={m.negative_reply_count ?? "—"} hint="Yanıt analizinden hesaplanır" />
        <Stat label="Bounce" value={m.bounced_count ?? "—"} hint={pct(ratio(m.bounced_count, m.contacted_count))} />
        <Stat label="Abonelikten çıkan" value={m.unsubscribed_count ?? "—"} />
        <Stat label="Toplantı" value={m.meetings_booked_count ?? "—"} />
      </div>
      <Card><CardHeader><CardTitle>Kampanya bilgileri</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
        <div>Oluşturma: {fmtDate(c.created_remote_at)}</div>
        <div>Başlangıç: {fmtDate(c.started_at)}</div>
        <div>Günlük limit: {ss.daily_limit ?? "—"} · Yanıtta durdur: {ss.stop_on_reply == null ? "—" : ss.stop_on_reply ? "evet" : "hayır"}</div>
        <div>Gönderici hesaplar: {(ss.email_list ?? []).length || "—"}</div>
        <div>Değişkenler: {(c.personalization_variables ?? []).map((v: string) => <Badge key={v} className="mr-1">{`{{${v}}}`}</Badge>)}</div>
        <form action={updateCampaignMeta} className="space-y-2 border-t border-border pt-3">
          <input type="hidden" name="id" value={c.id} />
          <Select name="product_id" defaultValue={c.product_id ?? ""} className="w-full"><option value="">Ürün seçin</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Input name="country" placeholder="Ülke" defaultValue={c.country ?? ""} />
          <Input name="industry" placeholder="Sektör" defaultValue={c.industry ?? ""} />
          <Select name="language" defaultValue={c.language ?? ""} className="w-full"><option value="">Dil</option><option value="tr">Türkçe</option><option value="en">English</option></Select>
          <Button size="sm">Kaydet</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}

async function LeadsTab({ id, page }: { id: string; page: number }) {
  const { sb } = await requireSession();
  const size = 100;
  const { data, count } = await sb.from("campaign_leads").select("id, email, status, interest_status, verification_status, custom_variables, email_reply_count, last_contacted_at, contact_id, contacts(first_name, last_name, job_title), companies(domain, legal_name)", { count: "exact" })
    .eq("campaign_id", id).order("created_at").range((page - 1) * size, page * size - 1);
  const varNames = [...new Set((data ?? []).flatMap((d) => Object.keys(d.custom_variables ?? {})))].slice(0, 8);
  return (
    <Card>
      <div className="flex items-center justify-between p-3 text-sm"><span>{count ?? 0} lead</span>
        <span className="flex gap-2">{page > 1 && <Link className="underline" href={`?tab=leads&page=${page - 1}`}>← Önceki</Link>}{(count ?? 0) > page * size && <Link className="underline" href={`?tab=leads&page=${page + 1}`}>Sonraki →</Link>}</span></div>
      <Table><thead><tr><Th>E-posta</Th><Th>Kişi</Th><Th>Firma</Th><Th>Durum</Th><Th>İlgi</Th><Th>Doğrulama</Th><Th>Yanıt</Th><Th>Son temas</Th>{varNames.map((v) => <Th key={v}>{v}</Th>)}</tr></thead>
        <tbody>{(data ?? []).map((l) => {
          const ct = l.contacts as unknown as { first_name: string; last_name: string; job_title: string } | null;
          const co = l.companies as unknown as { domain: string; legal_name: string } | null;
          return (<tr key={l.id}>
            <Td>{l.contact_id ? <Link className="hover:underline" href={`/leads/${l.contact_id}`}>{l.email}</Link> : l.email}</Td>
            <Td className="text-xs">{[ct?.first_name, ct?.last_name].filter(Boolean).join(" ")}<div className="text-muted-foreground">{ct?.job_title}</div></Td>
            <Td className="text-xs">{co?.legal_name}<div className="text-muted-foreground">{co?.domain}</div></Td>
            <Td><StatusBadge status={l.status} /></Td><Td className="text-xs">{l.interest_status ?? "—"}</Td><Td className="text-xs">{l.verification_status ?? "—"}</Td>
            <Td>{l.email_reply_count ?? "—"}</Td><Td className="text-xs">{fmtDate(l.last_contacted_at)}</Td>
            {varNames.map((v) => <Td key={v} className="max-w-48 truncate text-xs" title={String((l.custom_variables as Record<string, unknown>)[v] ?? "")}>{String((l.custom_variables as Record<string, unknown>)[v] ?? "")}</Td>)}
          </tr>);
        })}</tbody></Table>
    </Card>
  );
}

async function SequencesTab({ id }: { id: string }) {
  const { sb } = await requireSession();
  const { data } = await sb.from("campaign_sequences").select("*").eq("campaign_id", id).order("version", { ascending: false }).order("step_index").order("variant_index");
  if (!data?.length) return <Empty>Sekans bilgisi yok (API sağlamadı veya henüz senkronize edilmedi).</Empty>;
  const versions = [...new Set(data.map((d) => d.version))];
  return (
    <div className="space-y-4">
      {versions.map((v) => (
        <Card key={v}><CardHeader><CardTitle>Versiyon {v} {data.find((d) => d.version === v)?.is_current ? <Badge tone="green">güncel</Badge> : <Badge tone="gray">geçmiş · {fmtDate(data.find((d) => d.version === v)?.captured_at)}</Badge>}</CardTitle></CardHeader>
          <CardContent className="space-y-3">{data.filter((d) => d.version === v).map((s) => (
            <div key={s.id} className="rounded-lg border border-border p-3">
              <div className="mb-1 text-xs text-muted-foreground">Adım {s.step_index + 1}{s.is_follow_up ? " (follow-up)" : ""} · Varyant {String.fromCharCode(65 + s.variant_index)} · Gecikme {s.delay_days ?? "—"} gün</div>
              <div className="font-medium">{s.subject || <i className="text-muted-foreground">(konu yok — önceki mesajın yanıtı)</i>}</div>
              <div className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{(s.body ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")}</div>
              {!!s.variables?.length && <div className="mt-2">{s.variables.map((x: string) => <Badge key={x} className="mr-1">{`{{${x}}}`}</Badge>)}</div>}
            </div>))}</CardContent></Card>
      ))}
    </div>
  );
}

async function RepliesTab({ id }: { id: string }) {
  const { sb } = await requireSession();
  const { data } = await sb.from("replies").select("id, from_email, subject, body_text, received_at, current_category, current_confidence, is_auto_reply").eq("campaign_id", id).order("received_at", { ascending: false }).limit(200);
  if (!data?.length) return <Empty>Bu kampanya için yanıt bulunamadı.</Empty>;
  return <Card><Table><thead><tr><Th>Gönderen</Th><Th>Kategori</Th><Th>İçerik</Th><Th>Tarih</Th></tr></thead><tbody>{data.map((r) => (
    <tr key={r.id}><Td className="text-xs">{r.from_email}{r.is_auto_reply && <Badge tone="gray" className="ml-1">auto</Badge>}</Td><Td><Badge tone="blue">{r.current_category}</Badge><div className="text-[11px] text-muted-foreground">{Math.round(Number(r.current_confidence ?? 0) * 100)}%</div></Td>
      <Td className="max-w-xl text-xs"><b>{r.subject}</b><div className="line-clamp-3 text-muted-foreground">{r.body_text}</div></Td><Td className="text-xs">{fmtDate(r.received_at)}</Td></tr>))}</tbody></Table></Card>;
}

async function PerformanceTab({ id, m }: { id: string; m: Record<string, number | null> }) {
  const { sb } = await requireSession();
  const { data } = await sb.from("campaign_metric_snapshots").select("captured_at, metrics").eq("campaign_id", id).order("captured_at", { ascending: false }).limit(48);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Yanıt oranı" value={pct(ratio(m.reply_count, m.contacted_count))} hint="insan yanıtları ÷ iletişim kurulan" />
        <Stat label="Olumlu yanıt oranı" value={pct(ratio(m.positive_reply_count, m.contacted_count))} />
        <Stat label="Bounce oranı" value={pct(ratio(m.bounced_count, m.contacted_count))} />
        <Stat label="Fırsatlar" value={m.opportunities_count ?? "—"} />
      </div>
      <Card><CardHeader><CardTitle>Metrik geçmişi (saatlik snapshot)</CardTitle></CardHeader><CardContent>
        {!data?.length ? <div className="text-sm text-muted-foreground">Snapshot yok.</div> : <Table><thead><tr><Th>Zaman</Th><Th>İletişim</Th><Th>Gönderilen</Th><Th>Yanıt</Th><Th>Bounce</Th></tr></thead>
          <tbody>{data.map((s) => { const x = s.metrics as Record<string, number | null>; return <tr key={s.captured_at}><Td className="text-xs">{fmtDate(s.captured_at)}</Td><Td>{x.contacted_count ?? "—"}</Td><Td>{x.emails_sent_count ?? "—"}</Td><Td>{x.reply_count ?? "—"}</Td><Td>{x.bounced_count ?? "—"}</Td></tr>; })}</tbody></Table>}
      </CardContent></Card>
    </div>
  );
}

async function AudienceTab({ id, workspaceId, insights }: { id: string; workspaceId: string; insights: boolean }) {
  const { sb } = await requireSession();
  const rows = await loadOutcomeRows(sb, workspaceId, { campaignId: id });
  const contacted = rows.filter((r) => r.contacted).length;
  const dims = ["industry", "job_title", "seniority", "employee_range", "country", "segment"];
  const tables = dims.map((d) => ({ d, rows: breakdown(rows, d).slice(0, 12) }));
  if (insights) {
    const out: string[] = [];
    for (const t of tables) {
      const big = t.rows.filter((r) => !r.small_sample);
      if (big.length >= 2) {
        const best = big[0], worst = big[big.length - 1];
        if ((best.positive_rate ?? 0) > (worst.positive_rate ?? 0)) out.push(`${t.d}: "${best.key}" olumlu yanıt oranı %${best.positive_rate} (n=${best.n}); "${worst.key}" %${worst.positive_rate} (n=${worst.n}).`);
      }
    }
    const bounce = rows.filter((r) => r.bounced).length;
    if (contacted && bounce / contacted > 0.02) out.push(`Bounce oranı %${((bounce / contacted) * 100).toFixed(1)} — %2 hedefinin üzerinde; e-posta doğrulama sürecini gözden geçirin.`);
    const unknownInd = rows.filter((r) => r.contacted && !r.dims.industry).length;
    if (contacted && unknownInd / contacted > 0.3) out.push(`Leadlerin %${Math.round((unknownInd / contacted) * 100)}'inde sektör bilgisi yok — web araştırması analizleri güçlendirir.`);
    return (
      <Card><CardHeader><CardTitle>Otomatik içgörüler (kural tabanlı, veri: {contacted} iletişim kurulan lead)</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
        <Notice tone="blue">Bunlar korelasyondur, kesin nedensellik değildir. n &lt; {MIN_SAMPLE} olan segmentler içgörülere dahil edilmez.</Notice>
        {out.length ? <ul className="list-disc space-y-1 pl-5">{out.map((o) => <li key={o}>{o}</li>)}</ul> : <div className="text-muted-foreground">Anlamlı içgörü için yeterli veri yok.</div>}
      </CardContent></Card>
    );
  }
  return (
    <div className="space-y-4">
      {contacted < 100 && <Notice>Küçük örneklem ({contacted} contacted lead). Sonuçlar yanıltıcı olabilir.</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">{tables.map((t) => (
        <Card key={t.d}><CardHeader><CardTitle>{t.d}</CardTitle></CardHeader><CardContent>
          <Table><thead><tr><Th>Değer</Th><Th>n</Th><Th>Yanıt %</Th><Th>Olumlu %</Th><Th>Toplantı %</Th><Th>Bounce %</Th></tr></thead>
            <tbody>{t.rows.map((r) => <tr key={r.key}><Td className="max-w-48 truncate">{r.key}{r.small_sample && <Badge tone="amber" className="ml-1">küçük n</Badge>}</Td><Td>{r.n}</Td><Td>{r.reply_rate ?? "—"}</Td><Td>{r.positive_rate ?? "—"}</Td><Td>{r.meeting_rate ?? "—"}</Td><Td>{r.bounce_rate ?? "—"}</Td></tr>)}</tbody></Table>
        </CardContent></Card>))}</div>
    </div>
  );
}

async function SimilarTab({ id }: { id: string }) {
  const { sb } = await requireSession();
  const { data } = await sb.from("replies").select("contacts(company_id, companies(id, legal_name, brand_name, domain))").eq("campaign_id", id).in("current_category", ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request"]).limit(50);
  const cos = new Map<string, { id: string; name: string; domain: string }>();
  for (const r of data ?? []) {
    const co = (r.contacts as unknown as { companies: { id: string; legal_name: string; brand_name: string; domain: string } | null } | null)?.companies;
    if (co) cos.set(co.id, { id: co.id, name: co.brand_name ?? co.legal_name, domain: co.domain });
  }
  if (!cos.size) return <Empty>Bu kampanyada olumlu yanıt veren firma yok; benzer kitle referansı oluşturulamıyor.</Empty>;
  return (
    <Card><CardHeader><CardTitle>Olumlu yanıt veren firmalar (lookalike referansı olarak kullanılabilir)</CardTitle></CardHeader><CardContent>
      <Form action="/apollo" className="space-y-2"><input type="hidden" name="mode" value="reference" />
        {[...cos.values()].map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="ref" value={c.id} defaultChecked /> {c.name} <span className="text-muted-foreground">{c.domain}</span></label>)}
        <Button size="sm">Bu firmalardan hedef kitle oluştur →</Button>
      </Form>
    </CardContent></Card>
  );
}

async function RecommendationsTab({ id }: { id: string }) {
  const { sb } = await requireSession();
  const { data } = await sb.from("audience_recommendations").select("id, title, rationale, status, apollo_url, apollo_search_id, created_at").contains("source_campaign_ids", [id]).order("created_at", { ascending: false });
  const { data: links } = await sb.from("search_campaign_links").select("relation, apollo_searches(id, name)").eq("campaign_id", id);
  return (
    <div className="space-y-3">
      {!data?.length && <Empty>Bu kampanyadan henüz öneri üretilmedi. &quot;Generate New Audience&quot; butonunu kullanın.</Empty>}
      {data?.map((r) => (
        <Card key={r.id}><CardContent className="space-y-1 p-3 text-sm">
          <div className="flex items-center gap-2"><b>{r.title}</b><StatusBadge status={r.status === "suggested" ? "pending" : r.status === "accepted" ? "ok" : "paused"} /><span className="text-xs text-muted-foreground">{fmtDate(r.created_at)}</span></div>
          <p className="text-xs text-muted-foreground">{r.rationale}</p>
          <div className="flex gap-2"><Link href={`/audiences?highlight=${r.id}&status=${r.status}`}><Button size="sm" variant="outline">Öneriyi aç</Button></Link>{r.apollo_search_id && <Link href={`/searches/${r.apollo_search_id}`}><Button size="sm" variant="ghost">Kayıtlı arama →</Button></Link>}</div>
        </CardContent></Card>))}
      {!!links?.length && <Card><CardHeader><CardTitle>Bu kampanyayla ilişkili Apollo aramaları</CardTitle></CardHeader><CardContent>{links.map((l, i) => { const s = l.apollo_searches as unknown as { id: string; name: string } | null; return s && <div key={i} className="text-sm"><Link className="hover:underline" href={`/searches/${s.id}`}>{s.name}</Link> <Badge>{l.relation === "source" ? "bu kampanyadan üretildi" : "bu kampanyayı besledi"}</Badge></div>; })}</CardContent></Card>}
    </div>
  );
}
