import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Tabs, Table, Td, StatusBadge, Badge, Button, Input, Select, Empty, Notice } from "@/components/ui";
import { ListProvider, FilterSelect, PendingArea } from "@/components/app/table-tools";
import { LeadScore, Initials } from "@/components/app/blocks";
import { CheckCircle2, XCircle, AlertTriangle, HelpCircle, ArrowRight } from "lucide-react";
import { fmtDate } from "@/lib/utils";
import { CATEGORY_LABELS_TR } from "@/lib/signals/category";
import { reviewDecision, editVariable, setSegment, setCompanyCategory } from "../actions";

export const dynamic = "force-dynamic";

const BUCKETS = [
  ["ready_for_approval", "Onaya hazır"], ["needs_research", "Ek araştırma"], ["low_confidence", "Düşük güven"], ["invalid_email", "Geçersiz e-posta"],
  ["duplicate", "Duplicate"], ["previously_contacted", "Önceden iletişim"], ["excluded", "Hariç tutulan"], ["approved", "Onaylanan"], ["rejected", "Reddedilen"],
] as const;

export default async function Review({ searchParams }: { searchParams: Promise<{ tab?: string; item?: string; product?: string; page?: string }> }) {
  const sp = await searchParams;
  const tab = BUCKETS.some(([k]) => k === sp.tab) ? sp.tab! : "ready_for_approval";
  const page = Number(sp.page ?? 1), size = 50;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  const counts = await Promise.all(BUCKETS.map(async ([k]) => {
    let q = sb.from("review_queue").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("bucket", k);
    if (sp.product) q = q.eq("product_id", sp.product);
    return (await q).count ?? 0;
  }));
  let q = sb.from("review_queue").select("id, bucket, reasons, contact_id, company_id, product_id, updated_at, contacts(full_name, primary_email, job_title, lead_score, segment), companies(brand_name, legal_name, domain, category), products(name)")
    .eq("workspace_id", workspaceId).eq("bucket", tab).order("updated_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  if (sp.product) q = q.eq("product_id", sp.product);
  const { data: rows } = await q;
  const base = `/review?${sp.product ? `product=${sp.product}&` : ""}`;
  const ids = (rows ?? []).map((r) => r.id);
  const idx = sp.item ? ids.indexOf(sp.item) : -1;
  const nextId = idx >= 0 ? ids[idx + 1] ?? ids[idx - 1] : undefined;
  const itemUrl = (id: string) => `${base}tab=${tab}${page > 1 ? `&page=${page}` : ""}&item=${id}`;
  const nextUrl = nextId ? itemUrl(nextId) : `${base}tab=${tab}`;
  return (
    <ListProvider>
      <PageHeader eyebrow="Kalite" title="Onay Kuyruğu" description="Araştırması tamamlanan leadler burada incelenir. Abonelikten çıkan, hard bounce ve zorunlu suppression kayıtları onaylanamaz." actions={
        <FilterSelect param="product" placeholder="Tüm ürünler" options={(products ?? []).map((p) => ({ value: p.id, label: p.name }))} />} />
      <Tabs base={base.slice(0, -1)} active={tab} tabs={BUCKETS.map(([k, l], i) => ({ key: k, label: l, count: counts[i] }))} />
      <PendingArea className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-2">
          {!rows?.length ? <Empty title="Bu sekmede kayıt yok">Yeni araştırmalar tamamlandıkça leadler burada görünür.</Empty> : (
            <form action={reviewDecision}>
              <div className="sticky top-16 z-10 mb-2 flex flex-wrap gap-2 rounded-[12px] border border-border bg-card/95 p-2 backdrop-blur">
                <Button size="sm" name="decision" value="approve" successText="Seçilenler onaylandı">Seçilenleri onayla</Button>
                <Button size="sm" variant="destructive" name="decision" value="reject">Reddet</Button>
                <Button size="sm" variant="outline" name="decision" value="reresearch">Yeniden araştır</Button>
                <Button size="sm" variant="ghost" name="decision" value="exclude_contact">Kişiyi hariç tut</Button>
                <Button size="sm" variant="ghost" name="decision" value="exclude_company">Firmayı hariç tut</Button>
              </div>
              <p className="mb-2 text-[11px] text-muted-foreground">Excluded / invalid email kayıtları toplu onayla onaylanamaz. Büyük listelerde Campaign Builder&apos;daki 20 kayıtlık rastgele örnekle kontrol edin.</p>
              <Card className="divide-y divide-border">{rows.map((r) => {
                  const ct = r.contacts as unknown as { full_name: string; primary_email: string; job_title: string; lead_score: number; segment: string } | null;
                  const co = r.companies as unknown as { brand_name: string; legal_name: string; domain: string; category: string } | null;
                  const active = sp.item === r.id;
                  return (<div key={r.id} className={`flex items-start gap-3 px-3 py-3 transition-colors ${active ? "bg-accent-soft/60 shadow-[inset_3px_0_0_var(--color-primary)]" : "hover:bg-muted/60"}`}>
                    <input type="checkbox" name="ids" value={r.id} aria-label="Seç" className="mt-2.5 size-4 accent-[var(--color-primary)]" />
                    <Link scroll={false} href={itemUrl(r.id)} className="flex min-w-0 flex-1 items-start gap-3">
                      <Initials name={co?.brand_name ?? co?.legal_name ?? co?.domain} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{co?.brand_name ?? co?.legal_name ?? co?.domain ?? "—"}</span>
                        <span className="block truncate text-xs text-muted-foreground">{ct?.full_name ?? "—"} · {ct?.job_title ?? "—"}</span>
                        <span className="mt-1 block truncate text-[11px] text-muted-foreground">{(r.reasons as string[]).slice(0, 2).join(" · ")}</span></span>
                      <span className="flex shrink-0 flex-col items-end gap-1"><LeadScore score={ct?.lead_score} />{ct?.segment && <StatusBadge status={ct.segment} />}</span>
                    </Link>
                  </div>);
                })}</Card>
              <div className="mt-2 flex gap-3 text-sm">{page > 1 && <Link className="text-primary hover:underline" href={`${base}tab=${tab}&page=${page - 1}`}>← Önceki</Link>}{rows.length === size && <Link className="text-primary hover:underline" href={`${base}tab=${tab}&page=${page + 1}`}>Sonraki →</Link>}</div>
            </form>
          )}
        </div>
        <div className="xl:col-span-3">{sp.item ? <Detail id={sp.item} nextUrl={nextUrl} position={idx >= 0 ? `${idx + 1} / ${ids.length}` : undefined} /> : <Empty title="Bir lead seç">Detayları, kanıtları ve kalite kontrollerini görmek için soldan bir lead seç.</Empty>}</div>
      </PendingArea>
    </ListProvider>
  );
}

async function Detail({ id, nextUrl, position }: { id: string; nextUrl: string; position?: string }) {
  const { sb } = await requireSession();
  const { data: r } = await sb.from("review_queue").select("*, products(name, id)").eq("id", id).single();
  if (!r) return <Empty>Bulunamadı.</Empty>;
  const [{ data: c }, { data: co }, { data: sigs }, { data: vars }, { data: memberships }, { data: score }] = await Promise.all([
    sb.from("contacts").select("*, contact_emails(email, verification_status, verified_at)").eq("id", r.contact_id).single(),
    sb.from("companies").select("*").eq("id", r.company_id).single(),
    sb.from("company_signals").select("id, signal_type, detected_value, status, evidence_snippet, evidence_url, confidence").eq("company_id", r.company_id).eq("is_current", true),
    sb.from("personalization_records").select("*").eq("company_id", r.company_id).eq("product_id", r.product_id).eq("is_current", true).order("variable_name"),
    sb.from("campaign_leads").select("status, last_contacted_at, campaigns(name)").eq("contact_id", r.contact_id),
    sb.from("lead_scores").select("total, segment, breakdown, research_incomplete").eq("contact_id", r.contact_id).eq("product_id", r.product_id).eq("is_current", true).maybeSingle(),
  ]);
  const sigById = new Map((sigs ?? []).map((s) => [s.id, s]));
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Card><CardHeader><CardTitle>Firma</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <div><b>{co?.brand_name ?? "—"}</b> <Badge tone={Number(co?.brand_name_confidence) >= 0.6 ? "green" : "amber"}>marka {Math.round(Number(co?.brand_name_confidence ?? 0) * 100)}%</Badge></div>
          <div className="text-xs text-muted-foreground">{co?.legal_name}</div>
          <a className="text-xs underline" href={co?.website ?? `https://${co?.domain}`} target="_blank" rel="noopener noreferrer nofollow">{co?.domain}</a>
          <div>Kategori: {co?.category ? CATEGORY_LABELS_TR[co.category] ?? co.category : "—"} <StatusBadge status={co?.category_status} /></div>
          <form action={setCompanyCategory} className="flex gap-1"><input type="hidden" name="company_id" value={co?.id} /><Select name="category" defaultValue={co?.category ?? ""}>{Object.entries(CATEGORY_LABELS_TR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button size="sm" variant="ghost">Düzelt</Button></form>
          <div className="text-xs">{co?.country} · {co?.employee_count ?? "?"} çalışan · {(co?.technologies ?? []).join(", ")}</div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Kişi</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <div><b>{c?.full_name}</b> · {c?.job_title} · {c?.persona_role ?? "?"}</div>
          <div className="text-xs">{(c?.contact_emails ?? []).map((e: { email: string; verification_status: string; verified_at: string }) => <div key={e.email}>{e.email} <StatusBadge status={e.verification_status} /> {fmtDate(e.verified_at)}</div>)}</div>
          <div className="text-xs">Hitap: {c?.salutation}</div>
          <div className="pt-1">Skor: <b>{score?.total ?? "—"}</b> <StatusBadge status={c?.segment} /> {score?.research_incomplete && <Badge tone="amber">araştırma eksik</Badge>}</div>
          <form action={setSegment} className="flex gap-1"><input type="hidden" name="contact_id" value={c?.id} /><Select name="segment" defaultValue={c?.segment ?? ""}><option>A</option><option>B</option><option>C</option></Select><Button size="sm" variant="ghost">Segmenti değiştir</Button></form>
          <div className="text-xs text-muted-foreground">Önerilen ürün: {(r.products as { name: string } | null)?.name}</div>
          <div className="text-xs">Önceki kampanyalar: {(memberships ?? []).map((m, i) => <span key={i}>{(m.campaigns as unknown as { name: string } | null)?.name} ({m.status}) </span>) || "yok"}</div>
        </CardContent></Card>
      </div>
      {score && <Card><CardHeader><CardTitle>Skor nedenleri</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-xs">{Object.entries(score.breakdown as Record<string, { points: number; max: number; reasons: string[] }>).map(([k, v]) => <li key={k}><b>{k}</b> {v.points}/{v.max}: {v.reasons.join("; ")}</li>)}</ul></CardContent></Card>}
      <Card><CardHeader><CardTitle>Gözlem cümleleri (kanıta bağlı)</CardTitle></CardHeader><CardContent className="space-y-3">
        {(vars ?? []).map((v) => (
          <div key={v.id} className="rounded border border-border p-2">
            <form action={editVariable} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="company_id" value={r.company_id} /><input type="hidden" name="product_id" value={r.product_id} /><input type="hidden" name="variable_name" value={v.variable_name} />
              <code className="w-20 text-xs">{v.variable_name}</code><Input name="value" defaultValue={v.value ?? ""} className="flex-1" />
              <Badge tone={v.manually_edited ? "blue" : Number(v.confidence) >= 0.6 ? "green" : "amber"}>{v.manually_edited ? "manuel" : `${Math.round(Number(v.confidence ?? 0) * 100)}%`}</Badge><Button size="sm" variant="ghost">Kaydet</Button>
            </form>
            <div className="mt-1 text-[11px] text-muted-foreground">kural: {v.rule_id} · kanıt: {(v.evidence_signal_ids ?? []).map((sid: string) => { const s = sigById.get(sid); return s ? `${s.signal_type}="${(s.evidence_snippet ?? s.detected_value ?? "").slice(0, 120)}"` : sid; }).join(" | ") || "—"}</div>
          </div>))}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Kalite kontrolleri</CardTitle></CardHeader><CardContent>
        <Table><tbody>{((r.qc_checks ?? []) as Array<{ id: string; label: string; pass: boolean | null; detail?: string; blocking: boolean }>).map((q) => <tr key={q.id}><Td className="w-8">{q.pass === true ? <CheckCircle2 size={16} className="text-success" aria-label="geçti" /> : q.pass === false ? (q.blocking ? <XCircle size={16} className="text-error" aria-label="engelleyici" /> : <AlertTriangle size={16} className="text-warning" aria-label="uyarı" />) : <HelpCircle size={16} className="text-muted-foreground" aria-label="bilinmiyor" />}</Td><Td>{q.label}</Td><Td className="text-xs text-muted-foreground">{q.detail}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Sinyaller</CardTitle></CardHeader><CardContent>
        <Table><tbody>{(sigs ?? []).map((s) => <tr key={s.id}><Td className="font-mono text-xs">{s.signal_type}</Td><Td><StatusBadge status={s.status} /></Td><Td className="text-xs">{s.detected_value}</Td><Td className="max-w-sm text-xs text-muted-foreground">{s.evidence_snippet}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
      {["excluded", "invalid_email"].includes(r.bucket) && <Notice tone="amber">Bu kayıt suppression veya geçersiz e-posta nedeniyle onaylanamaz.</Notice>}
      <form action={reviewDecision} className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-[14px] border border-border bg-card/95 p-3 shadow-pop backdrop-blur">
        <input type="hidden" name="ids" value={r.id} /><input type="hidden" name="next_url" value={nextUrl} />
        <Button variant="gradient" name="decision" value="approve" disabled={["excluded", "invalid_email"].includes(r.bucket)} successText="Onaylandı">Onayla ve sonrakine geç <ArrowRight size={15} /></Button>
        <Button variant="destructive" name="decision" value="reject" successText="Reddedildi">Reddet</Button>
        <Button variant="outline" name="decision" value="reresearch" successText="Yeniden araştırma kuyruğa alındı">Yeniden araştır</Button>
        <Button variant="ghost" name="decision" value="exclude_contact" successText="Kişi hariç tutuldu">Kişiyi hariç tut</Button>
        <Button variant="ghost" name="decision" value="exclude_company" successText="Firma hariç tutuldu">Firmayı hariç tut</Button>
        {position && <span className="ml-auto text-xs tabular text-muted-foreground">{position}</span>}
      </form>
    </div>
  );
}
