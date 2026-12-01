/**
 * Market rules (Türkiye 6 rules + global template) and product presets.
 * Everything here returns plain filter objects; URLs are always produced by buildApolloUrl().
 */
import { canonicalize } from "./url";
import type { ApolloFilters, ApolloFiltersInput, FilterExplanation } from "./schema";

export const TURKEY_LOCATIONS = ["Turkey", "Türkiye"] as const;
export const TURKEY_CITIES = ["Istanbul", "Ankara", "Izmir", "Bursa", "Antalya", "Kocaeli", "Konya", "Gaziantep", "Kayseri", "Denizli", "Manisa", "Tekirdag", "Sakarya", "Adana", "Mersin"];
export const GLOBAL_MARKETS = ["Netherlands", "Germany", "United Kingdom", "France", "Belgium", "Austria", "United States"];

/** Rule 2: bilingual titles (EN ⇄ TR). */
export const TITLE_PAIRS: Array<[string, string]> = [
  // docs/apollo-url-rules.md, Kural 2
  ["Founder", "Kurucu"], ["Co-Founder", "Kurucu Ortak"], ["Owner", "Şirket Sahibi"], ["Business Owner", "İşletme Sahibi"],
  ["General Manager", "Genel Müdür"], ["Sales Manager", "Satış Müdürü"], ["Marketing Manager", "Pazarlama Müdürü"],
  ["Operations Manager", "Operasyon Müdürü"], ["Chairman", "Yönetim Kurulu Başkanı"],
  // product specific
  ["Managing Director", "Genel Müdür"], ["CEO", "Genel Müdür"], ["Export Manager", "İhracat Müdürü"],
  ["Foreign Trade Manager", "Dış Ticaret Müdürü"], ["International Sales Manager", "Uluslararası Satış Müdürü"],
  ["Sales Director", "Satış Direktörü"], ["Business Development Manager", "İş Geliştirme Müdürü"],
  ["Head of Marketing", "Pazarlama Direktörü"], ["Digital Marketing Manager", "Dijital Pazarlama Müdürü"],
  ["Ecommerce Manager", "E-Ticaret Müdürü"], ["Head of Ecommerce", "E-Ticaret Direktörü"], ["CRM Manager", "CRM Müdürü"],
  ["Agency Owner", "Ajans Sahibi"],
];

/** Kural 4b: words Turkish companies put in their names (searched with includedOrganizationKeywordFields[]=name). */
export const TR_COMPANY_NAME_WORDS = ["Yazılım", "Bilişim", "Danışmanlık", "Lojistik", "Dış Ticaret", "İnşaat", "Mühendislik", "Otomasyon", "Reklam Ajansı", "Turizm", "Makine", "İmalat", "Sanayi", "Tekstil", "E-Ticaret"];

export function turkishTitleFor(en: string): string | null {
  return TITLE_PAIRS.find(([e]) => e.toLowerCase() === en.toLowerCase())?.[1] ?? null;
}
export function withTurkishTitles(titles: string[]): string[] {
  const out = [...titles];
  for (const t of titles) { const tr = turkishTitleFor(t); if (tr) out.push(tr); }
  return [...new Set(out)];
}

export function isTurkey(f: Pick<ApolloFilters, "personLocations" | "organizationLocations">): boolean {
  return [...f.personLocations, ...f.organizationLocations].some((l) => /^(turkey|türkiye|turkiye)$/i.test(l.trim()) || TURKEY_CITIES.some((c) => l.toLowerCase().startsWith(c.toLowerCase())));
}

