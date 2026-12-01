# Apollo URL Üretici

Bu dosya bir prompt. Claude'a (veya ChatGPT'ye) yapıştırırsın, yapmak istediğin uygulamayı tek cümleyle yazarsın, sana **tek satır Apollo.io arama URL'i** verir. O URL'i https://www.leadmash.io/ adresine yapıştırıp lead listesini çekersin.

---

## Nasıl kullanılır

1. Bu dosyanın **tamamını** kopyala, Claude'a yapıştır.
2. Altına tek cümle yaz: *"Diş klinikleri için randevu hatırlatma uygulaması yapmak istiyorum, Hollanda."*
3. Claude sana hazır Apollo URL'i verir.
4. URL'i LeadMash'e yapıştır, listeyi çek.
5. Sonuç az geldiyse gevşet, çok geldiyse daralt (aşağıda "Ayar" bölümü).

**Türkiye'yi hedefliyorsan** doğrudan "TÜRKİYE İÇİN" bölümüne git. Kurallar farklı, global şablonu Türkiye'de olduğu gibi kullanırsan liste boş gelir.

**En güvenli doğrulama yöntemi:** Ürettiğin URL'i önce tarayıcıda aç. Apollo'da filtreler doluysa doğru kurmuşsun demektir. Emin olmadığın bir filtre varsa Apollo arayüzünde elle seç, adres çubuğundaki URL'i kopyala. Apollo'nun kendi ürettiği URL her zaman referanstır.

---

## ÖNCE ŞUNU KONTROL ET: Apollo senin işine yarar mı?

Apollo **şirketlerde çalışan insanları** bulur. Yani:

| Uygulaman kime satılıyor | Apollo uygun mu |
|---|---|
| Klinik, ajans, restoran, e-ticaret, nakliyeci, muhasebeci (işletme) | ✅ Evet |
| Şirket içinde bir departman (pazarlama, İK, satış) | ✅ Evet |
| Bireysel tüketici (öğrenci, ev hanımı, oyuncu, spor yapan kişi) | ❌ Hayır, Apollo bunu bulmaz |
| Freelancer / tek kişilik, şirketi olmayan | ⚠️ Kısmen, LinkedIn daha iyi |

B2C fikirse dur, Apollo yanlış araç. B2B'ye çevir: "spor yapan insanlar" değil, "spor salonu sahipleri".

---

## CLAUDE İÇİN TALİMAT

Kullanıcı bir uygulama fikri söylediğinde şu 5 soruyu **kendi kendine** cevapla, sonra URL üret. Kullanıcıya soru sorma, sadece ülke belirtilmemişse tek soru sor.

**1. Bu uygulamanın parasını kim öder?**
Küçük işletmede sahip, orta ölçekte departman müdürü. Bunu `personTitles[]` + `personSeniorities[]` yap. 3 ile 6 arası unvan yaz, tek unvan yazma.

**2. Bu kişi nasıl bir şirkette çalışır?**
Sektörü **İngilizce** anahtar kelimeye çevir: `qOrganizationKeywordTags[]`. 2 ile 4 arası kelime. Türkçe kelime yazma, Apollo'nun veritabanı İngilizce.

**3. Şirket ne kadar büyük?**
Küçük işletme aracı ise 1-10 ve 11-20. Departman aracı ise 51-200. `organizationNumEmployeesRanges[]`.

**4. Hangi ülke?**
Kullanıcı söylediyse `personLocations[]`. Söylemediyse sor, tahmin etme.
**Kullanıcı Türkiye derse global şablonu kullanma**, aşağıdaki "TÜRKİYE İÇİN" bölümündeki 6 kurala geç: unvanları hem Türkçe hem İngilizce yaz, `contactEmailExcludeCatchAll` koyma, `likely_to_engage` ekle, çalışan aralığını `11%2C20` ve üzerinden başlat, sektörü şirket adında da ara.

**5. Alım sinyali var mı?**
Kullandığı teknoloji (`currentlyUsingAnyOfTechnologyUids[]`) veya açık iş ilanı gibi bir sinyal varsa ekle. Yoksa zorlama, boş geç.

