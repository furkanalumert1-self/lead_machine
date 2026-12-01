# Otomasyon Rehberi (Automation Guide)

Canlı otomasyonlar **Claude Code terminaline bağlı değildir**. Tüm işler Supabase'teki `jobs` tablosuna yazılır ve
aşağıdaki çalıştırıcılardan biri (veya birkaçı) tarafından işlenir.

## 1. Çalıştırıcı seçenekleri

| Seçenek | Ne zaman | Kurulum |
|---|---|---|
| **A. Ayrı worker (önerilen)** | Yoğun araştırma, büyük ilk senkronizasyon | `npm run worker` — Railway / Render (`render.yaml`) / Fly.io / herhangi bir Docker sunucusu (`Dockerfile.worker`). Env: Supabase URL + service role + entegrasyon anahtarları. |
| **B. Supabase pg_cron** | Hafif kullanım, Vercel Hobby planı | `supabase/optional/pg_cron_tick.sql` içindeki URL ve `CRON_SECRET`'ı doldurup SQL Editor'de çalıştırın → her dakika `/api/cron/tick` çağrılır (~50 sn iş işler). |
| **C. Vercel Cron** | Yedek | `vercel.json` günde bir kez çağırır (tüm planlarda çalışır). Vercel Pro'da `schedule` değerini `* * * * *` yapabilirsiniz. |

Hepsi aynı anda çalışabilir: işler `FOR UPDATE SKIP LOCKED` ile alınır, bir iş iki kez işlenmez. 15 dakikadan uzun
kilitli kalan iş (çökmüş worker) otomatik geri alınır.

## 2. Varsayılan senkronizasyon takvimi
Instantly senkronizasyonu ilk kez başlatıldığında oluşturulur, **Otomasyonlar → Senkronizasyon takvimi**nden değiştirilebilir:

| İş | Aralık | Ne yapar |
|---|---|---|
| Webhook | anında | `reply_received`, `email_bounced`, `lead_unsubscribed`, `lead_interested`, `lead_meeting_booked`… olayları kaydeder, suppression ve pipeline'ı günceller |
| `instantly.sync_status` | 15 dk | Kampanya listesi + aktif kampanyaların leadleri + son 2 günün yanıtları |
| `instantly.sync_metrics` | 60 dk | Analytics + saatlik snapshot |
| `instantly.reconcile` | 24 saat | Tüm kampanyalar + tüm leadler + yanıtlar (tam mutabakat; Instantly'de silinenler `deleted_remotely` olur) |

## 3. Zamanlanmış lead keşfi
**Otomasyonlar → Yeni kural**:
- *Zamanlanmış keşif*: her gün (isteğe göre yalnızca hafta içi) `run_hour_utc` saatinden sonra bir kez; hedef firma
  sayısı, firma başına kişi, min skor, **maks günlük maliyet**.
- *Havuz yenileme*: saatte bir kontrol; ürün için hazır/onaylı lead sayısı `pool_min` altına düşerse `replenish_companies`
  kadar yeni firma araştırır (örn. 200'ün altına düşünce 300 firma).

Akış: firma bul → duplicate/exclusion → kişi bul → e-posta enrichment (doğrulanmış) → web sitesi araştırması →
sinyaller → skor → gözlem cümleleri → QC → **Review Queue**. Instantly aktarımı her zaman manuel onaydır.

Kurallar **kapalı** oluşturulur; etkinleştirmek için “Etkinleştir”e basın.

## 4. Bütçe ve kredi koruması
- **Otomasyonlar → Bütçe limitleri**: sağlayıcı bazında (veya `all`) günlük/aylık USD limiti.
- Her ücretli çağrıdan önce kontrol edilir; aşılacaksa iş `budget_stopped` olur, kuralın durumu güncellenir ve
  **bildirim** oluşur (Genel Bakış sayfasında görünür).
- Apify çalıştırmaları ayrıca `maxTotalChargeUsd` ile sınırlandırılır.
- Gerçek Apify maliyeti `usageTotalUsd`'den, Apollo/Prospeo maliyeti kredi × birim fiyat tahmininden kaydedilir
  (`api_usage.cost_is_estimate`).

## 5. Hata yönetimi
- Her iş en fazla `max_attempts` (varsayılan 5) kez, üstel bekleme ile (30 sn, 1, 2, 4… dk, maks 1 saat) denenir.
- Yapılandırma hataları (ör. API anahtarı yok) tekrar denenmez → `failed`.
- Tüm denemeler biterse `dead`. **İş Geçmişi & Loglar** sayfasından “Tekrar dene”.
- Senkronizasyon checkpoint'leri **Entegrasyon Ayarları** sayfasında görünür.

## 6. Claude Code skill'leri
`.claude/skills/` altındaki skill'ler geliştirme ve manuel operasyon içindir (ör. "son 7 günün yanıtlarını analiz et").
Production otomasyonu bunlara bağlı değildir.