/** Rules 1, 4, 5, 6 defaults for Türkiye (people search). */
export function applyTurkeyDefaults(f: ApolloFiltersInput, explain: FilterExplanation = {}): { filters: ApolloFilters; explain: FilterExplanation } {
  const x = canonicalize(f);
  if (!x.personLocations.length && !x.organizationLocations.length) {
    x.personLocations = ["Turkey"];
    explain.personLocations = "Kural 1: Türkiye için varsayılan konum 'Turkey'. Sonuç az gelirse 'Türkiye' yazımı ayrı versiyon olarak denenir.";
  }
  x.personTitles = withTurkishTitles(x.personTitles);
  explain.personTitles ??= "Kural 2: Unvanlar Türkçe ve İngilizce karşılıklarıyla birlikte aranır.";
  if (!x.includedOrganizationKeywordFields.length) {
    x.includedOrganizationKeywordFields = ["tags", "name"];
    explain.includedOrganizationKeywordFields = "Kural 4: Sektör etiketleri (tags) ve Türkçe şirket adı kelimeleri (name) birlikte aranır.";
  }
  if (x.searchType === "people") {
    x.contactEmailStatusV2 = ["verified", "likely_to_engage"];
    x.contactEmailExcludeCatchAll = false;
    explain.contactEmailStatusV2 = "Kural 5: Türkiye'de keşif aşamasında verified + likely_to_engage; catch-all hariç tutulmaz. Kampanyaya aktarım öncesi e-postalar yeniden doğrulanır — likely_to_engage doğrulanmış sayılmaz.";
  }
  if (!x.organizationNumEmployeesRanges.length) {
    x.organizationNumEmployeesRanges = ["11,20", "21,50", "51,100"];
    explain.organizationNumEmployeesRanges = "Kural 6: Türkiye için başlangıç aralıkları 11–20, 21–50, 51–100. 1–10 isterseniz manuel ekleyin.";
  }
  return { filters: canonicalize(x), explain };
}

/** Global template (non-Türkiye markets). */
export function applyGlobalDefaults(f: ApolloFiltersInput, explain: FilterExplanation = {}): { filters: ApolloFilters; explain: FilterExplanation } {
  const x = canonicalize(f);
  if (x.searchType === "people") {
    if (!x.contactEmailStatusV2.length) x.contactEmailStatusV2 = ["verified"];
    x.contactEmailExcludeCatchAll = true;
    explain.contactEmailStatusV2 ??= "Global: yalnızca verified e-postalar, catch-all hariç.";
  }
  if (!x.includedOrganizationKeywordFields.length) x.includedOrganizationKeywordFields = ["tags"];
  return { filters: canonicalize(x), explain };
}

export function applyMarketRules(f: ApolloFiltersInput, explain: FilterExplanation = {}) {
  const c = canonicalize(f);
  return isTurkey(c) ? applyTurkeyDefaults(c, explain) : applyGlobalDefaults(c, explain);
}

// ------------------------------------------------------------------ product presets
export type ProductPreset = {
  productSlug: string;
  titlesEn: string[];
  seniorities: ApolloFilters["personSeniorities"];
  keywordsEn: string[];
  keywordsTr: string[];
  employeeRanges: string[];
  postImportTechnologies?: string[];
  technologies?: string[];
  subSectors: Array<{ name: string; keywordsEn: string[]; keywordsTr: string[] }>;
};

