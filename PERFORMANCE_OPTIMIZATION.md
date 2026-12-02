# Performans Optimizasyonu: Ne yapıldı, nasıl korunur

Ölçümler ve önce/sonra rakamları: [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md).

## Navigasyon
- Tüm iç bağlantılar `next/link` (prefetch açık); GET filtre formları `next/form` → tam sayfa yenileme yok.
- `src/app/(app)/loading.tsx`: tıklama anında iskelet; kabuk (menü/üst çubuk) korunur.
- `src/app/(app)/error.tsx`: anlaşılır hata + tekrar dene + teknik detay.
- `next.config.ts` → `experimental.staleTimes { dynamic: 30, static: 300 }`: geri/ileri ve tekrar ziyaretler 30 sn içinde istemci cache'inden.
- Menüde tıklanan öğe sunucu yanıtı beklenmeden aktif görünür (`pendingHref`).

## Oturum ve bölge
- `src/middleware.ts`: oturum **bir kez** doğrulanır; kullanıcı/workspace bilgisi `x-cli-*` istek başlıklarıyla sayfalara geçer.
  İstemciden gelen aynı adlı başlıklar her istekte silinir (taklit edilemez).
- Workspace varsayılanları (ürünler, listeler, kurallar) günde bir kez `ensure_workspace_defaults()` RPC'si ile; `cli_ws` çerezi (`ws.uid`, 1 gün).
- `getServerClient` ve `getSessionContext` React `cache()` ile istek başına tekilleştirildi.
- `vercel.json` → `"regions": ["fra1"]`.

## Veritabanı (`supabase/migrations/20261203000001_performance.sql`)
- RLS: `workspace_id in (select public.user_workspace_ids())` → üyelik bir kez hesaplanır (initPlan), satır başına fonksiyon çağrısı yok.
  Yetki modeli aynı; RLS kapatılmadı.
- EXPLAIN ile doğrulanan indeksler: contacts(ws, created_at desc), companies(ws, updated_at desc), replies(ws, received_at desc),
  replies(contact_id), replies(campaign_id, received_at desc), campaign_leads(contact_id), campaign_leads(campaign_id, created_at),
  review_queue(ws, bucket, updated_at desc), review_queue(contact_id), sales_opportunities(contact_id), contact_emails(contact_id),
  notifications (okunmamış, kısmi), jobs(ws, status), campaigns(ws, created_remote_at desc), api_usage(ws, created_at).
- `dashboard_summary(p_product)`: tüm KPI'lar tek JSON (security invoker → RLS geçerli).
- `dashboard_series(p_days, p_product)`: günlük gönderim/yanıt/olumlu/toplantı serisi.

## Listeler
- Sunucu tarafı sayfalama, 25/50/100 (varsayılan 50), `count: "estimated"`.
- Arama 300 ms debounce, `router.replace` + `useTransition`: liste ekranda kalır (soluk), eski istek yenisini ezemez.
- Arama terimi PostgREST `or()` sözdizimine karışamaz (`, ( ) * % \` temizlenir).
- Lead detayı sağ çekmecede `/api/leads/[id]` ile tembel yüklenir; liste yeniden yüklenmez, açılan kayıt istemcide cache'lenir, `?open=` URL'e yazılır.
- Kolon görünürlüğü kullanıcı başına localStorage'da.

## Arka plan işleri
- Dış API'ler (Instantly, Apify, LLM) yalnızca kuyruk işlerinde; arayüz yalnızca Supabase okur.
- İçe aktarma her partide `processed_rows` yazar → gerçek ilerleme çubuğu; ekran 4 sn'de bir yalnızca sunucu bileşenini yeniler (sekme gizliyken durur).
- İçe aktarmadan önce salt okunur kuru çalıştırma: dosya içi duplicate, mevcut kişi, önceden iletişim, suppression (zorunlu dahil), eksik web sitesi.

## Kurallar (gerilememek için)
1. Yeni sayfada bağımsız sorguları `Promise.all` ile paralel çalıştır; döngü içinde `await` sorgu yazma.
2. Büyük tablo okuması = `range()` + uygun indeks. Yeni filtre kolonu → önce `EXPLAIN ANALYZE`.
3. İç bağlantı için `<a>` değil `Link`; GET formu için `next/form`.
4. Sunucu aksiyonu butonu = `Button` (otomatik bekleme + çift gönderim koruması). Başarı toast'ı yalnızca gerçek tamamlanmada (`successText`).
5. Dış API çağrısını sayfa render'ına koyma; iş kuyruğuna ekle.
