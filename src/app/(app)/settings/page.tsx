import Link from "next/link";
import { Palette, Languages, Package, Plug, RefreshCw, Bell, Workflow, Coins, UserRound } from "lucide-react";
import { requireSession } from "@/lib/session";
import { getLocale, getTheme } from "@/lib/i18n";
import { PageHeader, Card, Button, Tabs, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { setLanguage, setTheme, markNotificationsRead } from "../actions";

export const dynamic = "force-dynamic";
const TABS = [
  ["general", "Genel", UserRound], ["appearance", "Görünüm", Palette], ["language", "Dil", Languages], ["products", "Ürünler", Package],
  ["integrations", "Entegrasyonlar", Plug], ["sync", "Senkronizasyon", RefreshCw], ["notifications", "Bildirimler", Bell], ["automations", "Otomasyonlar", Workflow], ["usage", "API Kullanımı", Coins],
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab ?? "general";
  const { sb, workspaceId, email } = await requireSession();
  const [locale, theme] = await Promise.all([getLocale(), getTheme()]);
  return (
    <div>
      <PageHeader title="Ayarlar" description="Hesap, görünüm, dil ve uygulama ayarları. API anahtarları güvenlik gereği burada gösterilmez; sunucu ortam değişkenlerinde tutulur." />
      <Tabs base="/settings" active={tab} tabs={TABS.map(([k, l]) => ({ key: k, label: l }))} />
      {tab === "general" && <Card className="max-w-2xl p-5 text-sm"><dl className="grid grid-cols-[160px_1fr] gap-y-2"><dt className="text-muted-foreground">E-posta</dt><dd>{email}</dd><dt className="text-muted-foreground">Workspace</dt><dd className="font-mono text-xs">{workspaceId}</dd><dt className="text-muted-foreground">Erişim</dt><dd>E-posta + şifre ile giriş (Supabase Auth)</dd></dl></Card>}
      {tab === "appearance" && (
        <Card className="max-w-2xl p-5"><div className="mb-3 text-sm font-medium">Tema</div>
          <form action={setTheme} className="flex flex-wrap gap-2">{(["light", "dark", "system"] as const).map((x) => (
            <Button key={x} name="theme" value={x} variant={theme === x ? "default" : "outline"} successText="Tema güncellendi">{x === "light" ? "Açık" : x === "dark" ? "Koyu" : "Sistem"}</Button>))}</form></Card>)}
      {tab === "language" && (
        <Card className="max-w-2xl p-5"><div className="mb-3 text-sm font-medium">Arayüz dili</div>
          <div className="flex gap-2">{(["tr", "en"] as const).map((l) => <form key={l} action={setLanguage}><input type="hidden" name="lang" value={l} /><Button variant={locale === l ? "default" : "outline"}>{l === "tr" ? "Türkçe" : "English"}</Button></form>)}</div></Card>)}
      {tab === "notifications" && <Notifications sb={sb} ws={workspaceId} />}
      {["products", "integrations", "sync", "automations", "usage"].includes(tab) && (
        <Card className="max-w-2xl p-5 text-sm">
          {tab === "products" && <LinkRow href="/products" title="Ürünler ve puanlama" desc="Ürün profilleri, A/B/C eşikleri, skor ağırlıkları ve kişiselleştirme değişkenleri." />}
          {tab === "integrations" && <LinkRow href="/integrations" title="Entegrasyonlar" desc="Instantly (API polling), Apify, LLM, Supabase ve LeadMash durumları." />}
          {tab === "sync" && <LinkRow href="/integrations#polling" title="Senkronizasyon aralıkları" desc="Polling sıklıkları, otomatik senkronizasyonu duraklatma, yeniden senkronizasyon." />}
          {tab === "automations" && <LinkRow href="/automations" title="Otomasyonlar" desc="Lead havuzu eşiği, haftalık hedef kitle önerileri ve bütçe limitleri." />}
          {tab === "usage" && <LinkRow href="/usage" title="API kullanımı ve maliyet" desc="Instantly istekleri, Apify ve LLM maliyetleri, nitelikli lead başına maliyet." />}
        </Card>)}
    </div>
  );
}
function LinkRow({ href, title, desc }: { href: string; title: string; desc: string }) {
  return <Link href={href} className="flex items-center justify-between gap-4 rounded-[12px] p-2 hover:bg-accent-bg"><div><div className="font-medium">{title}</div><div className="text-xs text-muted-foreground">{desc}</div></div><span className="text-accent-foreground">→</span></Link>;
}
async function Notifications({ sb, ws }: { sb: Awaited<ReturnType<typeof requireSession>>["sb"]; ws: string }) {
  const { data } = await sb.from("notifications").select("id, title, body, level, created_at, read_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(50);
  return (
    <Card className="max-w-3xl p-5">
      <div className="mb-3 flex items-center justify-between"><div className="text-sm font-medium">Uygulama içi bildirimler</div><form action={markNotificationsRead}><Button size="sm" variant="outline" successText="Okundu işaretlendi">Tümünü okundu işaretle</Button></form></div>
      {!data?.length ? <Notice tone="blue">Bildirim yok.</Notice> : <ul className="divide-y divide-border">{data.map((n) => <li key={n.id} className="py-2 text-sm"><span className={n.read_at ? "text-muted-foreground" : "font-medium"}>{n.title}</span>{n.body && <span className="text-muted-foreground"> — {n.body}</span>}<div className="text-[11px] text-muted-foreground">{fmtDate(n.created_at)}</div></li>)}</ul>}
    </Card>
  );
}
