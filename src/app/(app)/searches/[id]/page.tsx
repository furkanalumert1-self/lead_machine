import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Td, Badge, Button, Input, Notice, StatusBadge } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { canonicalize, LEADMASH_URL } from "@/lib/apollo/url";
import { adjustSearch } from "@/lib/apollo/presets";
import { searchFunnel } from "@/lib/apollo/funnel";
import { WORKFLOW_LABELS, WORKFLOW_STATES } from "@/lib/apollo/workflow";
import type { ApolloFilters } from "@/lib/apollo/schema";
import { CopyButton } from "./copy";
import { setResultCount, applyAdjustment, setCurrentVersion, duplicateSearch, archiveSearch } from "../../apollo/actions";

export const dynamic = "force-dynamic";

export default async function SearchDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ min?: string; max?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: s } = await sb.from("apollo_searches").select("*, products(name)").eq("id", id).eq("workspace_id", workspaceId).single();
  if (!s) notFound();
  const { data: versions } = await sb.from("apollo_search_versions").select("*").eq("search_id", id).order("version", { ascending: false });
  const cur = versions?.find((v) => v.id === s.current_version_id) ?? versions?.[0];
  const { funnel, workflow, companyIds } = await searchFunnel(sb, id);
  const { data: imports } = await sb.from("import_jobs").select("id, file_name, status, created_at, stats, search_version_id").eq("apollo_search_id", id).order("created_at", { ascending: false });
  const { data: links } = await sb.from("search_campaign_links").select("relation, campaigns(id, name, status)").eq("search_id", id);
  const target = { min: Number(sp.min ?? 300), max: Number(sp.max ?? 2000) };
  const adj = cur?.user_result_count != null ? adjustSearch(canonicalize(cur.filters as ApolloFilters), cur.user_result_count, target) : null;
  // post-import technology filter (verified by Apify, never assumed)
  const postTech = ((cur?.filters as ApolloFilters | undefined)?.postImportTechnologies ?? []);
  let techMatches: Record<string, number> = {};
  if (postTech.length && companyIds.length) {
    const { data: sig } = await sb.from("company_signals").select("detected_value").in("company_id", companyIds.slice(0, 1000)).eq("signal_type", "ecommerce_platform").eq("status", "detected").eq("is_current", true);
    techMatches = Object.fromEntries(postTech.map((t) => [t, (sig ?? []).filter((x) => (x.detected_value ?? "").toLowerCase() === t.toLowerCase()).length]));
  }
  const stepIdx = WORKFLOW_STATES.indexOf(workflow.state);
  return (
    <div className="space-y-4">
      <PageHeader title={s.name} description={<span>{(s.products as { name: string } | null)?.name ?? "—"} · <Badge>{s.origin}</Badge> · oluşturma {fmtDate(s.created_at)} {s.target_lead_count && `· hedef ${s.target_lead_count} lead`}</span>}
        actions={<>
          <Link href={`/apollo?search=${id}`}><Button size="sm" variant="outline">Edit Filters</Button></Link>
          <form action={duplicateSearch}><input type="hidden" name="search_id" value={id} /><Button size="sm" variant="outline">Duplicate</Button></form>
          <form action={archiveSearch}><input type="hidden" name="search_id" value={id} /><input type="hidden" name="status" value={s.status === "active" ? "archived" : "active"} /><Button size="sm" variant="ghost">{s.status === "active" ? "Arşivle" : "Geri al"}</Button></form>
        </>} />

      <Card><CardHeader><CardTitle>İş akışı durumu: {WORKFLOW_LABELS[workflow.state]} {workflow.manual && <Badge tone="amber">manuel aksiyon gerekli</Badge>}</CardTitle></CardHeader><CardContent>
        <div className="mb-2 flex flex-wrap gap-1">{WORKFLOW_STATES.slice(1).map((st, i) => <span key={st} className={`rounded px-1.5 py-0.5 text-[10px] ${i + 1 < stepIdx ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" : i + 1 === stepIdx ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{WORKFLOW_LABELS[st]}</span>)}</div>
        <p className="text-sm">Sonraki adım: <b>{workflow.next}</b></p>
      </CardContent></Card>

      {cur && (
        <Card><CardHeader><CardTitle>Güncel URL — v{cur.version} ({cur.search_type})</CardTitle></CardHeader><CardContent className="space-y-3">
          <textarea readOnly rows={4} value={cur.apollo_url} className="w-full break-all rounded-md border border-border bg-muted p-2 font-mono text-[11px]" />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={cur.apollo_url} />
            <a href={cur.apollo_url} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="outline">Open in Apollo ↗</Button></a>
            <a href={LEADMASH_URL} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="outline">Open LeadMash ↗</Button></a>
            <Link href={`/import?search=${id}`}><Button size="sm">Import LeadMash CSV</Button></Link>
          </div>
          <form action={setResultCount} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <input type="hidden" name="version_id" value={cur.id} /><input type="hidden" name="search_id" value={id} />
            <div><div className="text-xs text-muted-foreground">Apollo&apos;da gördüğünüz toplam sonuç sayısı (manuel)</div><Input name="count" type="number" min={0} defaultValue={cur.user_result_count ?? ""} className="w-40" /></div>
            <Button size="sm" variant="outline">Kaydet</Button>
            <span className="text-xs text-muted-foreground">Apollo API kullanılmadığı için sistem bu sayıyı kendisi bilemez.</span>
          </form>
          {adj && adj.direction !== "ok" && (
            <div className="space-y-2">
              <Notice tone="blue">{cur.user_result_count} sonuç hedef aralığın ({target.min}–{target.max}) {adj.direction === "expand" ? "altında → genişletme" : "üzerinde → daraltma"} önerileri (öncelik sırasıyla). Seçtiğiniz öneri yeni versiyon olarak kaydedilir; önceki URL silinmez.</Notice>
              {adj.suggestions.map((a, i) => (
                <form key={a.id} action={applyAdjustment} className="flex flex-wrap items-center gap-2 rounded border border-border p-2 text-sm">
                  <input type="hidden" name="search_id" value={id} /><input type="hidden" name="version_id" value={cur.id} /><input type="hidden" name="adjustment" value={a.id} />
                  <input type="hidden" name="target_min" value={target.min} /><input type="hidden" name="target_max" value={target.max} />
                  <span className="w-5 text-muted-foreground">{i + 1}.</span><b>{a.label}</b><span className="text-xs text-muted-foreground">değişen: {a.changes.join(", ")}</span>
                  <Button size="sm" variant="outline" className="ml-auto">Bu versiyonu oluştur</Button>
                </form>))}
            </div>
          )}
          {adj?.direction === "ok" && <Notice tone="blue">Sonuç sayısı hedef aralıkta ({target.min}–{target.max}).</Notice>}
          <form className="flex items-center gap-2 text-xs"><span>Hedef aralık:</span><Input name="min" type="number" defaultValue={target.min} className="h-7 w-24" /><span>–</span><Input name="max" type="number" defaultValue={target.max} className="h-7 w-24" /><Button size="sm" variant="ghost">Uygula</Button></form>
          {postTech.length > 0 && <div className="text-xs">Import sonrası teknoloji filtresi: {postTech.map((t) => <Badge key={t} className="mr-1">{t}: {companyIds.length ? `${techMatches[t] ?? 0} firmada tespit` : "araştırma bekleniyor"}</Badge>)}</div>}
        </CardContent></Card>
      )}

      <Card><CardHeader><CardTitle>Dönüşüm hunisi</CardTitle></CardHeader><CardContent>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-9">{funnel.map((f) => <div key={f.key} className="rounded border border-border p-2"><div className="text-[10px] text-muted-foreground">{f.label}</div><div className="text-lg font-semibold tabular-nums">{f.value ?? <span className="text-xs font-normal text-muted-foreground">unavailable</span>}</div></div>)}</div>
      </CardContent></Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Versiyon geçmişi</CardTitle></CardHeader><CardContent className="space-y-2">
          {versions?.map((v) => (
            <div key={v.id} className="rounded border border-border p-2 text-xs">
              <div className="flex items-center gap-2"><b>v{v.version}</b>{v.id === s.current_version_id && <Badge tone="green">güncel</Badge>}<span className="text-muted-foreground">{fmtDate(v.created_at)}</span>{v.user_result_count != null && <Badge>{v.user_result_count} sonuç</Badge>}
                {v.id !== s.current_version_id && <form action={setCurrentVersion} className="ml-auto"><input type="hidden" name="search_id" value={id} /><input type="hidden" name="version_id" value={v.id} /><Button size="sm" variant="ghost">Güncel yap</Button></form>}</div>
              <div className="mt-1 text-muted-foreground">{v.change_summary}</div>
              <div className="mt-1 truncate font-mono text-[10px]" title={v.apollo_url}>{v.apollo_url}</div>
            </div>))}
        </CardContent></Card>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle>LeadMash importları</CardTitle></CardHeader><CardContent>
            {!imports?.length ? <div className="text-sm text-muted-foreground">Henüz import yok.</div> : <Table><tbody>{imports.map((i) => <tr key={i.id}><Td><Link className="hover:underline" href={`/import?job=${i.id}`}>{i.file_name}</Link></Td><Td><StatusBadge status={i.status} /></Td><Td>{String((i.stats as Record<string, unknown>)?.total_rows ?? "—")} satır</Td><Td className="text-xs">{fmtDate(i.created_at)}</Td></tr>)}</tbody></Table>}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Bağlı kampanyalar</CardTitle></CardHeader><CardContent className="text-sm">
            {!links?.length ? <div className="text-muted-foreground">Yok.</div> : links.map((l, i) => { const c = l.campaigns as unknown as { id: string; name: string; status: string } | null; return c && <div key={i}><Link href={`/campaigns/${c.id}`} className="hover:underline">{c.name}</Link> <StatusBadge status={c.status} /> <Badge>{l.relation === "source" ? "kaynak kampanya" : "bu aramadan beslendi"}</Badge></div>; })}
          </CardContent></Card>
          {cur && <Card><CardHeader><CardTitle>Gerekçeler</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-xs">{Object.entries(cur.explanation as Record<string, string>).filter(([, v]) => v).map(([k, v]) => <li key={k}><b>{k}</b>: {v}</li>)}</ul></CardContent></Card>}
        </div>
      </div>
    </div>
  );
}