### Çıktı formatı (her zaman böyle ver)

```
🎯 Kim ödeyecek: <unvanlar>
🏢 Nerede çalışıyor: <sektör kelimeleri>
📏 Şirket boyutu: <aralık>
🌍 Ülke: <ülke>

APOLLO URL:
<tek satır, kırılmamış URL>

Az sonuç gelirse: <hangi filtreyi çıkaracağı>
Çok sonuç gelirse: <hangi filtreyi ekleyeceği>
```

URL'i **tek satır** ver, satır kırma, arasına boşluk koyma.

---

## URL YAPISI

**Kişi araması** (LeadMash için standart olan bu):
```
https://app.apollo.io/#/people?page=1&...
```

**Şirket araması** (önce firmayı görmek istersen):
```
https://app.apollo.io/#/companies?page=1&...
```

### Kodlama kuralları

| Kural | Nasıl |
|---|---|
| Parametreler `&` ile ayrılır | `&personTitles[]=Owner&personLocations[]=Netherlands` |
| Aynı parametre birden fazla kez = **VEYA** | 3 tane `personTitles[]` = bu 3 unvandan herhangi biri |
| Farklı parametreler = **VE** | unvan VE ülke VE boyut, hepsi birden tutmalı |
| Boşluk | `%20` yaz (`Practice%20Manager`) |
| Virgül | `%2C` yaz (çalışan aralığında şart: `1%2C10`) |
| `#` işareti | ASLA silme, `app.apollo.io/#/people` böyle kalacak |
| `[]` | Aynen kalacak, kodlama |
| Türkçe karakter | URL'e yazma, filtre değerleri İngilizce |

---

## PARAMETRE TABLOSU

### Kişi filtreleri

| Parametre | Ne işe yarar | Örnek değer |
|---|---|---|
| `personTitles[]` | İş unvanı (benzerlerini de getirir) | `Owner`, `Practice%20Manager`, `Head%20of%20Marketing` |
| `personNotTitles[]` | Bu unvanları hariç tut | `Intern`, `Assistant` |
| `personSeniorities[]` | Kıdem seviyesi | `owner`, `founder`, `c_suite`, `vp`, `director`, `manager` |
| `personLocations[]` | Kişinin bulunduğu yer | `Netherlands`, `Amsterdam%2C%20Netherlands`, `United%20States` |

### Şirket filtreleri

| Parametre | Ne işe yarar | Örnek değer |
|---|---|---|
| `qOrganizationKeywordTags[]` | Sektör / ne iş yaptığı | `dental%20clinic`, `moving%20company`, `ecommerce` |
| `includedOrganizationKeywordFields[]` | Kelime nerede aransın | `tags`, `name`, `seo_description`, `social_media_description` |
| `organizationNumEmployeesRanges[]` | Çalışan sayısı | `1%2C10` (aşağıdaki listeye bak) |
| `organizationLocations[]` | Şirket merkezinin yeri | `Germany` |
| `currentlyUsingAnyOfTechnologyUids[]` | Kullandığı teknoloji | `shopify`, `wordpress_org`, `hubspot`, `stripe` |
| `revenueRange[min]` / `revenueRange[max]` | Ciro aralığı (sayı, sembol yok) | `1000000` |

### E-posta ve sıralama

| Parametre | Ne işe yarar | Değer |
|---|---|---|
| `contactEmailStatusV2[]` | E-posta kalitesi | `verified`, `likely_to_engage`, `unverified`, `unavailable` |
| `contactEmailExcludeCatchAll` | Toplu (catch-all) adresleri ele | `true` |
| `sortByField` | Sıralama | `recommendations_score` |
| `sortAscending` | Sıra yönü | `false` |
| `page` | Sayfa | `1` |

**Kural:** Her URL'e `contactEmailStatusV2[]=verified` koy. Doğrulanmamış mail listesi çekmek zaman kaybı.

---

## DEĞER LİSTELERİ (ezberden yazma, buradan seç)

### Kıdem (`personSeniorities[]`)
```
owner, founder, c_suite, partner, vp, head, director, manager, senior, entry, intern
```
Küçük işletme hedefliyorsan: `owner` + `founder` + `c_suite`.
Orta ölçek departman hedefliyorsan: `head` + `director` + `manager`.

