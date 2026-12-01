import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, StatusBadge, Badge, Button, Input, Select } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { CATEGORY_LABELS_TR } from "@/lib/signals/category";
import { editVariable, setCompanyCategory, startWebsiteResearch } from "../../actions";

export const dynamic = "force-dynamic";

export default async function CompanyDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, workspaceId } = await requireSession();
  const { data: c } = await sb.from("companies").select("*").eq("id", id).eq("workspace_id", workspaceId).single();
  if (!c) notFound();
  const [{ data: signals }, { data: snaps }, { data: contacts }, { data: recs }, { data: products }] = await Promise.all([
    sb.from("company_signals").select("*").eq("company_id", id).eq("is_current", true).order("signal_type"),
    sb.from("website_snapshots").select("id, url, final_url, page_type, http_status, fetch_status, crawler, title, fetched_at").eq("company_id", id).order("fetched_at", { ascending: false }).limit(10),
    sb.from("contacts").select("id, full_name, job_title, primary_email, lead_score, segment, persona_role").eq("company_id", id),
    sb.from("personalization_records").select("*, products(name)").eq("company_id", id).eq("is_current", true).order("variable_name"),
    sb.from("products").select("id, name").eq("workspace_id", workspaceId),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title={c.brand_name ?? c.legal_name ?? c.domain} description={<span>{c.legal_name} · <a className="underline" href={c.website ?? `https://${c.domain}`} target="_blank" rel="noopener noreferrer nofollow">{c.domain}</a> · araştırma <StatusBadge status={c.research_status} /> {fmtDate(c.last_researched_at)}</span>}
        actions={<form action={startWebsiteResearch} className="flex gap-2"><input type="hidden" name="company_ids" value={c.id} /><input type="hidden" name="force" value="on" />
          <Select name="product_id">{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Button size="sm" variant="outline">Yeniden araştır</Button></form>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card><CardHeader><CardTitle>Marka & kategori doğrulama</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          <div>Ticari unvan: {c.legal_name ?? "—"}</div>
          <div>Marka: <b>{c.brand_name ?? "—"}</b> <Badge tone={Number(c.brand_name_confidence) >= 0.6 ? "green" : "amber"}>{Math.round(Number(c.brand_name_confidence ?? 0) * 100)}%</Badge></div>
          <div>Kategori: <b>{c.category ? CATEGORY_LABELS_TR[c.category] ?? c.category : "—"}</b> <StatusBadge status={c.category_status} /> {c.category_confidence != null && <Badge>{Math.round(Number(c.category_confidence) * 100)}%</Badge>}</div>
          <form action={setCompanyCategory} className="flex gap-2"><input type="hidden" name="company_id" value={c.id} />
            <Select name="category" defaultValue={c.category ?? ""}>{Object.entries(CATEGORY_LABELS_TR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button size="sm" variant="outline">Manuel düzelt</Button></form>
          <div className="text-xs text-muted-foreground">Kategori yalnızca site içeriğinden (başlık, meta, menü, ürünler) çıkarılır; domain veya unvandan tahmin edilmez.</div>
          <div className="border-t border-border pt-2">Sektör (kaynak): {c.industry ?? "—"} · Ülke: {c.country ?? "—"} · Çalışan: {c.employee_count ?? "—"}</div>
          <div>Teknolojiler: {(c.technologies ?? []).map((t: string) => <Badge key={t} className="mr-1">{t}</Badge>)}</div>
        </CardContent></Card>
        <Card className="lg:col-span-2"><CardHeader><CardTitle>Kişiselleştirme değişkenleri</CardTitle></CardHeader><CardContent className="space-y-2">
          {!recs?.length && <div className="text-sm text-muted-foreground">Henüz üretilmedi.</div>}
          {recs?.map((r) => (
            <form key={r.id} action={editVariable} className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name="company_id" value={c.id} /><input type="hidden" name="product_id" value={r.product_id} /><input type="hidden" name="variable_name" value={r.variable_name} />
              <code className="w-24 text-xs">{r.variable_name}</code>
              <Input name="value" defaultValue={r.value ?? ""} className="min-w-64 flex-1" placeholder={r.status === "needs_research" ? "ek araştırma gerekli" : ""} />
              <Badge tone={r.manually_edited ? "blue" : r.status === "needs_research" ? "amber" : "green"}>{r.manually_edited ? "manuel" : r.status}</Badge>
              <span className="text-[11px] text-muted-foreground">{(r.products as { name: string } | null)?.name} · {r.rule_id} · {Math.round(Number(r.confidence ?? 0) * 100)}%</span>
              <Button size="sm" variant="ghost">Kaydet</Button>
            </form>))}
          <p className="text-xs text-muted-foreground">Manuel düzenlenen değerler yeniden araştırmada otomatik değiştirilmez.</p>
        </CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle>Tespit edilen sinyaller ve kanıtlar</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Sinyal</Th><Th>Değer</Th><Th>Durum</Th><Th>Kanıt</Th><Th>Yöntem</Th><Th>Güven</Th><Th>Tarih</Th></tr></thead>
          <tbody>{(signals ?? []).map((s) => (
            <tr key={s.id}><Td className="font-mono text-xs">{s.signal_type}</Td><Td className="max-w-48 text-xs">{s.detected_value ?? "—"}</Td><Td><StatusBadge status={s.status} /></Td>
              <Td className="max-w-md text-xs text-muted-foreground">{s.evidence_snippet ?? "—"}{s.evidence_url && <div><a className="underline" href={s.evidence_url} target="_blank" rel="noopener noreferrer nofollow">{s.evidence_url}</a></div>}</Td>
              <Td className="text-xs">{s.detection_method}</Td><Td>{Math.round(Number(s.confidence) * 100)}%</Td><Td className="text-xs">{fmtDate(s.detected_at)}</Td></tr>))}</tbody></Table>
        <p className="mt-2 text-xs text-muted-foreground">&quot;not_observed&quot;: incelenen sayfalarda görülmedi — firmada olmadığı anlamına gelmez. Meta Pixel varlığı aktif reklam verildiğini kanıtlamaz.</p>
      </CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Kişiler</CardTitle></CardHeader><CardContent>{(contacts ?? []).map((p) => <div key={p.id} className="text-sm"><Link className="hover:underline" href={`/leads/${p.id}`}>{p.full_name ?? p.primary_email}</Link> <span className="text-xs text-muted-foreground">{p.job_title} · {p.persona_role ?? "?"}</span> {p.segment && <StatusBadge status={p.segment} />}</div>)}</CardContent></Card>
        <Card><CardHeader><CardTitle>Web sitesi snapshot&apos;ları</CardTitle></CardHeader><CardContent>{(snaps ?? []).map((s) => <div key={s.id} className="text-xs">{s.page_type} · <StatusBadge status={s.fetch_status} /> {s.http_status ?? ""} · {s.crawler} · {fmtDate(s.fetched_at)}<div className="truncate text-muted-foreground">{s.final_url ?? s.url}</div></div>)}</CardContent></Card>
      </div>
    </div>
  );
}
