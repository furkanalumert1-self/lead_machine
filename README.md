# Callypso Lead Intelligence

Gerçek verilerle çalışan B2B müşteri kazanım ve satış istihbaratı platformu: Instantly kampanya arşivi,
merkezi lead/firma veritabanı, Apify ile web sitesi araştırması, kanıta dayalı sinyal çıkarma,
A/B/C skorlama, kişiselleştirilmiş gözlem cümleleri (`marka`, `altyapi`, `gozlem_1`, `gozlem_2`),
inceleme kuyruğu ve onaylı leadlerin Instantly'ye aktarımı.

**Canlı adres:** https://lead-machine-drab.vercel.app (Vercel projesi `lead-machine`; kurulum için USER_GUIDE_TR.md)

> Mock veri yoktur. Bir entegrasyonun anahtarı yoksa arayüz **"Bağlı değil"** gösterir; API'nin
> sağlamadığı metrikler **"unavailable"** olarak işaretlenir.

## Hızlı başlangıç

```bash
npm install
cp .env.example .env.local   # değerleri doldurun (USER_GUIDE_TR.md)
npm run dev                  # http://localhost:3000
npm run worker               # ayrı terminalde: arka plan işleri
```

Supabase migration'ı: `supabase/migrations/20261201000001_core_schema.sql` dosyasını Supabase SQL
Editor'de çalıştırın (veya `supabase db push`).

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` / `npm start` | Production build |
| `npm run worker` | Arka plan worker'ı (iş kuyruğu + zamanlayıcı) |
| `npm test` | Birim testleri (sinyal motoru, kişiselleştirme, skor, QC, import, Instantly mapper, SSRF) |
| `npm run typecheck` / `npm run lint` | Tip ve lint kontrolü |
| `npm run db:verify` | Migration + RLS + iş kuyruğu testleri (boş bir Postgres'e, `DATABASE_URL` ile) |

## Dokümanlar

- [USER_GUIDE_TR.md](USER_GUIDE_TR.md) — kurulum, API anahtarları, kullanım (adım adım, Türkçe)
- [ARCHITECTURE.md](ARCHITECTURE.md) — mimari, veri akışı, güvenlik
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — tablolar ve ilişkiler
- [API_INTEGRATIONS.md](API_INTEGRATIONS.md) — kullanılan endpoint'ler, doğrulanmış/doğrulanmamış noktalar
- [AUTOMATION_GUIDE.md](AUTOMATION_GUIDE.md) — worker, cron, zamanlanmış keşif, bütçe
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — fazlar, durum, kabul kriterleri
- `.claude/skills/` — Claude Code ile manuel operasyonlar için 12 skill

## Teknoloji

Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 (shadcn tarzı bileşenler) · Supabase (Postgres, Auth,
Storage, RLS) · Postgres tabanlı kalıcı iş kuyruğu + Node worker · Apify · Instantly API V2 · Apollo · Prospeo ·
LLM soyutlaması (Anthropic/OpenAI) · Vercel · GitHub Actions.
