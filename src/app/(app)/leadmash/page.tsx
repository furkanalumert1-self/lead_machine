import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, StatusBadge, Button, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { LEADMASH_URL } from "@/lib/apollo/url";

export const dynamic = "force-dynamic";

export default async function LeadMashImports() {
  const { sb, workspaceId } = await requireSession();
  const { data: imports } = await sb.from("import_jobs").select("id, file_name, status, created_at, stats, lead_source, apollo_search_id, apollo_searches(name), campaigns:target_campaign_id(name)").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(200);
  const { data: waiting } = await sb.from("apollo_searches").select("id, name, created_at").eq("workspace_id", workspaceId).eq("status", "active").eq("workflow_status", "awaiting_leadmash_export").order("created_at", { ascending: false }).limit(50);
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Kaynaklar" title="LeadMash İçe Aktarımları" description="LeadMash API gerekmez: Apollo URL'ini LeadMash'e yapıştırın, listeyi CSV/XLSX olarak indirip buradan yükleyin." actions={<>
        <a href={LEADMASH_URL} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="outline">LeadMash&apos;i aç ↗</Button></a>
        <Link href="/import"><Button size="sm" variant="gradient">Dosya yükle</Button></Link></>} />
      <Card><CardHeader><CardTitle>LeadMash export bekleyen aramalar ({waiting?.length ?? 0})</CardTitle></CardHeader><CardContent className="space-y-1">
        {!waiting?.length ? <div className="text-sm text-muted-foreground">Bekleyen arama yok.</div> : waiting.map((w) => (
          <div key={w.id} className="flex flex-wrap items-center gap-2 text-sm"><Link href={`/searches/${w.id}`} className="font-medium hover:underline">{w.name}</Link><span className="text-xs text-muted-foreground">{fmtDate(w.created_at)}</span>
            <Link href={`/import?search=${w.id}`} className="ml-auto"><Button size="sm" variant="outline">CSV yükle</Button></Link></div>))}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>İçe aktarım geçmişi</CardTitle></CardHeader><CardContent className="overflow-x-auto">
        <Table><thead><tr><Th>Dosya</Th><Th>Kaynak</Th><Th>Apollo araması</Th><Th>Hedef kampanya</Th><Th>Durum</Th><Th>Satır</Th><Th>Tekil kişi</Th><Th>Duplicate</Th><Th>Önceden iletişim</Th><Th>Hariç</Th><Th>Tarih</Th></tr></thead>
          <tbody>{(imports ?? []).map((i) => { const st = (i.stats ?? {}) as Record<string, number>; return (
            <tr key={i.id}><Td><Link href={`/import?job=${i.id}`} className="hover:underline">{i.file_name}</Link></Td><Td className="text-xs">{i.lead_source}</Td>
              <Td className="text-xs">{i.apollo_search_id ? <Link className="hover:underline" href={`/searches/${i.apollo_search_id}`}>{(i.apollo_searches as unknown as { name: string } | null)?.name}</Link> : "bağımsız"}</Td>
              <Td className="text-xs">{(i.campaigns as unknown as { name: string } | null)?.name ?? "—"}</Td><Td><StatusBadge status={i.status} /></Td>
              <Td className="tabular">{st.total_rows ?? "—"}</Td><Td className="tabular">{st.unique_contacts ?? "—"}</Td><Td className="tabular">{st.duplicate_records ?? "—"}</Td><Td className="tabular">{st.previously_contacted ?? "—"}</Td><Td className="tabular">{st.excluded ?? "—"}</Td><Td className="text-xs">{fmtDate(i.created_at)}</Td></tr>); })}</tbody></Table>
      </CardContent></Card>
      <Notice tone="blue">Apollo ve LeadMash&apos;i kendi hesabınızla ve kullanım koşullarına uygun şekilde kullanın. Uygulama bu servislere otomatik erişim yapmaz.</Notice>
    </div>
  );
}
