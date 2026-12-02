import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, Badge, Stat } from "@/components/ui";
import { usd } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function Usage() {
  const { sb, workspaceId } = await requireSession();
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const { data: rows } = await sb.from("api_usage").select("provider, operation, units, credits, cost_usd, cost_is_estimate, created_at").eq("workspace_id", workspaceId).gte("created_at", monthStart.toISOString()).limit(50000);
  const { data: budgets } = await sb.from("budgets").select("*").eq("workspace_id", workspaceId);
  const agg = new Map<string, { req: number; cost: number; credits: number; est: boolean; today: number }>();
  for (const r of rows ?? []) {
    const k = r.provider;
    const e = agg.get(k) ?? { req: 0, cost: 0, credits: 0, est: false, today: 0 };
    e.req += Number(r.units ?? 1); e.cost += Number(r.cost_usd); e.credits += Number(r.credits ?? 0); e.est ||= r.cost_is_estimate;
    if (r.created_at >= dayStart.toISOString()) e.today += Number(r.cost_usd);
    agg.set(k, e);
  }
  const total = [...agg.values()].reduce((a, e) => a + e.cost, 0);
  const { count: researched } = await sb.from("companies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("research_status", "completed").gte("last_researched_at", monthStart.toISOString());
  const { count: qualified } = await sb.from("review_queue").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).in("bucket", ["ready_for_approval", "approved"]).gte("updated_at", monthStart.toISOString());
  const apify = agg.get("apify")?.cost ?? 0;
  return (
    <div className="space-y-4">
      <PageHeader title="API Kullanımı ve Maliyet" description="Bu ay. Instantly API istekleri ücretsizdir (aboneliğinize dahil) ancak sayılır. Apollo URL Builder ve LeadMash importu API maliyeti oluşturmaz." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Toplam maliyet (bu ay)" value={usd(total)} />
        <Stat label="Araştırılan firma başına (Apify)" value={researched ? usd(apify / researched) : "—"} hint={`${researched ?? 0} firma`} />
        <Stat label="Nitelikli lead başına" value={qualified ? usd(total / qualified) : "—"} hint={`${qualified ?? 0} lead`} />
        <Stat label="Arka plan altyapısı" value="$0" hint="Supabase pg_cron + Vercel (mevcut planlar)" />
      </div>
      <Card><CardHeader><CardTitle>Sağlayıcı bazında</CardTitle></CardHeader><CardContent>
        <Table><thead><tr><Th>Sağlayıcı</Th><Th>İstek / birim</Th><Th>Kredi</Th><Th>Bugün</Th><Th>Bu ay</Th><Th>Günlük limit</Th><Th>Aylık limit</Th></tr></thead><tbody>
          {["instantly", "apify", "llm", "email_verifier", "apollo", "prospeo"].map((p) => { const e = agg.get(p); const b = budgets?.find((x) => x.provider === p); return (
            <tr key={p}><Td>{p}{e?.est && <Badge className="ml-1">tahmini içerir</Badge>}</Td><Td>{e?.req ?? 0}</Td><Td>{e?.credits ?? 0}</Td><Td>{usd(e?.today ?? 0)}</Td><Td>{usd(e?.cost ?? 0)}</Td><Td>{b?.daily_limit_usd != null ? usd(Number(b.daily_limit_usd)) : "—"}</Td><Td>{b?.monthly_limit_usd != null ? usd(Number(b.monthly_limit_usd)) : "—"}</Td></tr>); })}
        </tbody></Table>
        <p className="mt-2 text-xs text-muted-foreground">E-posta doğrulama sağlayıcısı bağlı değil; doğrulama statüleri LeadMash/Apollo dosyasından ve Instantly&apos;den gelir. Bütçe limitlerini Otomasyonlar sayfasından ayarlayın.</p>
      </CardContent></Card>
    </div>
  );
}
