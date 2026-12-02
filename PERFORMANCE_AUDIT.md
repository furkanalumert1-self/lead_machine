# Performans Denetimi (2026-12-02)

Önce ölçüldü, sonra düzeltildi. Ölçüm ortamı: yerel Postgres 16 + Supabase şeması, 50.000 kişi / 10.000 firma / 20.000 yanıt seed'i,
sorgular `authenticated` rolüyle ve RLS açıkken çalıştırıldı (üretimdeki gibi). Her sorgu 2 kez ölçüldü (sıcak cache).

## 1. Tespit edilen sorunlar ve kök nedenleri

| # | Belirti | Kök neden (ölçülen / koddan doğrulanan) |
|---|---|---|
| 1 | Her sayfa geçişi 1–3 sn "donuyor" | Vercel fonksiyonu **iad1 (ABD)**, Supabase **AB** → her DB çağrısı Atlantik'i geçiyor (~90–110 ms RTT). Bir sayfa 5–25 ardışık çağrı yapıyordu. |
| 2 | Aynı istekte tekrar eden auth | Middleware `getUser()` + layout `getUser()` + `workspace_members` + `ensureDefaults()` (ürün/liste seed kontrolü) **her istekte** sırayla çalışıyordu (4–9 round trip). |
| 3 | Tıklamaya tepki yok | `loading.tsx` yoktu → yeni sayfa sunucuda bitene kadar eski ekran donuk kalıyordu. Butonlarda bekleme durumu yoktu → çift tıklama / çift gönderim. |
| 4 | Tam sayfa yenilenmesi | İç bağlantılar `<a href>` ve filtre formları düz `<form method=get>` idi → her tıklama tüm JS'i yeniden yüklüyordu. |
| 5 | Dashboard yavaş | 25+ ayrı sorgu; `api_usage` tablosunun tamamı tarayıcıya çekilip JS'te toplanıyordu. |
| 6 | Sayım sorguları yavaş | RLS politikası `is_workspace_member(workspace_id)` fonksiyonunu **her satır için** çağırıyordu; 50k satırda `count` 145–230 ms. |
| 7 | Eksik indeksler | `contacts(workspace_id, created_at)`, `review_queue(workspace_id, bucket, updated_at)`, `replies(contact_id)`, `campaign_leads(contact_id)` vb. yoktu → sıralı taramalar. |
| 8 | Liste sayfaları ağır | Sayfa başına 100 satır + `count: exact`, arama her tuşta değil ama "Filtrele" ile tam sayfa yenileme. |

JS bundle boyutu sorun **değildi** (sayfa başına ilk yükleme 103–106 kB); darboğaz sunucu tarafı gecikmeydi.

## 2. Önce / sonra (veritabanı, 50k satır, RLS açık)

| Sorgu | Önce | Sonra | Değişim |
|---|---|---|---|
| Lead sayısı (dashboard) | 145–230 ms | 10.6–11.0 ms | ~15–20× |
| Lead listesi (50 satır, sıralı + sayım) | 154–176 ms | 20.4–21.2 ms | ~8× |
| Onay kuyruğu bucket sayımı | 65–66 ms | 7.8–8.0 ms | ~8× |
| `api_usage` (dashboard maliyeti) | 56–58 ms (tam tarama) | 7.7–8.4 ms | ~7× |
| Olumlu yanıt sayımı | 8.0–8.3 ms | 1.4 ms | ~6× |
| Araştırma bekleyen firma sayımı | 7.7–8.3 ms | 1.7–8.3 ms | ≈ |
| **Tüm dashboard KPI'ları** | 25+ sorgu (seri) | **1 RPC, ~57 ms** | |
| Dashboard grafik serisi (30 gün) | — (yoktu) | 1 RPC, 8.5 ms | |

## 3. Önce / sonra (istek başına round trip)

| Adım | Önce | Sonra |
|---|---|---|
| Middleware `getUser` | 1 | 1 |
| Layout/sayfa `getUser` + üyelik | 2 | 0 (middleware'in doğruladığı başlıklar okunur, istemci taklit edemez) |
| `ensureDefaults` (seed kontrolü) | 3–6 | 0 (günde bir kez RPC, `cli_ws` çerezi) |
| Dashboard veri | 25+ | 2 RPC (paralel) + birkaç paralel liste sorgusu |
| Araştırma sayfası sayımları | 6 seri | 1 paralel tur |
| Lead detayı | tam sayfa (6 sorgu) | çekmece: 1 API çağrısı, 4 sorgu paralel, istemcide cache |

## 4. Bundle (production build)

| | Önce | Sonra |
|---|---|---|
| Paylaşılan JS | 103 kB | 103 kB |
| Tipik sayfa ilk yükleme | 103–106 kB | 118–125 kB |
| /apollo | 148 kB | 157 kB |
| Middleware | 96.3 kB | 96.6 kB |

Sayfa başına ~15 kB artış, kalıcı istemci kabuğundan (daraltılabilir menü, global arama, tema, bildirim, toast) gelir.
Kabuk bir kez yüklenir ve sayfa geçişlerinde yeniden yüklenmez; sonraki geçişlerde yalnızca sayfa segmenti (RSC payload) gelir.

## 5. Arayüz ölçümleri (Playwright, `next start`, /ui-preview)

| Ölçüm | Sonuç |
|---|---|
| Lead çekmecesinin açılması (tıklama → dialog görünür) | 90 ms |
| Yatay taşma (1920/1440/1280/1024/768/390, açık + koyu) | 0 px, 12/12 |
| Konsol / sayfa hatası | 0 |
| Arama debounce | 300 ms, yeni tuş eskisini iptal eder (transition) |
| Buton geri bildirimi | aynı karede spinner + devre dışı (useFormStatus) |

## 6. Kalan darboğazlar / altyapı sınırları

- **Bölge**: `vercel.json` artık `fra1`. Supabase projesinin bölgesi panelden doğrulanmalı (Settings → General → Region). Frankfurt değilse her DB çağrısı hâlâ ~20–40 ms (AB içi) veya ~100 ms (AB–ABD) ekler. Proje taşımak veri göçü gerektirir, onay olmadan yapılmadı.
- **Soğuk başlatma**: Vercel Hobby'de ilk istek 0.5–1.4 sn sürebilir (ölçüm: ilk istek TTFB 1.39 sn, sıcak 0.18–0.45 sn).
- **Tahmini sayım**: Liste sayfaları `count: "estimated"` kullanır; çok büyük tablolarda toplam sayı yaklaşık olabilir (sayfalama doğru çalışır).
- **Migration 3 çalıştırılmazsa** uygulama eski yollara düşer (paralel sayımlar, eski seed kontrolü); doğru çalışır ama hızlanma gelmez.
- Onay kuyruğu sekme sayıları 9 paralel `head` sayımıdır (her biri indeksli, ~8 ms).
