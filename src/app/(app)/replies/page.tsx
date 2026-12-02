import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Tabs, Table, Th, Td, Badge, Button, Select, Notice, Stat } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { REPLY_CATEGORIES, POSITIVE_CATEGORIES } from "@/lib/replies/classify";
import { setReplyCategory, setOpportunityStage } from "../actions";

export const dynamic = "force-dynamic";
const STAGES = ["new", "contacted", "replied", "interested", "meeting_booked", "demo_completed", "proposal_sent", "closed_won", "closed_lost", "churned"];

export default async function Replies({ searchParams }: { searchParams: Promise<{ tab?: string; cat?: string; page?: string; campaign?: string; positive?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === "pipeline" ? "pipeline" : sp.tab === "auto" ? "auto" : "human";
  const { sb, workspaceId } = await requireSession();
  const { count: total } = await sb.from("replies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("is_auto_reply", false);
  const { count: positive } = await sb.from("replies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).in("current_category", POSITIVE_CATEGORIES);
  const { count: auto } = await sb.from("replies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("is_auto_reply", true);
  const { count: lowConf } = await sb.from("replies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).lt("current_confidence", 0.7).eq("manually_classified", false);
  return (
    <div className="space-y-4">
      <PageHeader title="Reply Intelligence" description="Yanıtlar kurallarla sınıflandırılır; düşük güvenli olanlar LLM'e, ardından manuel incelemeye gider. Toplam yanıt ile olumlu yanıt ayrı tutulur; otomatik yanıtlar ayrı gösterilir." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label="İnsan yanıtları" value={total ?? 0} /><Stat label="Olumlu yanıtlar" value={positive ?? 0} hint="positive/interested/meeting/sample/pricing/referral" /><Stat label="Otomatik / OOO" value={auto ?? 0} /><Stat label="Düşük güvenli" value={lowConf ?? 0} /></div>
      <Tabs base="/replies" active={tab} tabs={[{ key: "human", label: "Yanıtlar" }, { key: "auto", label: "Otomatik yanıtlar" }, { key: "pipeline", label: "Satış pipeline" }]} />
      {tab === "pipeline" ? <Pipeline /> : <ReplyList auto={tab === "auto"} cat={sp.cat} page={Number(sp.page ?? 1)} campaign={sp.campaign} positive={sp.positive === "1"} />}
    </div>
  );
}

async function ReplyList({ auto, cat, page, campaign, positive }: { auto: boolean; cat?: string; page: number; campaign?: string; positive?: boolean }) {
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("replies").select("id, from_email, subject, body_text, received_at, current_category, current_confidence, manually_classified, contact_id, campaigns(id, name), reply_classifications(category, confidence, reason, method, created_at), provider_interest_status, ai_category, ai_confidence")
    .eq("workspace_id", workspaceId).eq("is_auto_reply", auto).order("received_at", { ascending: false }).range((page - 1) * 50, page * 50 - 1);
  if (cat) q = q.eq("current_category", cat);
  if (campaign) q = q.eq("campaign_id", campaign);
  if (positive) q = q.in("current_category", POSITIVE_CATEGORIES);
  const { data } = await q;
  return (
    <div className="space-y-3">
      <Form action="/replies" className="flex gap-2"><input type="hidden" name="tab" value={auto ? "auto" : "human"} /><Select name="cat" defaultValue={cat ?? ""}><option value="">Tüm kategoriler</option>{REPLY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select><Button size="sm" variant="outline">Filtrele</Button></Form>
      {(data ?? []).map((r) => {
        const hist = ((r.reply_classifications ?? []) as Array<{ category: string; confidence: number; reason: string; method: string; created_at: string }>).sort((a, b) => b.created_at.localeCompare(a.created_at));
        const camp = r.campaigns as unknown as { id: string; name: string } | null;
        return (
          <Card key={r.id}><CardContent className="space-y-2 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><b>{r.from_email}</b>{r.contact_id && <Link className="text-xs underline" href={`/leads/${r.contact_id}`}>lead</Link>}<span className="text-xs text-muted-foreground">{camp?.name} · {fmtDate(r.received_at)}</span>
              <Badge tone={POSITIVE_CATEGORIES.includes(r.current_category) ? "green" : "gray"}>{r.current_category}</Badge><span className="text-xs">{Math.round(Number(r.current_confidence ?? 0) * 100)}%</span>{r.manually_classified && <Badge tone="blue">manuel</Badge>}</div>
            <div className="font-medium">{r.subject}</div>
            <div className="line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground">{r.body_text}</div>
            <div className="text-xs">Neden: {hist[0]?.reason} <span className="text-muted-foreground">({hist[0]?.method})</span></div>
            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground"><span>Instantly interest: <b>{r.provider_interest_status ?? "—"}</b></span><span>AI: <b>{r.ai_category ?? "—"}</b>{r.ai_confidence != null && ` (${Math.round(Number(r.ai_confidence) * 100)}%)`}</span></div>
            <form action={setReplyCategory} className="flex gap-2"><input type="hidden" name="replyId" value={r.id} /><Select name="category" defaultValue={r.current_category ?? "other"}>{REPLY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select><Button size="sm" variant="outline">Sınıflandırmayı değiştir</Button></form>
          </CardContent></Card>);
      })}
      {!data?.length && <Notice tone="blue">Yanıt yok.</Notice>}
    </div>
  );
}

async function Pipeline() {
  const { sb, workspaceId } = await requireSession();
  const { data } = await sb.from("sales_opportunities").select("id, stage, stage_changed_at, contact_id, contacts(full_name, primary_email), companies(brand_name, legal_name, domain)").eq("workspace_id", workspaceId).order("stage_changed_at", { ascending: false }).limit(500);
  return (
    <Card><CardHeader><CardTitle>Pipeline (manuel güncellenebilir) — olumlu yanıt ≠ kazanılmış satış</CardTitle></CardHeader><CardContent>
      <div className="mb-3 flex flex-wrap gap-2">{STAGES.map((s) => <Badge key={s}>{s}: {(data ?? []).filter((d) => d.stage === s).length}</Badge>)}</div>
      <Table><thead><tr><Th>Firma</Th><Th>Kişi</Th><Th>Aşama</Th><Th>Değişti</Th></tr></thead><tbody>{(data ?? []).map((o) => {
        const co = o.companies as unknown as { brand_name: string; legal_name: string; domain: string } | null; const ct = o.contacts as unknown as { full_name: string; primary_email: string } | null;
        return <tr key={o.id}><Td>{co?.brand_name ?? co?.legal_name ?? co?.domain}</Td><Td className="text-xs">{ct?.full_name} {ct?.primary_email}</Td>
          <Td><form action={setOpportunityStage} className="flex gap-1"><input type="hidden" name="oppId" value={o.id} /><input type="hidden" name="contactId" value={o.contact_id ?? ""} /><Select name="stage" defaultValue={o.stage}>{STAGES.map((s) => <option key={s}>{s}</option>)}</Select><Button size="sm" variant="ghost">✓</Button></form></Td><Td className="text-xs">{fmtDate(o.stage_changed_at)}</Td></tr>;
      })}</tbody></Table>
    </CardContent></Card>
  );
}