### Çalışan sayısı (`organizationNumEmployeesRanges[]`)
URL'de virgülü `%2C` yap.
```
1,10      11,20     21,50     51,100    101,200
201,500   501,1000  1001,2000 2001,5000 5001,10000  10001,1000000
```
Tek kişilik ve mikro işletme: `1%2C10` + `11%2C20`
Küçük işletme: `11%2C20` + `21%2C50`
Departman bütçesi olan şirket: `51%2C100` + `101%2C200` + `201%2C500`

### E-posta durumu (`contactEmailStatusV2[]`)
```
verified, likely_to_engage, unverified, unavailable
```

---

## HAZIR ŞABLON

Kopyala, köşeli parantezleri doldur (tek satır olacak):

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=UNVAN1&personTitles[]=UNVAN2&personSeniorities[]=owner&personSeniorities[]=founder&personLocations[]=ULKE&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&qOrganizationKeywordTags[]=SEKTOR1&qOrganizationKeywordTags[]=SEKTOR2&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

## ÖRNEKLER

### 1. Diş klinikleri için randevu hatırlatma uygulaması (Hollanda)

🎯 Kim ödeyecek: klinik sahibi, klinik müdürü
🏢 Nerede: dental clinic, dental practice, orthodontics
📏 Boyut: 1-10, 11-20
🌍 Ülke: Hollanda

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Owner&personTitles[]=Practice%20Manager&personTitles[]=Clinic%20Manager&personTitles[]=Dentist&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=manager&personLocations[]=Netherlands&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&qOrganizationKeywordTags[]=dental%20clinic&qOrganizationKeywordTags[]=dental%20practice&qOrganizationKeywordTags[]=orthodontics&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 2. Shopify mağazaları için yapay zeka ürün açıklaması aracı (ABD)

🎯 Kim ödeyecek: kurucu, e-ticaret müdürü, pazarlama müdürü
🏢 Nerede: ecommerce, online store, retail
📏 Boyut: 1-10, 11-20, 21-50
🌍 Ülke: ABD
Sinyal: Shopify kullanıyor

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Founder&personTitles[]=Owner&personTitles[]=Ecommerce%20Manager&personTitles[]=Head%20of%20Ecommerce&personTitles[]=Marketing%20Manager&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=head&personSeniorities[]=manager&personLocations[]=United%20States&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&currentlyUsingAnyOfTechnologyUids[]=shopify&qOrganizationKeywordTags[]=ecommerce&qOrganizationKeywordTags[]=online%20store&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=seo_description&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 3. Nakliye firmaları için teklif ve takip otomasyonu (Almanya)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Owner&personTitles[]=Managing%20Director&personTitles[]=Operations%20Manager&personTitles[]=Fleet%20Manager&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=c_suite&personSeniorities[]=manager&personLocations[]=Germany&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100&qOrganizationKeywordTags[]=moving%20company&qOrganizationKeywordTags[]=freight%20forwarding&qOrganizationKeywordTags[]=logistics&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 4. Dijital ajanslar için otomatik müşteri raporu paneli (İngiltere)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Founder&personTitles[]=Agency%20Owner&personTitles[]=Account%20Director&personTitles[]=Head%20of%20Client%20Services&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=director&personSeniorities[]=head&personLocations[]=United%20Kingdom&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&qOrganizationKeywordTags[]=digital%20marketing%20agency&qOrganizationKeywordTags[]=seo%20agency&qOrganizationKeywordTags[]=advertising%20agency&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 5. Emlak ofisleri için ilan ve müşteri takip aracı (Hollanda)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Owner&personTitles[]=Broker&personTitles[]=Real%20Estate%20Agent&personTitles[]=Managing%20Director&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=c_suite&personLocations[]=Netherlands&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&qOrganizationKeywordTags[]=real%20estate%20agency&qOrganizationKeywordTags[]=real%20estate%20brokerage&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 6. Spor salonları için üyelik ve yoklama uygulaması (ABD)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Owner&personTitles[]=Gym%20Owner&personTitles[]=Studio%20Manager&personTitles[]=General%20Manager&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=manager&personLocations[]=United%20States&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&qOrganizationKeywordTags[]=gym&qOrganizationKeywordTags[]=fitness%20studio&qOrganizationKeywordTags[]=crossfit&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 7. Yapay zeka destek botu, orta ölçekli SaaS şirketlerine (ABD)

