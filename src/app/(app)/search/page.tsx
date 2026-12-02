import Link from "next/link";
import { Building2, Users, Archive, Bookmark } from "lucide-react";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, Empty, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Global search (topbar): companies, leads, campaigns, saved searches — server-side, RLS-scoped, 8 results each. */
export default async function GlobalSearch({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const { sb, workspaceId } = await requireSession();
  if (!q) return <><PageHeader title="Arama" /><Empty title="Aramak için üstteki kutuya yazın" /></>;
  const like = `%${q.replace(/[%_,()]/g, " ")}%`;
  const [cos, cts, cps, srs] = await Promise.all([
    sb.from("companies").select("id, brand_name, legal_name, domain, research_status").eq("workspace_id", workspaceId).or(`domain.ilike.${like},legal_name.ilike.${like},brand_name.ilike.${like}`).limit(8),
    sb.from("contacts").select("id, full_name, primary_email, job_title").eq("workspace_id", workspaceId).or(`primary_email.ilike.${like},full_name.ilike.${like}`).limit(8),
    sb.from("campaigns").select("id, name, status").eq("workspace_id", workspaceId).ilike("name", like).limit(8),
    sb.from("apollo_searches").select("id, name, workflow_status").eq("workspace_id", workspaceId).ilike("name", like).limit(8),
  ]);
  const groups = [
    { title: "Firmalar", icon: Building2, rows: (cos.data ?? []).map((c) => ({ href: `/companies/${c.id}`, title: c.brand_name ?? c.legal_name ?? c.domain, sub: c.domain, status: c.research_status })) },
    { title: "Leadler", icon: Users, rows: (cts.data ?? []).map((c) => ({ href: `/leads?open=${c.id}`, title: c.full_name ?? c.primary_email, sub: [c.job_title, c.primary_email].filter(Boolean).join(" · "), status: null })) },
    { title: "Kampanyalar", icon: Archive, rows: (cps.data ?? []).map((c) => ({ href: `/campaigns/${c.id}`, title: c.name, sub: "", status: c.status })) },
    { title: "Kayıtlı aramalar", icon: Bookmark, rows: (srs.data ?? []).map((c) => ({ href: `/searches/${c.id}`, title: c.name, sub: "", status: null })) },
  ];
  const total = groups.reduce((a, g) => a + g.rows.length, 0);
  return (
    <div>
      <PageHeader title={`"${q}" için sonuçlar`} description={`${total} sonuç`} />
      {!total ? <Empty title="Sonuç bulunamadı">Farklı bir kelime deneyin (firma adı, domain, e-posta, kampanya adı).</Empty> : (
        <div className="grid gap-4 lg:grid-cols-2">{groups.filter((g) => g.rows.length).map((g) => (
          <Card key={g.title} className="p-2">
            <div className="flex items-center gap-2 px-3 py-2 font-display text-sm font-semibold"><g.icon size={15} />{g.title}</div>
            {g.rows.map((r) => <Link key={r.href} href={r.href} className="flex items-center justify-between gap-3 rounded-[10px] px-3 py-2 hover:bg-accent-bg">
              <div className="min-w-0"><div className="truncate text-[13px] font-medium">{r.title}</div>{r.sub && <div className="truncate text-xs text-muted-foreground">{r.sub}</div>}</div>
              {r.status && <StatusBadge status={r.status} />}</Link>)}
          </Card>))}</div>
      )}
    </div>
  );
}
