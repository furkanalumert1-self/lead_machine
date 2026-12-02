import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Table, Th, Td, StatusBadge, Button, Select, Tabs } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { retryJob, cancelJob } from "../actions";

export const dynamic = "force-dynamic";

export default async function Jobs({ searchParams }: { searchParams: Promise<{ tab?: string; status?: string; job?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === "logs" ? "logs" : sp.tab === "audit" ? "audit" : "jobs";
  const { sb, workspaceId } = await requireSession();
  return (
    <div className="space-y-4">
      <PageHeader title="İş Geçmişi ve Loglar" description="Kalıcı iş kuyruğu: retry (üstel bekleme), checkpoint ile devam, dead-letter. Denetim kaydı (audit log) değiştirilemez." />
      <Tabs base="/jobs" active={tab} tabs={[{ key: "jobs", label: "İşler" }, { key: "logs", label: "Loglar" }, { key: "audit", label: "Denetim kaydı" }]} />
      {tab === "jobs" && <JobList status={sp.status} ws={workspaceId} />}
      {tab === "logs" && <Logs ws={workspaceId} job={sp.job} />}
      {tab === "audit" && <Audit ws={workspaceId} />}
    </div>
  );
  async function JobList({ status, ws }: { status?: string; ws: string }) {
    let q = sb.from("jobs").select("*").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(200);
    if (status) q = q.eq("status", status);
    const { data } = await q;
    return (
      <Card><CardContent className="p-3">
        <Form action="/jobs" className="mb-2 flex gap-2"><Select name="status" defaultValue={status ?? ""}><option value="">Tüm durumlar</option>{["queued", "running", "succeeded", "failed", "dead", "cancelled"].map((s) => <option key={s}>{s}</option>)}</Select><Button size="sm" variant="outline">Filtrele</Button></Form>
        <Table><thead><tr><Th>Tür</Th><Th>Durum</Th><Th>Deneme</Th><Th>Oluşturma</Th><Th>Çalışma zamanı</Th><Th>Bitiş</Th><Th>Hata / sonuç</Th><Th></Th></tr></thead><tbody>{(data ?? []).map((j) => (
          <tr key={j.id}><Td className="font-mono text-xs"><Link className="hover:underline" href={`/jobs?tab=logs&job=${j.id}`}>{j.type}</Link></Td><Td><StatusBadge status={j.status} /></Td><Td>{j.attempts}/{j.max_attempts}</Td><Td className="text-xs">{fmtDate(j.created_at)}</Td><Td className="text-xs">{fmtDate(j.run_after)}</Td><Td className="text-xs">{fmtDate(j.finished_at)}</Td>
            <Td className="max-w-md truncate text-xs" title={j.last_error ?? JSON.stringify(j.result)}>{j.last_error ? <span className="text-red-600">{j.last_error}</span> : JSON.stringify(j.result ?? "")}</Td>
            <Td>{["failed", "dead", "cancelled"].includes(j.status) && <form action={retryJob}><input type="hidden" name="id" value={j.id} /><Button size="sm" variant="ghost">Tekrar dene</Button></form>}
              {j.status === "queued" && <form action={cancelJob}><input type="hidden" name="id" value={j.id} /><Button size="sm" variant="ghost">İptal</Button></form>}</Td></tr>))}</tbody></Table>
      </CardContent></Card>);
  }
  async function Logs({ ws, job }: { ws: string; job?: string }) {
    let q = sb.from("job_logs").select("*").eq("workspace_id", ws).order("id", { ascending: false }).limit(300);
    if (job) q = q.eq("job_id", job);
    const { data } = await q;
    return <Card><CardHeader><CardTitle>{job ? `İş ${job}` : "Son loglar"}</CardTitle></CardHeader><CardContent><Table><tbody>{(data ?? []).map((l) => <tr key={l.id}><Td className="text-xs">{fmtDate(l.created_at)}</Td><Td><StatusBadge status={l.level === "error" ? "error" : l.level === "warn" ? "pending" : "ok"} /></Td><Td className="text-xs">{l.message}</Td></tr>)}</tbody></Table></CardContent></Card>;
  }
  async function Audit({ ws }: { ws: string }) {
    const { data } = await sb.from("audit_logs").select("*").eq("workspace_id", ws).order("id", { ascending: false }).limit(300);
    return <Card><CardContent className="p-3"><Table><thead><tr><Th>Zaman</Th><Th>Aktör</Th><Th>Eylem</Th><Th>Detay</Th></tr></thead><tbody>{(data ?? []).map((a) => <tr key={a.id}><Td className="text-xs">{fmtDate(a.created_at)}</Td><Td className="text-xs">{a.actor_kind}</Td><Td className="font-mono text-xs">{a.action}</Td><Td className="max-w-lg truncate text-xs">{JSON.stringify(a.details)}</Td></tr>)}</tbody></Table></CardContent></Card>;
  }
}