Burada alıcı işletme sahibi değil, departman yöneticisi. Boyut ve kıdem ona göre değişti.

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Head%20of%20Customer%20Support&personTitles[]=Customer%20Success%20Manager&personTitles[]=Director%20of%20Support&personTitles[]=VP%20of%20Customer%20Experience&personSeniorities[]=head&personSeniorities[]=director&personSeniorities[]=vp&personLocations[]=United%20States&organizationNumEmployeesRanges[]=51%2C100&organizationNumEmployeesRanges[]=101%2C200&organizationNumEmployeesRanges[]=201%2C500&qOrganizationKeywordTags[]=saas&qOrganizationKeywordTags[]=software&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=seo_description&contactEmailStatusV2[]=verified&contactEmailExcludeCatchAll=true
```

---

### 8. Şirket listesi çekmek (kişi değil firma görmek istersen)

```
https://app.apollo.io/#/companies?page=1&organizationNumEmployeesRanges[]=1%2C10&organizationNumEmployeesRanges[]=11%2C20&organizationLocations[]=Netherlands&qOrganizationKeywordTags[]=dental%20clinic&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name
```

---

## AYAR: sonuç az veya çok geldiğinde

**0 ile 50 arası sonuç geldi (çok dar):** Şu sırayla gevşet, her adımdan sonra tekrar bak.
1. `personTitles[]` sayısını artır, benzer unvanlar ekle
2. Bir çalışan aralığı daha ekle
3. `contactEmailExcludeCatchAll=true` satırını sil
4. Şehir yerine ülke yaz
5. `qOrganizationKeywordTags[]` sayısını artır, daha genel kelime kullan

**5.000'den fazla sonuç geldi (çok geniş):** Şu sırayla daralt.
1. Çalışan aralığını tek aralığa indir
2. Ülkeyi şehre indir (`Amsterdam%2C%20Netherlands`)
3. Sektör kelimesini daha spesifik yap (`clinic` yerine `dental clinic`)
4. `includedOrganizationKeywordFields[]` içinden `seo_description` çıkar, sadece `tags` bırak
5. `personSeniorities[]` daralt

**Doğru hedef:** 300 ile 2.000 arası. Bu aralık hem yeterli hem işlenebilir.

---

## TÜRKİYE İÇİN

Apollo Türkiye'de ABD veya Hollanda kadar dolu değil, ama boş da değil. Fark şurada: **LinkedIn'de aktif olan sektörler Apollo'da var, sokaktaki dükkan yok.** Türkiye araması kurarken filtre mantığı da değişiyor. Aşağıdaki 6 kuralı uygula.

### Türkiye'de Apollo işe yarar mı, sektöre bak

| Sektör | Apollo | Not |
|---|---|---|
| Yazılım, bilişim, SaaS | İyi | LinkedIn kullanımı yüksek |
| Reklam, dijital ajans, pazarlama | İyi | Kurumsal profiller dolu |
| Finans, sigorta, danışmanlık | İyi | |
| İhracat, dış ticaret, lojistik | Orta | Genel müdür ve satış kadrosu bulunur |
| Üretim, imalat, sanayi | Orta | Fabrikanın kurumsal kadrosu var, ustabaşı yok |
| E-ticaret, perakende zinciri | Orta | Zincir varsa iyi, tek mağaza yoksa zayıf |
| Turizm, otel | Orta | Zincir oteller var, butik pansiyon yok |
| Diş kliniği, kuaför, restoran, kafe, market | **Zayıf** | Apollo yanlış araç, Google Haritalar kullan |
| Esnaf, emlakçı, tek kişilik işletme | **Zayıf** | Aynı, Apollo'yu zorlama |

**Kural:** Türkiye'de **kurumsal** hedefle. Sokaktaki dükkan hedefliyorsan Apollo'da vakit kaybetme, Google Haritalar tabanlı bir kazıyıcıya geç (repo'da Apify kurulu, `scripts/` altına bak).

---

### Kural 1: Konumu doğru yaz

Önce şunu dene:
```
&personLocations[]=Turkey
```
Sonuç beklediğinden çok düşük geldiyse ikinci yazımı da ekle. Aynı parametreyi iki kez yazmak VEYA demek, ikisini birden tarar:
```
&personLocations[]=Turkey&personLocations[]=T%C3%BCrkiye
```

Şehir bazlı:
```
Istanbul%2C%20Turkey      Ankara%2C%20Turkey      Izmir%2C%20Turkey
Bursa%2C%20Turkey         Antalya%2C%20Turkey     Kocaeli%2C%20Turkey
```
Şehir adını Türkçe karakterle yazma. `İstanbul` değil `Istanbul`, `İzmir` değil `Izmir`. Apollo şehir adlarını İngilizce yazımla tutuyor.

---

### Kural 2: Unvanı hem Türkçe hem İngilizce yaz

Apollo, kişinin LinkedIn'deki unvanını olduğu gibi tutar. Türkiye'de aynı işi yapan iki kişiden biri profiline "Genel Müdür", diğeri "General Manager" yazıyor. **İkisini de koymazsan listenin yarısını kaçırırsın.**

| Türkçe unvan | URL'de böyle yaz | İngilizce eşi |
|---|---|---|
| Kurucu | `Kurucu` | `Founder` |
| Kurucu Ortak | `Kurucu%20Ortak` | `Co-Founder` |
| Şirket Sahibi | `%C5%9Eirket%20Sahibi` | `Owner` |
| İşletme Sahibi | `%C4%B0%C5%9Fletme%20Sahibi` | `Business%20Owner` |
| Genel Müdür | `Genel%20M%C3%BCd%C3%BCr` | `General%20Manager` |
| Satış Müdürü | `Sat%C4%B1%C5%9F%20M%C3%BCd%C3%BCr%C3%BC` | `Sales%20Manager` |
| Pazarlama Müdürü | `Pazarlama%20M%C3%BCd%C3%BCr%C3%BC` | `Marketing%20Manager` |
| Operasyon Müdürü | `Operasyon%20M%C3%BCd%C3%BCr%C3%BC` | `Operations%20Manager` |
| Yönetim Kurulu Başkanı | `Y%C3%B6netim%20Kurulu%20Ba%C5%9Fkan%C4%B1` | `Chairman` |

`personSeniorities[]` değerleri değişmiyor, onlar Apollo'nun kendi kodları: `owner`, `founder`, `c_suite`, `director`, `manager`.

---

### Kural 3: Türkçe karakterleri kodla

URL'e ş, ı, ğ gibi harfleri doğrudan yazma. Karşılıkları:

| Harf | Kod | Harf | Kod | Harf | Kod |
|---|---|---|---|---|---|
| ç | `%C3%A7` | ğ | `%C4%9F` | ı | `%C4%B1` |
| Ç | `%C3%87` | Ğ | `%C4%9E` | İ | `%C4%B0` |
| ö | `%C3%B6` | ş | `%C5%9F` | ü | `%C3%BC` |
| Ö | `%C3%96` | Ş | `%C5%9E` | Ü | `%C3%9C` |

Boşluk her zaman `%20`, virgül her zaman `%2C`.

Emin değilsen Claude'a "şu metni URL için kodla" de, ya da Apollo'da filtreyi elle yazıp adres çubuğundaki hali kopyala.

---

### Kural 4: Sektörü iki yoldan yakala (Türkiye'de asıl numara bu)

**a) Apollo'nun sektör etiketi (İngilizce kalacak)**
```
&qOrganizationKeywordTags[]=software&includedOrganizationKeywordFields[]=tags
```

**b) Şirket adının içindeki Türkçe kelime**
```
&qOrganizationKeywordTags[]=Yaz%C4%B1l%C4%B1m&includedOrganizationKeywordFields[]=name
```

Türkiye'de **(b) çoğu zaman (a)'dan daha isabetli** çalışır. Sebep basit: Türk şirketleri sektörünü şirket adına yazıyor. "... Yazılım A.Ş.", "... Lojistik Ltd. Şti.", "... Danışmanlık", "... İnşaat". Apollo'nun İngilizce sektör etiketi bu firmalara her zaman yapışmıyor ama isim tutuyor.

**En iyisi ikisini birden kullan:** hem İngilizce etiket hem Türkçe isim kelimesi, `includedOrganizationKeywordFields[]` içine hem `tags` hem `name` koy.

Şirket adında sık geçen kelimeler:

| Kelime | URL'de |
|---|---|
| Yazılım | `Yaz%C4%B1l%C4%B1m` |
| Bilişim | `Bili%C5%9Fim` |
| Danışmanlık | `Dan%C4%B1%C5%9Fmanl%C4%B1k` |
| Lojistik | `Lojistik` |
| Dış Ticaret | `D%C4%B1%C5%9F%20Ticaret` |
| İnşaat | `%C4%B0n%C5%9Faat` |
| Mühendislik | `M%C3%BChendislik` |
| Otomasyon | `Otomasyon` |
| Reklam Ajansı | `Reklam%20Ajans%C4%B1` |
| Turizm | `Turizm` |

---

### Kural 5: E-posta filtresini gevşet

Türkiye'de doğrulanmış e-posta oranı ABD'ye göre düşük. Global şablondaki iki ayarı **Türkiye'de değiştir**:

| Global şablon | Türkiye'de |
|---|---|
| `contactEmailExcludeCatchAll=true` | **Sil.** Koyarsan liste erir, Türk şirketlerinin çoğu catch-all mail sunucusu kullanıyor |
| `contactEmailStatusV2[]=verified` | Yanına `&contactEmailStatusV2[]=likely_to_engage` ekle |

---

### Kural 6: Çalışan aralığını bir kademe yukarı çek

Türkiye'de 1-10 kişilik şirketlerin LinkedIn kaydı çok zayıf. Global şablonda `1%2C10` ile başlıyoruz, Türkiye'de bunun yerine:
```
&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100
```

---

### TÜRKİYE ÖRNEKLERİ

#### T1. Yazılım ve bilişim şirketlerine satış (tüm Türkiye)

🎯 Kim ödeyecek: kurucu, genel müdür, operasyon müdürü
🏢 Nerede: software + Yazılım/Bilişim isimli firmalar
📏 Boyut: 11-20, 21-50, 51-100
🌍 Ülke: Türkiye

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Founder&personTitles[]=Kurucu&personTitles[]=Genel%20M%C3%BCd%C3%BCr&personTitles[]=General%20Manager&personTitles[]=CTO&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=c_suite&personLocations[]=Turkey&personLocations[]=T%C3%BCrkiye&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100&qOrganizationKeywordTags[]=software&qOrganizationKeywordTags[]=Yaz%C4%B1l%C4%B1m&qOrganizationKeywordTags[]=Bili%C5%9Fim&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailStatusV2[]=likely_to_engage
```