export const PRODUCT_PRESETS: Record<string, ProductPreset> = {
  "callypso-engage": {
    productSlug: "callypso-engage",
    titlesEn: ["Founder", "Owner", "Ecommerce Manager", "Head of Ecommerce", "Marketing Manager"],
    seniorities: ["owner", "founder", "c_suite", "head", "director", "manager"],
    keywordsEn: ["ecommerce", "online store", "retail", "consumer goods"],
    keywordsTr: ["E-Ticaret", "Perakende"],
    employeeRanges: ["11,20", "21,50", "51,100"],
    postImportTechnologies: ["ikas", "Ticimax", "IdeaSoft", "T-Soft", "Shopify", "WooCommerce"],
    subSectors: [
      { name: "Fashion", keywordsEn: ["fashion", "apparel", "clothing"], keywordsTr: ["Giyim", "Moda", "Tekstil"] },
      { name: "Cosmetics & Beauty", keywordsEn: ["cosmetics", "beauty", "skincare"], keywordsTr: ["Kozmetik", "Güzellik"] },
      { name: "Furniture & Home", keywordsEn: ["furniture", "home decor", "home & living"], keywordsTr: ["Mobilya", "Ev Tekstili", "Dekorasyon"] },
      { name: "Jewelry", keywordsEn: ["jewelry", "accessories"], keywordsTr: ["Takı", "Mücevher", "Kuyumcu"] },
      { name: "Consumer Electronics", keywordsEn: ["consumer electronics", "electronics"], keywordsTr: ["Elektronik"] },
      { name: "Food & Beverages", keywordsEn: ["food & beverages", "food", "coffee"], keywordsTr: ["Gıda", "Kahve"] },
      { name: "Health & Wellness", keywordsEn: ["health & wellness", "supplements"], keywordsTr: ["Sağlık", "Takviye"] },
      { name: "Sporting Goods", keywordsEn: ["sporting goods", "sports"], keywordsTr: ["Spor"] },
    ],
  },
  omniexport: {
    productSlug: "omniexport",
    titlesEn: ["Founder", "Owner", "General Manager", "Export Manager", "International Sales Manager", "Business Development Manager", "Foreign Trade Manager"],
    seniorities: ["owner", "founder", "c_suite", "director", "manager", "head"],
    keywordsEn: ["manufacturing", "machinery", "industrial equipment", "export"],
    keywordsTr: ["Makine", "İmalat", "Sanayi", "Dış Ticaret"],
    employeeRanges: ["11,20", "21,50", "51,100", "101,200"],
    subSectors: [
      { name: "Machinery", keywordsEn: ["machinery", "industrial machinery"], keywordsTr: ["Makine", "Makina"] },
      { name: "Textile", keywordsEn: ["textile manufacturing", "textiles"], keywordsTr: ["Tekstil", "Konfeksiyon"] },
      { name: "Furniture", keywordsEn: ["furniture manufacturing", "furniture"], keywordsTr: ["Mobilya"] },
      { name: "Elevator", keywordsEn: ["elevators", "elevator"], keywordsTr: ["Asansör"] },
      { name: "Industrial Equipment", keywordsEn: ["industrial equipment"], keywordsTr: ["Endüstriyel", "Ekipman"] },
      { name: "Automotive Parts", keywordsEn: ["automotive parts", "auto parts"], keywordsTr: ["Otomotiv", "Yedek Parça"] },
      { name: "Metal Manufacturing", keywordsEn: ["metal fabrication", "steel"], keywordsTr: ["Metal", "Çelik", "Döküm"] },
      { name: "Packaging", keywordsEn: ["packaging"], keywordsTr: ["Ambalaj"] },
      { name: "Electrical Equipment", keywordsEn: ["electrical equipment"], keywordsTr: ["Elektrik"] },
      { name: "Construction Materials", keywordsEn: ["building materials", "construction materials"], keywordsTr: ["Yapı Malzemeleri", "İnşaat"] },
    ],
  },
  geoadra: {
    productSlug: "geoadra",
    titlesEn: ["Founder", "Marketing Manager", "Head of Marketing", "Ecommerce Manager", "Digital Marketing Manager"],
    seniorities: ["owner", "founder", "c_suite", "head", "director", "manager"],
    keywordsEn: ["ecommerce", "consumer goods", "software", "brand"],
    keywordsTr: ["E-Ticaret", "Marka"],
    employeeRanges: ["11,20", "21,50", "51,100", "101,200"],
    subSectors: [
      { name: "E-commerce brands", keywordsEn: ["ecommerce", "online store"], keywordsTr: ["E-Ticaret"] },
      { name: "B2B SaaS", keywordsEn: ["saas", "software"], keywordsTr: ["Yazılım"] },
    ],
  },
};

