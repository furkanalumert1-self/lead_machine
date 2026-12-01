# Implementation Plan & Status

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