---

#### T2. İhracat ve lojistik firmalarına operasyon aracı (İstanbul)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Genel%20M%C3%BCd%C3%BCr&personTitles[]=General%20Manager&personTitles[]=Operasyon%20M%C3%BCd%C3%BCr%C3%BC&personTitles[]=Operations%20Manager&personTitles[]=Export%20Manager&personTitles[]=Owner&personSeniorities[]=owner&personSeniorities[]=c_suite&personSeniorities[]=director&personSeniorities[]=manager&personLocations[]=Istanbul%2C%20Turkey&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100&organizationNumEmployeesRanges[]=101%2C200&qOrganizationKeywordTags[]=logistics&qOrganizationKeywordTags[]=freight%20forwarding&qOrganizationKeywordTags[]=Lojistik&qOrganizationKeywordTags[]=D%C4%B1%C5%9F%20Ticaret&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailStatusV2[]=likely_to_engage
```

---

#### T3. Reklam ve dijital ajanslara raporlama paneli (tüm Türkiye)

```
https://app.apollo.io/#/people?page=1&sortByField=recommendations_score&sortAscending=false&personTitles[]=Kurucu&personTitles[]=Founder&personTitles[]=Ajans%20Sahibi&personTitles[]=Genel%20M%C3%BCd%C3%BCr&personTitles[]=Account%20Director&personSeniorities[]=owner&personSeniorities[]=founder&personSeniorities[]=director&personLocations[]=Turkey&personLocations[]=T%C3%BCrkiye&organizationNumEmployeesRanges[]=11%2C20&organizationNumEmployeesRanges[]=21%2C50&qOrganizationKeywordTags[]=digital%20marketing%20agency&qOrganizationKeywordTags[]=advertising%20agency&qOrganizationKeywordTags[]=Reklam%20Ajans%C4%B1&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name&contactEmailStatusV2[]=verified&contactEmailStatusV2[]=likely_to_engage
```

---

#### T4. Önce firma listesi çıkar (kişiye sonra in)

Türkiye'de kişi araması az sonuç veriyorsa önce şirketi bul, sonra o şirketlerde kim var diye bak.

```
https://app.apollo.io/#/companies?page=1&organizationLocations[]=Turkey&organizationNumEmployeesRanges[]=21%2C50&organizationNumEmployeesRanges[]=51%2C100&qOrganizationKeywordTags[]=Yaz%C4%B1l%C4%B1m&qOrganizationKeywordTags[]=software&includedOrganizationKeywordFields[]=tags&includedOrganizationKeywordFields[]=name
```

---

### Apollo Türkiye'de yetmezse, sıradaki adım

Şu sırayla dene, her adımda dur ve sonuç sayısına bak:

1. Şehir filtresini kaldır, tüm Türkiye yap
2. Türkçe unvanları ekle (Kural 2), çoğu zaman liste iki katına çıkar
3. Şirket adı aramasına geç (Kural 4b), `includedOrganizationKeywordFields[]=name`
4. `#/companies` ile önce firma listesi çıkar (T4), kişiye sonra in
5. Hâlâ azsa: hedefin **yerel esnaf** demektir. Apollo'yu bırak, Google Haritalar kazıyıcısına geç
6. Kurumsal ama niş bir hedefse LinkedIn araması Apollo'dan daha iyi sonuç verir

