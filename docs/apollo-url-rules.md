# Apollo URL Rules (Apollo URL Builder reference)

> **Kaynak notu:** Bu dosyanın aslı kullanıcının `apollo-url-uretici copy.md` dosyasıdır. Dosya bu oturuma
> ulaşmadığı için içerik, kullanıcının mimari güncelleme talimatındaki (Bölüm 15–20) kurallardan derlenmiştir.
> Orijinal dosya eklendiğinde buraya aynen kopyalanmalı ve içindeki örnek URL'ler `tests/apollo.test.ts`
> içine regression testi olarak eklenmelidir. Parametre geçerliliği, Apollo arayüzünden kopyalanan gerçek
> URL'lerle `parseApolloUrl()` kullanılarak doğrulanabilir (bilinmeyen parametreler raporlanır).

Kod: `src/lib/apollo/schema.ts` (Zod şeması) · `src/lib/apollo/url.ts` (deterministik üretici/ayrıştırıcı) ·
`src/lib/apollo/presets.ts` (Türkiye/global kuralları, ürün presetleri, genişletme/daraltma).

## 1. URL yapısı

| Arama | Taban |
|---|---|
| People search (LeadMash için varsayılan) | `https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false` |
| Company search | `https://app.apollo.io/#/companies?page=1` |

- Hash routing (`#/people`, `#/companies`) korunur. URL tek satırdır, boşluk içermez.
- Dizi parametreleri tekrar eden `key[]=value` çiftleridir; `[]` karakterleri **kodlanmaz**.
- Değerler UTF-8 percent-encoding ile kodlanır: boşluk `%20`, virgül `%2C`, `ü` → `%C3%BC`, `İ` → `%C4%B0`, `ş` → `%C5%9F`, `ı` → `%C4%B1`.
- Zaten kodlanmış değer bir kez çözülür, sonra kodlanır (çift kodlama `%2520` oluşmaz).
- Boş değer ve tekrar eden değer eklenmez; değerler büyük/küçük harf duyarsız sıralanır (aynı filtre seti ⇒ aynı URL).
- People-only filtreler company search URL'ine eklenmez.

## 2. Parametreler

| Alan | Parametre | Örnek değer | Arama |
|---|---|---|---|
| Kişi konumu | `personLocations[]` | `Turkey`, `Istanbul%2C%20Turkey` | people |
| Şirket konumu | `organizationLocations[]` | `Germany` | people, companies |
| Unvan (dahil) | `personTitles[]` | `Export%20Manager` | people |
| Unvan (hariç) | `personNotTitles[]` | `Intern` | people |
| Kıdem | `personSeniorities[]` | `owner, founder, c_suite, partner, vp, head, director, manager, senior, entry, intern` | people |
| Çalışan sayısı | `organizationNumEmployeesRanges[]` | `1%2C10`, `11%2C20`, `21%2C50`, `51%2C100`, `101%2C200`, `201%2C500`, `501%2C1000`, `1001%2C2000`, `2001%2C5000`, `5001%2C10000`, `10001` | ikisi |
| Sektör / şirket kelimesi | `qOrganizationKeywordTags[]` | `machinery`, `Makine` | ikisi |
| Kelime arama alanları | `includedOrganizationKeywordFields[]` | `tags, name, seo_description, social_media_description` | ikisi |
| Teknoloji | `currentlyUsingAnyOfTechnologyUids[]` | `shopify, wordpress_org, hubspot, stripe` | ikisi |
| Gelir | `revenueRange[min]`, `revenueRange[max]` | `1000000` | ikisi |
| E-posta durumu | `contactEmailStatusV2[]` | `verified`, `likely_to_engage` | people |
| Catch-all hariç | `contactEmailExcludeCatchAll` | `true` | people |

> Person location = kişinin bulunduğu yer; organization location = şirket merkezinin bulunduğu yer.

**Teknoloji UID'leri:** Yalnızca doğrulanmış UID'ler (`shopify`, `wordpress_org`, `hubspot`, `stripe`) URL'e eklenir.
ikas, Ticimax, IdeaSoft, T-Soft vb. için Apollo UID'i doğrulanmadığından bunlar **import sonrası filtre** olarak
saklanır (`postImportTechnologies`) ve CSV yüklendikten sonra Apify araştırmasıyla tespit edilir.

## 3. Türkiye kuralları (Turkey Search Mode)

