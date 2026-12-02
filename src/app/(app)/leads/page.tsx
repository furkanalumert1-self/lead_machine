import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Input, Select, Button, Table, Th, Td, StatusBadge, Empty } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function Leads({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = Number(sp.page ?? 1), size = 100;
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("contacts").select("id, full_name, first_name, last_name, job_title, primary_email, lead_score, segment, research_status, personalization_status, reply_status, last_contacted_at, lead_source, created_at, companies(id, legal_name, brand_name, domain, country, industry, category)", { count: "exact" })
    .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  if (sp.q) q = q.or(`primary_email.ilike.%${sp.q}%,full_name.ilike.%${sp.q}%,job_title.ilike.%${sp.q}%`);
  if (sp.segment) q = q.eq("segment", sp.segment);
  if (sp.source) q = q.eq("lead_source", sp.source);
  if (sp.research) q = q.eq("research_status", sp.research);
  if (sp.reply) q = q.eq("reply_status", sp.reply);
  const { data, count } = await q;
  return (
    <div>
      <PageHeader title="Lead Database" description={`${count ?? 0} kişi. Aynı kişi birden fazla kampanyada olabilir; üyelikler ayrı tutulur.`} />
      <Card className="mb-4"><CardContent className="p-3"><Form action="/leads" className="flex flex-wrap gap-2">
        <Input name="q" placeholder="E-posta, isim, pozisyon" defaultValue={sp.q} className="max-w-xs" />
        <Select name="segment" defaultValue={sp.segment ?? ""}><option value="">Segment</option><option>A</option><option>B</option><option>C</option></Select>
        <Select name="source" defaultValue={sp.source ?? ""}><option value="">Kaynak</option>{["instantly", "csv", "xlsx", "apollo", "prospeo", "manual"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Select name="research" defaultValue={sp.research ?? ""}><option value="">Araştırma</option>{["pending", "queued", "completed", "incomplete", "failed"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Select name="reply" defaultValue={sp.reply ?? ""}><option value="">Yanıt</option><option value="none">yok</option><option value="replied">yanıtladı</option></Select>
        <Button>Filtrele</Button>
      </Form></CardContent></Card>
      {!data?.length ? <Empty>Kayıt yok.</Empty> : (
        <Card><Table><thead><tr><Th>Kişi</Th><Th>E-posta</Th><Th>Firma</Th><Th>Skor</Th><Th>Araştırma</Th><Th>Kişiselleştirme</Th><Th>Yanıt</Th><Th>Son temas</Th><Th>Kaynak</Th></tr></thead>
          <tbody>{data.map((c) => { const co = c.companies as unknown as { id: string; legal_name: string; brand_name: string; domain: string; country: string; category: string; industry: string } | null; return (
            <tr key={c.id}>
              <Td><Link className="font-medium hover:underline" href={`/leads/${c.id}`}>{c.full_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || "—"}</Link><div className="text-xs text-muted-foreground">{c.job_title}</div></Td>
              <Td className="text-xs">{c.primary_email}</Td>
              <Td className="text-xs">{co ? <Link className="hover:underline" href={`/companies/${co.id}`}>{co.brand_name ?? co.legal_name ?? co.domain}</Link> : "—"}<div className="text-muted-foreground">{co?.category ?? co?.industry} {co?.country}</div></Td>
              <Td>{c.lead_score ?? "—"} {c.segment && <StatusBadge status={c.segment} />}</Td>
              <Td><StatusBadge status={c.research_status} /></Td><Td><StatusBadge status={c.personalization_status} /></Td>
              <Td className="text-xs">{c.reply_status}</Td><Td className="text-xs">{fmtDate(c.last_contacted_at)}</Td><Td className="text-xs">{c.lead_source}</Td>
            </tr>); })}</tbody></Table>
          <div className="flex justify-end gap-3 p-3 text-sm">{page > 1 && <Link className="underline" href={`?page=${page - 1}`}>← Önceki</Link>}{(count ?? 0) > page * size && <Link className="underline" href={`?page=${page + 1}`}>Sonraki →</Link>}</div>
        </Card>)}
    </div>
  );
}