---

### Türkiye'de soğuk e-posta: yasal çerçeve

Türkiye'de ticari elektronik ileti 6563 sayılı kanuna ve **İYS'ye (İleti Yönetim Sistemi)** tabi. Kısa özet:

- **Tacir ve esnafa** gönderimde önceden onay alma istisnası var. Yani her şirkete tek tek izin sorman gerekmiyor.
- Ama istisna "kural yok" demek değil: alıcıları **İYS'ye yüklemen**, ret verene göndermeyi **durdurman** gerekiyor.
- **Bireysel tüketiciye** (tacir/esnaf olmayan) onaysız gönderme.
- Her mailde kim olduğun, hangi şirket adına yazdığın ve çıkış (ret) yolu açık olsun.
- KVKK tarafı ayrı: veriyi nereden aldığın sorulduğunda cevap verebilecek durumda ol.
- Yurt dışına (Hollanda, Almanya, İngiltere) yazıyorsan GDPR geçerli, İYS değil.

Bu bir hukuk tavsiyesi değil. Düzenli ve hacimli kampanya kuracaksan İYS'nin resmi sayfasına bak ve bir avukata danış. Tek seferlik 30-50 kişilik denemeler için yukarıdaki maddeler pratikte yeterli çerçeveyi veriyor.

---

