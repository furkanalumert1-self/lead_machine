# Kullanım Kılavuzu (Türkçe)

**Canlı adres:** https://lead-machine-3kud.vercel.app

Yeni çalışma şekli kısaca:
**Instantly (yalnızca API anahtarı, webhook yok) → geçmiş kampanya analizi → hedef kitle önerisi → Apollo URL →
LeadMash'ten liste (manuel) → CSV yükleme (manuel) → otomatik araştırma, puanlama, kişiselleştirme → onay → Instantly.**

Ek abonelik gerekmez: Apollo API, LeadMash API ve Instantly webhook kullanılmaz.

---

## 0. İlk kurulum (bir kez)

### 0.1 Supabase
1. https://supabase.com → **New project** (bölge: **Frankfurt / eu-central-1**; uygulama Vercel'de `fra1` bölgesinde çalışır, aynı bölge her sayfayı hızlandırır).
   Mevcut projenin bölgesini görmek için: **Project Settings → General → Region**.
2. **SQL Editor → New query** → repodaki üç dosyayı **sırayla** çalıştırın (her biri bir kez):
   1. `supabase/migrations/20261201000001_core_schema.sql`
   2. `supabase/migrations/20261202000001_apollo_urls_polling.sql`
   3. `supabase/migrations/20261203000001_performance.sql` (hız: indeksler, hızlı RLS, dashboard RPC'leri; veri silmez)

   3\. dosya çalıştırılmazsa uygulama yine çalışır ama yavaş yoldan; dashboard grafiğinde bunu söyleyen bir uyarı görünür.
3. **Project Settings → API** sayfasından `Project URL`, `anon public` ve `service_role` anahtarlarını alın.

### 0.2 Vercel ortam değişkenleri
Vercel → `lead-machine-3kud` projesi → **Settings → Environment Variables**:

| Ad | Değer |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (gizli) |
| `CRON_SECRET` | Uzun rastgele bir metin |
| `APP_URL` | `https://lead-machine-3kud.vercel.app` |
| `INSTANTLY_API_KEY` | Bölüm 1'de alınacak |
| `APIFY_TOKEN` | Bölüm 9 için (araştırma) |

Ekledikten sonra **Deployments → … → Redeploy**. Siteyi açıp **Kayıt olun** (e-posta + şifre).

### 0.3 Arka plan çalıştırıcısı (zorunlu — polling için)
Vercel'in ücretsiz planı zamanlanmış görevi günde bir kez çalıştırır; 5 dakikalık polling için **Supabase pg_cron** kullanın (ücretsiz):
1. Supabase → **Database → Extensions** → `pg_cron` ve `pg_net`'i açın.
2. `supabase/optional/pg_cron_tick.sql` dosyasında `YOUR-APP.vercel.app` → `lead-machine-3kud.vercel.app` ve
   `YOUR_CRON_SECRET` → Vercel'deki `CRON_SECRET` değerini yazıp SQL Editor'de çalıştırın.

Artık bilgisayarınız kapalıyken de her dakika kuyruktaki işler işlenir. Çok büyük ilk senkronizasyon veya yoğun
araştırma için isteğe bağlı ayrı worker: `AUTOMATION_GUIDE.md`.

---

## 1. Instantly API anahtarı nasıl tanımlanır?
1. Instantly → **Settings → Integrations → API Keys → Create API Key**.
   Scope olarak `all:all` en kolayıdır; daha güvenlisi `campaigns:all`, `leads:all`, `emails:read`.
   (Webhook scope'u gerekmez.) Anahtar yalnızca bir kez gösterilir.
2. Anahtarı **sohbete yapıştırmayın**; Vercel'de `INSTANTLY_API_KEY` olarak ekleyip Redeploy edin.
3. Uygulamada **System → Integrations** → **Test API Connection**. Tabloda her endpoint için
   `available` / `forbidden (403: scope yok)` / `payment_required (402)` görünür. Erişilemeyen veriler uygulamada
   "unavailable" yazar — uydurulmaz.

## 2. İlk geçmiş senkronizasyon (historical sync) nasıl başlatılır?
**Integrations → Start Initial Sync.** Tüm kampanyalar, mail sekansları (konu, gövde, follow-up), leadler ve
custom değişkenleri, Unibox yanıtları, bounce/unsubscribe kayıtları ve metrikler arka planda çekilir.
İlerlemeyi **Sync History** sayfasında görürsünüz. Yarıda kesilirse **Resume Failed Sync** kaldığı yerden devam eder.
Instantly'de silinen kampanyalar arşivden silinmez, "deleted remotely" olarak işaretlenir.

## 3. Polling ayarları nasıl değiştirilir?
**Integrations** sayfasındaki tablo: her veri tipi için aralığı (dakika) değiştirip **Kaydet**. Varsayılanlar:
yanıtlar 5 dk, bounce/unsubscribe 5 dk, aktif kampanya leadleri 15 dk, kampanya durumları/yeni kampanyalar 15 dk,
analytics 30 dk, tam mutabakat 24 saat, ICP 24 saat, hedef kitle önerileri haftalık (pazartesi).
**Pause Auto Sync** otomatik senkronizasyonu durdurur (manuel butonlar çalışmaya devam eder).
Dashboard'da "gecikmiş (stale)" uyarısı görürseniz pg_cron kurulumunu (0.3) kontrol edin.

## 4. Geçmiş kampanya nasıl analiz edilir?
**Campaign Archive** → kampanyayı açın:
- *Overview*: ürün/ülke/sektör atayın (analizlerin doğru gruplanması için önemli).
- *Sequences*: geçmiş mail metinleri ve değişkenler. *Leads*: custom değişkenleriyle tüm leadler.
- *Audience Analysis*: sektör, unvan, çalışan sayısı, ülke kırılımları (iletişim sayısı ve olumlu yanıt oranıyla; küçük örneklem uyarısı).
- *AI Insights*: kural tabanlı içgörüler. **Analyze Campaign**, **Export Leads**, **View Positive Replies** butonları üstte.

## 5. Yeni hedef kitle nasıl oluşturulur?
- Kampanya detayında **Generate New Audience** → başarılı segmentlerden öneri + Apollo URL oluşur.
- **Lead Discovery → Audience Recommendations**: haftalık otomatik öneriler, "Şimdi öneri üret", kampanyadan veya
  referans firmalardan üretme. **Kabul et** ile öneri kayıtlı aramaya dönüşür.
- Olumlu yanıt kazanılmış müşteri sayılmaz; yetersiz veri varsa açıkça belirtilir.

## 6. Apollo URL nasıl üretilir?
**Lead Discovery → Apollo URL Builder**:
1. Mod seçin: **AI Guided** (ürününüzü doğal dilde anlatın), **Manual**, **Campaign-Based** veya **Reference Companies**.
2. Ülke seçin (Türkiye seçilince Turkey Search Mode: Türkçe+İngilizce unvanlar, `Turkey` konumu, verified + likely_to_engage, 11–100 çalışan).
3. Unvan, kıdem, çalışan sayısı, sektör kelimeleri, teknoloji ve e-posta filtrelerini düzenleyin. ikas/Ticimax gibi
   platformlar URL'e eklenmez; import sonrası araştırmayla filtrelenir.
4. Sağdaki URL anında güncellenir → **Copy URL** / **Open in Apollo** → **Save Search**.
5. Apollo'da gördüğünüz toplam sonuç sayısını arama detayına girin; sistem genişletme/daraltma önerir ve her birini
   yeni versiyon olarak kaydedebilirsiniz (eski URL'ler silinmez).

## 7. LeadMash üzerinden liste nasıl alınır?
1. Kayıtlı aramada **Copy URL** → **Open LeadMash** (https://www.leadmash.io/).
2. URL'i LeadMash'e yapıştırıp listeyi CSV veya Excel olarak indirin (LeadMash'in kendi adımlarıyla, kendi hesabınızla).

## 8. CSV nasıl yüklenir?
Kayıtlı aramada **Import LeadMash CSV** (veya **LeadMash Imports → CSV yükle**). Arama, ürün, kaynak ve isteğe bağlı
hedef kampanya seçin → sütun eşleştirmesini kontrol edin → başlatın. Bağımsız dosyalar da yüklenebilir.
Sistem: e-posta/domain normalizasyonu, dosya içi duplicate, **Instantly geçmişiyle karşılaştırma** (daha önce
iletişim kurulanlar yeni cold outreach'ten çıkarılır), exclusion/suppression, eksik alan tespiti yapar ve özet gösterir.
Dosyadaki "Email Status" korunur; **likely_to_engage ve catch-all doğrulanmış sayılmaz**.

## 9. Araştırma ve kişiselleştirme nasıl takip edilir?
Import bitince Apify araştırması **otomatik** başlar (aynı domain 30 gün içinde tekrar taranmaz).
- **Research & Personalization → Website Research / Research Jobs**: durum ve maliyet.
- **Saved Searches → arama detayı**: iş akışı durumu (CSV imported → research → personalization → review → campaign ready)
  ve "sonraki adım" ile dönüşüm hunisi.
- **Firma detayı**: sinyaller ve kanıtları, marka/kategori, `marka`, `altyapi`, `gozlem_1`, `gozlem_2`.

## 10. Leadler nasıl onaylanır?
**Lead Intelligence → Review Queue**: sekmeler (Ready for approval, Needs research, Low confidence, Invalid email…).
Sağ panelde firma, lead, e-posta durumu, skor/segment, teknolojiler, sinyaller, kanıtlar, gözlemler ve uyarılar yan yana.
Aksiyonlar: Onayla, Reddet, düzenle (cümleyi kaydet), Re-research, segment değiştir, Exclude company / contact, toplu onay/ret.
Zorunlu suppression'a takılan veya geçersiz e-postalı kayıtlar toplu onayla da onaylanamaz.

## 11. Instantly kampanyasına nasıl aktarılır?
**Campaign Operations → Campaign Builder**: ürün ve hedef kampanyayı seçin → **Aktarım taslağı oluştur** →
rastgele 20 leadlik önizleme (gerçek değerlerle) → `ONAYLIYORUM` yazın.
- Hedef kampanya **aktifse** ek onay kutusu gerekir (eklenen leadlere mail gidebilir).
- Bounce/unsubscribe verisi son 60 dakikada senkronize edilmediyse aktarım güvenlik için durur.
- "Instantly import sırasında doğrulasın" seçeneği Instantly'nin kendi doğrulamasını başlatır (Instantly kredisi kullanabilir).
- Uygulama hiçbir kampanyayı **başlatmaz**; başlatma Instantly'de sizin elinizdedir.

## 12. Otomasyonlar nasıl yönetilir?
- **Integrations**: polling aralıkları, Pause/Resume Auto Sync.
- **System → Automations**: lead havuzu eşiği (varsayılan 200 hazır lead; altına düşünce yeni Apollo URL önerileri +
  "LeadMash'ten yeni liste çekin" bildirimi), bütçe limitleri.
- Haftalık hedef kitle önerileri her pazartesi otomatik oluşur. Gerçek lead alınmadan lead oluşturulmuş gibi gösterilmez.
- **System → API Usage**: Instantly istek sayısı, Apify/LLM maliyetleri, nitelikli lead başına maliyet.

---

## Yeni arayüz (kısa tur)
- **Sol menü** gruplara ayrılır; `⟨|` ikonu ile daraltılır (tercih hatırlanır). Mobilde ☰ ile açılır.
- **Üst çubuk**: sayfa yolu, global arama (firma, lead, kampanya, kayıtlı arama), ürün filtresi, bildirimler, tema (açık/koyu), dil (TR/EN).
- **Lead / Firma Veritabanı**: yazdıkça arar (≈0,3 sn sonra), filtreler anında uygulanır, sayfa başına 25/50/100, "Kolonlar" ile kolon gizleme.
  Lead satırına tıklayınca detay sağdan açılır; liste yerinde kalır. Esc ile kapanır.
- **Onay Kuyruğu**: solda liste, sağda detay. Alttaki çubuktan **Onayla ve sonrakine geç** ile bir sonraki lead otomatik açılır.
  Suppression / geçersiz e-posta kayıtları onaylanamaz (buton kapalıdır).
- **Lead İçe Aktar**: dosyayı sürükleyip bırak → eşleştirme ekranında yükleme öncesi **kuru çalıştırma önizlemesi**
  (duplicate, zaten var, önceden iletişim, suppression, web sitesi eksik) → başlat → gerçek ilerleme çubuğu.
- **Apollo URL Oluşturucu**: 4 adımlı sihirbaz (Hedef ve yöntem → Kişiler → Firmalar → Kontrol ve kaydet) veya **Gelişmiş** mod. URL sağda canlı güncellenir.
- **Kampanya Oluşturucu**: 8 adımlı ilerleme (ürün → kampanya → lead seçimi → eşleştirme → önizleme/QC → suppression → açık onay → sonuç). Uygulama kampanya başlatmaz.
- **Ayarlar**: tema, dil, bildirimler ve diğer ayar sayfalarına kısayollar.

## Sık sorulanlar
- **"Bağlı değil":** İlgili env değişkeni yok veya Redeploy yapılmadı.
- **İşler `queued` bekliyor:** pg_cron (0.3) veya worker kurulu değil.
- **Bir veri "unavailable":** API anahtarınızın o endpoint'e yetkisi yok veya Instantly o metriği vermiyor (Integrations'taki tabloya bakın).
- **Sinyal "not_observed":** İncelenen sayfalarda görülmedi; firmada kesinlikle yok demek değildir.
- **Hitap neden "unknown":** İsimden tahmin yapılmaz.
- **KVKK silme talebi:** Lead detayında "kişisel veriyi sil" → kişi silinir, e-posta zorunlu suppression'a eklenir, denetim kaydına yazılır.
- **İYS / ticari ileti:** Unsubscribe ve suppression kuralları hiçbir onayla aşılamaz; alıcı izinleri ve İYS yükümlülükleri sizin sorumluluğunuzdadır.