/** Builds filters for a product (+optional sub-sector) and country, then applies market rules. */
export function presetFilters(productSlug: string, country: string, opts: { subSector?: string; cities?: string[]; searchType?: "people" | "companies" } = {}) {
  const p = PRODUCT_PRESETS[productSlug];
  const explain: FilterExplanation = {};
  if (!p) return applyMarketRules({ searchType: opts.searchType ?? "people", personLocations: [country] }, explain);
  const sub = p.subSectors.find((s) => s.name === opts.subSector);
  const turkey = /^(turkey|türkiye)$/i.test(country);
  const loc = opts.cities?.length ? opts.cities.map((c) => (turkey ? `${c}, Turkey` : `${c}, ${country}`)) : [country];
  const f: ApolloFiltersInput = {
    searchType: opts.searchType ?? "people",
    personLocations: (opts.searchType ?? "people") === "people" ? loc : [],
    organizationLocations: (opts.searchType ?? "people") === "companies" ? loc : [],
    personTitles: p.titlesEn,
    personSeniorities: p.seniorities,
    organizationNumEmployeesRanges: p.employeeRanges,
    qOrganizationKeywordTags: [...(sub?.keywordsEn ?? p.keywordsEn), ...(turkey ? sub?.keywordsTr ?? p.keywordsTr : [])],
    currentlyUsingAnyOfTechnologyUids: p.technologies ?? [],
    postImportTechnologies: p.postImportTechnologies ?? [],
  };
  explain.personTitles = `Ürün preset'i (${productSlug}) karar verici unvanları.`;
  explain.qOrganizationKeywordTags = sub ? `Alt sektör: ${sub.name}.` : "Ürünün hedef sektör kelimeleri.";
  if (p.postImportTechnologies?.length) explain.postImportTechnologies = "Bu platformların Apollo UID'leri doğrulanmadığı için URL'e eklenmez; CSV import sonrası Apify araştırmasıyla filtrelenir.";
  return applyMarketRules(f, explain);
}

// ------------------------------------------------------------------ suitability
const LOW_COVERAGE = /(kuaför|kuafor|berber|güzellik salonu|restoran|restaurant|kafe|cafe|lokanta|klinik|clinic|diş hekimi|dentist|veteriner|emlak ofisi|emlakçı|bakkal|market|eczane|pharmacy|terzi|oto yıkama|esnaf|dükkan|pansiyon|nail|barber|salon)/i;
const B2C = /(öğrenci|ev hanım|tüketici|bireysel|oyuncu|gamer|spor yapan|annel|consumer|student|individuals?\b|hobbyist)/i;
export function apolloSuitability(description: string, opts: { turkey?: boolean } = {}): { suitable: boolean; note: string | null } {
  if (B2C.test(description)) {
    return { suitable: false, note: "Apollo şirketlerde çalışan kişileri bulur; bireysel tüketicileri bulmaz. Hedefi B2B'ye çevirin (ör. 'spor yapan insanlar' değil 'spor salonu sahipleri')." };
  }
  if (LOW_COVERAGE.test(description)) {
    return { suitable: false, note: `Bu hedef kitle (yerel/mikro işletmeler) Apollo'da ${opts.turkey ? "Türkiye'de özellikle " : ""}zayıf kapsanıyor. URL yine oluşturulabilir; ancak Google Haritalar tabanlı bir Apify kazıyıcısı daha verimli olur.` };
  }
  return { suitable: true, note: null };
}

