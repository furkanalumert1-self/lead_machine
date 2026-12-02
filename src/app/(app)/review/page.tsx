import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Tabs, Table, Th, Td, StatusBadge, Badge, Button, Input, Select, Empty } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { CATEGORY_LABELS_TR } from "@/lib/signals/category";
import { reviewDecision, editVariable, setSegment, setCompanyCategory } from "../actions";

export const dynamic = "force-dynamic";

const BUCKETS = [
  ["ready_for_approval", "Ready for approval"], ["needs_research", "Needs research"], ["low_confidence", "Low confidence"], ["invalid_email", "Invalid email"],
  ["duplicate", "Duplicate"], ["previously_contacted", "Previously contacted"], ["excluded", "Excluded"], ["approved", "Approved"], ["rejected", "Rejected"],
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
  return (
    <div>
      <PageHeader title="Review Queue" description="Araştırması tamamlanan leadler burada incelenir. Unsubscribe, hard bounce ve zorunlu suppression kayıtları onaylanamaz." actions={
        <Form action="/review" className="flex gap-2"><input type="hidden" name="tab" value={tab} /><Select name="product" defaultValue={sp.product ?? ""}><option value="">Tüm ürünler</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select><Button size="sm" variant="outline">Filtrele</Button></Form>} />
      <Tabs base={base.slice(0, -1)} active={tab} tabs={BUCKETS.map(([k, l], i) => ({ key: k, label: l, count: counts[i] }))} />
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-2">
          {!rows?.length ? <Empty>Bu sekmede kayıt yok.</Empty> : (
            <form action={reviewDecision}>
              <div className="mb-2 flex flex-wrap gap-2">
                <Button size="sm" name="decision" value="approve">Seçilenleri onayla</Button>
                <Button size="sm" variant="destructive" name="decision" value="reject">Reddet</Button>
                <Button size="sm" variant="outline" name="decision" value="reresearch">Yeniden araştır</Button>
                <Button size="sm" variant="ghost" name="decision" value="exclude_contact">Kişiyi hariç tut</Button>
                <Button size="sm" variant="ghost" name="decision" value="exclude_company">Firmayı hariç tut</Button>
              </div>
              <p className="mb-2 text-[11px] text-muted-foreground">Excluded / invalid email kayıtları toplu onayla onaylanamaz. Büyük listelerde Campaign Builder&apos;daki 20 kayıtlık rastgele örnekle kontrol edin.</p>
              <Card><Table><thead><tr><Th><span title="tümünü seç">✓</span></Th><Th>Lead</Th><Th>Skor</Th><Th>Neden</Th></tr></thead>
                <tbody>{rows.map((r) => {
                  const ct = r.contacts as unknown as { full_name: string; primary_email: string; job_title: string; lead_score: number; segment: string } | null;
                  const co = r.companies as unknown as { brand_name: string; legal_name: string; domain: string; category: string } | null;
                  return (<tr key={r.id} className={sp.item === r.id ? "bg-muted" : ""}>
                    <Td><input type="checkbox" name="ids" value={r.id} /></Td>
                    <Td><Link className="font-medium hover:underline" href={`${base}tab=${tab}&item=${r.id}`}>{co?.brand_name ?? co?.legal_name ?? co?.domain}</Link><div className="text-xs text-muted-foreground">{ct?.full_name} · {ct?.job_title}</div><div className="text-xs text-muted-foreground">{ct?.primary_email}</div></Td>
                    <Td>{ct?.lead_score ?? "—"} {ct?.segment && <StatusBadge status={ct.segment} />}</Td>
                    <Td className="max-w-56 text-xs text-muted-foreground">{(r.reasons as string[]).slice(0, 3).join(" · ")}</Td>
                  </tr>);
                })}</tbody></Table></Card>
              <div className="mt-2 flex gap-3 text-sm">{page > 1 && <Link className="underline" href={`${base}tab=${tab}&page=${page - 1}`}>← Önceki</Link>}{rows.length === size && <Link className="underline" href={`${base}tab=${tab}&page=${page + 1}`}>Sonraki →</Link>}</div>
            </form>
          )}
        </div>
        <div className="xl:col-span-3">{sp.item ? <Detail id={sp.item} /> : <Empty>Detayları görmek için soldan bir lead seçin.</Empty>}</div>
      </div>
    </div>
  );
}

async function Detail({ id }: { id: string }) {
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
          <div className="pt-1">Skor: <b>{score?.total ?? "—"}</b> <StatusBadge status={c?.segment} /> {score?.research_incomplete && <Badge tone="amber">research incomplete</Badge>}</div>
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
        <Table><tbody>{((r.qc_checks ?? []) as Array<{ id: string; label: string; pass: boolean | null; detail?: string; blocking: boolean }>).map((q) => <tr key={q.id}><Td>{q.pass === true ? "✅" : q.pass === false ? (q.blocking ? "⛔" : "⚠️") : "❔"}</Td><Td>{q.label}</Td><Td className="text-xs text-muted-foreground">{q.detail}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Sinyaller</CardTitle></CardHeader><CardContent>
        <Table><tbody>{(sigs ?? []).map((s) => <tr key={s.id}><Td className="font-mono text-xs">{s.signal_type}</Td><Td><StatusBadge status={s.status} /></Td><Td className="text-xs">{s.detected_value}</Td><Td className="max-w-sm text-xs text-muted-foreground">{s.evidence_snippet}</Td></tr>)}</tbody></Table>
      </CardContent></Card>
      <form action={reviewDecision} className="flex gap-2"><input type="hidden" name="ids" value={r.id} />
        <Button name="decision" value="approve" disabled={["excluded", "invalid_email"].includes(r.bucket)}>Onayla</Button>
        <Button variant="destructive" name="decision" value="reject">Reddet</Button>
        <Button variant="outline" name="decision" value="reresearch">Re-research</Button>
        <Button variant="ghost" name="decision" value="exclude_contact">Exclude contact</Button>
        <Button variant="ghost" name="decision" value="exclude_company">Exclude company</Button></form>
    </div>
  );
}
