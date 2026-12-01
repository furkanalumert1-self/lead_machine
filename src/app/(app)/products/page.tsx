import { requireSession } from "@/lib/session";
import { PageHeader, Card, CardHeader, CardTitle, CardContent, Button, Select, Input, Label } from "@/components/ui";
import { saveProductScoring, createProduct } from "../actions";

export const dynamic = "force-dynamic";
const W = ["icp_fit", "buying_signals", "product_relevance", "contact_quality", "research_confidence"];

export default async function Products() {
  const { sb, workspaceId } = await requireSession();
  const { data: products } = await sb.from("products").select("*").eq("workspace_id", workspaceId).order("created_at");
  return (
    <div className="space-y-4">
      <div id="scoring" /><PageHeader title="Products & Settings" description="Lead skorlama ağırlıkları ve A/B/C eşikleri burada. Her ürünün araştırma profili, skor ağırlıkları, segment eşikleri ve kişiselleştirme değişkenleri bağımsızdır." />
      {(products ?? []).map((p) => { const cfg = p.scoring_config as { weights: Record<string, number>; segments: { A: number; B: number } }; return (
        <Card key={p.id}><CardHeader><CardTitle>{p.name} <span className="text-xs font-normal text-muted-foreground">profil: {p.research_profile} · {p.description}</span></CardTitle></CardHeader><CardContent>
          <form action={saveProductScoring} className="grid gap-3 md:grid-cols-7">
            <input type="hidden" name="id" value={p.id} />
            {W.map((w) => <div key={w}><Label>{w}</Label><Input name={`w:${w}`} type="number" defaultValue={cfg.weights[w]} /></div>)}
            <div><Label>A eşiği</Label><Input name="seg_a" type="number" defaultValue={cfg.segments.A} /></div>
            <div><Label>B eşiği</Label><Input name="seg_b" type="number" defaultValue={cfg.segments.B} /></div>
            <div className="md:col-span-5"><Label>Kişiselleştirme değişkenleri (zorunlu, büyük/küçük harf korunur)</Label><Input name="variables" defaultValue={(p.personalization_variables ?? []).join(", ")} /></div>
            <Button>Kaydet</Button>
          </form>
        </CardContent></Card>); })}
      <Card><CardHeader><CardTitle>Yeni ürün</CardTitle></CardHeader><CardContent>
        <form action={createProduct} className="flex flex-wrap items-end gap-2">
          <div><Label>Ad</Label><Input name="name" required /></div>
          <div><Label>Araştırma profili</Label><Select name="research_profile"><option value="generic">generic</option><option value="ecommerce">ecommerce</option><option value="export">export</option><option value="geo">geo</option></Select></div>
          <div><Label>Açıklama</Label><Input name="description" /></div><Button>Oluştur</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}
