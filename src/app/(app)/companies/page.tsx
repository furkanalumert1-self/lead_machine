import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardContent, Input, Select, Button, Table, Th, Td, StatusBadge, Empty } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function Companies({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = Number(sp.page ?? 1), size = 100;
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("companies").select("id, domain, legal_name, brand_name, brand_name_confidence, category, category_status, industry, country, employee_count, technologies, research_status, last_researched_at, sales_stage", { count: "exact" })
    .eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  if (sp.q) q = q.or(`domain.ilike.%${sp.q}%,legal_name.ilike.%${sp.q}%,brand_name.ilike.%${sp.q}%`);
  if (sp.research) q = q.eq("research_status", sp.research);
  if (sp.category_status) q = q.eq("category_status", sp.category_status);
  if (sp.tech) q = q.contains("technologies", [sp.tech]);
  const { data, count } = await q;
  return (
    <div>
      <PageHeader title="Company Database" description={`${count ?? 0} firma (normalize edilmiş domain ile tekilleştirilmiş).`} />
      <Card className="mb-4"><CardContent className="p-3"><Form action="/companies" className="flex flex-wrap gap-2">
        <Input name="q" placeholder="Domain, unvan, marka" defaultValue={sp.q} className="max-w-xs" />
        <Select name="research" defaultValue={sp.research ?? ""}><option value="">Araştırma</option>{["pending", "queued", "in_progress", "completed", "incomplete", "failed"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Select name="category_status" defaultValue={sp.category_status ?? ""}><option value="">Kategori durumu</option>{["unverified", "verified", "requires_review", "manual"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Input name="tech" placeholder="Teknoloji (ör. Shopify)" defaultValue={sp.tech} className="max-w-44" />
        <Button>Filtrele</Button>
      </Form></CardContent></Card>
      {!data?.length ? <Empty>Kayıt yok.</Empty> : (
        <Card><Table><thead><tr><Th>Marka / Unvan</Th><Th>Domain</Th><Th>Kategori</Th><Th>Ülke</Th><Th>Çalışan</Th><Th>Teknolojiler</Th><Th>Araştırma</Th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id}>
              <Td><Link href={`/companies/${c.id}`} className="font-medium hover:underline">{c.brand_name ?? c.legal_name ?? c.domain}</Link>{c.brand_name && c.legal_name && <div className="text-xs text-muted-foreground">{c.legal_name}</div>}</Td>
              <Td className="text-xs">{c.domain}</Td>
              <Td className="text-xs">{c.category ?? c.industry ?? "—"} <StatusBadge status={c.category_status} /></Td>
              <Td className="text-xs">{c.country ?? "—"}</Td><Td>{c.employee_count ?? "—"}</Td>
              <Td className="max-w-56 text-xs">{(c.technologies ?? []).slice(0, 5).join(", ")}</Td>
              <Td><StatusBadge status={c.research_status} /><div className="text-[11px] text-muted-foreground">{fmtDate(c.last_researched_at)}</div></Td>
            </tr>))}</tbody></Table>
          <div className="flex justify-end gap-3 p-3 text-sm">{page > 1 && <Link className="underline" href={`?page=${page - 1}`}>← Önceki</Link>}{(count ?? 0) > page * size && <Link className="underline" href={`?page=${page + 1}`}>Sonraki →</Link>}</div>
        </Card>)}
    </div>
  );
}
