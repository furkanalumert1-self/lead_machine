import { notFound } from "next/navigation";
import { Suspense } from "react";
import { dict } from "@/lib/i18n/dict";
import { getTheme } from "@/lib/i18n";
import { AppShell } from "@/components/app/shell";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Notice, Empty, Badge, StatusBadge } from "@/components/ui";
import { KpiCard, Stepper, Checklist, PipelineStages } from "@/components/app/blocks";
import { ListProvider, PendingArea, SearchInput, FilterSelect, Pagination } from "@/components/app/table-tools";
import { LeadTable } from "@/components/app/lead-table";
import { Users, Building2, Send, MessageSquareReply, ThumbsUp, CalendarCheck } from "lucide-react";
import { setLanguage, signOut, setProduct } from "../(app)/actions";

export const dynamic = "force-dynamic";

/**
 * Design-system preview for responsive/visual regression screenshots. Only reachable when UI_PREVIEW=1 (never in production);
 * every value here is an obvious placeholder, nothing is read from or written to the database.
 */
export default async function UiPreview() {
  if (process.env.UI_PREVIEW !== "1") notFound();
  const theme = await getTheme();
  const L = dict.tr;
  const sample = [1, 2, 3].map((i) => ({
    id: `00000000-0000-0000-0000-00000000000${i}`, name: `Örnek Kişi ${i}`, job_title: "Önizleme pozisyonu", email: `ornek${i}@example.com`, lead_score: [86, 62, 31][i - 1], segment: ["A", "B", "C"][i - 1],
    research_status: ["completed", "in_progress", "failed"][i - 1], personalization_status: ["approved", "pending", "requires_review"][i - 1], reply_status: "none", last_contacted_at: null, lead_source: "csv",
    company: { id: "x", name: `Örnek Firma ${i}`, sub: "Önizleme · TR" },
  }));
  return (
    <Suspense>
      <AppShell labels={L} email="onizleme@example.com" products={[]} product={null} locale="tr" theme={theme} unread={0} actions={{ setLanguage, signOut, setProduct }}>
        <PageHeader eyebrow="Önizleme" title="Tasarım sistemi önizlemesi" description="Yalnızca UI_PREVIEW=1 ile açılır; değerler yer tutucudur." actions={<><Button variant="outline">İkincil</Button><Button variant="gradient">Birincil aksiyon</Button></>} />
        <Stepper steps={["Dosya", "Eşleştirme", "İçe aktarma", "Sonuç"].map((label) => ({ label }))} current={1} />
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[[Users, "Lead"], [Building2, "Firma"], [Send, "İletişim"], [MessageSquareReply, "Yanıt"], [ThumbsUp, "Olumlu"], [CalendarCheck, "Toplantı"]].map(([I, l]) => <KpiCard key={l as string} icon={I as typeof Users} label={l as string} value="0" hint="Yer tutucu" />)}
        </div>
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <Checklist title="Başlangıç" steps={[{ label: "Instantly bağla", done: true, href: "#" }, { label: "İlk senkronizasyon", done: false, href: "#" }, { label: "Apollo URL oluştur", done: false, href: "#" }]} />
          <PipelineStages title="Satış hunisi" stages={["Yeni", "İletişim", "Yanıt", "İlgili", "Toplantı"].map((label) => ({ label, count: 0, href: "#" }))} />
        </div>
        <div className="mb-4 space-y-2"><Notice tone="blue">Bilgi bildirimi</Notice><Notice>Uyarı bildirimi</Notice><Notice tone="red">Hata bildirimi</Notice></div>
        <div className="mb-4 flex flex-wrap gap-2">{["completed", "running", "pending", "failed", "requires_review", "not_connected"].map((s) => <StatusBadge key={s} status={s} />)}<Badge tone="teal">Rozet</Badge></div>
        <ListProvider><Card className="mb-4 overflow-visible">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3"><SearchInput placeholder="Ara" /><FilterSelect param="s" placeholder="Segment" options={[{ value: "A", label: "A" }]} /></div>
          <PendingArea><div className="overflow-x-auto"><LeadTable rows={sample} /></div><Pagination page={1} size={50} total={3} label="Sayfa başına" /></PendingArea>
        </Card></ListProvider>
        <Card><CardHeader><CardTitle>Boş durum</CardTitle></CardHeader><CardContent><Empty title="Henüz kayıt yok" action={<Button size="sm">Başlat</Button>}>Açıklama metni.</Empty></CardContent></Card>
      </AppShell>
    </Suspense>
  );
}