/** Soft checks from docs/apollo-url-rules.md (never block URL generation). */
export function qualityWarnings(f: ApolloFilters): string[] {
  const w: string[] = [];
  const tr = isTurkey(f);
  if (f.searchType === "people") {
    const n = f.personTitles.length;
    if (n > 0 && n < 3) w.push("Tek/az unvan yazmak sonucu daraltır: 3–6 unvan önerilir.");
    if (n > (tr ? 12 : 6)) w.push(`${n} unvan var; ${tr ? "Türkiye'de TR+EN çiftleriyle 6–12" : "3–6"} unvan önerilir.`);
    if (!f.contactEmailStatusV2.includes("verified")) w.push("contactEmailStatusV2[]=verified her URL'de olmalı.");
    if (f.contactEmailStatusV2.some((s) => s === "unverified" || s === "unavailable")) w.push("unverified/unavailable e-postalar varsayılan aramalara dahil edilmemeli.");
    if (tr && f.contactEmailExcludeCatchAll) w.push("Türkiye'de contactEmailExcludeCatchAll=true listeyi eritir (Kural 5) — kaldırmanız önerilir.");
  }
  const k = f.qOrganizationKeywordTags.length;
  if (k === 1) w.push("Sektör için 2–4 anahtar kelime önerilir.");
  if (!tr && k > 4) w.push("Global aramalarda 2–4 sektör kelimesi önerilir.");
  if (!tr && f.qOrganizationKeywordTags.some((x) => /[çğıöşüÇĞİÖŞÜ]/.test(x))) w.push("Türkiye dışı aramada sektör kelimeleri İngilizce olmalı (Apollo veritabanı İngilizce).");
  if (tr && !f.includedOrganizationKeywordFields.includes("name")) w.push("Türkiye'de şirket adı araması (includedOrganizationKeywordFields[]=name) çoğu zaman etiketten daha isabetlidir (Kural 4b).");
  if (!f.personLocations.length && !f.organizationLocations.length) w.push("Ülke seçilmedi.");
  return w;
}

// ------------------------------------------------------------------ expand / narrow
export type SearchAdjustment = { id: string; label: string; filters: ApolloFilters; changes: string[] };

const NEXT_RANGES: Record<string, string[]> = {
  "11,20": ["1,10", "21,50"], "21,50": ["11,20", "51,100"], "51,100": ["21,50", "101,200"], "101,200": ["51,100", "201,500"],
  "201,500": ["101,200", "501,1000"], "501,1000": ["201,500", "1001,2000"],
};
const SIMILAR_TITLES: Record<string, string[]> = {
  "Export Manager": ["Export Sales Manager", "Export Director", "Foreign Trade Manager", "International Sales Manager"],
  "Ecommerce Manager": ["E-commerce Manager", "Ecommerce Director", "Online Sales Manager", "Digital Commerce Manager"],
  "Marketing Manager": ["Marketing Director", "Brand Manager", "Head of Marketing", "Digital Marketing Manager"],
  "General Manager": ["Managing Director", "CEO", "Director"],
  "Founder": ["Co-Founder", "Owner", "CEO"],
  "Sales Manager": ["Sales Director", "Head of Sales", "Business Development Manager"],
};

function mk(id: string, label: string, base: ApolloFilters, patch: Partial<ApolloFilters>): SearchAdjustment | null {
  const next = canonicalize({ ...base, ...patch });
  const changes = Object.keys(patch).map((k) => k);
  return JSON.stringify(next) === JSON.stringify(canonicalize(base)) ? null : { id, label, filters: next, changes };
}

