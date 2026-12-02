"use client";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select, Textarea, Badge, Notice } from "@/components/ui";
import { ChevronLeft, ChevronRight, Copy, Check, ExternalLink, Wand2, SlidersHorizontal } from "lucide-react";
import { toast } from "@/components/app/toast-bus";
import { buildApolloUrl, assertValidApolloUrl, canonicalize, LEADMASH_URL } from "@/lib/apollo/url";
import { SENIORITIES, EMPLOYEE_RANGES, KEYWORD_FIELDS, VERIFIED_TECH_UIDS, POST_IMPORT_TECHNOLOGIES, type ApolloFilters, type FilterExplanation } from "@/lib/apollo/schema";
import { applyMarketRules, presetFilters, isTurkey, PRODUCT_PRESETS, TURKEY_CITIES, GLOBAL_MARKETS, withTurkishTitles, apolloSuitability, qualityWarnings, TR_COMPANY_NAME_WORDS } from "@/lib/apollo/presets";
import { suggestAiAction, suggestFromCampaignsAction, suggestFromReferencesAction, saveSearchAction, type SuggestResult } from "./actions";

type Product = { id: string; name: string; slug: string; description: string | null };
type Option = { id: string; label: string; hint?: string };
type Mode = "ai" | "manual" | "campaign" | "reference";

export type BuilderProps = {
  products: Product[];
  campaigns: Option[];
  companies: Option[];
  initial: {
    searchId: string | null; versionId: string | null; name: string; productId: string | null; filters: ApolloFilters; explain: FilterExplanation;
    mode: Mode; campaignIds: string[]; referenceIds: string[]; targetLeadCount: number | null; description: string; origin: string;
  };
};

function TagInput({ value, onChange, placeholder, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setText("");
  };
  const unused = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase())).slice(0, 12);
  return (
    <div>
      <div className="flex min-h-9 flex-wrap gap-1 rounded-md border border-border bg-background p-1.5">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs">
            {v}<button type="button" aria-label={`${v} kaldır`} className="text-muted-foreground hover:text-foreground" onClick={() => onChange(value.filter((x) => x !== v))}>×</button>
          </span>
        ))}
        <input className="min-w-28 flex-1 bg-transparent px-1 text-sm outline-none" value={text} placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { if (e.key === "," && /\d$/.test(text)) return; e.preventDefault(); add(text); } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1)); }}
          onBlur={() => text && add(text)} />
      </div>
      {!!unused.length && <div className="mt-1 flex flex-wrap gap-1">{unused.map((s) => <button type="button" key={s} onClick={() => onChange([...value, s])} className="rounded border border-dashed border-border px-1.5 text-[11px] text-muted-foreground hover:text-foreground">+ {s}</button>)}</div>}
    </div>
  );
}

function MultiCheck<T extends string>({ options, value, onChange, labels }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void; labels?: Record<string, string> }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = value.includes(o);
        return <button type="button" key={o} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
          className={`rounded-md border px-2 py-1 text-xs ${on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"}`}>{labels?.[o] ?? o}</button>;
      })}
    </div>
  );
}

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return <div className="space-y-1.5 border-t border-border pt-3 first:border-0 first:pt-0"><div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>{hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}{children}</div>;
}

