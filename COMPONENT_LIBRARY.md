# Bileşen Kütüphanesi

## `src/components/ui` (temel)
| Bileşen | Not |
|---|---|
| `Button` | variant: default · outline · ghost · secondary · destructive · gradient; size: sm · md · lg. Sunucu aksiyonu formunda otomatik spinner, tüm submit butonlarını kilitler (çift gönderim yok). `successText` → aksiyon hatasız bittiğinde toast. |
| `Card`, `CardHeader`, `CardTitle`, `CardContent` | radius 16, `shadow-card` |
| `Badge` | tone: default · green · red · amber · blue · teal · gray · outline |
| `StatusBadge` | Durum kodu → Türkçe etiket + renkli nokta (`completed` → "Tamamlandı"). Yeni durum = `STATUS` haritasına ekle. |
| `Input`, `Textarea`, `Select`, `Label` | 36px yükseklik, turkuaz odak halkası |
| `Table`, `Th`, `Td` | Basit tablo |
| `PageHeader` | eyebrow + başlık + açıklama + aksiyonlar |
| `SectionHeader`, `Stat` | |
| `Empty` | title + açıklama + tek aksiyon |
| `Notice` | tone: amber · blue · red · green, ikonlu |
| `Tabs` | `Link` tabanlı, `param` (varsayılan `tab`), sayaç rozeti |
| `Skeleton` | shimmer |

## `src/components/app` (uygulama)
| Bileşen | Not |
|---|---|
| `AppShell` (`shell.tsx`) | Gruplu, daraltılabilir menü (localStorage), mobil çekmece, breadcrumb, global arama, ürün seçici, bildirim zili, tema, dil, kullanıcı menüsü |
| `Toaster` / `toast()` | Sağ altta, 3.5 sn |
| `KpiCard`, `HeroCard`, `ActionCenter`, `PipelineStages`, `ActivityTimeline`, `Checklist` | Dashboard blokları (`blocks.tsx`) |
| `Stepper` | Sihirbaz adımları (tamamlanan / aktif / bekleyen), `aria-current="step"` |
| `LeadScore`, `Initials`, `IconBadge` | Skor = sayı + çubuk; baş harf avatarı |
| `AreaChart` | Bağımlılıksız SVG alan grafiği, seri aç/kapa, tooltip, boş durum |
| `ListProvider`, `SearchInput`, `FilterSelect`, `Pagination`, `ColumnToggle`, `PendingArea` | Liste araç çubuğu (`table-tools.tsx`): 300 ms debounce, URL tabanlı filtre, 25/50/100, kolon seçimi, bekleme sırasında liste soluk ama görünür |
| `DetailDrawer` | Sağ çekmece: Esc, odak yönetimi, overlay |
| `LeadTable` | Lead satırları + tembel detay çekmecesi (`/api/leads/[id]`) |
| `Dropzone` | Sürükle-bırak dosya; tür/boyut kontrolü; normal `<input type=file>` olarak gönderilir |
| `AutoRefresh` | Arka plan işi sürerken sunucu bileşenini periyodik yeniler (sekme gizliyken durur) |

## Önizleme
`UI_PREVIEW=1 npm start` → `/ui-preview`: tüm bileşenler yer tutucu değerlerle (veritabanına dokunmaz; üretimde 404).
Playwright ile 6 genişlik × 2 tema ekran görüntüsü bu sayfadan alınır.
