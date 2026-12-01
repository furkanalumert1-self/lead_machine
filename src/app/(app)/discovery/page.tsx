import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, Badge, StatusBadge, Button } from "@/components/ui";
import { fmtDate, usd } from "@/lib/utils";
import { ApiDiscovery } from "./api-discovery";

export const dynamic = "force-dynamic";

type Ev = { at: string; kind: string; title: string; href?: string; status?: string; detail?: string };

export default async function DiscoveryHistory({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const [{ data: recs }, { data: vers }, { data: imports }, { data: rjs }] = await Promise.all([
    sb.from("audience_recommendations").select("id, title, source, status, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50),
    sb.from("apollo_search_versions").select("id, version, created_at, change_summary, user_result_count, search_id, apollo_searches(name)").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50),
    sb.from("import_jobs").select("id, file_name, status, created_at, stats, apollo_search_id").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50),
    sb.from("research_jobs").select("id, kind, status, created_at, companies_researched, qualified_leads, actual_cost_usd").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(50),
  ]);
  const ev: Ev[] = [
    ...(recs ?? []).map((r) => ({ at: r.created_at, kind: "Öneri", title: r.title, href: `/audiences?status=${r.status}&highlight=${r.id}`, status: r.status, detail: r.source })),
    ...(vers ?? []).map((v) => ({ at: v.created_at, kind: "Apollo URL", title: `${(v.apollo_searches as unknown as { name: string } | null)?.name} v${v.version}`, href: `/searches/${v.search_id}`, detail: `${v.change_summary ?? ""}${v.user_result_count != null ? ` · ${v.user_result_count} sonuç` : ""}` })),
    ...(imports ?? []).map((i) => ({ at: i.created_at, kind: "CSV import", title: i.file_name, href: `/import?job=${i.id}`, status: i.status, detail: `${String((i.stats as Record<string, unknown>)?.total_rows ?? "?")} satır${i.apollo_search_id ? "" : " · bağımsız"}` })),
    ...(rjs ?? []).map((r) => ({ at: r.created_at, kind: r.kind === "discovery" ? "API keşfi" : "Araştırma", title: `${r.kind} · ${r.companies_researched} firma`, href: r.kind === "discovery" ? `/discovery?job=${r.id}` : "/research#jobs", status: r.status, detail: `${r.qualified_leads} nitelikli · ${usd(Number(r.actual_cost_usd))}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 120);
  const apiAvailable = isConfigured("apollo") || isConfigured("prospeo");
  return (
    <div className="space-y-4">
      <PageHeader title="Discovery History" description="Öneri → Apollo URL → LeadMash CSV → araştırma adımlarının zaman çizelgesi." actions={<Link href="/apollo"><Button size="sm">Apollo URL Builder</Button></Link>} />
      <Card><CardHeader><CardTitle>Zaman çizelgesi</CardTitle></CardHeader><CardContent>
        {!ev.length ? <div className="text-sm text-muted-foreground">Henüz keşif aktivitesi yok.</div> : <Table><thead><tr><Th>Tarih</Th><Th>Tür</Th><Th>Kayıt</Th><Th>Durum</Th><Th>Detay</Th></tr></thead>
          <tbody>{ev.map((e, i) => <tr key={i}><Td className="text-xs">{fmtDate(e.at)}</Td><Td><Badge>{e.kind}</Badge></Td><Td>{e.href ? <Link href={e.href} className="hover:underline">{e.title}</Link> : e.title}</Td><Td>{e.status && <StatusBadge status={e.status} />}</Td><Td className="text-xs text-muted-foreground">{e.detail}</Td></tr>)}</tbody></Table>}
      </CardContent></Card>
      <details className="rounded-lg border border-border p-3" open={!!sp.job}>
        <summary className="cursor-pointer text-sm font-medium">Opsiyonel: API ile keşif (Apollo / Prospeo anahtarı gerekir){!apiAvailable && " — şu an bağlı değil"}</summary>
        <div className="mt-3">{apiAvailable ? <ApiDiscovery sp={sp} /> : <p className="text-sm text-muted-foreground">Bu mod devre dışı. Lead keşfi Apollo URL Builder ve LeadMash CSV importu ile yapılır; ek API aboneliği gerekmez. Prospeo lookalike için <Link className="underline" href="/lookalike">Lookalike</Link> sayfası anahtar eklenirse çalışır.</p>}</div>
      </details>
    </div>
  );
}