/** Ordered expand/narrow suggestions based on the result count the USER typed from Apollo. */
export function adjustSearch(base: ApolloFilters, resultCount: number, target = { min: 300, max: 2000 }): { direction: "expand" | "narrow" | "ok"; suggestions: SearchAdjustment[] } {
  const b = canonicalize(base);
  const tr = isTurkey(b);
  const s: Array<SearchAdjustment | null> = [];
  if (resultCount < target.min) {
    const extraTitles = b.personTitles.flatMap((t) => SIMILAR_TITLES[t] ?? []);
    s.push(mk("similar_titles", "Benzer unvanlar ekle", b, { personTitles: [...b.personTitles, ...extraTitles] }));
    s.push(mk("wider_employees", "Çalışan aralıklarını genişlet", b, { organizationNumEmployeesRanges: [...new Set([...b.organizationNumEmployeesRanges, ...b.organizationNumEmployeesRanges.flatMap((r) => NEXT_RANGES[r] ?? [])])] as ApolloFilters["organizationNumEmployeesRanges"] }));
    if (b.contactEmailExcludeCatchAll) s.push(mk("allow_catch_all", "Catch-all hariç tutma filtresini kaldır", b, { contactEmailExcludeCatchAll: false }));
    const cityLoc = (arr: string[]) => arr.some((l) => l.includes(","));
    if (cityLoc(b.personLocations) || cityLoc(b.organizationLocations)) {
      const toCountry = (arr: string[]) => [...new Set(arr.map((l) => (l.includes(",") ? l.split(",").pop()!.trim() : l)))];
      s.push(mk("country_not_city", "Şehir yerine ülke kullan", b, { personLocations: toCountry(b.personLocations), organizationLocations: toCountry(b.organizationLocations) }));
    }
    s.push(mk("broader_keywords", "Sektör anahtar kelimelerini genişlet", b, { qOrganizationKeywordTags: [...b.qOrganizationKeywordTags, ...(tr ? ["manufacturing", "Sanayi", "Ticaret"] : ["manufacturing", "wholesale"])] }));
    if (tr) {
      if (b.personLocations.includes("Turkey") && !b.personLocations.includes("Türkiye")) s.push(mk("tr_spelling", "Konuma 'Türkiye' yazımını da ekle (Turkey VEYA Türkiye)", b, { personLocations: [...b.personLocations, "Türkiye"] }));
      s.push(mk("tr_more_turkish", "Türkçe unvan ve şirket adı kelimelerini artır", b, { personTitles: withTurkishTitles([...b.personTitles, "Genel Müdür", "Şirket Sahibi", "Kurucu"]), includedOrganizationKeywordFields: [...new Set([...b.includedOrganizationKeywordFields, "name" as const])] }));
    }
    if (b.searchType === "people") s.push(mk("company_search", "Company search olarak dene", b, { searchType: "companies", organizationLocations: b.personLocations.length ? b.personLocations : b.organizationLocations }));
    return { direction: "expand", suggestions: s.filter(Boolean) as SearchAdjustment[] };
  }
  if (resultCount > target.max) {
    const ranges = b.organizationNumEmployeesRanges;
    if (ranges.length > 1) s.push(mk("narrow_employees", "Çalışan aralığını tek aralığa indir", b, { organizationNumEmployeesRanges: ranges.slice(0, 1) }));
    if (!b.personLocations.some((l) => l.includes(",")) && tr) s.push(mk("narrow_location", "Lokasyonu daralt (İstanbul)", b, { personLocations: ["Istanbul, Turkey"] }));
    else if (!b.personLocations.some((l) => l.includes(",")) && b.personLocations[0]) s.push(mk("narrow_location", "Lokasyonu daralt (başkent/en büyük şehir)", b, { personLocations: [`${capitalCity(b.personLocations[0])}, ${b.personLocations[0]}`] }));
    if (b.qOrganizationKeywordTags.length > 2) s.push(mk("specific_keywords", "Daha spesifik sektör kelimeleri kullan", b, { qOrganizationKeywordTags: b.qOrganizationKeywordTags.slice(0, 2) }));
    if (b.includedOrganizationKeywordFields.length > 1) s.push(mk("narrow_fields", "Keyword alanlarını daralt (yalnızca tags)", b, { includedOrganizationKeywordFields: ["tags"] }));
    const senior = b.personSeniorities.filter((x) => ["owner", "founder", "c_suite", "director"].includes(x));
    if (b.personSeniorities.length && senior.length < b.personSeniorities.length) s.push(mk("narrow_seniority", "Kıdem seviyelerini daralt", b, { personSeniorities: senior.length ? senior : ["owner", "founder", "c_suite"] }));
    return { direction: "narrow", suggestions: s.filter(Boolean) as SearchAdjustment[] };
  }
  return { direction: "ok", suggestions: [] };
}

function capitalCity(country: string): string {
  return ({ Netherlands: "Amsterdam", Germany: "Berlin", "United Kingdom": "London", France: "Paris", Belgium: "Brussels", Austria: "Vienna", "United States": "New York" } as Record<string, string>)[country] ?? country;
}
