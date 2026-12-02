import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, StatusBadge, Empty, Badge } from "@/components/ui";
import { ListProvider, PendingArea, SearchInput, FilterSelect, Pagination, ColumnToggle } from "@/components/app/table-tools";
import { Initials } from "@/components/app/blocks";
import { fmtDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
const safe = (s: string) => s.replace(/[,()*%\\]/g, " ").trim().slice(0, 80);

export default async function Companies({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const size = [25, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 50;
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("companies").select("id, domain, legal_name, brand_name, category, category_status, industry, country, employee_count, technologies, research_status, last_researched_at", { count: "estimated" })
    .eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  const term = sp.q ? safe(sp.q) : "";
  if (term) q = q.or(`domain.ilike.%${term}%,legal_name.ilike.%${term}%,brand_name.ilike.%${term}%`);
  if (sp.research) q = q.eq("research_status", sp.research);
  if (sp.category_status) q = q.eq("category_status", sp.category_status);
  if (sp.tech) q = q.contains("technologies", [sp.tech]);
  const { data, count, error } = await q;
  const filtered = !!(term || sp.research || sp.category_status || sp.tech);
  return (
    <ListProvider>
      <PageHeader eyebrow="Veri" title="Firma Veritabanı" description="Firmalar normalize edilmiş domain ile tekilleştirilir." />
      <Card className="overflow-visible">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchInput placeholder="Domain, unvan veya marka ara" />
          <FilterSelect param="research" placeholder="Araştırma" options={[["pending", "Bekliyor"], ["queued", "Sırada"], ["in_progress", "Araştırılıyor"], ["completed", "Tamamlandı"], ["incomplete", "Eksik"], ["failed", "Başarısız"]].map(([value, label]) => ({ value, label }))} />
          <FilterSelect param="category_status" placeholder="Kategori durumu" options={[["unverified", "Doğrulanmamış"], ["verified", "Doğrulandı"], ["requires_review", "İnceleme gerekli"], ["manual", "Manuel"]].map(([value, label]) => ({ value, label }))} />
          <FilterSelect param="tech" placeholder="Teknoloji" options={["Shopify", "WooCommerce", "Ikas", "Ideasoft", "T-Soft", "Ticimax", "Magento", "Klaviyo", "Meta Pixel", "Google Ads"].map((v) => ({ value: v, label: v }))} />
          <div className="ml-auto"><ColumnToggle tableId="companies-table" columns={[["domain", "Domain"], ["cat", "Kategori"], ["country", "Ülke"], ["emp", "Çalışan"], ["tech", "Teknolojiler"], ["research", "Araştırma"]].map(([key, label]) => ({ key, label }))} /></div>
        </div>
        <PendingArea>
          {error ? <div className="p-6 text-sm text-destructive">Liste yüklenemedi: {error.message}</div>
            : !data?.length ? <div className="p-6"><Empty title={filtered ? "Filtreye uyan firma yok" : "Henüz firma yok"}>{filtered ? "Filtreleri temizleyip tekrar dene." : "Senkronizasyon veya içe aktarım sonrası firmalar burada görünür."}</Empty></div>
            : <div className="overflow-x-auto"><table id="companies-table" className="w-full text-[13px]">
              <thead><tr className="border-b border-border bg-muted/50 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2.5">Marka / Unvan</th><th data-col="domain" className="px-3 py-2.5">Domain</th><th data-col="cat" className="px-3 py-2.5">Kategori</th><th data-col="country" className="px-3 py-2.5">Ülke</th>
                <th data-col="emp" className="px-3 py-2.5 text-right">Çalışan</th><th data-col="tech" className="px-3 py-2.5">Teknolojiler</th><th data-col="research" className="px-3 py-2.5">Araştırma</th></tr></thead>
              <tbody>{data.map((c) => { const name = c.brand_name ?? c.legal_name ?? c.domain; return (
                <tr key={c.id} className="border-b border-border transition-colors last:border-0 hover:bg-accent-soft/40">
                  <td className="px-4 py-2.5"><Link href={`/companies/${c.id}`} className="flex items-center gap-2.5"><Initials name={name} /><span className="min-w-0"><span className="block truncate font-medium hover:underline">{name}</span>{c.brand_name && c.legal_name && <span className="block truncate text-xs text-muted-foreground">{c.legal_name}</span>}</span></Link></td>
                  <td data-col="domain" className="px-3 py-2.5 text-xs">{c.domain}</td>
                  <td data-col="cat" className="px-3 py-2.5 text-xs"><div className="flex flex-wrap items-center gap-1.5">{c.category ?? c.industry ?? "—"}<StatusBadge status={c.category_status} /></div></td>
                  <td data-col="country" className="px-3 py-2.5 text-xs">{c.country ?? "—"}</td>
                  <td data-col="emp" className="px-3 py-2.5 text-right tabular">{c.employee_count?.toLocaleString("tr-TR") ?? "—"}</td>
                  <td data-col="tech" className="max-w-64 px-3 py-2.5"><div className="flex flex-wrap gap-1">{(c.technologies ?? []).slice(0, 4).map((t: string) => <Badge key={t} tone="outline">{t}</Badge>)}{(c.technologies ?? []).length > 4 && <span className="text-xs text-muted-foreground">+{(c.technologies ?? []).length - 4}</span>}</div></td>
                  <td data-col="research" className="px-3 py-2.5"><StatusBadge status={c.research_status} /><div className="mt-0.5 text-[11px] text-muted-foreground">{fmtDate(c.last_researched_at)}</div></td>
                </tr>); })}</tbody></table></div>}
          <Pagination page={page} size={size} total={count ?? null} label="Sayfa başına" />
        </PendingArea>
      </Card>
    </ListProvider>
  );
}