1. **Lokasyon:** `personLocations[]=Turkey`. Sonuç yetersizse ayrı versiyon olarak `personLocations[]=T%C3%BCrkiye`. Şehirlerde İngilizce yazım: Istanbul, Ankara, Izmir, Bursa, Antalya, Kocaeli.
2. **Unvanlar:** Türkçe + İngilizce birlikte (Founder/Kurucu, Owner/Şirket Sahibi, General Manager/Genel Müdür, Export Manager/İhracat Müdürü, Sales Manager/Satış Müdürü, Marketing Manager/Pazarlama Müdürü, Ecommerce Manager/E-Ticaret Müdürü…).
3. **Encoding:** UTF-8 percent-encoding, boşluk `%20`, virgül `%2C`, çift kodlama yok.
4. **Şirket adı + sektör:** İngilizce sektör etiketleri + Türkçe şirket adı kelimeleri (manufacturing, machinery, export, Makine, İmalat, Sanayi, Dış Ticaret). `includedOrganizationKeywordFields[]` varsayılan: `tags` + `name`.
5. **E-posta:** `contactEmailStatusV2[]=verified` + `contactEmailStatusV2[]=likely_to_engage`; `contactEmailExcludeCatchAll=true` varsayılan **eklenmez**. Bu gevşetme yalnızca keşif içindir: aktarım öncesi e-postalar yeniden doğrulanır, likely_to_engage / catch-all doğrulanmış sayılmaz.
6. **Çalışan sayısı:** başlangıç 11–20, 21–50, 51–100; ürüne göre büyütülebilir; 1–10 manuel eklenir.

**Uygunluk kontrolü:** Kuaför, restoran, yerel klinik gibi mikro/yerel işletmelerde Apollo kapsamı sınırlı olabilir → uyarı + alternatif kaynak (ör. Apify Google Maps) önerisi.

## 4. Global kurallar (Netherlands, Germany, United Kingdom, France, Belgium, Austria, United States…)

İngilizce unvanlar ve sektör kelimeleri, hedef ülke, ürüne uygun çalışan aralıkları,
`contactEmailStatusV2[]=verified`, `contactEmailExcludeCatchAll=true`, `includedOrganizationKeywordFields[]=tags`.

## 5. Örnek URL'ler (regression testleri: `tests/apollo.test.ts`)

**Türkiye — OmniExport makine:**
```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personLocations[]=Turkey&personTitles[]=Export%20Manager&personTitles[]=Genel%20M%C3%BCd%C3%BCr&personTitles[]=General%20Manager&personTitles[]=%C4%B0hracat%20M%C3%BCd%C3%BCr%C3%BC&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100&qOrganizationKeywordTags[]=%C4%B0malat&qOrganizationKeywordTags[]=machinery&qOrganizationKeywordTags[]=Makine&includedOrganizationKeywordFields[]=name&includedOrganizationKeywordFields[]=tags&contactEmailStatusV2[]=likely_to_engage&contactEmailStatusV2[]=verified
```

**Hollanda — e-ticaret:**
```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personLocations[]=Netherlands&personTitles[]=Founder&personTitles[]=Marketing%20Manager&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&qOrganizationKeywordTags[]=ecommerce&includedOrganizationKeywordFields[]=tags&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

**Company search — Türkiye tekstil:**
```
https://app.apollo.io/#/companies?page=1&organizationLocations[]=Turkey&qOrganizationKeywordTags[]=Tekstil
```

Almanya, İngiltere ve ABD varyantları aynı global şablonla testlerde doğrulanır.

## 6. Genişletme / daraltma (kullanıcının Apollo'da gördüğü sonuç sayısına göre)

Varsayılan hedef: 300–2.000 sonuç (düzenlenebilir). Sistem gerçek sonuç sayısını bilmez; kullanıcı girer.

- **Az sonuç:** 1) benzer unvanlar 2) çalışan aralıklarını genişlet 3) catch-all hariç tutmayı kaldır 4) şehir yerine ülke 5) sektör kelimelerini genişlet 6) Türkiye: `Türkiye` yazımı + daha fazla Türkçe unvan/şirket kelimesi 7) company search.
- **Çok sonuç:** 1) çalışan aralıklarını daralt 2) lokasyonu daralt 3) daha spesifik sektör kelimeleri 4) keyword alanlarını daralt (yalnız `tags`) 5) kıdemi daralt.

Her öneri ayrı bir URL'dir ve seçildiğinde **yeni versiyon** olarak kaydedilir; önceki URL'ler silinmez.
