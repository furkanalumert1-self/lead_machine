import { requireSession } from "@/lib/session";
import { isConfigured, env } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, StatusBadge, Notice, Table, Th, Td } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { startInstantlySync, testInstantly, registerInstantlyWebhook } from "../actions";

export const dynamic = "force-dynamic";

const PROVIDERS = [
  { key: "instantly", name: "Instantly API V2", env: "INSTANTLY_API_KEY", where: "Instantly → Settings → Integrations → API Keys (scopes: campaigns, leads, emails, webhooks)", phase: 1 },
  { key: "apify", name: "Apify", env: "APIFY_TOKEN", where: "console.apify.com → Settings → API & Integrations → Personal API token", phase: 3 },
  { key: "llm", name: "LLM (Anthropic / OpenAI)", env: "LLM_PROVIDER + ANTHROPIC_API_KEY / OPENAI_API_KEY", where: "console.anthropic.com → API Keys", phase: 2 },
  { key: "apollo", name: "Apollo", env: "APOLLO_API_KEY", where: "app.apollo.io → Settings → Integrations → API", phase: 4 },
  { key: "prospeo", name: "Prospeo", env: "PROSPEO_API_KEY", where: "app.prospeo.io/api", phase: 4 },
  { key: "leadmash", name: "Leadmash", env: "LEADMASH_API_KEY", where: "Public API dokümantasyonu bulunamadı — CSV/XLSX import kullanın", phase: 4 },
] as const;

export default async function Integrations() {
  const { sb, workspaceId } = await requireSession();
  const { data: conns } = await sb.from("integration_connections").select("*").eq("workspace_id", workspaceId);
  const { data: cps } = await sb.from("sync_checkpoints").select("*").eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).limit(15);
  const inst = conns?.find((c) => c.provider === "instantly");
  return (
    <div className="space-y-6">
      <PageHeader title="Integration Settings" description="API anahtarları yalnızca sunucu ortam değişkenlerinde tutulur; bu sayfa hiçbir anahtarı göstermez." />
      <div className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((p) => {
          const configured = isConfigured(p.key as never);
          const conn = conns?.find((c) => c.provider === p.key);
          return (
            <Card key={p.key}>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>{p.name}</CardTitle>
                <StatusBadge status={!configured ? "not_connected" : conn?.status === "error" ? "error" : conn?.status ?? "connected"} />
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="text-xs text-muted-foreground">Env: <code>{p.env}</code> · Faz {p.phase}</div>
                <div className="text-xs text-muted-foreground">Nereden alınır: {p.where}</div>
                {conn?.last_error && <Notice tone="red">{conn.last_error}</Notice>}
                {conn?.last_checked_at && <div className="text-xs">Son kontrol: {fmtDate(conn.last_checked_at)}</div>}
                {p.key === "instantly" && configured && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <form action={testInstantly}><Button size="sm" variant="outline">Bağlantıyı test et</Button></form>
                    <form action={startInstantlySync}><Button size="sm">Tüm kampanyaları senkronize et</Button></form>
                    <form action={registerInstantlyWebhook}><Button size="sm" variant="outline" disabled={!env.instantlyWebhookSecret || !env.appUrl}>Webhook kaydet</Button></form>
                  </div>
                )}
                {p.key === "instantly" && configured && (!env.instantlyWebhookSecret || !env.appUrl) && <div className="text-xs text-muted-foreground">Webhook için INSTANTLY_WEBHOOK_SECRET ve APP_URL gerekli.</div>}
                {p.key === "instantly" && (inst?.settings as { webhook?: { id: string } })?.webhook && <div className="text-xs">Webhook kayıtlı: {(inst!.settings as { webhook: { id: string } }).webhook.id}</div>}
              </CardContent>
            </Card>
          );
        })}
      </div>
      <Card>
        <CardHeader><CardTitle>Senkronizasyon checkpoint&apos;leri</CardTitle></CardHeader>
        <CardContent>
          {!cps?.length ? <div className="text-sm text-muted-foreground">Henüz senkronizasyon yok.</div> : (
            <Table><thead><tr><Th>Scope</Th><Th>Durum</Th><Th>İşlenen</Th><Th>Cursor</Th><Th>Güncellendi</Th><Th>Hata</Th></tr></thead>
              <tbody>{cps.map((c) => <tr key={c.id}><Td>{c.scope}</Td><Td><StatusBadge status={c.status} /></Td><Td>{c.items_processed}</Td><Td className="max-w-40 truncate font-mono text-xs">{c.cursor ?? "—"}</Td><Td>{fmtDate(c.updated_at)}</Td><Td className="max-w-xs truncate text-xs text-red-600">{c.last_error}</Td></tr>)}</tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
