import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, StatusBadge, Badge, Button, Select } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { setOpportunityStage, eraseContact } from "../../actions";

export const dynamic = "force-dynamic";
const STAGES = ["new", "contacted", "replied", "interested", "meeting_booked", "demo_completed", "proposal_sent", "closed_won", "closed_lost", "churned"];

export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, workspaceId } = await requireSession();
  const { data: c } = await sb.from("contacts").select("*, companies(*), contact_emails(*)").eq("id", id).eq("workspace_id", workspaceId).single();
  if (!c) notFound();
  const [{ data: memberships }, { data: replies }, { data: opp }, { data: scores }, { data: sources }] = await Promise.all([
    sb.from("campaign_leads").select("id, status, interest_status, custom_variables, last_contacted_at, campaigns(id, name)").eq("contact_id", id),
    sb.from("replies").select("id, subject, body_text, received_at, current_category").eq("contact_id", id).order("received_at", { ascending: false }),
    sb.from("sales_opportunities").select("*").eq("contact_id", id).maybeSingle(),
    sb.from("lead_scores").select("*, products(name)").eq("contact_id", id).eq("is_current", true),
    sb.from("source_records").select("provider, fetched_at").eq("contact_id", id).order("fetched_at", { ascending: false }).limit(10),
  ]);
  const co = c.companies as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  const fs = (c.field_sources ?? {}) as Record<string, { source: string; verified_at: string; confidence: number }>;
  const field = (k: string, label: string) => (
    <div className="flex justify-between gap-2 border-b border-border py-1 text-sm"><span className="text-muted-foreground">{label}</span><span className="text-right">{String(c[k] ?? "—")}{fs[k] && <span className="ml-1 text-[10px] text-muted-foreground">({fs[k].source})</span>}</span></div>
  );
  return (
    <div className="space-y-4">
      <PageHeader title={c.full_name || c.primary_email || "Lead"} description={c.job_title} actions={
        <form action={eraseContact}><input type="hidden" name="contact_id" value={c.id} /><Button size="sm" variant="destructive">KVKK/GDPR: kişisel veriyi sil</Button></form>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card><CardHeader><CardTitle>Kişi</CardTitle></CardHeader><CardContent>
          {field("first_name", "Ad")}{field("last_name", "Soyad")}{field("salutation", "Hitap")}{field("job_title", "Pozisyon")}{field("seniority", "Kıdem")}{field("department", "Departman")}
          {field("persona_role", "Rol")}{field("primary_email", "E-posta")}{field("phone", "Telefon")}{field("linkedin_url", "LinkedIn")}{field("lead_source", "Kaynak")}{field("lead_score", "Skor")}{field("segment", "Segment")}
          {field("research_status", "Araştırma")}{field("personalization_status", "Kişiselleştirme")}{field("last_contacted_at", "Son temas")}
          <div className="mt-2 text-xs">E-posta doğrulama: {(c.contact_emails ?? []).map((e: { email: string; verification_status: string; verified_at: string | null }) => <div key={e.email}>{e.email} · <StatusBadge status={e.verification_status} /> {fmtDate(e.verified_at)}</div>)}</div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Firma</CardTitle></CardHeader><CardContent className="text-sm">
          {co ? (<><Link className="font-medium hover:underline" href={`/companies/${co.id}`}>{co.brand_name ?? co.legal_name}</Link>
            <div className="text-muted-foreground">{co.legal_name}</div><div>{co.domain}</div><div>{co.category ?? co.industry} · {co.country} · {co.employee_count ?? "?"} çalışan</div></>) : "—"}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Satış pipeline</CardTitle></CardHeader><CardContent>
          <form action={setOpportunityStage} className="flex gap-2">
            <input type="hidden" name="contactId" value={c.id} />{opp && <input type="hidden" name="oppId" value={opp.id} />}
            <Select name="stage" defaultValue={opp?.stage ?? "new"}>{STAGES.map((s) => <option key={s}>{s}</option>)}</Select><Button size="sm">Güncelle</Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">Instantly&apos;deki olumlu yanıt kazanılmış satış sayılmaz; closed_won yalnızca burada manuel işaretlenir.</p>
        </CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle>Skorlar</CardTitle></CardHeader><CardContent>
        {!scores?.length ? <div className="text-sm text-muted-foreground">Henüz skor yok.</div> : scores.map((s) => (
          <div key={s.id} className="mb-3"><div className="font-medium">{(s.products as { name: string } | null)?.name}: {s.total} <StatusBadge status={s.segment} /> {s.research_incomplete && <Badge tone="amber">research incomplete</Badge>}</div>
            <ul className="mt-1 grid gap-1 text-xs md:grid-cols-2">{Object.entries(s.breakdown as Record<string, { points: number; max: number; reasons: string[] }>).map(([k, v]) => <li key={k}><b>{k}</b> {v.points}/{v.max} — {v.reasons.join("; ")}</li>)}</ul></div>))}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Kampanya üyelikleri & iletişim geçmişi</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Kampanya</Th><Th>Durum</Th><Th>İlgi</Th><Th>Son temas</Th><Th>Değişkenler</Th></tr></thead><tbody>{(memberships ?? []).map((m) => { const camp = m.campaigns as unknown as { id: string; name: string } | null; return (
          <tr key={m.id}><Td>{camp && <Link href={`/campaigns/${camp.id}`} className="hover:underline">{camp.name}</Link>}</Td><Td><StatusBadge status={m.status} /></Td><Td>{m.interest_status ?? "—"}</Td><Td className="text-xs">{fmtDate(m.last_contacted_at)}</Td><Td className="max-w-md text-xs">{Object.entries(m.custom_variables ?? {}).map(([k, v]) => <div key={k}><b>{k}</b>: {String(v)}</div>)}</Td></tr>); })}</tbody></Table>
        <div className="mt-4 space-y-2">{(replies ?? []).map((r) => <div key={r.id} className="rounded border border-border p-2 text-sm"><Badge tone="blue">{r.current_category}</Badge> <b>{r.subject}</b> <span className="text-xs text-muted-foreground">{fmtDate(r.received_at)}</span><div className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{r.body_text?.slice(0, 800)}</div></div>)}</div>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Veri kaynakları</CardTitle></CardHeader><CardContent className="text-xs">{(sources ?? []).map((s, i) => <div key={i}>{s.provider} · {fmtDate(s.fetched_at)}</div>)}</CardContent></Card>
    </div>
  );
}
