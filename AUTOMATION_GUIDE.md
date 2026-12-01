# Otomasyon Rehberi (Automation Guide)

Canlı otomasyonlar **Claude Code terminaline ve bilgisayarınıza bağlı değildir.** Tüm işler Supabase'teki kalıcı
`jobs` kuyruğuna yazılır; zamanlayıcı (`scheduled_jobs`) yalnızca kuyruğa iş ekler, uzun işleri çalıştırıcılar yürütür.

## 1. Çalıştırıcı seçenekleri (ek ücretli servis gerekmez)

| Seçenek | Maliyet | Ne zaman | Kurulum |
|---|---|---|---|
| **A. Supabase pg_cron → `/api/cron/tick` (önerilen başlangıç)** | $0 (Supabase Free + Vercel Hobby) | Polling (5 dk), orta ölçekli import/araştırma | `supabase/optional/pg_cron_tick.sql` — her dakika tick, her çağrıda ~50 sn iş işlenir |
| B. Ayrı worker (`npm run worker`) | Railway/Render ücretli olabilir | Çok büyük ilk senkronizasyon, binlerce firmalık araştırma | `Dockerfile.worker`, `render.yaml` |
| C. Vercel Cron | $0 | Yedek | `vercel.json` günde 1 (Hobby limiti). Vercel Pro'da `* * * * *` yapılabilir |

Değerlendirilen ama gerekmeyen: **Supabase Edge Functions** (aynı işi pg_cron + mevcut Next.js route ile yapıyoruz;
ayrı Deno kodu bakım maliyeti), **Trigger.dev** (ek ücretli servis). Çalıştırıcılar aynı anda çalışabilir:
işler `FOR UPDATE SKIP LOCKED` ile alınır; aynı işin iki kopyası `dedupe_key` ile engellenir; 15 dk'dan uzun kilitli
(çökmüş) iş geri alınır. Uzun işler (ilk senkronizasyon, Apify) zaman sınırında checkpoint'leyip kaldığı yerden devam eder.

## 2. Instantly API Polling (webhook yok)

Varsayılanlar (Integrations sayfasından değiştirilebilir; API limiti değil, başlangıç önerisidir):

| İş | Varsayılan | Yöntem |
|---|---|---|
| `instantly.sync_replies` | 5 dk | `GET /emails?email_type=received&min_timestamp_created=<son başarı − 30 dk>&sort_order=desc` — artımlı, örtüşen pencere |
| `instantly.sync_bounces` | 5 dk | `POST /leads/list` `filter=FILTER_VAL_BOUNCED` / `FILTER_VAL_UNSUBSCRIBED` → zorunlu suppression |
| `instantly.sync_active_leads` | 15 dk | Aktif kampanyaların leadleri; `timestamp_updated` değişmeyen leadler yeniden işlenmez |
| `instantly.sync_campaigns` | 15 dk | Kampanya listesi + durumlar; yeni kampanya görülürse leadleri hemen çekilir |
| `instantly.sync_metrics` | 30 dk | `/campaigns/analytics` (+ draft olmayanlar için overview) + snapshot |
| `instantly.reconcile` | 24 saat | Tüm kampanyalar + tüm leadler + son 3 günün yanıtları + bounce + metrik; Instantly'de silinenler `deleted_remotely` |
| `icp.daily` | 24 saat | Ürün başına ICP önerisi (yalnızca değiştiyse, onaysız aktif olmaz) |
| `audience.weekly` | Pazartesi 06:00 UTC | Son 30 gün → en iyi 3 segment → kullanılmamış 5 hedef kitle → Apollo URL'leri → bildirim |
| `pool.monitor` | 60 dk | Hazır lead < eşik (varsayılan 200) → öneriler + "LeadMash'ten liste çekin" bildirimi (günde en fazla 1) |

**Kurallar:** Checkpoint (`last_successful_sync`) yalnızca o çalışmanın tüm kayıtları kaydedildikten sonra ilerler.
Endpoint tarih filtresi desteklemiyorsa (ör. `leads/list`) tarih filtresi uydurulmaz; kontrollü sayfalama + kayıt
karşılaştırması + günlük mutabakat kullanılır. Tüm yazımlar idempotent upsert'tür.

**Hata yönetimi:** 429 → `Retry-After`'a uyulur, yoksa üstel bekleme + jitter. 401/402/403 → tekrar denenmez, Integrations'ta
açık mesaj (anahtar geçersiz / plan / scope). 5xx → kontrollü retry. Başarısız senkronizasyon daha önce kaydedilmiş veriyi silmez.
İstek sayısı ve 429 sayısı her çalışmada `sync_runs` ve `api_usage`'a yazılır.

**Aktarım güvenliği:** Bounce/unsubscribe polling'i son 60 dk içinde başarılı değilse Instantly'ye lead aktarımı durur.

## 3. Bütçe ve maliyet
- **Automations → Bütçe limitleri** (sağlayıcı bazında günlük/aylık). Aşılacaksa iş `budget_stopped` olur ve bildirim gelir.
- Apify gerçek maliyeti `usageTotalUsd`'den; LLM maliyeti token sayısından; Instantly istekleri $0 (sayılır).
- Aynı domain 30 gün içinde yeniden taranmaz; deterministik kurallar önce, LLM yalnızca belirsiz durumlarda.

## 4. Hata ayıklama
- **System → Sync History**: her polling çalışması (işlenen/yeni/güncellenen, istek, 429, süre, hata).
- **System → Job History & Logs**: kuyruk, deneme sayısı, "Tekrar dene".
- **Integrations**: checkpoint'ler, son hatalar, API izinleri, **Resume Failed Sync**, **Full Resync**.

## 5. Webhook (opsiyonel, gelecekte)
`WebhookSyncProvider` arayüzü hazırdır ancak aktif değildir. Instantly planınız webhook içerirse
Integrations → Gelişmiş bölümünden kaydedilebilir; olaylar ek hız sağlar ama polling yine çalışır.

## 6. Claude Code skill'leri
`.claude/skills/` (14 skill) geliştirme ve manuel operasyon içindir; production bunlara bağlı değildir.
