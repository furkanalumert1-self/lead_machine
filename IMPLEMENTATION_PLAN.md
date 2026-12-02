# Implementation Plan & Status

## Premium Turquoise redesign & performance (2026-12-02)

| Alan | Durum |
|---|---|
| Ölçüm (DB 50k satır, bundle, TTFB) | ✅ PERFORMANCE_AUDIT.md |
| Middleware tek doğrulama + güvenilir başlıklar, günlük bootstrap RPC | ✅ |
| Set tabanlı RLS + EXPLAIN ile indeksler (migration `20261203000001_performance.sql`) | ✅ (Supabase'de çalıştırılmalı) |
| Dashboard RPC'leri (`dashboard_summary`, `dashboard_series`) | ✅ (+ geri dönüş yolu) |
| Vercel bölgesi fra1 | ✅ `vercel.json` (Supabase bölgesi kullanıcı tarafından doğrulanmalı) |
| loading/error, Link + next/form, staleTimes | ✅ |
| Buton bekleme durumu, çift gönderim koruması, gerçek toast | ✅ |
| Tasarım tokenları, açık/koyu/sistem tema, Plus Jakarta Sans + Geist | ✅ |
| Uygulama kabuğu (gruplu/daraltılabilir menü, üst çubuk, global arama, bildirim, tema, dil) | ✅ |
| Dashboard (karşılama, kontrol listesi, KPI, grafik, aksiyon merkezi, huni, son kampanyalar, aktivite) | ✅ |
| Lead/Firma veritabanı (debounce arama, 25/50/100, kolonlar, detay çekmecesi) | ✅ |
| Onay kuyruğu (iki kolon, yapışkan aksiyon çubuğu, onayla ve sonrakine geç) | ✅ |
| İçe aktarma sihirbazı (sürükle-bırak, kuru çalıştırma önizlemesi, gerçek ilerleme) | ✅ |
| Apollo URL sihirbazı (4 adım + gelişmiş) | ✅ |
| Kampanya arşivi özet metrikleri, hedef kitle kartları, entegrasyon kartları, araştırma rozetleri, 8 adımlı oluşturucu | ✅ |
| Ayarlar, global arama, araştırma işleri ilerlemesi, aktarım geçmişi sayfaları | ✅ |
| Responsive (6 genişlik × 2 tema) + regresyon testleri | ✅ 0 px taşma, 108 test |
| Kişiselleştirme için ayrı sayfa | ➖ Değişken kartları (kanıt + düzenleme) onay kuyruğu detayında |

## Architecture update — Apollo URL Builder, LeadMash workflow, Instantly API polling (2026-12-02)

Durum: ✅ kod + otomatik test · 🟡 kod hazır, gerçek hesap/anahtar ile uçtan uca doğrulama bekliyor · ⬜ yapılmadı

**Ortam kısıtı:** Bu oturumda Supabase projesi ve Instantly/Apify anahtarları yoktu (Vercel'de env değişkeni tanımlı değil).
Bu yüzden gerçek API'ye karşı uçtan uca test yapılamadı; bu maddeler 🟡 olarak işaretlidir, başarılı sayılmamıştır.
Yapılan testler: 101 birim/entegrasyon testi (mock Instantly HTTP sunucusu dahil) + gerçek PostgreSQL 16 üzerinde
migration/RLS/kuyruk testleri (`npm run db:verify`) + production build.

### Phase 1 — Architecture review ✅
- Apollo API bağımlılıkları: `discovery.run`, `lookalike.run`, `ApolloProvider` → **opsiyonel** (anahtar yoksa UI'da devre dışı; Discovery History altında).
- Webhook bağımlılıkları: `/api/webhooks/instantly`, "Webhook kaydet" → **opsiyonel** (`WebhookSyncProvider`, Integrations → Gelişmiş).
- Mevcut tüm modüller korundu; migration yalnızca ekleme yapar.

### Phase 2 — Instantly API polling
| Özellik | Durum |
|---|---|
| Bağlantı testi + yetenek (capability) tespiti, 401/402/403 ayrımı | ✅ mock API ile / 🟡 gerçek |
| Historical sync (cursor, checkpoint, resume, idempotent upsert, deleted_remotely) | 🟡 |
| Incremental: yanıtlar (30 dk örtüşme), bounce/unsubscribe, aktif leadler (değişmeyen atlanır), analytics | ✅ mantık / 🟡 gerçek |
| Rate limit: Retry-After, backoff + jitter, istek/429 sayımı, job dedupe + SKIP LOCKED | ✅ |
| Sync History (`sync_runs`), Integrations ekranı (aralıklar, pause/resume, resume failed, full resync) | 🟡 |
| Suppression tazelik kapısı (60 dk) aktarım öncesi | ✅ mantık |

### Phase 3 — Apollo URL Builder ✅
Deterministik üretici + parser + validator, Zod şeması, Türkiye 6 kural, global şablon, encoding, people/company ayrımı,
AI guided (LLM yoksa kural tabanlı), manuel, kampanya bazlı, referans firma modları, kaydetme + versiyon geçmişi,
genişletme/daraltma (kullanıcının girdiği sonuç sayısıyla). Regression: TR/NL/DE/UK/US + `docs/apollo-url-rules.md` örnekleri.

### Phase 4 — Campaign intelligence 🟡
Kampanya detayında Generate New Audience / Generate Apollo URL / Export Leads / View Positive Replies, "New Audience
Recommendations" sekmesi, oran + payda + küçük örneklem kuralı (✅ testli), ICP önerileri onaysız aktif olmaz.

### Phase 5 — LeadMash import ✅ mantık / 🟡 UI
Aramaya bağlı veya bağımsız CSV/XLSX, Apollo export başlıkları otomatik eşleme (testli), Email Status korunur,
Instantly geçmişiyle karşılaştırma, exclusion/suppression, first-touch arama atfı, import özeti.

### Phase 6 — Research & personalization ✅ (önceki sürüm) + düzeltme
İngilizce büyük "I" harfinin Türkçe locale ile "ı" olması hatası düzeltildi (import eşleme, kategori, yanıt sınıflandırma).

### Phase 7 — Continuous automation 🟡
Haftalık öneriler (pazartesi), lead havuzu izleme (varsayılan 200), günlük ICP, bildirimler, tekrar öneri engeli (fingerprint).

### Phase 8 — Testing & deployment
✅ 101 test, lint, typecheck, build, db:verify · Vercel'e deploy (GitHub push ile otomatik).

## Acceptance criteria (Bölüm 52)

| # | Kriter | Durum |
|---|---|---|
| 1 | Yalnızca Instantly API key ile bağlantı | ✅ kod (mock) / 🟡 gerçek anahtar |
| 2–4 | Webhook'suz arşiv, leadler + custom variables, sekanslar | 🟡 gerçek anahtar gerekli |
| 5 | Yeni yanıtların otomatik tespiti | ✅ mantık / 🟡 |
| 6–7 | Yeni kampanyalar otomatik arşive, performans güncelleme | 🟡 |
| 8 | Duplicate oluşmuyor | ✅ (unique kısıtlar db:verify + idempotent upsert) |
| 9 | API limitleri kontrollü | ✅ (mock 429 testi) |
| 10 | Kaldığı yerden devam | ✅ mantık (checkpoint) / 🟡 |
| 11 | Bilgisayar kapalıyken çalışma | 🟡 pg_cron kurulumu kullanıcıda |
| 12–21 | Apollo URL: anahtarsız, AI, manuel, TR/global, encoding, people/company, kayıt, versiyon, genişlet/daralt | ✅ |
| 22 | Geçmiş kampanyalardan Apollo URL | ✅ mantık / 🟡 gerçek veri |
| 23–25 | LeadMash CSV ↔ arama, bağımsız dosya, Instantly geçmişiyle duplicate | ✅ mantık / 🟡 |
| 26–28 | Apify otomatik araştırma, sinyaller, marka/kategori | ✅ mantık / 🟡 `APIFY_TOKEN` |
| 29–31 | A/B/C, kişiselleştirme, Review Queue onayı | ✅ mantık / 🟡 |
| 32 | Instantly'ye aktarım | 🟡 |
| 33–35 | Düzenli öneriler, otomatik URL'ler, havuz bildirimi | ✅ mantık / 🟡 |
| 36 | Alınmamış lead gösterilmiyor | ✅ (öneriler yalnızca URL; lead sadece import ile) |
| 37 | Onaysız mail gönderimi yok | ✅ (`/activate` hiç çağrılmaz; aktif kampanyaya ekleme ek onay ister) |
| 38 | Yetki eksikleri açıkça görünür | ✅ (capability tablosu, "unavailable") |

---

## Önceki sürüm (ilk inşa)

Durum anahtarı: ✅ kod + otomatik test · 🟡 kod hazır, gerçek API anahtarıyla uçtan uca doğrulama bekliyor · ⬜ yapılmadı

> Bu ortamda Supabase projesi ve sağlayıcı API anahtarları olmadığı için gerçek hesaplara karşı uçtan uca test
> yapılamadı. Saf mantık (sinyal motoru, kişiselleştirme, skor, QC, import, mapper'lar, SSRF) birim testleriyle,
> şema/RLS/iş kuyruğu ise gerçek PostgreSQL 16 üzerinde `npm run db:verify` ile doğrulandı.

## Phase 1 — Foundation
| Özellik | Durum |
|---|---|
| Next.js + TypeScript + Tailwind, layout, TR/EN | ✅ (build geçer) |
| Supabase şeması, RLS, storage bucket'ları, migration | ✅ (db:verify) |
| Auth (e-posta/şifre), otomatik workspace + varsayılan ürünler ve zorunlu exclusion listeleri | 🟡 |
| Integration Settings (bağlantı durumu, test, checkpoint'ler) | 🟡 |
| Instantly geçmiş kampanya senkronizasyonu (pagination, checkpoint, resume, idempotent upsert, deleted_remotely) | 🟡 |
| Campaign Archive (filtreler, karşılaştırma) + Campaign Detail (8 sekme) | 🟡 |
| Lead & Company Database | 🟡 |

## Phase 2 — Campaign Intelligence
| Analytics kırılımları + küçük örneklem uyarıları | ✅ mantık / 🟡 UI |
| Reply classification (kurallar → LLM → manuel), OOO ayrı | ✅ kurallar / 🟡 LLM |
| Satış pipeline (manuel, olumlu yanıt ≠ kazanılmış) | 🟡 |
| ICP önerileri (ağırlıklı: won 5, meeting 3, positive 2, lost -1; onaysız aktif olmaz; versiyonlama) | ✅ mantık / 🟡 |
| Exclusion/suppression (email/domain/company, zorunlu, süreli, ürün bazlı) | ✅ |

## Phase 3 — Research & Personalization
| CSV/XLSX import (auto-map, normalize, dedupe, kampanya/exclusion kontrolü, özel sütunlar korunur) | ✅ mantık / 🟡 |
| Apify entegrasyonu (raw HTML, browser fallback, maliyet) | 🟡 |
| Sinyal motoru (e-ticaret + OmniExport), kanıt/yöntem/güven | ✅ |
| Marka & kategori doğrulama → Review Queue | ✅ |
| Skorlama A/B/C (ürün bazlı ağırlık) | ✅ |
| Kişiselleştirme (`marka`, `altyapi`, `gozlem_1`, `gozlem_2`, EN desteği, manuel düzenleme korunur) | ✅ |
| Review Queue (9 sekme, yan yana detay, bulk, QC kontrolleri) | 🟡 |

## Phase 4 — Lead Discovery
| Apollo, Prospeo adaptörleri; firma → kişi → enrichment; persona rolleri | 🟡 |
| Lookalike (Prospeo `company_lookalike` / Apollo `lookalike_organization_ids` + açıklanabilir benzerlik), 50'lik örnek, %70 kapısı | ✅ mantık / 🟡 |
| Maliyet tahmini + onay | ✅ |
| Leadmash | ⬜ public API yok → CSV import |
| Ayrı e-posta doğrulama sağlayıcısı | ⬜ (sağlayıcı statüleri kullanılıyor) |

## Phase 5 — Campaign Preparation
| Campaign Builder, değişken eşleştirme, gerçek değerlerle önizleme, eksik değişkende engelleme | ✅ mantık / 🟡 |
| Rastgele 20 lead QC örneği | ✅ |
| CSV export (formula-injection güvenli) | 🟡 |
| Instantly'ye aktarım (idempotent, son suppression kontrolü, açık onay, başlatma yok) | 🟡 |
| Yeni Instantly kampanyası (aktif dönerse otomatik pause) | 🟡 |

## Phase 6 — Continuous Intelligence
| Kalıcı iş kuyruğu, retry, dead-letter, worker, Vercel cron, pg_cron seçeneği | ✅ (db:verify claim/dedupe) |
| Canlı senkronizasyon (webhook + 15 dk / 60 dk / 24 saat) | 🟡 |
| Zamanlanmış keşif + havuz yenileme + bütçe durdurma + bildirim | 🟡 |
| Performans geri besleme döngüsü (ICP önerileri) | 🟡 |

## Acceptance criteria (Bölüm 31)
1–3 (Instantly arşiv, leadler/değişkenler, canlı senk.) → `INSTANTLY_API_KEY` + webhook ile doğrulanacak.
4–5 (import, duplicate/exclusion) → mantık test edildi; Supabase ile UI doğrulaması bekliyor.
6–7 (Apify araştırması, kanıtlı sinyaller) → sinyaller fixture'larla test edildi; `APIFY_TOKEN` ile canlı doğrulama.
8–10 (A/B/C, değişkenler, düşük güven → inceleme) → ✅ testli.
11–12 (CSV, Instantly aktarımı) → 🟡. 13 (gerçek kaynaklardan keşif) → Apollo/Prospeo anahtarı gerekli.
14 (terminal kapalıyken zamanlanmış keşif) → worker/pg_cron ile. 15 (ICP önerisi) → 🟡. 16 (maliyet) → 🟡.
17 (onaysız kampanya başlatma yok) → ✅ kod düzeyinde garanti (`/activate` çağrılmaz, push onay ister).

## Sonraki adımlar
1. Supabase projesi oluştur, migration'ı uygula, Vercel'e deploy et (USER_GUIDE_TR.md).
2. `INSTANTLY_API_KEY` ekle → “Tüm kampanyaları senkronize et” → arşivi doğrula → webhook kaydet.
3. `APIFY_TOKEN` → küçük bir import (10–20 firma) ile araştırma ve sinyal kalitesini kontrol et; ilk browser
   crawl snapshot'ında `<script` korunuyor mu bak.
4. Apollo/Prospeo anahtarları → 50 firmalık keşif + lookalike örneği.
