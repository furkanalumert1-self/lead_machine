import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, Table, Th, Td, Badge, Button, Empty, Select } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SavedSearches({ searchParams }: { searchParams: Promise<{ product?: string; status?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  let q = sb.from("apollo_searches").select("id, name, origin, status, product_id, target_lead_count, last_used_at, created_at, current_version_id, apollo_search_versions!apollo_search_versions_search_id_fkey(version, user_result_count, apollo_url, id)")
    .eq("workspace_id", workspaceId).eq("status", sp.status === "archived" ? "archived" : "active").order("created_at", { ascending: false }).limit(300);
  if (sp.product) q = q.eq("product_id", sp.product);
  const { data } = await q;
  const { data: metrics } = await sb.from("search_performance_metrics").select("*").eq("workspace_id", workspaceId);
  const mm = new Map((metrics ?? []).map((m) => [m.search_id, m]));
  return (
    <div>
      <PageHeader title="Kayıtlı Aramalar" description="Kaydedilen tüm Apollo URL'leri, versiyonları ve her aramanın lead → kampanya → toplantı dönüşümü." actions={<Link href="/apollo"><Button size="sm">+ Yeni arama</Button></Link>} />
      <Form action="/searches" className="mb-3 flex gap-2"><Select name="product" defaultValue={sp.product ?? ""}><option value="">Tüm ürünler</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Select name="status" defaultValue={sp.status ?? "active"}><option value="active">Aktif</option><option value="archived">Arşiv</option></Select><Button size="sm" variant="outline">Filtrele</Button></Form>
      {!data?.length ? <Empty>Henüz kayıtlı arama yok. Apollo URL Builder&apos;dan oluşturun.</Empty> : (
        <Card><Table><thead><tr><Th>Arama</Th><Th>Ürün</Th><Th>Versiyon</Th><Th>Apollo sonuç</Th><Th>Import</Th><Th>Tekil</Th><Th>Nitelikli</Th><Th>Hazır</Th><Th>Olumlu</Th><Th>Toplantı</Th><Th>Son kullanım</Th></tr></thead>
          <tbody>{data.map((s) => {
            const vers = (s.apollo_search_versions ?? []) as Array<{ id: string; version: number; user_result_count: number | null }>;
            const cur = vers.find((v) => v.id === s.current_version_id);
            const m = mm.get(s.id);
            const imported = (m?.imported_rows ?? 0) > 0;
            return (<tr key={s.id}>
              <Td><Link href={`/searches/${s.id}`} className="font-medium hover:underline">{s.name}</Link><div><Badge>{s.origin}</Badge></div></Td>
              <Td className="text-xs">{products?.find((p) => p.id === s.product_id)?.name ?? "—"}</Td>
              <Td>v{cur?.version ?? "?"} <span className="text-xs text-muted-foreground">/ {vers.length}</span></Td>
              <Td>{cur?.user_result_count ?? <span className="text-xs text-muted-foreground">girilmedi</span>}</Td>
              <Td>{imported ? m?.imported_rows : <span className="text-xs text-muted-foreground">bekliyor</span>}</Td>
              <Td>{imported ? m?.unique_leads : "—"}</Td><Td>{imported ? m?.qualified_leads : "—"}</Td><Td>{imported ? m?.campaign_ready_leads : "—"}</Td>
              <Td>{m && m.contacted_leads ? m.positive_replies : "—"}</Td><Td>{m && m.contacted_leads ? m.meetings : "—"}</Td>
              <Td className="text-xs">{fmtDate(s.last_used_at)}</Td>
            </tr>);
          })}</tbody></Table></Card>)}
    </div>
  );
}
