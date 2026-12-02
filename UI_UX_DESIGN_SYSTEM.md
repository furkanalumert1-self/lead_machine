# UI/UX Tasarım Sistemi: Premium Turquoise

Tek kaynak: `src/app/globals.css` (tokenlar) + `src/components/ui`, `src/components/app` (bileşenler).
Sayfalar renk kodu yazmaz; semantik sınıflar kullanır (`bg-card`, `text-muted-foreground`, `bg-primary`, `text-error`…).

## Renkler

| Token | Açık | Koyu | Kullanım |
|---|---|---|---|
| `primary` | #0D9488 | #2DD4BF | Birincil buton, aktif menü, odak |
| `primary-hover` | #0F766E | #5EEAD4 | Hover |
| `accent` / `accent-bright` | #14B8A6 / #2DD4BF | #2DD4BF / #5EEAD4 | Vurgu, grafik, odak halkası |
| `accent-soft` / `accent-bg` | #CCFBF1 / #F0FDFA | #134E4A / #0F2F31 | İkon zemini, seçili satır |
| `background` | #F5FAFA | #0B1C22 | Sayfa zemini |
| `card` | #FFFFFF | #122A30 | Kart, tablo, çekmece |
| `foreground` | #102A33 | #E5F5F3 | Metin |
| `muted-foreground` | #5B6B7E | #94B4B8 | İkincil metin (AA kontrastlı) |
| `border` | #DCE8E8 | #25434A | Çizgiler |
| `sidebar` | #102E35 | #09191E | Sol menü |
| success / warning / error / info | #16A34A / #D97706 / #DC2626 / #0284C7 | yumuşak zemin + açık metin | Durum rozetleri, bildirimler |

Gradyanlar: `.bg-gradient-brand` (#0F766E → #14B8A6, birincil CTA), `.bg-gradient-hero` (#102E35 → #115E59 → #0D9488, karşılama kartı).

Tema: açık / koyu / sistem. Seçim `theme` çerezinde; `<html data-theme>` sunucuda basılır (yanıp sönme yok).
Sistem modunda `prefers-color-scheme` uygulanır.

## Tipografi
- Başlıklar: **Plus Jakarta Sans** 600/700 (`font-display`).
- Metin: **Geist**; kod/URL: Geist Mono.
- Sayılar: `.tabular` (tabular-nums) — KPI, tablo, sayfalama.
- Ölçek: sayfa başlığı 28px, kart başlığı 15–16px, gövde 13–14px, yardımcı 11–12px.

## Ölçüler
- Radius: 8 (sm) · 10 (input/buton) · 16 (kart) · 20 · 24 (hero).
- Gölge: `shadow-card` (çok hafif), `shadow-pop` (menü, çekmece, hover).
- Kabuk: sol menü 256px / daraltılmış 72px; üst çubuk 64px, yapışkan.
- Boşluk: sayfa kenarı 16px (mobil) → 32px (masaüstü); kart içi 16–20px.

## Hareket
- Tüm geçişler 100–200 ms (`duration-150`), buton basışında `scale(0.97)`.
- `anim-fade`, `anim-up` (menü/popover), `anim-drawer` (sağdan çekmece), `.skeleton` (shimmer).
- `prefers-reduced-motion: reduce` → tüm animasyonlar kapanır.

## Etkileşim kuralları
1. Her tıklama ≤100 ms içinde görsel tepki verir (hover/active CSS; form butonunda spinner + devre dışı).
2. Sahte ilerleme veya sahte başarı yok: ilerleme çubukları veritabanındaki gerçek sayılardan, toast'lar gerçek tamamlanmadan sonra.
3. Boş durumlar ne yapılacağını söyler ve tek bir aksiyon önerir.
4. Hata durumları anlaşılır Türkçe mesaj + "Tekrar dene" + açılır teknik detay.
5. Durum yalnızca renkle anlatılmaz: rozet = nokta + metin; skor = sayı + çubuk; QC = ikon + aria-label.
6. Dil karışmaz: TR modunda tüm etiketler Türkçe (ürün/özel adlar hariç: Instantly, Apollo, LeadMash, ICP).

## Erişilebilirlik (WCAG AA)
- Metin kontrastı ≥ 4.5:1 (muted-foreground bu yüzden #64748B yerine #5B6B7E).
- Görünür odak halkası (`ring-accent`), klavye ile satır açma (Enter), çekmece Esc ile kapanır ve odağı geri verir.
- `aria-current` (menü, adımlar), `aria-busy` (bekleyen liste/buton), `role=dialog` + `aria-modal` (çekmece), `role=progressbar`.

## Responsive
Test edilen genişlikler: 1920 · 1440 · 1280 · 1024 · 768 · 390 (açık + koyu). 1024 altı menü çekmeceye dönüşür,
tablolar yatay kaydırılır, KPI ızgarası 6 → 3 → 2 kolona iner. Sayfa düzeyinde yatay taşma: 0 px (12/12).