export function ApolloBuilder({ products, campaigns, companies, initial }: BuilderProps) {
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [name, setName] = useState(initial.name);
  const [productId, setProductId] = useState(initial.productId ?? products[0]?.id ?? "");
  const [description, setDescription] = useState(initial.description);
  const [country, setCountry] = useState<string>(initial.filters.personLocations[0]?.split(",").pop()?.trim() ?? initial.filters.organizationLocations[0] ?? "");
  const [filters, setFilters] = useState<ApolloFilters>(initial.filters);
  const [explain, setExplain] = useState<FilterExplanation>(initial.explain);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [campaignIds, setCampaignIds] = useState<string[]>(initial.campaignIds);
  const [referenceIds, setReferenceIds] = useState<string[]>(initial.referenceIds);
  const [targetLeads, setTargetLeads] = useState<string>(initial.targetLeadCount ? String(initial.targetLeadCount) : "");
  const [insights, setInsights] = useState<unknown>(null);
  const [saved, setSaved] = useState<{ searchId: string; versionId: string; version: number } | null>(initial.searchId ? { searchId: initial.searchId, versionId: initial.versionId!, version: 0 } : null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [view, setView] = useState<"wizard" | "advanced">(initial.searchId ? "advanced" : "wizard");
  const [step, setStep] = useState(0);
  const show = (n: number) => view === "advanced" || step === n;
  const product = products.find((p) => p.id === productId);
  const preset = product ? PRODUCT_PRESETS[product.slug] : undefined;
  const turkey = isTurkey(filters);

  const set = <K extends keyof ApolloFilters>(k: K, v: ApolloFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const { url, error } = useMemo(() => {
    try { const u = buildApolloUrl(filters); assertValidApolloUrl(u); return { url: u, error: null as string | null }; }
    catch (e) { return { url: "", error: e instanceof Error ? e.message : String(e) }; }
  }, [filters]);

  const applyResult = (r: SuggestResult) => {
    if (!r.ok) { setMsg(r.error); return; }
    setFilters(r.filters); setExplain(r.explain); setWarnings(r.warnings); setInsights(r.insights ?? null);
    const c = r.filters.personLocations[0]?.split(",").pop()?.trim() ?? r.filters.organizationLocations[0];
    if (c) setCountry(c);
    setMsg(r.needsCountry ? "Ülke belirtilmedi — lütfen hedef ülkeyi seçin, sonra tekrar öneri isteyin." : `Öneri yüklendi (${r.method}). Tüm alanları düzenleyebilirsiniz.`);
  };

  const applyCountry = (c: string) => {
    setCountry(c);
    if (!c) return;
    const r = applyMarketRules({ ...filters, personLocations: filters.searchType === "people" ? [c] : [], organizationLocations: filters.searchType === "companies" ? [c] : filters.organizationLocations }, { ...explain });
    setFilters(r.filters); setExplain(r.explain);
  };

  const loadPreset = (sub?: string) => {
    if (!product) return;
    if (!country) { setMsg("Önce ülke seçin."); return; }
    const r = presetFilters(product.slug, country, { subSector: sub, searchType: filters.searchType });
    setFilters(r.filters); setExplain(r.explain); setMsg(`${product.name} preset'i yüklendi${sub ? ` (${sub})` : ""}.`);
  };

  const save = (asNewSearch: boolean) => start(async () => {
    const r = await saveSearchAction({
      searchId: asNewSearch ? null : saved?.searchId ?? null, name, productId: productId || null,
      origin: mode === "ai" ? "ai_guided" : mode === "campaign" ? "campaign_based" : mode === "reference" ? "reference_companies" : initial.origin || "manual",
      filters, explanation: explain, sourceCampaignIds: mode === "campaign" ? campaignIds : [], referenceCompanyIds: mode === "reference" ? referenceIds : [],
      targetLeadCount: targetLeads ? Number(targetLeads) : null,
    });
    if (!r.ok) { setMsg(r.error); return; }
    setSaved({ searchId: r.searchId, versionId: r.versionId, version: r.version });
    setMsg(`Kaydedildi: versiyon ${r.version}.`); toast(`Arama kaydedildi (v${r.version})`);
  });

  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setMsg("Kopyalanamadı; URL kutusundan seçip kopyalayın."); } };
  const suit = apolloSuitability(description, { turkey });
  const quality = useMemo(() => qualityWarnings(filters), [filters]);
  const explained = Object.entries(explain).filter(([, v]) => v);

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* LEFT: inputs */}
      <div className="space-y-4 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {view === "wizard" ? (
            <ol className="flex flex-wrap items-center gap-2" aria-label="Adımlar">{WIZARD.map((l, i) => (
              <li key={l} className="flex items-center gap-2">
                <button type="button" onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className="flex items-center gap-2">
                  <span className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${i < step ? "bg-primary text-primary-foreground" : i === step ? "bg-accent-soft text-accent-foreground ring-2 ring-primary" : "bg-muted text-muted-foreground"}`}>{i < step ? <Check size={13} /> : i + 1}</span>
                  <span className={`text-[13px] ${i === step ? "font-semibold" : "text-muted-foreground"}`}>{l}</span></button>
                {i < WIZARD.length - 1 && <span className={`h-px w-5 sm:w-8 ${i < step ? "bg-primary" : "bg-border"}`} aria-hidden />}
              </li>))}</ol>
          ) : <div className="text-[13px] text-muted-foreground">Gelişmiş mod: tüm filtreler tek ekranda.</div>}
          <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5 text-[13px]" role="group" aria-label="Görünüm">
            <button type="button" onClick={() => setView("wizard")} aria-pressed={view === "wizard"} className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 ${view === "wizard" ? "bg-accent-soft font-semibold text-accent-foreground" : "text-muted-foreground"}`}><Wand2 size={14} />Sihirbaz</button>
            <button type="button" onClick={() => setView("advanced")} aria-pressed={view === "advanced"} className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 ${view === "advanced" ? "bg-accent-soft font-semibold text-accent-foreground" : "text-muted-foreground"}`}><SlidersHorizontal size={14} />Gelişmiş</button>
          </div>
        </div>
        {show(0) && <Card><CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1">
            {([["ai", "AI destekli arama"], ["manual", "Manuel filtre"], ["campaign", "Kampanyadan hedef kitle"], ["reference", "Referans firmalar"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-[10px] px-3 py-1.5 text-[13px] transition-colors ${mode === k ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent-soft"}`}>{l}</button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-1"><Label>Arama adı</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="OmniExport Turkey Machinery V1" /></div>
            <div><Label>Ürün</Label><Select className="w-full" value={productId} onChange={(e) => setProductId(e.target.value)}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
            <div><Label>Hedef lead sayısı</Label><Input type="number" min={0} value={targetLeads} onChange={(e) => setTargetLeads(e.target.value)} placeholder="500" /></div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div><Label>Arama tipi</Label>
              <Select className="w-full" value={filters.searchType} onChange={(e) => setFilters(canonicalize({ ...filters, searchType: e.target.value as "people" | "companies", organizationLocations: e.target.value === "companies" && !filters.organizationLocations.length ? filters.personLocations : filters.organizationLocations }))}>
                <option value="people">Kişi araması (LeadMash için önerilen)</option><option value="companies">Firma araması</option>
              </Select></div>
            <div><Label>Ülke {turkey && <Badge tone="teal">Türkiye modu</Badge>}</Label>
              <Select className="w-full" value={country} onChange={(e) => applyCountry(e.target.value)}>
                <option value="">Ülke seçin</option><option value="Turkey">Turkey</option>{GLOBAL_MARKETS.map((c) => <option key={c}>{c}</option>)}{country && !["Turkey", ...GLOBAL_MARKETS].includes(country) && <option>{country}</option>}
              </Select></div>
            <div><Label>Ürün preset&apos;i</Label>
              <Select className="w-full" value="" onChange={(e) => e.target.value && loadPreset(e.target.value === "__base" ? undefined : e.target.value)}>
                <option value="">Preset yükle…</option>{preset && <option value="__base">{product?.name} (genel)</option>}{preset?.subSectors.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </Select></div>
          </div>

          {mode === "ai" && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <Label>Ürününüzü ve hedef müşterinizi doğal dilde anlatın</Label>
              <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Türkiye'deki ihracat yapan makine üreticilerine yeni yurt dışı müşteri bulma ve teklif takip otomasyonu satmak istiyorum." />
              <Button type="button" disabled={pending} onClick={() => start(async () => applyResult(await suggestAiAction({ productId, description, country: country || null })))}>{pending ? "Öneriliyor…" : "AI önerisi oluştur"}</Button>
            </div>
          )}
          {mode === "campaign" && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <Label>Instantly kampanyaları (olumlu yanıt oranı, toplantı ve iletişim sayısı birlikte değerlendirilir)</Label>
              <div className="max-h-48 space-y-1 overflow-y-auto">{campaigns.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={campaignIds.includes(c.id)} onChange={(e) => setCampaignIds(e.target.checked ? [...campaignIds, c.id] : campaignIds.filter((x) => x !== c.id))} />{c.label}<span className="text-xs text-muted-foreground">{c.hint}</span></label>)}{!campaigns.length && <div className="text-sm text-muted-foreground">Arşivde kampanya yok (Instantly senkronizasyonu gerekli).</div>}</div>
              <Button type="button" disabled={pending} onClick={() => start(async () => applyResult(await suggestFromCampaignsAction({ campaignIds, country: country || null })))}>Kampanya sonuçlarından filtre öner</Button>
            </div>
          )}
          {mode === "reference" && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <Label>Referans firmalar (1–10): müşteriler, toplantı yapılanlar, olumlu yanıt verenler veya manuel seçim</Label>
              <div className="max-h-48 space-y-1 overflow-y-auto">{companies.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={referenceIds.includes(c.id)} disabled={!referenceIds.includes(c.id) && referenceIds.length >= 10} onChange={(e) => setReferenceIds(e.target.checked ? [...referenceIds, c.id] : referenceIds.filter((x) => x !== c.id))} />{c.label}<span className="text-xs text-muted-foreground">{c.hint}</span></label>)}{!companies.length && <div className="text-sm text-muted-foreground">Henüz firma yok.</div>}</div>
              <Button type="button" disabled={pending} onClick={() => start(async () => applyResult(await suggestFromReferencesAction({ companyIds: referenceIds, country: country || null })))}>Ortak özelliklerden filtre öner</Button>
              <p className="text-[11px] text-muted-foreground">Bu, Apollo&apos;nun kendi AI Lookalike araması değildir; referans firmaların ortak özelliklerinden filtre önerisidir.</p>
            </div>
          )}
        </CardContent></Card>}

        {(show(1) || show(2)) && <Card><CardContent className="space-y-4 p-4">
          {show(1) && <Section title="Lokasyon" hint="Person location: kişinin bulunduğu yer. Organization location: şirket merkezinin bulunduğu yer. LeadMash people search için genelde person location kullanılır.">
            {filters.searchType === "people" && <><Label>Person locations (personLocations[])</Label><TagInput value={filters.personLocations} onChange={(v) => set("personLocations", v)} placeholder="Turkey, Istanbul, Turkey…" suggestions={turkey ? TURKEY_CITIES.slice(0, 6).map((c) => `${c}, Turkey`) : []} /></>}
            <Label>Organization locations (organizationLocations[])</Label><TagInput value={filters.organizationLocations} onChange={(v) => set("organizationLocations", v)} placeholder="Germany…" />
          </Section>}
          {show(1) && filters.searchType === "people" && <>
            <Section title="Unvanlar" hint={turkey ? "Kural 2: Türkçe ve İngilizce karşılıklar birlikte aranır." : "Global: İngilizce unvanlar önerilir."}>
              <Label>Dahil (personTitles[])</Label>
              <TagInput value={filters.personTitles} onChange={(v) => set("personTitles", v)} placeholder="Export Manager — Enter ile ekleyin" suggestions={[...(preset?.titlesEn ?? []), ...(turkey ? withTurkishTitles(preset?.titlesEn ?? []).filter((t) => !(preset?.titlesEn ?? []).includes(t)) : [])]} />
              {turkey && <Button type="button" size="sm" variant="ghost" onClick={() => set("personTitles", withTurkishTitles(filters.personTitles))}>Türkçe karşılıkları ekle</Button>}
              <Label>Hariç (personNotTitles[])</Label><TagInput value={filters.personNotTitles} onChange={(v) => set("personNotTitles", v)} placeholder="Intern, Assistant…" />
            </Section>
            <Section title="Kıdem (personSeniorities[])"><MultiCheck options={SENIORITIES} value={filters.personSeniorities} onChange={(v) => set("personSeniorities", v)} /></Section>
          </>}
          {show(2) && <><Section title="Çalışan sayısı (organizationNumEmployeesRanges[])" hint={turkey ? "Kural 6: Türkiye için başlangıç 11–20, 21–50, 51–100. 1–10'u isterseniz manuel ekleyin." : undefined}>
            <MultiCheck options={EMPLOYEE_RANGES.map((r) => r.value) as unknown as readonly ApolloFilters["organizationNumEmployeesRanges"][number][]} value={filters.organizationNumEmployeesRanges} onChange={(v) => set("organizationNumEmployeesRanges", v)} labels={Object.fromEntries(EMPLOYEE_RANGES.map((r) => [r.value, r.label]))} />
          </Section>
          <Section title="Sektör & şirket kelimeleri (qOrganizationKeywordTags[])" hint={turkey ? "Kural 4: İngilizce sektör etiketleri + Türkçe şirket adı kelimeleri (Makine, İmalat, Sanayi…)." : "İngilizce sektör anahtar kelimeleri."}>
            <TagInput value={filters.qOrganizationKeywordTags} onChange={(v) => set("qOrganizationKeywordTags", v)} placeholder="machinery, Makine…" suggestions={[...(preset?.keywordsEn ?? []), ...(turkey ? [...(preset?.keywordsTr ?? []), ...TR_COMPANY_NAME_WORDS] : [])]} />
            <Label>Arama alanları (includedOrganizationKeywordFields[])</Label>
            <MultiCheck options={KEYWORD_FIELDS} value={filters.includedOrganizationKeywordFields} onChange={(v) => set("includedOrganizationKeywordFields", v)} />
          </Section>
          <Section title="Teknolojiler (currentlyUsingAnyOfTechnologyUids[])" hint="Yalnızca doğrulanmış Apollo UID'leri URL'e eklenir. ikas, Ticimax, IdeaSoft, T-Soft gibi platformlar import sonrası Apify ile tespit edilir.">
            <TagInput value={filters.currentlyUsingAnyOfTechnologyUids} onChange={(v) => set("currentlyUsingAnyOfTechnologyUids", v.map((x) => x.toLowerCase().replace(/\s+/g, "_")))} placeholder="shopify" suggestions={[...VERIFIED_TECH_UIDS]} />
            {filters.currentlyUsingAnyOfTechnologyUids.some((t) => !(VERIFIED_TECH_UIDS as readonly string[]).includes(t)) && <Notice>Doğrulanmamış UID: {filters.currentlyUsingAnyOfTechnologyUids.filter((t) => !(VERIFIED_TECH_UIDS as readonly string[]).includes(t)).join(", ")} — Apollo&apos;da bu UID&apos;i bir gerçek URL ile kontrol edin.</Notice>}
            <Label>Import sonrası teknoloji filtresi (URL&apos;e eklenmez)</Label>
            <TagInput value={filters.postImportTechnologies} onChange={(v) => set("postImportTechnologies", v)} placeholder="ikas" suggestions={[...POST_IMPORT_TECHNOLOGIES]} />
          </Section>
          <Section title="Gelir (revenueRange)">
            <div className="flex gap-2"><Input type="number" min={0} placeholder="Min $" value={filters.revenueMin ?? ""} onChange={(e) => set("revenueMin", e.target.value ? Number(e.target.value) : null)} /><Input type="number" min={0} placeholder="Maks $" value={filters.revenueMax ?? ""} onChange={(e) => set("revenueMax", e.target.value ? Number(e.target.value) : null)} /></div>
          </Section>
          {filters.searchType === "people" && (
            <Section title="E-posta (contactEmailStatusV2[])" hint={turkey ? "Kural 5: Türkiye'de keşif için verified + likely_to_engage; catch-all hariç tutulmaz. Aktarım öncesi yeniden doğrulama zorunlu." : "Varsayılan: verified, catch-all hariç."}>
              <MultiCheck options={["verified", "likely_to_engage"] as const} value={filters.contactEmailStatusV2} onChange={(v) => set("contactEmailStatusV2", v)} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filters.contactEmailExcludeCatchAll} onChange={(e) => set("contactEmailExcludeCatchAll", e.target.checked)} /> Catch-all e-postaları hariç tut</label>
            </Section>
          )}</>}
        </CardContent></Card>}

        {view === "wizard" && step === 3 && (
          <Card><CardHeader><CardTitle>Kontrol et ve kaydet</CardTitle></CardHeader><CardContent className="space-y-3 text-[13px]">
            {error ? <Notice tone="red">{error}</Notice> : <p className="text-muted-foreground">URL kurallara göre doğrulandı. Sağdaki özetten filtreleri kontrol et, aramayı kaydet, ardından URL&apos;i Apollo&apos;da açıp sonuç sayısına bak.</p>}
            {quality.length > 0 && <Notice tone="blue"><b>URL kalite kontrolü:</b>{quality.map((q) => <div key={q}>• {q}</div>)}</Notice>}
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground"><li>Aramayı kaydet (her değişiklik yeni versiyon olur).</li><li>URL&apos;i Apollo&apos;da aç, toplam sonuç sayısını arama detayına gir.</li><li>URL&apos;i LeadMash&apos;e yapıştır, listeyi CSV/XLSX indir.</li><li>Dosyayı bu aramaya bağlı olarak içe aktar.</li></ol>
            <div className="flex flex-wrap gap-2"><Button type="button" variant="gradient" disabled={pending || !url} onClick={() => save(false)}>{saved ? "Yeni versiyon olarak kaydet" : "Aramayı kaydet"}</Button>
              {saved && <Link href={`/import?search=${saved.searchId}`}><Button type="button" variant="outline">LeadMash dosyası yükle</Button></Link>}</div>
          </CardContent></Card>
        )}
        {view === "wizard" && (
          <div className="flex items-center justify-between">
            <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeft size={15} />Geri</Button>
            {step < WIZARD.length - 1 && <Button type="button" onClick={() => setStep(step + 1)}>İleri: {WIZARD[step + 1]}<ChevronRight size={15} /></Button>}
          </div>
        )}
      </div>

      {/* RIGHT: output */}
      <div className="space-y-4 lg:col-span-2">
        <div className="space-y-4 lg:sticky lg:top-20">
          <Card className="border-primary/30"><CardHeader><CardTitle>Oluşturulan Apollo URL</CardTitle></CardHeader><CardContent className="space-y-3">
            {error ? <Notice tone="red">{error}</Notice> : <textarea readOnly value={url} rows={6} className="w-full break-all rounded-md border border-border bg-muted p-2 font-mono text-[11px]" onFocus={(e) => e.currentTarget.select()} />}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={copy} disabled={!url}>{copied ? <><Check size={14} />Kopyalandı</> : <><Copy size={14} />URL&apos;i kopyala</>}</Button>
              <a href={url || undefined} target="_blank" rel="noopener noreferrer"><Button type="button" size="sm" variant="outline" disabled={!url}>Apollo&apos;da aç <ExternalLink size={13} /></Button></a>
              <a href={LEADMASH_URL} target="_blank" rel="noopener noreferrer"><Button type="button" size="sm" variant="outline">LeadMash&apos;i aç <ExternalLink size={13} /></Button></a>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button type="button" size="sm" disabled={pending || !url} onClick={() => save(false)}>{saved ? "Yeni versiyon olarak kaydet" : "Aramayı kaydet"}</Button>
              {saved && <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => save(true)}>Kopya olarak kaydet</Button>}
              {saved && <Link href={`/searches/${saved.searchId}`}><Button type="button" size="sm" variant="ghost">Arama detayı →</Button></Link>}
              {saved && <Link href={`/import?search=${saved.searchId}`}><Button type="button" size="sm" variant="ghost">LeadMash dosyası yükle →</Button></Link>}
            </div>
            {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
            <p className="text-[11px] text-muted-foreground">Akış: URL&apos;i Apollo&apos;da kontrol edin → toplam sonuç sayısını arama detayına girin → URL&apos;i LeadMash&apos;e yapıştırıp listeyi indirin → CSV&apos;yi bu aramaya bağlı olarak yükleyin.</p>
          </CardContent></Card>

          <Card><CardHeader><CardTitle>Hedef kitle özeti</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
            <Row k="Ürün" v={product?.name} />
            <Row k="Hedef müşteri" v={description || "—"} />
            <Row k="Karar vericiler" v={filters.personTitles.join(", ")} />
            <Row k="Kıdem" v={filters.personSeniorities.join(", ")} />
            <Row k="Sektörler" v={filters.qOrganizationKeywordTags.join(", ")} />
            <Row k="Çalışan" v={filters.organizationNumEmployeesRanges.map((r) => r.replace(",", "–")).join(", ")} />
            <Row k="Ülke / şehir" v={[...filters.personLocations, ...filters.organizationLocations].join(", ")} />
            <Row k="Teknolojiler" v={[...filters.currentlyUsingAnyOfTechnologyUids, ...filters.postImportTechnologies.map((t) => `${t} (import sonrası)`)].join(", ")} />
            <Row k="E-posta" v={filters.searchType === "people" ? `${filters.contactEmailStatusV2.join(" + ") || "filtre yok"}${filters.contactEmailExcludeCatchAll ? ", catch-all hariç" : ""}` : "—"} />
          </CardContent></Card>

          {quality.length > 0 && !(view === "wizard" && step === 3) && <Notice tone="blue"><b>URL kalite kontrolü:</b>{quality.map((q) => <div key={q}>• {q}</div>)}</Notice>}
          {(warnings.length > 0 || !suit.suitable) && <Notice>{[...(suit.note ? [suit.note] : []), ...warnings].map((w) => <div key={w}>{w}</div>)}</Notice>}
          {!!explained.length && <Card><CardHeader><CardTitle>AI / kural gerekçeleri</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-xs">{explained.map(([k, v]) => <li key={k}><b>{k}</b>: {v}</li>)}</ul></CardContent></Card>}
          {insights != null && <Card><CardHeader><CardTitle>Analiz verisi</CardTitle></CardHeader><CardContent><pre className="max-h-64 overflow-auto text-[11px]">{JSON.stringify(insights, null, 1)}</pre></CardContent></Card>}
        </div>
      </div>
    </div>
  );
}

const WIZARD = ["Hedef ve yöntem", "Kişiler", "Firmalar", "Kontrol ve kaydet"];

function Row({ k, v }: { k: string; v?: string | null }) {
  return <div className="flex gap-2"><span className="w-28 shrink-0 text-xs text-muted-foreground">{k}</span><span className="text-xs">{v || "—"}</span></div>;
}