## SIK YAPILAN HATALAR

| Hata | Doğrusu |
|---|---|
| `qOrganizationKeywordTags[]=diş kliniği` | `dental%20clinic`, filtreler İngilizce |
| `organizationNumEmployeesRanges[]=1,10` | `1%2C10`, virgül kodlanacak |
| `personTitles[]=Klinik Müdürü` | `Practice%20Manager`, boşluk `%20` |
| `app.apollo.io/people?...` | `app.apollo.io/#/people?...`, `#` şart |
| Tek unvan yazmak | 3-6 unvan yaz, unvanlar ülkeden ülkeye değişir |
| `personLocations` ile `organizationLocations` karıştırmak | Birincisi kişinin yeri, ikincisi şirket merkezi |
| Türkiye aramasını ABD gibi kurmak | "TÜRKİYE İÇİN" bölümüne bak, unvan ve e-posta filtresi kuralları farklı |
| E-posta filtresi koymamak | `contactEmailStatusV2[]=verified` her zaman olsun |

---

## GÜVENLİ KULLANIM

- Sadece **iş amaçlı, herkese açık şirket verisi** çek. Kişisel hesap, özel bilgi peşine düşme.
- Apollo ve LeadMash'in kendi kullanım şartlarına uy. Hesabını riske atacak hacimde çekim yapma.
- KVKK ve GDPR: soğuk maile kim olduğunu ve nereden ulaştığını yaz, her mailde çıkış (unsubscribe) linki olsun, "beni çıkar" diyeni **aynı gün** listeden sil.
- Çektiğin listeyi satma, paylaşma, başka kampanyaya devretme.
- Tek seferde binlerce mail atma. Günde 30-50 kişiyle başla, cevap oranına bak.

