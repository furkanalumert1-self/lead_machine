import type { Doc } from "./util";

/**
 * Category detection from actual site content (title, meta, headings, nav, product names, body text).
 * Never from domain/company name alone. Weighted keyword scores; low margin -> requires review.
 */
export const CATEGORY_KEYWORDS: Record<string, { tr: string[]; en: string[]; repeatPurchase: boolean }> = {
  cosmetics: { tr: ["kozmetik", "cilt bakım", "cilt bakımı", "serum", "nemlendirici", "makyaj", "ruj", "fondöten", "şampuan", "saç bakım", "parfüm", "güneş kremi", "tonik", "maskara"], en: ["cosmetics", "skincare", "skin care", "serum", "moisturizer", "makeup", "lipstick", "shampoo", "hair care", "perfume", "fragrance", "sunscreen"], repeatPurchase: true },
  food: { tr: ["gıda", "kahve", "çay", "bal", "zeytinyağı", "baharat", "kuruyemiş", "lokum", "çikolata", "organik ürün", "atıştırmalık", "makarna", "peynir", "şarküteri", "reçel", "pekmez"], en: ["food", "coffee", "tea", "honey", "olive oil", "spices", "nuts", "chocolate", "snack", "gourmet", "organic food"], repeatPurchase: true },
  supplements: { tr: ["takviye", "vitamin", "protein tozu", "kolajen", "probiyotik", "omega 3", "gıda takviyesi"], en: ["supplement", "vitamin", "protein powder", "collagen", "probiotic", "omega-3"], repeatPurchase: true },
  pet: { tr: ["kedi maması", "köpek maması", "evcil hayvan", "pet shop", "kedi kumu"], en: ["pet food", "cat food", "dog food", "pet supplies", "cat litter"], repeatPurchase: true },
  home_cleaning: { tr: ["deterjan", "temizlik ürünleri", "çamaşır suyu", "yumuşatıcı"], en: ["detergent", "cleaning products", "household cleaning"], repeatPurchase: true },
  baby: { tr: ["bebek bezi", "bebek maması", "bebek ürünleri", "emzik", "biberon"], en: ["diapers", "baby food", "baby products", "pacifier"], repeatPurchase: true },
  fashion: { tr: ["giyim", "elbise", "tişört", "pantolon", "ayakkabı", "çanta", "kadın giyim", "erkek giyim", "tesettür", "triko", "mont", "abiye", "iç giyim"], en: ["clothing", "apparel", "dress", "t-shirt", "shoes", "bags", "fashion", "womenswear", "menswear"], repeatPurchase: false },
  jewelry: { tr: ["takı", "mücevher", "kolye", "yüzük", "bileklik", "küpe", "altın", "gümüş"], en: ["jewelry", "jewellery", "necklace", "ring", "bracelet", "earrings"], repeatPurchase: false },
  furniture_home: { tr: ["mobilya", "koltuk", "yatak", "ev tekstili", "nevresim", "halı", "aydınlatma", "dekorasyon", "mutfak gereçleri", "sofra"], en: ["furniture", "sofa", "bedding", "home textile", "rug", "lighting", "home decor", "kitchenware"], repeatPurchase: false },
  electronics: { tr: ["elektronik", "telefon", "bilgisayar", "kulaklık", "şarj", "kablo", "televizyon", "akıllı saat", "beyaz eşya", "elektrikli"], en: ["electronics", "phone", "laptop", "headphones", "charger", "cable", "television", "smartwatch", "appliance"], repeatPurchase: false },
  industrial: { tr: ["makine", "endüstriyel", "sanayi", "hidrolik", "pnömatik", "rulman", "vana", "pompa", "kompresör", "döküm", "cnc", "talaşlı imalat", "redüktör", "konveyör", "yedek parça", "otomasyon sistemleri", "çelik"], en: ["machinery", "industrial", "hydraulic", "pneumatic", "bearing", "valve", "pump", "compressor", "casting", "cnc", "machining", "gearbox", "conveyor", "spare parts", "automation systems", "steel"], repeatPurchase: false },
  automotive: { tr: ["oto yedek parça", "otomotiv", "lastik", "jant", "oto aksesuar", "motor yağı"], en: ["auto parts", "automotive", "tires", "rims", "car accessories", "motor oil"], repeatPurchase: false },
  construction: { tr: ["yapı malzemesi", "inşaat", "seramik", "boya", "izolasyon", "çatı", "fayans", "vitrifiye"], en: ["building materials", "construction", "ceramic tiles", "paint", "insulation", "roofing"], repeatPurchase: false },
  sports_outdoor: { tr: ["spor", "kamp", "outdoor", "bisiklet", "fitness", "yoga"], en: ["sports", "camping", "outdoor", "bicycle", "fitness", "yoga"], repeatPurchase: false },
  toys_hobby: { tr: ["oyuncak", "hobi", "puzzle", "kırtasiye"], en: ["toys", "hobby", "puzzle", "stationery"], repeatPurchase: false },
  textile_b2b: { tr: ["kumaş", "iplik", "tekstil üretimi", "konfeksiyon", "dokuma"], en: ["fabric", "yarn", "textile manufacturing", "weaving"], repeatPurchase: false },
  chemicals: { tr: ["kimya", "kimyasal", "polimer", "plastik hammadde", "boya kimyasalları"], en: ["chemicals", "chemical", "polymer", "plastic raw material"], repeatPurchase: false },
  medical: { tr: ["medikal", "tıbbi cihaz", "sağlık ürünleri", "ortopedi"], en: ["medical device", "medical supplies", "healthcare products", "orthopedic"], repeatPurchase: false },
};

