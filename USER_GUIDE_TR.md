# Kullanım Kılavuzu (Türkçe)

Bu kılavuz kodlama bilgisi gerektirmeden uygulamayı kurmanız ve kullanmanız için hazırlandı.
Tüm API anahtarlarını bir anda girmeniz gerekmez — her faz için yalnızca o fazın anahtarı yeterli.

---

## Bölüm 1 — Kurulum (bir kez)

### 1.1 Supabase (veri tabanı + giriş)
1. https://supabase.com → **New project**. Bölge olarak `Frankfurt (eu-central-1)` önerilir (KVKK/GDPR açısından AB).
2. Proje açıldıktan sonra sol menü **SQL Editor** → **New query**.
3. Repodaki `supabase/migrations/20261201000001_core_schema.sql` dosyasının tamamını kopyalayıp yapıştırın → **Run**.
   “Success” görmelisiniz.
4. **Project Settings → API** sayfasından şunları not edin:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (**gizli**, kimseyle paylaşmayın)
5. **Authentication → URL Configuration**: Site URL olarak Vercel adresinizi girin (1.2'den sonra).

### 1.2 Vercel (web uygulaması)
> **Hazır:** Vercel projesi oluşturuldu ve deploy edildi → **https://lead-machine-drab.vercel.app**
> (proje adı `lead-machine`). Supabase değişkenleri girilene kadar “Kurulum gerekli” sayfası görünür.
> Şu an production branch'i `claude/epic-fermat-x5qkm3`; kodu `main`'e birleştirirseniz Vercel → Settings → Git
> bölümünden production branch'i `main` yapın. Her push otomatik yeniden deploy eder.
>
> Not: `*-furkanalumert1-selfs-projects.vercel.app` önizleme adresleri Vercel girişi ister (Deployment Protection);
> Instantly webhook'u ve pg_cron için **lead-machine-drab.vercel.app** adresini kullanın.

Sıfırdan kurmak isterseniz: https://vercel.com → GitHub ile giriş → **Add New → Project** → `lead_machine` reposunu seçin.
2. Vercel → `lead-machine` projesi → **Settings → Environment Variables** bölümüne şunları ekleyin:
   | Ad | Değer |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | 1.1'den |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 1.1'den |
   | `SUPABASE_SERVICE_ROLE_KEY` | 1.1'den |
   | `CRON_SECRET` | Uzun rastgele bir metin (ör. bir şifre üreticiden 40 karakter) |
   | `APP_URL` | `https://lead-machine-drab.vercel.app` |
3. **Deployments → … → Redeploy**. Bittiğinde https://lead-machine-drab.vercel.app adresini açın → **Kayıt olun** (e-posta + şifre). E-postadaki doğrulama linkine tıklayın.
4. İlk girişte üç ürün (Callypso Engage, OmniExport, GeoAdra) ve zorunlu exclusion listeleri otomatik oluşur.

### 1.3 Arka plan işleri (senkronizasyon ve araştırmalar için gerekli)
En kolay yol (ek sunucu gerektirmez): **Supabase pg_cron**
1. Supabase → **Database → Extensions** → `pg_cron` ve `pg_net`'i etkinleştirin.
2. `supabase/optional/pg_cron_tick.sql` dosyasındaki `YOUR-APP.vercel.app` (→ `lead-machine-drab.vercel.app`) ve `YOUR_CRON_SECRET` kısımlarını
   kendi değerlerinizle değiştirip SQL Editor'de çalıştırın. Artık işler her dakika işlenir.

Yoğun kullanım için ayrıca bir **worker** çalıştırın (Railway veya Render):
- Render: **New → Blueprint** → bu repo → `render.yaml` otomatik okunur → env değişkenlerini girin.
- Railway: **New Project → Deploy from GitHub** → Dockerfile olarak `Dockerfile.worker` seçin → aynı env değişkenleri.

Ayrıntılar: `AUTOMATION_GUIDE.md`.

---

## Bölüm 2 — Faz 1: Instantly bağlantısı ve kampanya arşivi

1. Instantly → **Settings → Integrations → API Keys → Create API Key**.
   Yetkiler (scopes): `campaigns`, `leads`, `emails`, `webhooks` için okuma + oluşturma + güncelleme
   (en kolayı `all:all`, daha güvenlisi yalnızca bu kaynaklar).
2. Vercel → Environment Variables:
   - `INSTANTLY_API_KEY` = oluşturduğunuz anahtar
   - `INSTANTLY_WEBHOOK_SECRET` = uzun rastgele bir metin
3. Vercel → **Deployments → … → Redeploy** (env değişikliklerinin geçerli olması için).
4. Uygulamada **Entegrasyon Ayarları** → “Bağlantıyı test et” → **Bağlı** görmelisiniz.
5. “**Tüm kampanyaları senkronize et**” → tüm geçmiş kampanyalar, sekanslar ve leadler arka planda çekilir.
   İlerlemeyi aynı sayfadaki *checkpoint* tablosundan veya **İş Geçmişi** sayfasından izleyin. Yarıda kesilirse kaldığı yerden devam eder.
6. “**Webhook kaydet**” → yeni yanıtlar, bounce ve unsubscribe olayları anında gelir.
7. **Kampanya Arşivi**'nde her kampanyayı açın, *Overview* sekmesinden ürün/ülke/sektör atayın (filtreleme ve analiz için).

> Instantly'de silinen kampanyalar burada silinmez; “deleted remotely” etiketi alır.
> API'nin vermediği metrikler “unavailable” yazar — bu bir hata değildir.

---

## Bölüm 3 — Faz 2: Yanıt analizi ve ICP
- **Yanıt İstihbaratı**: Her yanıtın kategorisi, güven skoru ve nedeni görünür. Yanlışsa açılır menüden değiştirin.
  LLM kullanmak isterseniz `LLM_PROVIDER=anthropic` ve `ANTHROPIC_API_KEY` ekleyin (https://console.anthropic.com → API Keys).
- **Satış pipeline** (Yanıt İstihbaratı → Satış pipeline sekmesi veya lead detayı): aşamaları siz güncellersiniz.
  `closed_won` işaretlenen firma otomatik olarak “mevcut müşteri” exclusion'ına eklenir.
- **ICP Profilleri** → “Kampanya sonuçlarından öneri üret”. Öneri *proposed* olarak gelir; siz onaylamadan aktif olmaz.

## Bölüm 4 — Faz 3: Lead listesi yükleme ve web sitesi araştırması
1. Apify: https://console.apify.com → **Settings → API & Integrations** → Personal API token → `APIFY_TOKEN`. Redeploy.
2. **Bütçe**: Otomasyonlar → Bütçe limitleri → ör. `apify` günlük $2.
3. **Lead İçe Aktar** → CSV/XLSX seçin → ürün seçin → sütun eşleştirmesini kontrol edin → başlatın.
   Sonuç ekranında toplam satır, tekil kişi/firma, duplicate, daha önce iletişim kurulan, hariç tutulan,
   eksik web sitesi/e-posta sayıları görünür.
4. Araştırma otomatik kuyruğa girer. **Web Sitesi Araştırması** sayfasından durumu, tahmini ve gerçek maliyeti izleyin.
5. **İnceleme Kuyruğu**: *Ready for approval* sekmesindeki leadleri inceleyin. Sağ panelde firma, kişi, sinyaller ve
   **kanıtları**, skor nedenleri, gözlem cümleleri yan yana görünür. Cümleyi düzeltip “Kaydet” → bir daha otomatik değişmez.
   Toplu onay/ret için kutuları işaretleyin.

## Bölüm 5 — Faz 4: Yeni lead keşfi
1. Apollo: https://app.apollo.io → **Settings → Integrations → API** → anahtar oluşturun → `APOLLO_API_KEY`.
   Prospeo: https://app.prospeo.io/api → `PROSPEO_API_KEY`. Redeploy.
2. **Lead Keşfi** → kriterleri girin → “Maliyeti hesapla” → tahmini maliyeti görün → “Onayla ve başlat”.
3. **Benzer Firma Keşfi**: Olumlu sonuç aldığınız 1–10 firmayı seçin → 50 firmalık örnek → her firmayı
   “Uygun / Değil” işaretleyin. %70 uygunluk sağlanınca geniş araştırmaya geçebilirsiniz.

## Bölüm 6 — Faz 5: Kampanyaya aktarım
1. **Kampanya Oluşturucu** → ürün ve hedef kampanyayı seçin. Aynı firmadan birden fazla kişi varsa varsayılan
   olarak yalnızca ilki seçilidir (aynı anda aynı firmaya birden fazla mail gitmesin diye).
2. “Aktarım taslağı oluştur” → **rastgele 20 leadlik önizleme** gerçek değerlerle görünür. Eksik değişken varsa aktarım engellenir.
3. Kutuya `ONAYLIYORUM` yazıp onaylayın. Leadler kampanyaya **eklenir**, kampanya **başlatılmaz**.
   Başlatmayı Instantly üzerinden siz yaparsınız.
4. Alternatif: “CSV indir” veya “hazır kitle olarak kaydet”.

## Bölüm 7 — Faz 6: Sürekli lead üretimi
**Otomasyonlar → Yeni kural**: ör. “OmniExport · Türkiye makine üreticileri · günlük 50 firma · firma başına 2 kişi ·
min skor 75 · günlük maks $5 · hafta içi”. Kural kapalı oluşur, “Etkinleştir” ile başlar.
Havuz yenileme kuralı: hazır lead 200'ün altına düşünce 300 firma araştırır. Bütçe aşılırsa durur ve bildirim gelir.

---

## Bölüm 8 — Yerel bilgisayarda çalıştırma (isteğe bağlı)
1. Node.js 20+ kurun (https://nodejs.org).
2. Terminalde:
   ```bash
   git clone <repo-adresi> && cd lead_machine
   npm install
   cp .env.example .env.local
   ```
3. `.env.local` dosyasını bir metin editörüyle açıp değerleri doldurun.
4. `npm run dev` → http://localhost:3000 ve ayrı bir terminalde `npm run worker`.

## Sık sorulanlar
- **“Bağlı değil” yazıyor:** İlgili env değişkeni eksik veya Redeploy yapılmadı.
- **İşler ilerlemiyor:** Bölüm 1.3'teki pg_cron veya worker kurulu değil. İş Geçmişi'nde işler `queued` bekliyorsa çalıştırıcı yoktur.
- **Bir sinyal “not_observed”:** İncelenen sayfalarda görülmedi demektir, firmada kesinlikle olmadığı anlamına gelmez.
- **Hitap (Bey/Hanım) neden “unknown”:** İsimden tahmin yapılmaz; yalnızca dosyada açıkça varsa kaydedilir.
- **KVKK silme talebi:** Lead detayında “kişisel veriyi sil” → kişi silinir, tekrar iletişim kurulmaması için e-posta
  zorunlu suppression listesine eklenir, işlem denetim kaydına yazılır.