---

## HIZLI ÖZET

1. Fikrini söyle
2. Apollo URL'ini al
3. Tarayıcıda açıp filtreleri kontrol et
4. LeadMash'e yapıştır, listeyi çek
5. Sonuç sayısı 300-2.000 değilse "Ayar" bölümüne dön

---

## EK: Callypso Lead Intelligence'taki uygulanışı

> Yukarısı kullanıcının orijinal "Apollo URL Üretici" dokümanıdır (birebir). Bu ek, uygulamanın kuralları nasıl
> kodladığını ve dokümandan bilinçli olarak ayrıldığı noktaları açıklar.

- **Kod:** `src/lib/apollo/schema.ts` (Zod), `src/lib/apollo/url.ts` (deterministik üretici, ayrıştırıcı, doğrulayıcı),
  `src/lib/apollo/presets.ts` (Türkiye 6 kural, global şablon, ürün presetleri, ayar/genişletme-daraltma, kalite uyarıları).
- **LLM URL yazmaz:** AI yalnızca yapılandırılmış filtre önerir; URL `buildApolloUrl()` ile üretilir ve `assertValidApolloUrl()` ile doğrulanır.
- **Parametre sırası** yukarıdaki kişi şablonuyla aynıdır; değerler girildiği sırada kalır, tekrarlar ve boşlar atılır.
- **Regression testleri:** bu dosyadaki tüm örnek URL'ler (`tests/apollo.test.ts`) ayrıştırılıp yeniden üretilir; parametre/değer kümesi birebir aynı olmalıdır.
- **Teknoloji UID'leri:** yalnızca dokümandaki `shopify`, `wordpress_org`, `hubspot`, `stripe` doğrulanmış kabul edilir. ikas, Ticimax, IdeaSoft, T-Soft URL'e eklenmez; CSV importundan sonra Apify ile tespit edilir.
- **Bilinçli ayrılık — Türkçe karakter:** Global aramalarda sektör/unvan değerleri İngilizcedir (dokümanla aynı). Türkiye'de Kural 2–4 gereği Türkçe unvan ve şirket adı kelimeleri UTF-8 ile kodlanarak eklenir. Şehir adları her zaman İngilizce yazıma çevrilir (`İstanbul, Turkey` → `Istanbul, Turkey`).
- **Bilinçli ayrılık — e-posta:** Türkiye'de keşif için `likely_to_engage` eklenir (Kural 5), ancak uygulama bu kayıtları **doğrulanmış saymaz**; aktarım öncesi yeniden doğrulama ister ve Review Queue'da bekletir.
- **Sonuç sayısı:** Apollo API kullanılmadığı için sonuç sayısını kullanıcı girer; "Ayar" adımları sırasıyla yeni URL versiyonları olarak önerilir, eski URL'ler silinmez.
- **Uygunluk:** B2C hedefler ve Türkiye'de zayıf sektörler (kuaför, restoran, esnaf…) için uyarı verilir; alternatif olarak Apify Google Maps kazıyıcısı önerilir.