const FIELD_WEIGHTS = { title: 4, meta: 3, h: 2, nav: 2, product: 2, body: 1 };

function count(hay: string, needle: string): number {
  if (!needle) return 0;
  const re = new RegExp(`(^|[^\\p{L}])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "giu");
  return (hay.match(re) ?? []).length;
}

export function detectCategory(doc: Doc) {
  const $ = doc.$;
  const fields = {
    title: ($("title").first().text() + " " + ($('meta[property="og:title"]').attr("content") ?? "")).toLocaleLowerCase("tr"),
    meta: (($('meta[name="description"]').attr("content") ?? "") + " " + ($('meta[name="keywords"]').attr("content") ?? "")).toLocaleLowerCase("tr"),
    h: $("h1, h2, h3").map((_, e) => $(e).text()).get().join(" ").toLocaleLowerCase("tr"),
    nav: $("nav a, header a, .menu a, [class*=menu] a, [class*=category] a").map((_, e) => $(e).text()).get().join(" ").toLocaleLowerCase("tr"),
    product: $("[class*=product] [class*=name], [class*=product-title], [itemprop=name]").map((_, e) => $(e).text()).get().join(" ").toLocaleLowerCase("tr"),
    body: doc.textLower.slice(0, 60000),
  };
  const scores: Record<string, number> = {};
  const evidence: Record<string, string[]> = {};
  for (const [cat, kw] of Object.entries(CATEGORY_KEYWORDS)) {
    let s = 0;
    for (const word of [...kw.tr, ...kw.en]) {
      for (const [f, w] of Object.entries(FIELD_WEIGHTS)) {
        const c = Math.min(count(fields[f as keyof typeof fields], word.toLocaleLowerCase("tr")), 5);
        if (c) {
          s += c * w;
          const ev = (evidence[cat] ??= []);
          if (ev.length < 6) ev.push(`${f}:"${word}"×${c}`);
        }
      }
    }
    if (s) scores[cat] = s;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { value: null, confidence: 0, scores, evidence: [] as string[] };
  const [top, topScore] = ranked[0];
  const second = ranked[1]?.[1] ?? 0;
  const total = ranked.reduce((a, [, v]) => a + v, 0);
  // confidence = dominance x volume
  const dominance = topScore / total;
  const volume = Math.min(1, topScore / 25);
  const margin = second ? (topScore - second) / topScore : 1;
  const confidence = Math.round(Math.min(0.97, dominance * 0.5 + volume * 0.3 + margin * 0.2) * 100) / 100;
  return { value: top, confidence, scores, evidence: evidence[top] ?? [] };
}

export function isRepeatPurchaseCategory(cat: string | null): boolean {
  return !!cat && !!CATEGORY_KEYWORDS[cat]?.repeatPurchase;
}

export const CATEGORY_LABELS_TR: Record<string, string> = {
  cosmetics: "kozmetik ve kişisel bakım", food: "gıda", supplements: "gıda takviyesi", pet: "evcil hayvan ürünleri",
  home_cleaning: "temizlik ürünleri", baby: "bebek ürünleri", fashion: "giyim ve moda", jewelry: "takı",
  furniture_home: "mobilya ve ev", electronics: "elektronik", industrial: "endüstriyel ürünler", automotive: "otomotiv",
  construction: "yapı malzemeleri", sports_outdoor: "spor ve outdoor", toys_hobby: "oyuncak ve hobi",
  textile_b2b: "tekstil", chemicals: "kimya", medical: "medikal",
};

/** Natural TR phrase for repeat purchase sentence, e.g. "cilt bakım ürünleriniz". */
export const REPEAT_PURCHASE_PHRASE_TR: Record<string, string> = {
  cosmetics: "Kozmetik ve bakım ürünleriniz", food: "Gıda ürünleriniz", supplements: "Takviye ürünleriniz",
  pet: "Evcil hayvan ürünleriniz", home_cleaning: "Temizlik ürünleriniz", baby: "Bebek ürünleriniz",
};
export const REPEAT_PURCHASE_PHRASE_EN: Record<string, string> = {
  cosmetics: "your skincare and beauty products", food: "your food products", supplements: "your supplements",
  pet: "your pet products", home_cleaning: "your cleaning products", baby: "your baby products",
};
