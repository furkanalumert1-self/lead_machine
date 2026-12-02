import Form from "next/form";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isConfigured } from "@/lib/env";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Textarea, Table, Th, Td, StatusBadge, Notice, Badge } from "@/components/ui";
import { buildLeadPayloads, previewEmail } from "@/lib/push";
import { qcSample } from "@/lib/qc";
import { suppressionFreshnessProblem } from "@/lib/sync/freshness";
import { createPush, approvePush, createInstantlyCampaign, saveAudience } from "../actions";
import { Stepper, LeadScore } from "@/components/app/blocks";

const STEPS = ["Ürün", "Hedef kampanya", "Lead seçimi", "Değişken eşleştirme", "Önizleme ve QC", "Suppression kontrolü", "Açık onay", "Aktarım sonucu"].map((label) => ({ label }));

export const dynamic = "force-dynamic";

export default async function Builder({ searchParams }: { searchParams: Promise<{ push?: string; product?: string; campaign?: string; min?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name, personalization_variables").eq("workspace_id", workspaceId);
  const productId = sp.product ?? products?.[0]?.id;
  const product = products?.find((p) => p.id === productId);
  const { data: campaigns } = await sb.from("campaigns").select("id, name, status, personalization_variables").eq("workspace_id", workspaceId).eq("remote_state", "present").order("created_at", { ascending: false });
  if (sp.push) return <PushView id={sp.push} />;

  const minScore = Number(sp.min ?? 0);
  const { data: approved } = await sb.from("review_queue").select("contact_id, contacts(full_name, primary_email, lead_score, company_id, companies(brand_name, domain))").eq("workspace_id", workspaceId).eq("product_id", productId).eq("bucket", "approved").limit(2000);
  const rows = (approved ?? []).map((r) => ({ id: r.contact_id, c: r.contacts as unknown as { full_name: string; primary_email: string; lead_score: number; company_id: string; companies: { brand_name: string; domain: string } | null } })).filter((r) => (r.c?.lead_score ?? 0) >= minScore);
  // account-level outreach rule: by default 1 contact per company per push
  const seen = new Map<string, number>();
  const target = campaigns?.find((c) => c.id === sp.campaign);
  const { data: pushes } = await sb.from("campaign_pushes").select("id, status, created_at, contact_ids, campaigns(name)").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(20);
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Kampanya hazırlığı" title="Kampanya Oluşturucu" actions={<Link href="/builder/transfers"><Button size="sm" variant="outline">Aktarım geçmişi</Button></Link>} description="Onaylanan leadleri mevcut bir Instantly kampanyasına ekleyin, yeni kampanya oluşturun (başlatılmaz), CSV indirin veya hazır kitle olarak kaydedin. Lead ekleme ve kampanyayı başlatma ayrı işlemlerdir; uygulama hiçbir kampanyayı başlatmaz." />
      <Stepper steps={STEPS} current={!productId ? 0 : !sp.campaign ? 1 : 2} />
      {!isConfigured("instantly") && <Notice>Instantly bağlı değil; yalnızca CSV dışa aktarımı kullanılabilir.</Notice>}
      <Card><CardContent className="p-3"><Form action="/builder" className="flex flex-wrap items-end gap-2">
        <div><Label>Ürün</Label><Select name="product" defaultValue={productId}>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
        <div><Label>Hedef kampanya</Label><Select name="campaign" defaultValue={sp.campaign ?? ""}><option value="">Seçin</option>{campaigns?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}</Select></div>
        <div><Label>Min skor</Label><Input name="min" type="number" defaultValue={sp.min ?? ""} className="w-24" /></div>
        <Button variant="outline">Uygula</Button>
        <a className="ml-auto" href={`/api/export/csv?product=${productId}&min=${minScore}`}><Button type="button" variant="outline">CSV indir (onaylılar)</Button></a>
      </Form></CardContent></Card>
      {target && <Notice tone="blue">Kampanya değişkenleri: {(target.personalization_variables ?? []).map((v: string) => `{{${v}}}`).join(" ") || "yok"}. Ürün değişkenleri: {(product?.personalization_variables ?? []).join(", ")}. Değişken adları büyük/küçük harf korunarak aktarılır.</Notice>}
      <Card><CardHeader><CardTitle>Onaylı leadler ({rows.length.toLocaleString("tr-TR")})</CardTitle></CardHeader><CardContent>
        <form action={createPush} className="space-y-3">
          <input type="hidden" name="campaign_id" value={sp.campaign ?? ""} /><input type="hidden" name="mode" value="existing_campaign" />
          <div><Label>Değişken eşleştirme (Instantly adı = bizim değişken, virgülle; boş = aynı adlar)</Label><Input name="mapping" placeholder="marka=marka, gozlem_1=gozlem_1" /></div>
          {!rows.length ? <p className="py-6 text-center text-sm text-muted-foreground">Bu ürün için onaylı lead yok. <Link className="text-primary hover:underline" href="/review">Onay kuyruğuna git →</Link></p> : <div className="max-h-[480px] overflow-auto rounded-[12px] border border-border"><Table><thead className="sticky top-0 bg-card"><tr><Th></Th><Th>Lead</Th><Th>Firma</Th><Th>Skor</Th></tr></thead><tbody>{rows.map((r) => {
            const n = (seen.get(r.c?.company_id) ?? 0) + 1; seen.set(r.c?.company_id, n);
            return <tr key={r.id}><Td><input type="checkbox" name="contact" value={r.id} defaultChecked={n === 1} /></Td><Td>{r.c?.full_name}<div className="text-xs text-muted-foreground">{r.c?.primary_email}</div></Td><Td className="text-xs">{r.c?.companies?.brand_name ?? r.c?.companies?.domain} {n > 1 && <Badge tone="amber">aynı firmadan {n}. kişi</Badge>}</Td><Td><LeadScore score={r.c?.lead_score} /></Td></tr>;
          })}</tbody></Table></div>}
          <div className="flex gap-2"><Button variant="gradient" disabled={!sp.campaign || !rows.length}>Aktarım taslağı oluştur ve önizle</Button></div>
          {!sp.campaign && <p className="text-xs text-muted-foreground">Önce hedef kampanya seçin.</p>}
        </form>
        <form action={saveAudience} className="mt-4 flex items-end gap-2 border-t border-border pt-3">
          <input type="hidden" name="product_id" value={productId} />{rows.map((r) => <input key={r.id} type="hidden" name="contact" value={r.id} />)}
          <div><Label>Kampanyaya hazır kitle olarak kaydet</Label><Input name="name" placeholder="Kitle adı" /></div><Button variant="outline" successText="Kitle kaydedildi">Kaydet</Button>
        </form>
      </CardContent></Card>
      <Card id="transfers"><CardHeader><CardTitle>Instantly aktarımları</CardTitle></CardHeader><CardContent>
        {!pushes?.length ? <div className="text-sm text-muted-foreground">Henüz aktarım yok.</div> : (
          <table className="w-full text-sm"><tbody>{pushes.map((p) => <tr key={p.id} className="border-b border-border"><td className="py-1"><Link className="hover:underline" href={`/builder?push=${p.id}`}>{(p.campaigns as unknown as { name: string } | null)?.name ?? "—"}</Link></td><td><StatusBadge status={p.status} /></td><td className="text-xs">{p.contact_ids.length} lead</td><td className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleString("tr-TR")}</td></tr>)}</tbody></table>)}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Yeni Instantly kampanyası oluştur (başlatılmaz)</CardTitle></CardHeader><CardContent>
        <form action={createInstantlyCampaign} className="grid gap-3 md:grid-cols-2">
          <input type="hidden" name="product_id" value={productId} />
          <div><Label>Ad</Label><Input name="name" required /></div>
          <div className="flex gap-2"><div><Label>Saat</Label><div className="flex gap-1"><Input name="from" defaultValue="09:00" /><Input name="to" defaultValue="17:00" /></div></div><div><Label>Zaman dilimi</Label><Input name="timezone" defaultValue="Europe/Istanbul" /></div></div>
          <div className="md:col-span-2"><Label>Konu</Label><Input name="subject" placeholder="{{marka}} için kısa bir fikir" /></div>
          <div className="md:col-span-2"><Label>Gövde (değişkenler: {"{{firstName}} {{marka}} {{gozlem_1}} {{gozlem_2}}"})</Label><Textarea name="body" rows={6} /></div>
          <p className="text-xs text-muted-foreground md:col-span-2">Mail şablonları otomatik değiştirilmez. Kampanya Instantly&apos;de oluşturulur; gönderici hesap ve başlatma işlemleri Instantly üzerinden sizin tarafınızdan yapılır.</p>
          <Button disabled={!isConfigured("instantly")} successText="Kampanya Instantly'de taslak olarak oluşturuldu">Kampanyayı oluştur</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}

async function PushView({ id }: { id: string }) {
  const { sb, workspaceId } = await requireSession();
  const { data: push } = await sb.from("campaign_pushes").select("*, campaigns(id, name, status, personalization_variables)").eq("id", id).single();
  if (!push) return <Notice tone="red">Aktarım bulunamadı.</Notice>;
  const camp = push.campaigns as { id: string; name: string; status: string; personalization_variables: string[] } | null;
  const campActive = ["active", "running_subsequences"].includes(camp?.status ?? "");
  const freshness = push.status === "pending_approval" ? await suppressionFreshnessProblem(sb, workspaceId) : null;
  const required = (camp?.personalization_variables ?? []).filter((v) => !["firstName", "lastName", "companyName", "email", "website", "jobTitle", "sendingAccountFirstName", "accountSignature", "unsubscribe"].includes(v));
  const { leads, blocked } = await buildLeadPayloads(sb, workspaceId, push.contact_ids, push.variable_mapping ?? {}, required);
  const { data: seq } = await sb.from("campaign_sequences").select("subject, body, step_index").eq("campaign_id", camp?.id).eq("is_current", true).eq("variant_index", 0).order("step_index");
  const first = seq?.[0];
  const previews = leads.map((l) => ({ l, p: first ? previewEmail(first.subject ?? "", first.body ?? "", l) : null }));
  const withMissing = previews.filter((x) => x.p?.missing.length);
  const sample = qcSample(previews, 20, id.charCodeAt(0) * 7919);
  const canApprove = push.status === "pending_approval" && !withMissing.length && leads.length > 0;
  const stepIdx = push.status === "pending_approval" ? (withMissing.length || blocked.length ? 4 : freshness ? 5 : 6) : push.status === "completed" || push.status === "failed" ? 8 : 7;
  return (
    <div className="space-y-4">
      <Stepper steps={STEPS} current={stepIdx} />
      <PageHeader title={`Aktarım: ${camp?.name}`} description={<span>Durum <StatusBadge status={push.status} /> · {push.contact_ids.length} seçili · {leads.length} hazır · {blocked.length} eksik değişken nedeniyle engellendi</span>} actions={<Link href="/builder"><Button variant="outline" size="sm">← Geri</Button></Link>} />
      {blocked.length > 0 && <Notice tone="red">{blocked.length} lead eksik değişken nedeniyle aktarılmayacak: {blocked.slice(0, 5).map((b) => b.missing.join("/")).join(", ")}…</Notice>}
      {withMissing.length > 0 && <Notice tone="red">Önizlemede çözülemeyen değişkenler var ({[...new Set(withMissing.flatMap((x) => x.p!.missing))].join(", ")}). Aktarım engellendi.</Notice>}
      {push.result && Object.keys(push.result).length > 0 && <Card><CardHeader><CardTitle>Sonuç</CardTitle></CardHeader><CardContent><pre className="overflow-x-auto text-xs">{JSON.stringify(push.result, null, 2)}</pre></CardContent></Card>}
      <Card><CardHeader><CardTitle>Rastgele 20 leadlik kalite kontrol örneği (gerçek değerlerle mail önizleme)</CardTitle></CardHeader><CardContent className="space-y-3">
        {!first && <Notice>Kampanyanın sekansı arşivde yok; önizleme yalnızca değişkenleri gösterir.</Notice>}
        {sample.map(({ l, p }) => (
          <div key={l.contactId} className="rounded-lg border border-border p-3 text-sm">
            <div className="text-xs text-muted-foreground">{l.email} · {l.company_name}</div>
            {p ? <><div className="font-medium">{p.subject}</div><div className="mt-1 whitespace-pre-wrap text-muted-foreground">{p.body.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")}</div>{p.missing.length > 0 && <Badge tone="red">eksik: {p.missing.join(", ")}</Badge>}</>
              : <pre className="text-xs">{JSON.stringify(l.custom_variables, null, 1)}</pre>}
          </div>))}
      </CardContent></Card>
      {push.status === "pending_approval" && (
        <Card className="border-primary"><CardHeader><CardTitle>Açık onay</CardTitle></CardHeader><CardContent>
          <p className="mb-2 text-sm">Aktarımdan hemen önce son duplicate, suppression ve idempotency kontrolleri tekrar çalışır. Leadler kampanyaya <b>eklenir</b>; kampanya <b>başlatılmaz</b>.</p>
          {campActive && <Notice tone="red">Hedef kampanya şu an AKTİF. Leadler eklendiği anda Instantly mail göndermeye başlayabilir.</Notice>}
          {freshness && <Notice tone="red">{freshness}</Notice>}
          <form action={approvePush} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={push.id} /><Input name="confirm" placeholder="ONAYLIYORUM yazın" className="max-w-xs" />
            {campActive && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="active_ack" /> Aktif kampanyaya eklemeyi ve olası gönderimi onaylıyorum</label>}
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="verify" defaultChecked /> Instantly import sırasında e-postaları doğrulasın (verify_leads_on_import — Instantly kredisi kullanabilir)</label>
            <Button variant="gradient" disabled={!canApprove || !!freshness}>Leadleri Instantly&apos;ye ekle</Button></form>
        </CardContent></Card>
      )}
    </div>
  );
}
