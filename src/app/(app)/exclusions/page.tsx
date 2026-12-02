import Form from "next/form";
import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label, Textarea, Table, Th, Td, Badge, Notice } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { addExclusion, removeExclusion } from "../actions";

export const dynamic = "force-dynamic";
const REASONS = ["customer", "open_opportunity", "unsubscribe", "do_not_contact", "competitor", "hard_bounce", "blacklist", "cooldown", "closed_lost", "churned", "other"];

export default async function Exclusions({ searchParams }: { searchParams: Promise<{ q?: string; reason?: string }> }) {
  const sp = await searchParams;
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("id, name").eq("workspace_id", workspaceId);
  let q = sb.from("suppression_records").select("*, products(name)", { count: "exact" }).eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(300);
  if (sp.q) q = q.ilike("value", `%${sp.q}%`);
  if (sp.reason) q = q.eq("reason", sp.reason);
  const { data, count } = await q;
  return (
    <div className="space-y-4">
      <PageHeader title="Hariç Tutma Listeleri" description="E-posta, domain ve firma seviyesinde suppression. Unsubscribe, hard bounce ve do-not-contact kayıtları zorunludur; kullanıcı onayı bunları geçersiz kılamaz ve silinemez." />
      <Notice tone="blue">Closed-lost ve churned kayıtları için ürün bazlı ve süreli (cooldown) kurallar tanımlayabilirsiniz. Mevcut müşterilere farklı kampanya için yalnızca &quot;customer&quot; kaydını o ürün için tanımlamayarak açıkça izin verirsiniz.</Notice>
      <Card><CardHeader><CardTitle>Kayıt ekle</CardTitle></CardHeader><CardContent>
        <form action={addExclusion} className="grid gap-3 md:grid-cols-4">
          <div><Label>Seviye</Label><Select name="level" className="w-full"><option value="email">email</option><option value="domain">domain</option><option value="company">company (ID)</option></Select></div>
          <div><Label>Neden</Label><Select name="reason" className="w-full">{REASONS.map((r) => <option key={r}>{r}</option>)}</Select></div>
          <div><Label>Ürün (boş = tümü)</Label><Select name="product_id" className="w-full"><option value="">Tüm ürünler</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div><Label>Süre (gün, boş = kalıcı)</Label><Input name="expires_days" type="number" /></div>
          <div className="md:col-span-4"><Label>Değerler (satır veya virgülle)</Label><Textarea name="values" rows={3} /></div>
          <Button>Ekle</Button>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Kayıtlar ({count ?? 0})</CardTitle></CardHeader><CardContent>
        <Form action="/exclusions" className="mb-2 flex gap-2"><Input name="q" defaultValue={sp.q} placeholder="Ara" className="max-w-xs" /><Select name="reason" defaultValue={sp.reason ?? ""}><option value="">Tüm nedenler</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</Select><Button size="sm" variant="outline">Filtrele</Button></Form>
        <Table><thead><tr><Th>Değer</Th><Th>Seviye</Th><Th>Neden</Th><Th>Ürün</Th><Th>Bitiş</Th><Th>Kaynak</Th><Th>Tarih</Th><Th></Th></tr></thead><tbody>{(data ?? []).map((r) => (
          <tr key={r.id}><Td className="text-xs">{r.value}</Td><Td>{r.level}</Td><Td>{r.reason} {r.is_mandatory && <Badge tone="red">zorunlu</Badge>}</Td><Td className="text-xs">{(r.products as { name: string } | null)?.name ?? "tümü"}</Td><Td className="text-xs">{fmtDate(r.expires_at)}</Td><Td className="text-xs">{r.source}</Td><Td className="text-xs">{fmtDate(r.created_at)}</Td>
            <Td>{!r.is_mandatory && <form action={removeExclusion}><input type="hidden" name="id" value={r.id} /><Button size="sm" variant="ghost">Kaldır</Button></form>}</Td></tr>))}</tbody></Table>
      </CardContent></Card>
    </div>
  );
}
