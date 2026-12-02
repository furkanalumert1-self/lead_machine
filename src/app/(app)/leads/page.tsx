import { requireSession } from "@/lib/session";
import { PageHeader, Card, Empty } from "@/components/ui";
import { ListProvider, PendingArea, SearchInput, FilterSelect, Pagination, ColumnToggle } from "@/components/app/table-tools";
import { LeadTable, type LeadRow } from "@/components/app/lead-table";

export const dynamic = "force-dynamic";

/** PostgREST `or()` treats , ( ) as syntax — strip them so a search term can never alter the filter. */
const safe = (s: string) => s.replace(/[,()*%\\]/g, " ").trim().slice(0, 80);

export default async function Leads({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const size = [25, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 50;
  const { sb, workspaceId } = await requireSession();
  let q = sb.from("contacts").select("id, full_name, first_name, last_name, job_title, primary_email, lead_score, segment, research_status, personalization_status, reply_status, last_contacted_at, lead_source, companies(id, legal_name, brand_name, domain, country, industry, category)", { count: "estimated" })
    .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).range((page - 1) * size, page * size - 1);
  const term = sp.q ? safe(sp.q) : "";
  if (term) q = q.or(`primary_email.ilike.%${term}%,full_name.ilike.%${term}%,job_title.ilike.%${term}%`);
  if (sp.segment) q = q.eq("segment", sp.segment);
  if (sp.source) q = q.eq("lead_source", sp.source);
  if (sp.research) q = q.eq("research_status", sp.research);
  if (sp.reply) q = q.eq("reply_status", sp.reply);
  const { data, count, error } = await q;
  type Co = { id: string; legal_name: string | null; brand_name: string | null; domain: string | null; country: string | null; category: string | null; industry: string | null } | null;
  const rows: LeadRow[] = (data ?? []).map((c) => {
    const co = c.companies as unknown as Co;
    return {
      id: c.id, name: c.full_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.primary_email || "—", job_title: c.job_title, email: c.primary_email,
      lead_score: c.lead_score, segment: c.segment, research_status: c.research_status, personalization_status: c.personalization_status, reply_status: c.reply_status,
      last_contacted_at: c.last_contacted_at, lead_source: c.lead_source,
      company: co ? { id: co.id, name: co.brand_name ?? co.legal_name ?? co.domain ?? "—", sub: [co.category ?? co.industry, co.country].filter(Boolean).join(" · ") } : null,
    };
  });
  const filtered = !!(term || sp.segment || sp.source || sp.research || sp.reply);
  return (
    <ListProvider>
      <PageHeader eyebrow="Veri" title="Lead Veritabanı" description="Aynı kişi birden fazla kampanyada olabilir; kampanya üyelikleri ayrı tutulur. Satıra tıklayınca detay sağda açılır." />
      <Card className="overflow-visible">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchInput placeholder="E-posta, isim veya pozisyon ara" />
          <FilterSelect param="segment" placeholder="Segment" options={["A", "B", "C"].map((s) => ({ value: s, label: `Segment ${s}` }))} />
          <FilterSelect param="source" placeholder="Kaynak" options={[["instantly", "Instantly"], ["csv", "CSV"], ["xlsx", "XLSX"], ["apollo", "Apollo / LeadMash"], ["prospeo", "Prospeo"], ["manual", "Manuel"]].map(([value, label]) => ({ value, label }))} />
          <FilterSelect param="research" placeholder="Araştırma" options={[["pending", "Bekliyor"], ["queued", "Sırada"], ["completed", "Tamamlandı"], ["incomplete", "Eksik"], ["failed", "Başarısız"]].map(([value, label]) => ({ value, label }))} />
          <FilterSelect param="reply" placeholder="Yanıt" options={[{ value: "none", label: "Yanıt yok" }, { value: "replied", label: "Yanıtladı" }]} />
          <div className="ml-auto"><ColumnToggle tableId="leads-table" columns={[["email", "E-posta"], ["company", "Firma"], ["score", "Skor"], ["research", "Araştırma"], ["perso", "Kişiselleştirme"], ["reply", "Yanıt"], ["last", "Son temas"], ["source", "Kaynak"]].map(([key, label]) => ({ key, label }))} /></div>
        </div>
        <PendingArea>
          {error ? <div className="p-6 text-sm text-destructive">Liste yüklenemedi: {error.message}</div>
            : rows.length === 0 ? <div className="p-6"><Empty title={filtered ? "Filtreye uyan lead yok" : "Henüz lead yok"}>{filtered ? "Filtreleri temizleyip tekrar dene." : "Instantly senkronizasyonu veya LeadMash içe aktarımı ile lead ekleyebilirsin."}</Empty></div>
            : <div className="overflow-x-auto"><LeadTable rows={rows} initialOpen={sp.open} /></div>}
          <Pagination page={page} size={size} total={count ?? null} label="Sayfa başına" />
        </PendingArea>
      </Card>
    </ListProvider>
  );
}
