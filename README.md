# Callypso Lead Intelligence

Gerçek verilerle çalışan B2B müşteri kazanım ve satış istihbaratı platformu:

**Instantly API V2 (polling, webhook yok)** ile kampanya arşivi ve yanıt takibi → geçmiş kampanyalardan öğrenen
hedef kitle önerileri → **Apollo URL Builder** (Apollo API anahtarı gerekmez) → **LeadMash** üzerinden manuel liste
→ CSV/XLSX import → Apify web sitesi araştırması, kanıta dayalı sinyaller, A/B/C skor, kişiselleştirme
(`marka`, `altyapi`, `gozlem_1`, `gozlem_2`) → inceleme kuyruğu → onaylı leadlerin Instantly'ye aktarımı.

Ek abonelik gerektirmez: Apollo API, LeadMash API ve Instantly webhook kullanılmaz (Apollo/Prospeo API
entegrasyonları kodda opsiyonel olarak durur, anahtar yoksa devre dışıdır).

**Canlı adres:** https://lead-machine-3kud.vercel.app (Vercel projesi `lead-machine-3kud`; kurulum için USER_GUIDE_TR.md)

> Mock veri yoktur. Bir entegrasyonun anahtarı yoksa arayüz **"Bağlı değil"** gösterir; API'nin
> sağlamadığı metrikler **"unavailable"** olarak işaretlenir.

## Hızlı başlangıç

```bash
npm install
cp .env.example .env.local   # değerleri doldurun (USER_GUIDE_TR.md)
npm run dev                  # http://localhost:3000
npm run worker               # ayrı terminalde: arka plan işleri
```

Supabase migration'ları (sırayla): `supabase/migrations/20261201000001_core_schema.sql`,
`supabase/migrations/20261202000001_apollo_urls_polling.sql` — Supabase SQL Editor'de çalıştırın (veya `supabase db push`).
Polling için arka plan çalıştırıcısı: `supabase/optional/pg_cron_tick.sql` (ücretsiz).

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` / `npm start` | Production build |
| `npm run worker` | Arka plan worker'ı (iş kuyruğu + zamanlayıcı) |
| `npm test` | Birim/entegrasyon testleri (Apollo URL motoru + doküman örnekleri, polling, mock Instantly API, LeadMash import, sinyal motoru, kişiselleştirme, skor, QC, SSRF) |
| `npm run typecheck` / `npm run lint` | Tip ve lint kontrolü |
| `npm run db:verify` | Migration + RLS + iş kuyruğu testleri (boş bir Postgres'e, `DATABASE_URL` ile) |

## Dokümanlar

- [USER_GUIDE_TR.md](USER_GUIDE_TR.md) — kurulum, API anahtarları, kullanım (adım adım, Türkçe)
- [ARCHITECTURE.md](ARCHITECTURE.md) — mimari, veri akışı, güvenlik
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — tablolar ve ilişkiler
- [API_INTEGRATIONS.md](API_INTEGRATIONS.md) — kullanılan endpoint'ler, doğrulanmış/doğrulanmamış noktalar
- [AUTOMATION_GUIDE.md](AUTOMATION_GUIDE.md) — Instantly polling, pg_cron/worker, haftalık öneriler, bütçe
- [docs/apollo-url-rules.md](docs/apollo-url-rules.md) — Apollo URL parametreleri, Türkiye/global kuralları, örnekler
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — fazlar, durum, kabul kriterleri
- [UI_UX_DESIGN_SYSTEM.md](UI_UX_DESIGN_SYSTEM.md) — renkler, tipografi, hareket, erişilebilirlik (Premium Turquoise)
- [COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md) — yeniden kullanılabilir bileşenler
- [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md) — ölçülen sorunlar, önce/sonra rakamları
- [PERFORMANCE_OPTIMIZATION.md](PERFORMANCE_OPTIMIZATION.md) — yapılan optimizasyonlar ve korunması için kurallar
- `.claude/skills/` — Claude Code ile manuel operasyonlar için 14 skill

## Teknoloji

Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 (shadcn tarzı bileşenler) · Supabase (Postgres, Auth,
Storage, RLS) · Postgres tabanlı kalıcı iş kuyruğu + pg_cron / Node worker · Apify · Instantly API V2 (polling) · Apollo URL Builder · LeadMash (CSV) ·
LLM soyutlaması (Anthropic/OpenAI) · Vercel · GitHub Actions.
