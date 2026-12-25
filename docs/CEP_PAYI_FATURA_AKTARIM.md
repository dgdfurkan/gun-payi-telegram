# Fatura sistemi: Gün Payı'ndan Cep Payı'na aktarım

Bu belge, Gün Payı uygulamasındaki fatura ve abonelik takibini Cep Payı'na kurmak için yazıldı. Cep Payı deposunda çalışan bir geliştirici ya da yapay zekâ oturumu, Gün Payı kodunu hiç görmeden bu belgeyle işi yapabilsin diye her kural, metin, simge ve hesap burada.

| | |
|---|---|
| Kaynak | Gün Payı 5.14.0, `dgdfurkan/gun-payi-telegram`, commit `7e3d7f4` |
| Hedef | Cep Payı 0.4.0, `dgdfurkan/cep-payi`, commit `baec266` |
| Hazırlandığı gün | 24 Aralık 2026 |

## 0. Önce bunu oku

**Kullanıcının isteği.** Ucunda para olan her şey (fatura, abonelik, kira, aidat, kart, sigorta) artık Cep Payı'nda dursun ve hatırlatmaları Cep Payı'nın Telegram botundan gelsin. Gün Payı yalnız hatırlatıcı olarak kalacak. Hatırlatma ve erteleme Gün Payı'nda bugün nasılsa öyle olmalı: seçilen aralıktaki her gün bildirim, mesajın altında düğmeler, sohbete süre ya da tarih yazarak erteleme.

**Bu belgede üç tür bilgi var, karıştırma:**

- **Davranış:** Gün Payı'nın bugün yaptığı. Birebir istenen bu.
- **Uyarlama:** Aynı davranışın Cep Payı'nın yapısına (kuruş, sürümlü kayıt, SQLite, olay kuyruğu) oturan hâli. Ek A, B, C ve D'deki kod böyle yazıldı.
- **Karar:** Gün Payı'nda karşılığı olmayan, bütçeyle ilgili sorular. Bölüm 13'te. Bunları kullanıcıya sor, kendin varsayma.

**Hazır kodun durumu.** Ek A ve Ek B, Cep Payı 0.4.0'ın bir kopyasında çalıştırıldı:

- Dönem, tablo, gönderim ve gün değiştirme hesabı Gün Payı'nın gerçek koduyla rastgele 4.000 fatura üzerinde karşılaştırıldı: 24.565 gönderim zamanı, 4.000 gün değişikliği ve 600 geçmiş tablosu aynı çıktı.
- 50 cümle üç ayrı tarihte denendi, 150 sonucun hepsi aynı çıktı.
- Ek C'deki defter bağlantısı Cep Payı'nın gerçek `Ledger` sınıfı ve SQLite ile 400 faturada, üç aylık sürede denendi. Araya rastgele erteleme, ödeme ve geri alma girdi. 7.926 hatırlatma Gün Payı'nın hesabıyla aynı anlarda çıktı, çift gönderim olmadı. Tek fark Bölüm 8'in sonunda yazıyor.
- Cep Payı'nın 54 testi ve Ek D'deki 9 yeni test birlikte geçti, `npm run check` de geçti.
- **Denenmeyen kısım:** ekranlar, Telegram'a gerçek gönderim, düğmeler ve gerçek telefon. Bunların Cep Payı kodu bu belgede yok, davranışı ve metinleri var.

**Önerilen sıra**

1. Bölüm 1, 2 ve 9'u oku. İşin özü orada.
2. Bölüm 13'teki kararları kullanıcıya sor.
3. Ek A, B, C, D'yi ekle, testleri geçir.
4. Worker'ı yap (Bölüm 12.4 ve 12.5), sonra ekranları (Bölüm 5, 6, 7).
5. Bölüm 14'teki kabul listesini uygula.

**Dokunma:** Gün Payı deposunda hiçbir şeyi değiştirme ve silme. Kullanıcı önce burada deneyecek.

## 1. Vazgeçilmez kurallar

1. Fatura bir **tarih aralığı** (10-15) ya da **net gün** (8) ile tanımlanır. Aralık **bir sonraki ayda bitebilir** (28'i ile sonraki ayın 5'i arası).
2. Aralıktaki **her gün**, seçilen saatte bir hatırlatma gider. Yalnız ilk gün ya da yalnız son gün değil.
3. "Ödedim" denince o dönem **hemen susar**, sonraki dönemde kendiliğinden yeniden başlar.
4. Ödenmezse aralık bittikten sonra da hatırlatılır. Varsayılan 3 gün sonra, kullanıcı değiştirebilir.
5. Telegram mesajının altında iki düğme durur: **✓ Ödedim** ve **⏰ Ertele**.
6. Ertele'ye basınca aynı mesajda hazır süreler açılır: 10 dk, 20 dk, 30 dk, 1 saat, 2 saat, Yarın, ← Geri.
7. Hatırlatma geldikten sonra sohbete **düğmeye basmadan da** `45 dk`, `1 gün 5 saat`, `21:30`, `yarın 10'da`, `cuma akşam 8`, `2 Ocak` yazılabilir. O hatırlatma o ana ertelenir.
8. Erteleme faturanın günlerini değiştirmez. Ertelenen ana kadar susar, o an bir kez hatırlatır, sonra aralık kaldığı yerden sürer.
9. Sohbette aynı dönemin yalnız **son** hatırlatması durur. Yenisi ulaşınca eskisi silinir, ödenince hepsi silinir.
10. O dönemin **tutarı** girildiyse mesajda yazar, **fotoğrafı** eklendiyse mesaj fotoğraflı gelir. İkisi de isteğe bağlıdır. Boşsa hatırlatma her zamanki gibi gelir.
11. Dönem, **başladığı aya** aittir. 28 Aralık - 5 Ocak dönemi 2 Ocak'ta ödense de aralık faturasıdır.
12. Aynı türden birden çok fatura olabilir (iki telefon hattı, iki ChatGPT hesabı).
13. Bir fatura ekranda **tek yerde** görünür: bekleyen dönemi varsa "Şimdi ödenecek", yoksa "Yaklaşan" altında.

## 2. Dönem mantığı

### 2.1 Anahtar ve aralık

Her dönemin anahtarı, **başladığı ayın ilk günüdür**: `2026-12-01`. Ödendi bilgisi, tutar, fotoğraf ve erteleme bu anahtarın altında durur.

Aralık iki sayıdır: `from` (ilk gün) ve `to` (son gün), ikisi de 1-31.

```text
başlangıç = anahtar ayının from günü
bitiş     = to < from ise SONRAKİ ayın to günü, değilse aynı ayın to günü
```

Bütün "sonraki aya taşma" mantığı bu tek karşılaştırmadır: **bitiş günü başlangıç gününden küçükse aralık bir sonraki ayda biter.** Ayrı bir alan ya da işaret yoktur.

- `from === to` ise net gündür, tek gün hatırlatılır.
- 29, 30 ve 31 kısa aylarda ayın son günüdür. 31 seçmek "ayın son günü" demektir.
- `interval` kaç ayda bir geldiğidir: 1 her ay, 2 iki ayda bir, 12 yılda bir.
- `first` faturanın ilk döneminin anahtarıdır. Bir ay ancak `first`ten başlayıp `interval`in katıysa dönemdir (`isCycle`).

| `from` | `to` | Ekrandaki yazı | Aralık dönemi | Ocak dönemi | Şubat dönemi |
| --- | --- | --- | --- | --- | --- |
| 10 | 15 | Her ay 10-15 arası | 10-15 Aralık | 10-15 Ocak | 10-15 Şubat |
| 28 | 5 | Her ayın 28'i ile sonraki ayın 5'i arası | 28 Aralık - 5 Ocak | 28 Ocak - 5 Şubat | 28 Şubat - 5 Mart |
| 25 | 5 | Her ayın 25'i ile sonraki ayın 5'i arası | 25 Aralık - 5 Ocak | 25 Ocak - 5 Şubat | 25 Şubat - 5 Mart |
| 30 | 5 | Her ayın 30'u ile sonraki ayın 5'i arası | 30 Aralık - 5 Ocak | 30 Ocak - 5 Şubat | 28 Şubat - 5 Mart |
| 15 | 14 | Her ayın 15'i ile sonraki ayın 14'ü arası | 15 Aralık - 14 Ocak | 15 Ocak - 14 Şubat | 15 Şubat - 14 Mart |
| 1 | 31 | Her ay 1-31 arası | 1-31 Aralık | 1-31 Ocak | 1-28 Şubat |
| 8 | 8 | Her ayın 8'i | 8 Aralık | 8 Ocak | 8 Şubat |
| 31 | 31 | Her ay, ayın son günü | 31 Aralık | 31 Ocak | 28 Şubat |

Sıklıkla birlikte: `interval: 2` için "2 ayda bir, ayın 28'i ile sonraki ayın 5'i arası", `interval: 3` için "3 ayda bir 10-15 arası", `interval: 12` için "Yılda bir, ayın 8'i".

**Tam bir ay süren aralık.** "15'inden sonraki ayın 15'ine kadar" 15-14 olarak kaydedilir. 15-15 yazılsaydı net gün anlamına gelirdi, dönemler de birbirine binerdi. 1'inden sonraki ayın 1'ine ise 1-31 olur.

### 2.2 İlk dönem

Yeni faturada ilk dönem, **bitişi henüz geçmemiş** ilk dönemdir (`firstCycle`). Yani bugün aralığın içindeyse o dönemden başlar.

| Bugün | Fatura | İlk dönem |
| --- | --- | --- |
| 24 Aralık 2026 | 10-15 | 10-15 Ocak (`2027-01-01`) |
| 24 Aralık 2026 | 20-26 | 20-26 Aralık (`2026-12-01`) |
| 24 Aralık 2026 | 28-5 | 28 Aralık - 5 Ocak (`2026-12-01`) |
| 24 Aralık 2026 | 1-5 | 1-5 Ocak (`2027-01-01`) |
| 2 Ocak 2027 | 28-5 | 28 Aralık - 5 Ocak (`2026-12-01`) |

Son satır önemli: 2 Ocak'ta eklenen 28-5 faturası ocak değil, hâlâ süren aralık dönemiyle başlar.

### 2.3 Şu anki dönem

`cycleNow`, bugünü kapsayan dönemi, yoksa sıradakini verir. Fatura sayfası liste dışından açıldığında tutar ve fotoğraf alanı bu dönemi gösterir.

### 2.4 Günler sonradan değişirse

Kullanıcı kayıtlı faturanın günlerini 10-15'ten 28-5'e çevirebilir. Bu durumda "Aralık ödendi" bilgisi yanlış aya kayabilir: ödenmiş 10-15 Aralık, yeni 28 Aralık - 5 Ocak dönemini de ödenmiş gösterir ve hatırlatma hiç gelmez. `moveDays` bunun için var:

- Başlangıç günü 15 günden fazla **ileri** gittiyse kayıtlı dönemler bir ay **geriye** taşınır.
- 15 günden fazla **geri** gittiyse bir ay **ileriye** taşınır.
- Yoksa ayları değişmez.
- Fatura henüz başlamadıysa ilk dönem yeni günlere göre yeniden bulunur. Kullanıcı bilerek ileri bir aydan başlattıysa o seçim korunur.

Tutar ve fotoğraf da aynı kaymayla taşınır.

## 3. Veri modeli

### 3.1 Cep Payı için kayıt

```js
{
  id: 'a1b2...',            // UID(), 24 karakter
  rev: '...',               // sürüm: son 'bill' işleminin kimliği
  title: 'Elektrik faturası',
  type: 'elektrik',         // Bölüm 4
  from: 28, to: 5,          // Bölüm 2
  interval: 1,              // kaç ayda bir, 1-120
  first: '2026-12-01',      // ilk dönemin anahtarı
  time: '09:00',            // hatırlatma saati
  before: [],               // başlamadan kaç gün önce, ör. [1, 3]
  after: [3],               // bittikten kaç gün sonra, ör. [3]
  auto: false,              // otomatik çekiliyor mu
  tgPhoto: true,            // fotoğrafı Telegram'da gönder
  periods: {
    '2026-12-01': {
      status: 'done',       // 'done' ödendi, 'skip' bu dönem yok; bekliyorsa alan yok
      paidOn: '2027-01-02', // ödendi diye işaretlenen gün
      cents: 45230,         // kuruş
      photo: '...',         // fotoğraf kimliği, UID()
      entry: '...',         // bağlı harcama kaydı (Karar 1)
      snooze: { until: 1798611120000, at: 1798524720000, for: '2026-12-28T09:00' },
    },
  },
}
```

### 3.2 Alan karşılıkları

| Gün Payı | Cep Payı | Not |
|---|---|---|
| `item.date` (ilk gün) | `first` (ay anahtarı) | Gün Payı fatura dönemini plan tarihinden türetir |
| `item.bill.from / to / before / after / auto / tgPhoto` | aynı adlar, üst düzeyde | |
| `item.time` boşsa genel saat | `time` her zaman dolu, varsayılan `09:00` | Cep Payı'nda genel hatırlatma saati ayarı yok |
| `item.exceptions[anahtar]` | `periods[anahtar]` | |
| `status: 'cancelled'` | `status: 'skip'` | "Bu dönem fatura yok" |
| `doneOn` | `paidOn` | |
| `amount: 452.3` (lira) | `cents: 45230` (kuruş) | `parseMoney` ve `money` kullan |

### 3.3 Sınırlar ve varsayılanlar

- `before` ve `after`: 1-3650 arası tam sayılar, en çok 100 tane, sıralı ve tekrarsız.
- `interval`: 1-120.
- Yeni fatura 10-15 aralığıyla açılır. Otomatik çekilen türlerde net gün 10 seçili gelir.
- `before` varsayılanı: net günde ya da otomatik çekimde `[1]`, aralıkta boş. Aralıkta zaten her gün hatırlatılıyor.
- `after` varsayılanı: `[3]`, otomatik çekimde boş.
- Kullanıcı bu iki listeye dokunana kadar varsayılanlar seçimle birlikte değişir. Dokunduysa artık kullanıcının listesi korunur. Kayıtlı ya da cümleyle eklenmiş faturada baştan kullanıcının sayılır.

### 3.4 Aynı türden ikinci kayıt

İkinci telefon hattı "Telefon faturası 2" adıyla açılır (`freshTitle`). Sayfanın üstünde ipucu çıkar: "Zaten 1 Telefon kaydın var. Adı ayırt etsin: “İş hattı”, “Annemin hattı” gibi." Örnekler gruba göre değişir:

| Tür ya da grup | Örnek |
|---|---|
| telefon | “İş hattı”, “Annemin hattı” |
| dijital abonelikler | “İş hesabı”, “Annemin hesabı” |
| ev ve hat | “Yazlık”, “Annemin evi” |
| ödemeler | “İkinci kart”, “Arabanın kaskosu” |

## 4. Fatura türleri

32 tür, üç grup. Sıra hem ekrandaki sıradır hem de cümleden tür bulma sırasıdır: **ilk eşleşen kazanır**. "Apple iCloud" bu yüzden Apple değil iCloud olur.

**Ev ve hat**

| Anahtar | Kısa ad | Tam ad | Simge | Renk | Emoji | Otomatik | Harcama kategorisi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `elektrik` | Elektrik | Elektrik faturası | `bolt` | `#f5a300` | 💡 |  | `fatura` |
| `dogalgaz` | Doğalgaz | Doğalgaz faturası | `flame` | `#ff6b35` | 🔥 |  | `fatura` |
| `su` | Su | Su faturası | `drop` | `#32ade6` | 💧 |  | `fatura` |
| `isinma` | Isınma | Isınma bedeli | `flame` | `#ff6b35` | 🔥 |  | `fatura` |
| `internet` | Ev interneti | Ev interneti faturası | `wifi` | `#0a84ff` | 🌐 |  | `fatura` |
| `telefon` | Telefon | Telefon faturası | `mobile` | `#34c759` | 📱 |  | `fatura` |
| `kira` | Kira | Kira | `home` | `#a2845e` | 🏠 |  | `ev` |
| `aidat` | Aidat | Aidat | `home` | `#a2845e` | 🏠 |  | `ev` |

**Dijital abonelikler**

| Anahtar | Kısa ad | Tam ad | Simge | Renk | Emoji | Otomatik | Harcama kategorisi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `chatgpt` | ChatGPT | ChatGPT aboneliği | `sparkle` | `#10a37f` | 🤖 | evet | `abonelik` |
| `claude` | Claude | Claude aboneliği | `sparkle` | `#10a37f` | 🤖 | evet | `abonelik` |
| `gemini` | Gemini | Gemini aboneliği | `sparkle` | `#10a37f` | 🤖 | evet | `abonelik` |
| `youtube` | YouTube | YouTube Premium | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `netflix` | Netflix | Netflix aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `disney` | Disney+ | Disney+ aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `prime` | Prime Video | Amazon Prime aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `max` | HBO Max | HBO Max aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `exxen` | Exxen | Exxen aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `tod` | TOD | TOD aboneliği | `tv` | `#ff3b30` | 📺 | evet | `abonelik` |
| `spotify` | Spotify | Spotify Premium | `music` | `#1db954` | 🎵 | evet | `abonelik` |
| `icloud` | iCloud+ | iCloud+ depolama | `cloud` | `#0a84ff` | ☁️ | evet | `abonelik` |
| `apple` | Apple | Apple aboneliği | `sub` | `#8e5cf7` | 🔄 | evet | `abonelik` |
| `google` | Google One | Google One depolama | `cloud` | `#0a84ff` | ☁️ | evet | `abonelik` |
| `microsoft` | Microsoft 365 | Microsoft 365 aboneliği | `cloud` | `#0a84ff` | ☁️ | evet | `abonelik` |
| `adobe` | Adobe | Adobe aboneliği | `sub` | `#8e5cf7` | 🔄 | evet | `abonelik` |
| `oyun` | Oyun | Oyun aboneliği | `game` | `#5e5ce6` | 🎮 | evet | `abonelik` |
| `abonelik` | Diğer abonelik | Abonelik | `sub` | `#8e5cf7` | 🔄 | evet | `abonelik` |

**Ödemeler ve diğer**

| Anahtar | Kısa ad | Tam ad | Simge | Renk | Emoji | Otomatik | Harcama kategorisi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `kart` | Kredi kartı | Kredi kartı ödemesi | `card` | `#5856d6` | 💳 |  | yok (Karar 3) |
| `sigorta` | Sigorta | Sigorta | `shield` | `#30b0c7` | 🛡️ |  | `diger` |
| `spor` | Spor salonu | Spor salonu | `run` | `#ff9500` | 🏃 |  | `saglik` |
| `kurs` | Okul, kurs | Kurs ödemesi | `book` | `#af52de` | 📚 |  | `egitim` |
| `kredi` | Kredi taksiti | Kredi taksiti | `card` | `#5856d6` | 💳 |  | `diger` |
| `diger` | Diğer | Fatura | `card` | `#5856d6` | 💳 |  | `fatura` |

"Otomatik" sütunu, para kendiliğinden çekilen türlerdir. Bunlarda düğme "Çekildi" yazar, geçen gün gecikmiş sayılmaz. Kullanıcı her faturada bunu açıp kapatabilir.

"Harcama kategorisi" sütunu Gün Payı'nda yoktur, Cep Payı için öneridir. **Kategoriyi başlıktan `categoryOf` ile bulma, türden al.** Denendi, başlıktan bulunca "Kredi taksiti" ulaşıma, "Claude aboneliği" ve "Isınma bedeli" diğere gidiyor.

## 5. Ekranlar

### 5.1 Giriş

Gün Payı'nda Plan sayfasının başlığında fiş simgeli (`bill`) yuvarlak bir düğme vardır. Üstünde kırmızı rozette bekleyen ödeme sayısı (`openBills(...).length`) yazar. Sıfırsa rozet yoktur.

Cep Payı'nda doğal yer, Bütçe sekmesindeki "Bildirim Planları" satırının yanıdır (`web/js/app.js`, `finance()`): "Faturalar" satırı, sağında "2 bekliyor". Bekleyen varsa ana sayfada `review-link` satırı gibi bir satır da konabilir.

### 5.2 Faturalar sayfası

Alttan açılan sayfa. Başlık "Faturalar", solda "Kapat". En üstte üç sekmeli seçici:

| Sekme | Simge | İçerik |
|---|---|---|
| Ödenecek | `bill` | Şimdi ödenecekler ve yaklaşanlar |
| Geçmiş | `cal` | Aylık ödeme tablosu |
| Ekle | `plus` | Fatura türleri |

Sayfa her açılışta Ödenecek ile başlar. Yeni fatura eklenince kendiliğinden Ödenecek'e döner. Sekme değişince sayfa başa sarar, içerik yenilenince kaydırma yeri korunur.

Hiç fatura yoksa sekmeler görünmez. Boş ekran ve altında tür listesi çıkar:

> **Faturalarını bir kez gir**
> Net gün ya da aralık seç. Ödeyene kadar Telegram’dan hatırlatırım.

**Neden üç sekme:** Önceki sürümde ödenecekler, son ödenenler ve ekleme aynı sayfadaydı. Aynı fatura iki yerde birden görünüyordu, kullanıcı "iç içe girmiş ve karışık" dedi. Bir faturayı iki yerde gösterme ve simgeleri atlama.

### 5.3 Ödenecek

Örnek ekran, 28 Aralık 2026. Çizimdeki `[elektrik]` gibi kutular türün **renkli SVG simgesidir** (Bölüm 4 ve Ek F), emoji değildir. Emoji yalnız Telegram'da kullanılır.

```text
┌───────────────────────────────────────────┐
│ [bill]  2 Ödeme Bekliyor                  │  renkli özet kartı
│         Ödedim dediğin dönem susar, ...   │
└───────────────────────────────────────────┘
ŞİMDİ ÖDENECEK
┌───────────────────────────────────────────┐
│ [su]        Su faturası                   │  her biri ayrı kart
│             [cal 10-15 Aralık]            │
│                       (alert) 13 gün gecikti
│                                 [Ödedim]  │
├───────────────────────────────────────────┤
│ [elektrik]  Elektrik faturası             │
│             [cal 28 Aralık - 5 Ocak]      │
│             [card 452,30 TL] [camera]     │
│                       (clock) Son 8 gün   │
│                                 [Ödedim]  │
└───────────────────────────────────────────┘
YAKLAŞAN
┌───────────────────────────────────────────┐
│ [kira]      Kira      (clock) 4 gün sonra │  tek grupta satırlar
│             [cal 1 Ocak]        [Ödedim]  │  soluk düğme
│ ───────────────────────────────────────── │
│ [spotify]   Spotify Premium               │
│             [cal 18 Ocak]                 │
│                    (clock) 21 gün sonra > │  10 günden uzak: düğme yok
└───────────────────────────────────────────┘
```

**Özet kartı**

| Durum | Simge | Başlık | Alt yazı |
|---|---|---|---|
| Bekleyen var | `bill` | `2 Ödeme Bekliyor` | Ödedim dediğin dönem susar, sonraki dönemde yeniden başlar. |
| Bekleyen yok, yaklaşan var | `check` | `Bekleyen Ödeme Yok` | `Sıradaki: Kira, 1 Ocak` |
| İkisi de yok | `check` | `Bekleyen Ödeme Yok` | Ödedim dediğin dönem susar, sonraki dönemde yeniden başlar. |

**Şimdi ödenecek** (`openBills`): başlamış ve ödenmemiş dönemler, bitişi en yakın olan üstte.

- Bir faturadan en çok son üç dönem gösterilir. Aylarca işaretlenmemiş fatura listeyi doldurmasın diye.
- Otomatik çekilen fatura, son hatırlatması da geçince listeden kendiliğinden düşer.

**Yaklaşan** (`upcoming`): bekleyen dönemi olmayan her faturanın, henüz başlamamış ilk dönemi. Başlangıca göre sıralı.

- Başlamasına **10 gün ya da daha az** kaldıysa soluk renkli "Ödedim" düğmesi görünür (erken ödeme için).
- Daha uzaksa düğme yerine durum yazısı ve sağ ok vardır.

**Satırın yapısı:** solda türün renkli simge kutusu, ortada ad ve altında etiketler (takvim simgesiyle aralık, varsa kart simgesiyle tutar, fotoğraf varsa yalnız kamera simgesi), sağda durum yazısı ve düğme. Satıra dokununca fatura sayfası o dönemle açılır.

**Durum yazıları** (`billState`)

| Koşul | Yazı | Renk |
|---|---|---|
| Başlangıca 60 günden çok var | `3 ay sonra` | soluk |
| Başlangıca 2-60 gün var | `8 gün sonra` | soluk |
| Yarın başlıyor | `Yarın başlıyor` | soluk |
| Aralığın içinde, bitişe 2 günden çok | `Son 8 gün` | turuncu |
| Bitiş yarın | `Son gün yarın` | turuncu |
| Bugün son gün | `Bugün son gün`, net günde `Bugün` | turuncu |
| Bitiş geçti | `9 gün gecikti` | kırmızı, `alert` simgesi |
| Bitiş geçti, otomatik | `Çekim günü geçti` | kırmızı, `alert` simgesi |
| Ödendi | `Ödendi`, otomatikte `Çekildi` | yeşil |
| Atlandı | `Atlandı` | soluk |

Gecikme dışındaki yazılarda simge `clock`.

**Ödedim'e basınca:** dönem ödendi olur, `paidOn` bugün yazılır, titreşim verilir, altta "Aralık dönemi tamam" bildirimi ve "Geri al" çıkar. Otomatik çekilende düğmenin adı "Çekildi"dir.

### 5.4 Geçmiş

Solda faturalar, üstte aylar olan bir tablo. Sütun, dönemin **başladığı** aydır: 28 Aralık - 5 Ocak dönemi Ara sütunundadır.

```text
┌───────────────────────────────────────────┐
│  <        Ağustos - Aralık 2026        >  │
│                    Ağu  Eyl  Eki  Kas [Ara]│
│ [su]       Su           ✓   ✓   ✓   ✓   !  │
│ [spotify]  Spotify      ⟳   ✓   ✓   ✓   ✓  │
│ [elektrik] Elektrik     ·   ✓   ·   ✓   ◷  │
│ ───────────────────────────────────────── │
│ ✓ Ödendi  ◷ Bekliyor  ! Gecikti  ⟳ Otomatik│
└───────────────────────────────────────────┘
[cal] Aralık 2026                    Toplam 99 TL
┌───────────────────────────────────────────┐
│ [su]       Su faturası                  > │
│            (alert) 13 gün gecikti         │
│ [spotify]  Spotify Premium       99 TL  > │
│            (check) 18 Aralık’ta ödendi    │
│ [elektrik] Elektrik faturası 452,30 TL  > │
│            (clock) Son 8 gün              │
└───────────────────────────────────────────┘
```

- Beş ay birlikte görünür. Oklar beşer ay geri ve ileri gider. Son sütun içinde bulunulan aydır, erken ödenmiş ileri bir dönem varsa o aydır.
- Yalnız başlamış ya da işaretlenmiş dönemi olan faturalar satır olur. Sıra: başlangıç günü, sonra ad.
- Dar sütun için adın sonundaki "faturası", "aboneliği", "ödemesi" yazılmaz.
- Bir aya ya da hücreye dokununca o sütun vurgulanır, altında o ayın listesi açılır. İlk açılışta en son ödenen ya da başlayan ay seçilidir.
- İşaretlerin anlamı tablonun altında yazar. Yalnız tabloda geçenler listelenir.

| Durum | Simge | Görünüm | Anahtar yazısı |
|---|---|---|---|
| `done` | `check` | yeşil dolu daire, beyaz simge | Ödendi |
| `due` | `clock` | açık turuncu daire | Bekliyor |
| `late` | `alert` | kırmızı dolu daire, beyaz simge | Gecikti |
| `auto` | `repeat` | gri daire | Otomatik |
| `skip` | `minus` | gri daire | Atlandı |
| `next` | yok | içi boş ince halka | Günü gelmedi |
| dönem değil | yok | 5 piksel nokta | yazılmaz |

`auto`, otomatik çekilen ve işaretlenmeden günü geçen dönemdir. Gecikmiş sayılmaz.

**Ayın listesi:** başlığın sağında "Toplam 99 TL" yazar. Toplam, o ayın **ödenmiş ve tutarı girilmiş** dönemlerinin toplamıdır, hiç yoksa yazılmaz. Satırda "18 Aralık’ta ödendi" gibi gün, tutar ve sağ ok vardır. Satıra dokununca o dönem açılır, "Geri al" oradadır. Ay boşsa "Bu ay ödeme yok" yazar.

Gün eki ay adına göre seçilir: 3 Aralık’ta, 2 Nisan’da, 5 Eylül’de, 1 Mart’ta. Kural: son harf ç, f, h, k, p, s, ş, t ise "t", değilse "d". Son sesli e, i, ö, ü ise "e", değilse "a".

Hiç ödeme yoksa: **Henüz ödeme yok** / İlk ödemeni işaretleyince burada ay ay görünür.

### 5.5 Ekle

Üç başlık altında (Ev ve hat, Dijital abonelikler, Ödemeler ve diğer) dörderli simge ızgarası. Her türde renkli simge kutusu ve kısa ad. O türden kaydın varsa simgenin köşesinde sayısı yazar. Dokununca yeni fatura sayfası o türün adı ve varsayılanlarıyla açılır. En altta:

> Aynı türden birden fazla ekleyebilirsin: iki telefon hattı, iki ChatGPT hesabı gibi. Adı ayırt etsin.

## 6. Fatura sayfası: ekleme ve düzenleme

Yeni faturada başlık "Yeni fatura", sağda "Ekle". Kayıtlıda "Fatura" ve "Bitti". Yukarıdan aşağı:

1. **Ad.** Büyük simge kutusu ve yazılabilir ad.
2. **Aynı tür ipucu** (Bölüm 3.4), yalnız yeni kayıtta.
3. **Dönem kutusu:** "Aralık faturası · 28 Aralık - 5 Ocak" başlığıyla tutar ve fotoğraf (Bölüm 7).
4. **Ödeme düğmesi,** yalnız listeden bir dönemle açıldıysa: "28 Aralık - 5 Ocak · Ödedim", ödenmişse "· Geri al".
5. **Ödeme günleri:** aralık ya da net gün, günler ve sıklık (6.1).
6. **Otomatik çekiliyor** anahtarı. Alt yazı: "Süresi geçince gecikmiş sayılmaz".
7. **Fotoğrafı Telegram’da gönder** anahtarı. Alt yazı: "Fotoğraf eklediğin dönemde hatırlatma fotoğrafla gelir". Başta açık.
8. **Hatırlatma saati.** Cep Payı'nda `picker(value, 'time')` kullan.
9. **Başlamadan önce de haber ver:** 1, 2, 3, 7 gün, Yok ve özel sayı.
10. **Ödemezsem, süre bitince:** 1, 2, 3, 5, 7 gün, Yok ve özel sayı. Otomatikte başlık "İşaretlemezsem, günü geçince" olur.
11. **Önizleme kutusu:** sıradaki hatırlatmalar (6.2).
12. Kayıtlı faturada **Bu dönem fatura yok** ve **Faturayı sil.**

Günler birden çok seçilebilir ("3 gün" ve "1 gün" birlikte). "Yok" listeyi boşaltır.

### 6.1 Aralık nasıl seçiliyor

Üstte iki seçenek: **Tarih aralığı** ve **Net gün**.

Aralıkta alt alta iki ızgara vardır:

```text
Ayın günleri
  1  2  3  4  5  6  7
  8  9 10 11 12 13 14
 15 16 17 18 19 20 21
 22 23 24 25 26 27 [28]
[29 30 31]
Bir sonraki ayın günleri
 [1  2  3  4  5] 6  7
  8  9 10 11 12 13 14
Her ayın 28'i ile sonraki ayın 5'i arası. Değiştirmek için önce ilk güne, sonra son güne dokun.
```

**Dokunuş kuralı**

1. İlk dokunuş (üst ızgara) **başlangıçtır**. O gün yanıp söner, yazı şöyle değişir: "Başlangıç ayın 28'i. Şimdi bitiş gününe dokun; sonraki aya geçiyorsa alttakilerden seç."
2. İkinci dokunuş **bitiştir.** Üst ızgaradaysa aynı ayda biter, alt ızgaradaysa sonraki ayda.
3. Üst ızgarada başlangıçtan **küçük** bir güne dokunulursa da sonraki ay sayılır: 28 sonra 5, 28-5 demektir. Kullanıcı alt ızgarayı fark etmese de doğru sonuç çıkar.
4. İkinci dokunuş aynı günse net güne döner.
5. Başlangıç beklenmiyorken doğrudan alt ızgaraya dokunulursa başlangıç kalır, yalnız bitiş değişir.
6. Yalnız ilk gün seçiliyken kaydetmek engellenir: "Aralığın son gününe de dokun."

**Alt ızgara:** 14 gün gösterir, seçili bitiş daha büyükse yediye tamamlayarak uzar. Başlangıç gününe eşit ve ondan büyük günler kapalıdır, çünkü aralık bir aydan uzun olamaz.

**Net gün:** tek ızgara. Altında "Faturanın günü. 31 seçersen kısa aylarda ayın son günü olur."

**Sıklık:** "N ayda bir" sayacı, 1'den başlar. Eksi, artı ve doğrudan yazma.

Seçili günler yumuşak vurgu renginde, uçlar dolu renkte ve yuvarlatılmış görünür (Ek E, `.bd`).

### 6.2 Önizleme

Kullanıcı kaydetmeden önce hangi günler bildirim geleceğini görür:

> 🔔 **Aralık dönemi: 28 Aralık - 5 Ocak**
> 28 Aralık - 5 Ocak her gün · 8 Ocak · saat 09:00

Hatırlatması geçmemiş ilk dönem gösterilir. Önce günleri, aralık günleri ("... her gün" diye birleşik) ve sonra günleri sırayla yazılır.

### 6.3 Kaydetme

- Boş ad: "Fatura adı boş olamaz."
- Anlaşılmayan tutar: "Tutarı anlayamadım. Örnek: 452,30". Aynı denetim "Ödedim" düğmesinde de çalışır: **yanlış tutarla ödendi sayma.**
- Yeni kayıtta bildirim: "Eklendi · Her ayın 28'i ile sonraki ayın 5'i arası".
- Sayfa açıkken Telegram'dan "Ödedim" denmiş olabilir. Kaydederken o anki kayıt yeniden okunur, ödeme bilgisi ezilmez. Uyarlamada bunu ayrı `period` işlemi sağlar (Bölüm 12.2).
- "Ödedim" ve "Geri al" düğmeleri sayfadaki diğer değişiklikleri de kaydeder, sonra sayfayı kapatır.

### 6.4 Atlama ve silme

- **Bu dönem fatura yok:** dönem `skip` olur, hatırlatma susar. "Bu dönem atlandı" ve "Geri al".
- **Faturayı sil:** onay sorar: "“Elektrik faturası” bütün dönemleriyle silinsin mi?" Sonra "Fatura silindi" ve "Geri al". Silinince o faturanın Telegram mesajları da silinir.

## 7. Tutar ve fotoğraf

Dönem kutusunda bir tutar alanı ve bir fotoğraf düğmesi vardır. İkisi de isteğe bağlı ve **yalnız o döneme** aittir. Ocak dönemi başlayınca ikisi de boş gelir.

| Durum | Görünen |
|---|---|
| Fotoğraf yok | Kesik çizgili kutu: **Fotoğraf ekle** / Faturayı çek ya da galeriden seç, sonra kenarlarını kırp |
| Fotoğraf var | Küçük resim ve üç düğme: Kırp, Değiştir, Kaldır |
| Kayıt var, fotoğraf bu telefonda yok | Küçük resmin yerinde "Bu telefonda yok" |
| Alt not | İkisi de isteğe bağlı; girmezsen hatırlatma her zamanki gibi gelir. |
| Fotoğraf var, gönderme açık, bağlı | Alt nota ek: Fotoğraf Telegram hatırlatmasında görünür. |
| Fotoğraf var, gönderme açık, bağlı değil | Alt nota ek: Telegram’a bağlanınca fotoğraf hatırlatmayla gelir. |

Seçim `<input type="file" accept="image/*">` ile yapılır. iPhone'da kamera ve galeri seçeneğini sistem gösterir. `capture` ekleme, galeri kapanır.

### 7.1 Kırpma

Fotoğraf seçilince iPhone'un belge tarayıcısına benzeyen tam ekran kırpma açılır. Siyah zemin, sarı (`#FFD60A`) dört kenarlı çerçeve.

- **Köşeler** serbest sürüklenir. Eğik çekilmiş fatura düz belgeye açılır (perspektif düzeltme).
- **Kenar ortasındaki tutamaç** kenarı paralel kaydırır. Sağdaki soldaki eşyayı kesmek için.
- Köşe tutulurken 112 piksellik yuvarlak **büyüteç** parmağın altını 2,4 kat gösterir. Üst bölgede el kapatmasın diye yana kayar.
- **Kâğıdı kendisi bulur** (koyu zeminde açık renk kâğıt). Emin değilse çerçeve fotoğrafın tamamıdır.
- Altta üç düğme: Döndür, Kenarları bul (yalnız bulunduysa), Tamamı. Üstte Vazgeç ve Bitti.
- İpucu: "Faturanın kenarlarını buldum. Gerekirse köşeleri sürükle." ya da "Köşeleri ve kenarları sürükle."
- Aynı açılışta yeniden kırpınca özgün fotoğraf ve önceki çerçeve gelir, kesilen yerler kaybolmaz.
- Vazgeç denirse fotoğraf eklenmez.

### 7.2 Boyut ve kimlik

- Yüklerken uzun kenar en çok 2048, sonuç en çok 1600 pikseldir.
- JPEG, yaklaşık 600 KB'ı geçmeyecek şekilde kademeli sıkıştırılır.
- Her kırpma **yeni kimlik** alır. Sunucu ve Telegram eski resmi yeniden kullanmasın diye.
- iOS, tuval belleğini geç bırakır. Her ara tuvalin genişliği ve yüksekliği iş bitince sıfırlanır (`release`). Atlanırsa birkaç kırpmadan sonra fotoğraf boş çıkar.

### 7.3 Görüntüleme

Küçük resme dokununca tam ekran açılır.

- Uzun fatura ekrana **tam sığar**. Genişlik ve yükseklik elle hesaplanır (`fitRect`). Yalnız CSS ile sınırlamak iPhone SE'de resmi aşağı taşırıyordu.
- İki parmakla 5 kata kadar yakınlaşır, sınırda esneyip geri döner. Yakınken tek parmakla kaydırılır.
- Çift dokunuş 2,5 kat yakınlaştırır, bir daha çift dokunuş geri alır.
- Normal boyutta tek dokunuş ya da aşağı çekmek kapatır. Sağ üstte kapatma düğmesi vardır.

### 7.4 Saklama

- Fotoğraf telefonda IndexedDB'de `photo:<kimlik>` anahtarıyla durur. **Kayıt verisine ve yedek dosyasına girmez.**
- Sayfa kaydedilmeden kapanırsa o açılışta eklenen fotoğraflar silinir. Değiştirilen ya da kaldırılan fotoğrafın eskisi kaydedince silinir.
- Uygulama açılışında hiçbir döneme bağlı olmayan fotoğraflar temizlenir.
- Sunucuya yalnız şu durumda gider: "Telegram’da gönder" açık, dönem ödenmemiş ve atlanmamış, bitişi ile son "sonra" gününün üstünden bir günden fazla geçmemiş.
- Koşul bozulunca (ödendi, tik kapandı, süre geçti) sunucudaki kopya silinir.
- Hangi fotoğrafın eksik olduğunu **sunucu söyler** (`needPhotos`), telefon yalnız onları yükler. Yükleme başarısızsa sonraki eşitlemede yeniden denenir.

`photo.js`, `crop.js` ve `viewer.js` başka modüle bağlı değildir (yalnız `icon` ve `haptic`), olduğu gibi alınabilir. Bağlantılar Ek G'de.

## 8. Hatırlatma takvimi

Bir dönemin hatırlatma günleri (`cycleDays`):

```text
başlangıç - before günleri   +   başlangıçtan bitişe HER GÜN   +   bitiş + after günleri
```

Hepsi faturanın saatinde (varsayılan 09:00, İstanbul). Aynı güne iki kural düşerse tek hatırlatma gider.

| Fatura | `before` | `after` | Aralık döneminin hatırlatmaları |
| --- | --- | --- | --- |
| 10-15 | yok | 3 | 10-15 Aralık her gün · 18 Aralık (7 mesaj) |
| 28-5 | yok | 3 | 28 Aralık - 5 Ocak her gün · 8 Ocak (10 mesaj) |
| 28-5 | 3 | 3, 7 | 25 Aralık · 28 Aralık - 5 Ocak her gün · 8 Ocak · 12 Ocak (12 mesaj) |
| net gün 8 | 1 | 3 | 7 Aralık · 8 Aralık · 11 Aralık (3 mesaj) |
| net gün 18, otomatik | 1 | yok | 17 Aralık · 18 Aralık (2 mesaj) |

**Kurallar**

- Ödenmiş ya da atlanmış dönem hiç hatırlatmaz. Kalan günler ayrıca iptal edilmez, hesap onları artık üretmez.
- Zamanı 30 dakikadan fazla geçmiş hatırlatma gönderilmez (saat 11:00'de eklenen fatura o sabahın 09:00'unu çalmaz). Ertelenen hatırlatma bir gün gecikse de gider.
- Sunucu uzun süre kapalı kaldıysa aynı dönemin birikenlerinden **yalnız sonuncusu** gider.
- İki dönem üst üste binerse (ör. ödenmemiş aralığın "20 gün sonra"sı ile ocağın ilk günü) her dönem ayrı mesajdır.
- Gönderimden hemen önce durum yeniden okunur. Kuyruktayken ödenmiş ya da ertelenmişse gönderilmez.
- Ek C'nin Gün Payı'ndan tek farkı: hatırlatma saatinden sonraki ilk 30 dakika içinde bir ödeme geri alınırsa Gün Payı o günün hatırlatmasını hemen yollar, Ek C ertesi günü bekler.

### 8.1 Erteleme hesabı

Dönemin kaydına üç değer yazılır: `until` (ne zaman çalacak), `at` (ne zaman ertelendi), `for` (faturanın o dönemki başlangıcı ve saati).

- `until` dahil o ana kadar hiçbir hatırlatma çalmaz. O an bir kez çalar. Sonraki günler normal sürer.
- Fatura günleri **değişmez.** Mesajda hâlâ "28 Aralık - 5 Ocak" yazar.
- Süre her zaman **basıldığı ya da yazıldığı andan** sayılır, hatırlatmanın geldiği andan değil.
- `for`, faturanın günü ya da saati sonradan değişirse ertelemeyi kendiliğinden geçersiz kılar.
- Yeni erteleme eskisinin yerine geçer.

Örnek, 28-5 faturası, saat 09:00:

| Ne zaman | Yapılan | Mesajda | Bundan sonra gelenler |
| --- | --- | --- | --- |
| 29 Aralık 09:12 | 30 dk | 09:42 | 29 Aralık 09:42, 30 Aralık 09:00, 31 Aralık 09:00, 1 Ocak 09:00 ... |
| 29 Aralık 09:12 | 1 gün | Yarın 09:12 | 30 Aralık 09:12, 31 Aralık 09:00, 1 Ocak 09:00, 2 Ocak 09:00 ... |
| 29 Aralık 09:12 | 1 gün 5 saat | Yarın 14:12 | 30 Aralık 14:12, 31 Aralık 09:00, 1 Ocak 09:00, 2 Ocak 09:00 ... |
| 29 Aralık 09:12 | 3 gün | 1 Ocak Cuma 2027 09:12 | 1 Ocak 09:12, 2 Ocak 09:00, 3 Ocak 09:00, 4 Ocak 09:00 ... |
| 29 Aralık 09:12 | 2 Ocak 11:00 | 2 Ocak Cumartesi 2027 11:00 | 2 Ocak 11:00, 3 Ocak 09:00, 4 Ocak 09:00, 5 Ocak 09:00 ... |

## 9. Telegram

### 9.1 Hatırlatma mesajı

```text
💡 Elektrik faturası                      (kalın)
28 Aralık - 5 Ocak · 452,30 TL            (tutar girildiyse)
🔔 Sonraki: Yarın, 30, 31 Aralık, 1, 2, 3 Ocak · 09:00 +3

[ ✓ Ödedim ]  [ ⏰ Ertele ]
```

- İlk satırın emojisi türün emojisidir (Bölüm 4). Ad HTML olarak kaçışlanır.
- Kaçıncı hatırlatma olduğu ya da "ödemedin" gibi bir söz yazılmaz. Kullanıcı sade istiyor.
- Otomatik çekilende düğme "✓ Çekildi"dir.
- **Son satır** aynı dönemin bundan sonraki hatırlatmalarıdır, ayrı bildirim değildir. En çok altı tane, kalanı `+3` gibi. Saatler aynıysa günler birleşir. Karışıksa her biri saatiyle yazılır: `🔔 Sonraki: 14:12 · Yarın 09:00`. Kalan yoksa satır yoktur.
- Mesaj **gönderildiği anda** üretilir. Önceden üretilip kuyruğa konursa son satır ve tutar eskir.

### 9.2 Düğmeler

`callback_data` en çok 64 bayt olabilir. 24 karakterlik kimlikle en uzunu 43 bayttır.

| Düğme | Gün Payı | Cep Payı için öneri | Sonuç |
|---|---|---|---|
| ✓ Ödedim / ✓ Çekildi | `d:<id>:<anahtar>` | `bd:<id>:2026-12-01` | Dönem ödendi, o dönemin bütün mesajları silinir |
| ⏰ Ertele | `e:<id>:<anahtar>` | `be:<id>:2026-12-01` | Aynı mesajda süre menüsü açılır |
| 10 dk, 20 dk, 30 dk | `z:<id>:<anahtar>:10` | `bz:<id>:2026-12-01:10` | O kadar dakika ertelenir |
| 1 saat, 2 saat, Yarın | `z:...:60`, `120`, `1440` | `bz:...:60`, `120`, `1440` | "Yarın" 24 saat sonradır |
| ← Geri | `b:<id>:<anahtar>` | `bb:<id>:2026-12-01` | Menü kapanır |

**Menü açık:**

```text
💡 Elektrik faturası
28 Aralık - 5 Ocak
🔔 Sonraki: ...

Süreye dokun ya da sohbete yaz: 45 dk, 3 saat, 1 gün      (italik)

[ 10 dk ] [ 20 dk ] [ 30 dk ]
[ 1 saat ] [ 2 saat ] [ Yarın ]
[ ← Geri ]
```

**Ertelendikten sonra** aynı mesaj şöyle değişir:

```text
💡 Elektrik faturası
28 Aralık - 5 Ocak
⏰ Ertelendi: Yarın 14:12
🔔 Sonraki: 31 Aralık, 1, 2, 3, 4, 5 Ocak · 09:00 +1

[ ✓ Ödedim ]  [ ⏰ Değiştir ]
```

Ertelenen an üstte yazdığı için "Sonraki" satırında tekrar edilmez. "Değiştir" yine süre menüsünü açar.

Erteleme etiketi (`whenText`): bugünse yalnız saat (`09:57`), yarınsa `Yarın 14:12`, sonrası `30 Aralık Çarşamba 09:00`. Yıl farklıysa yıl da yazar: `1 Ocak Cuma 2027 10:00`.

**Düğmeye basınca ekranın üstünde çıkan kısa yazı** (`answerCallbackQuery`):

| Durum | Yazı |
|---|---|
| Ödendi | `Ödendi ✓`, otomatikte `Çekildi ✓` |
| Menü açıldı | `Süreye dokun ya da sohbete yaz` |
| Ertelendi | `⏰ Ertelendi: 09:57` |
| Zaten ödenmiş | `Zaten tamamlanmış`, mesaj silinir |
| Fatura silinmiş ya da dönem artık yok | `Bu plan artık yok` (Cep Payı'nda "Bu fatura artık yok"), mesaj silinir |

"Ödedim"e iki kez basmak zararsızdır. İkinci basış yeni ödeme oluşturmaz.

### 9.3 Yazarak ya da sesle erteleme

Kullanıcı için en önemli kısım bu. Ayrı bir düğmeye basmadan, gelen hatırlatmanın ardından sohbete süre ya da tarih yazılır. Sesli mesaj da yazıya çevrilip aynı yoldan geçer.

**Hangi hatırlatma ertelenecek?** Sırayla:

1. Yazı bir hatırlatma mesajına **yanıt** olarak yazıldıysa o hatırlatma.
2. Son 15 dakikada bir mesajın **Ertele menüsü** açıldıysa o hatırlatma.
3. Yoksa son **48 saat** içinde gelmiş, hâlâ bekleyen **en yeni** hatırlatma.

1 ve 2'de kullanıcı süre yazmaya çağrılmıştır, bu yüzden:

- Çıplak sayı dakikadır: `15` 15 dakika. Dört hane saattir: `2130` 21:30.
- Yazı anlaşılmazsa ipucu verilir: "Süreyi anlayamadım. Örnek: 42 dk, 1 gün 5 saat, 21:30". Bu, yazı tek kelimeyse ya da en çok dört kelimelik olup içinde dakika, dk, saat, ertele geçiyorsa olur.
- Açıkça başka bir şey yazıldıysa (ör. `Migros 245 TL`) bekleme biter ve yazı normal yolundan işlenir. Kullanıcı kilitlenmez.

3'te kullanıcı çağrılmamıştır, bu yüzden yalnız **tamamı zaman olan** yazı erteleme sayılır. Çıplak sayı ancak açık taslak yoksa dakikadır.

**Ertelenince:** kaydedilir, mesaj 9.2'deki "Ertelendi" hâline döner, kullanıcının yazdığı mesaj ve varsa ipucu mesajları silinir. Sohbette yalnız güncel hatırlatma kalır. Ayrıca "tamam" mesajı gönderilmez.

**Bekleyen hatırlatma yokken süre yazılırsa** Gün Payı "Ertelenecek bir hatırlatma yok." diye yanıtlar.

**Neler anlaşılıyor.** 28 Aralık 2026 Pazartesi 09:12'de yazılmış gibi (Ek B'nin gerçek çıktısı):

| Tür | Yazılan | Ertelenen an |
| --- | --- | --- |
| Süre | `45 dk` | 09:57 |
| Süre | `15` | 09:27 |
| Süre | `3 saat` | 12:12 |
| Süre | `1 gün` | Yarın 09:12 |
| Süre | `1 gün 5 saat` | Yarın 14:12 |
| Süre | `bir buçuk saat` | 10:42 |
| Süre | `yarım saat` | 09:42 |
| Süre | `20 dakika sonra` | 09:32 |
| Süre | `2 hafta` | 11 Ocak Pazartesi 2027 09:12 |
| Süre | `1 ay` | 28 Ocak Perşembe 2027 09:12 |
| Saat | `21:30` | 21:30 |
| Saat | `2130` | 21:30 |
| Saat | `21 30` | 21:30 |
| Saat | `5'te` | 17:00 |
| Saat | `9'da` | Yarın 09:00 |
| Saat | `akşam 8` | 20:00 |
| Saat | `akşam 8 buçuk` | 20:30 |
| Saat | `gece 1'de` | Yarın 01:00 |
| Gün | `yarın` | Yarın 09:12 |
| Gün | `öbür gün` | 30 Aralık Çarşamba 09:12 |
| Gün | `cuma` | 1 Ocak Cuma 2027 09:12 |
| Gün | `haftaya` | 4 Ocak Pazartesi 2027 09:12 |
| Gün | `haftaya cuma` | 8 Ocak Cuma 2027 09:12 |
| Gün | `pazartesi` | 4 Ocak Pazartesi 2027 09:12 |
| Gün | `2 Ocak` | 2 Ocak Cumartesi 2027 09:12 |
| Gün | `5 Ocak'ta` | 5 Ocak Salı 2027 09:12 |
| Gün | `5'inde` | 5 Ocak Salı 2027 09:12 |
| Gün | `5 ocağa ertele` | 5 Ocak Salı 2027 09:12 |
| Gün | `2.1.2027` | 2 Ocak Cumartesi 2027 09:12 |
| Gün | `5 gün sonra` | 2 Ocak Cumartesi 2027 09:12 |
| Gün ve saat | `yarın 10'da` | Yarın 10:00 |
| Gün ve saat | `yarın akşam 7` | Yarın 19:00 |
| Gün ve saat | `cuma akşam 8` | 1 Ocak Cuma 2027 20:00 |
| Gün ve saat | `haftaya cuma 10'da` | 8 Ocak Cuma 2027 10:00 |
| Gün ve saat | `2 Ocak 11:00` | 2 Ocak Cumartesi 2027 11:00 |
| Gün ve saat | `2 Ocak akşam` | 2 Ocak Cumartesi 2027 19:00 |
| Gün ve saat | `yarın öğlen` | Yarın 12:00 |
| Anlaşılmayan | `ertele` | erteleme sayılmaz |
| Anlaşılmayan | `elektrik` | erteleme sayılmaz |
| Anlaşılmayan | `27 aralık` | erteleme sayılmaz |
| Anlaşılmayan | `Migros 245 TL` | erteleme sayılmaz |
| Anlaşılmayan | `kahve 120` | erteleme sayılmaz |
| Anlaşılmayan | `bugün` | erteleme sayılmaz |

**Saat yorumu**

- 1-6 arası sayı öğleden sonradır: `5'te` 17:00. 7-12 olduğu gibi kalır: `9'da` 09:00.
- `akşam 8` 20:00, `gece 1` 01:00, `sabah 6` 06:00.
- Saat söylenmeyen gün, yazıldığı saatte çalar: `yarın` yarın 09:12.
- Yalnız dilim: sabah 09:00, öğlen 12:00, öğleden sonra 15:00, ikindi 16:00, akşamüstü 17:00, akşam 19:00, gece 22:00.
- Bugün geçmiş saat yarına, bugünün günü (`pazartesi`) gelecek haftaya gider.

**Gün Payı'ndan bilerek ayrılan yerler.** Ek B şu yazıları da anlar, Gün Payı anlamıyordu: `akşam`, `yarın 8`, `pazartesi` (bugün pazartesiyken), `5'inde`, `5 ocağa ertele`. Bir de geçmişte kalan tarih (28 Aralık'ta yazılan `27 aralık`) Gün Payı'nda bir yıl sonraya erteliyordu, burada anlaşılmadı sayılır.

### 9.4 Cep Payı'nda sıralama şart

Cep Payı bugün sohbete yazılan her sayıyı harcama sanabilir. Denendi, 0.4.0'ın verdiği sonuç:

| Yazı | Cep Payı 0.4.0 bugün | Olması gereken |
|---|---|---|
| `45 dk` | "Dk" adlı 45 TL harcama taslağı | 45 dakika ertele |
| `1 gün` | "Gün" adlı 1 TL harcama taslağı | 1 gün ertele |
| `2 Ocak` | "Ocak" adlı 2 TL harcama taslağı | 2 Ocak'a ertele |
| `20 dk sonra` | "Dk sonra" adlı 20 TL harcama taslağı | 20 dakika ertele |
| `15` | 15 TL, açık taslağın tutarını değiştirir | aşağıdaki sıra |

`receive()` içinde sıra şöyle olmalı:

1. `/` ile başlayan komutlar.
2. Yanıtlanan hatırlatma ya da açık Ertele menüsü varsa: `parseWhen(yazı, an, true)`.
3. Açık harcama taslağı varsa ve hatırlatmadan **yeniyse**: `15` taslağın tutarıdır, erteleme değildir.
4. Son 48 saatte bekleyen hatırlatma varsa: `parseWhen(yazı, an, /^\d{1,4}$/.test(yazı))`.
5. Fatura cümlesi: `parseBill` (Bölüm 10).
6. Rapor (`parseReport`), sonra harcama (`parseExpense`). Bugünkü akış.

Denenen 57 yazıda `parseWhen` ile `parseReport` hiç aynı yazıya sahip çıkmadı. `Migros 245 TL`, `kahve 120`, `Market`, `bugün`, `bu hafta`, `yarın 20 TL` erteleme sayılmıyor.

"Faturalar" yazısı bugün fatura **kategorisinin raporudur**, değiştirme. Bekleyen ödemeler için ayrı komut öner: `/odenecek` ve "ödenecekler". Gün Payı'nda faturalar `/bugun` listesinde ve sabah özetinde aralığı ve tutarıyla görünür, bu komut onun karşılığıdır:

```text
Ödenecekler
• Su faturası (10-15 Aralık) 13 gün gecikti
• Elektrik faturası (28 Aralık - 5 Ocak · 452,30 TL) Son 8 gün
```

### 9.5 Sohbet temizliği

Gönderilen her hatırlatmanın mesaj numarası, faturası, dönemi, zamanı ve fotoğraflı olup olmadığı saklanır (7 gün).

| Olay | Yapılan |
|---|---|
| Aynı dönemin yeni hatırlatması ulaştı | Eskisi silinir. **Önce yenisi gönderilir**, gönderim düşerse sohbet boş kalmaz |
| Ödendi ya da atlandı (Telegram'dan ya da uygulamadan) | O dönemin bütün mesajları silinir |
| Fatura silindi | Bütün mesajları silinir |
| Uygulamada tutar, gün, saat ya da ad değişti | Duran mesaj yerinde güncellenir |
| Uygulamadan ertelendi | Duran mesaj "Ertelendi" hâline döner |

Telegram botun mesajını yalnız ilk **48 saat** sildirir. Silinemeyen mesajın düğmeleri `editMessageReplyMarkup` ile kaldırılır.

### 9.6 Fotoğraflı hatırlatma

- Fotoğraf varsa ve tik açıksa `sendPhoto`, mesajın yazısı `caption` olur. Düğmeler aynıdır.
- İlk gönderimde dosya yüklenir (`multipart/form-data`). Telegram'ın döndürdüğü `file_id` saklanır, sonraki günler aynı resim yeniden yüklenmeden gider. Bot kullanımı ücretsizdir.
- Fotoğraf gidemezse hatırlatma **yazı olarak yine gider.** Hatırlatma fotoğrafa takılmaz.
- Fotoğraflı mesaj `editMessageCaption` ile düzenlenir, `editMessageText` hata verir. Hangisi olduğu kayıtta durur. İz yoksa biri denenir, "no text" ya da "no caption" hatasında öbürüne geçilir.
- `caption` en çok 1024 karakterdir.

### 9.7 Hatalar

- Gönderim düşerse bir dakika sonra yeniden denenir, en çok üç kez.
- "Bot engellendi" ya da "sohbet bulunamadı" hatasında yeniden denenmez.
- Son hata uygulamanın bağlantı ekranında görünür.

## 10. Cümleyle ekleme

Yazıyla, sesle ya da Telegram'dan fatura eklenebilir. Gün Payı'nda bu cümleler önce taslak olur, kullanıcı onaylar. Ek B'deki `parseBill` aynı işi Cep Payı için yapar.

24 Aralık 2026'da söylenmiş gibi:

| Cümle | Ad | Günler | İlk dönem | Hatırlatma |
| --- | --- | --- | --- | --- |
| Elektrik faturası her ayın 10'u ile 15'i arası | Elektrik faturası | Her ay 10-15 arası | 10-15 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| Elektrik faturası her ayın 28'i ile bir sonraki ayın 5'i arası | Elektrik faturası | Her ayın 28'i ile sonraki ayın 5'i arası | 28 Aralık - 5 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| Elektrik faturası 28 Aralık ile 5 Ocak arası | Elektrik faturası | Her ayın 28'i ile sonraki ayın 5'i arası | 28 Aralık - 5 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| elektrik faturası ayın 28'inde başlıyor, öbür ayın 5'inde bitiyor | Elektrik faturası | Her ayın 28'i ile sonraki ayın 5'i arası | 28 Aralık - 5 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| Kira her ayın 1'inde saat 10'da hatırlat | Kira | Her ayın 1'i | 1 Ocak | 10:00 · 1 gün önce · o gün · bitince 3 gün sonra |
| Spotify her ayın 18'inde çekiliyor | Spotify Premium (otomatik) | Her ayın 18'i | 18 Ocak | 09:00 · 1 gün önce · o gün |
| Su faturası 2 ayda bir 10'u ile 20'si arası | Su faturası | 2 ayda bir 10-20 arası | 10-20 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| Aidat her ayın sonunda | Aidat | Her ay, ayın son günü | 31 Aralık | 09:00 · 1 gün önce · o gün · bitince 3 gün sonra |
| Kira ayın sonundan sonraki ayın 5'ine kadar | Kira | Her ayın son günü ile sonraki ayın 5'i arası | 31 Aralık - 5 Ocak | 09:00 · aralıkta her gün · bitince 3 gün sonra |
| Su faturası 10'u ile 15'i arası, ödemezsem 5 gün sonra tekrar hatırlat | Su faturası | Her ay 10-15 arası | 10-15 Ocak | 09:00 · aralıkta her gün · bitince 5 gün sonra |
| Kredi kartı ekstresi ayın 20'sinden 26'sına kadar, 2 gün önce hatırlat | Kredi kartı ekstresi | Her ay 20-26 arası | 20-26 Aralık | 09:00 · 2 gün önce · aralıkta her gün · bitince 3 gün sonra |

**Taslak mesajı** (Gün Payı'ndaki düzen):

```text
📝 Taslak
💡 Elektrik faturası
📅 Her ayın 28'i ile sonraki ayın 5'i arası
İlk dönem: 28 Aralık - 5 Ocak
🕐 09:00
🔔 aralıkta her gün · bitince 3 gün sonra

[ ✅ Ekle ]  [ ✖️ Vazgeç ]
```

**Eklendi mesajı:**

```text
✅ 💡 Elektrik faturası
Her ayın 28'i ile sonraki ayın 5'i arası · ilk dönem 28 Aralık - 5 Ocak
🔔 aralıkta her gün · bitince 3 gün sonra · 09:00
```

**Fatura sayılmayanlar.** "Gelecek ayın 5'inde faturayı öde" ve "Bu ayın 25'inde kredi kartı ekstresi" tek seferliktir, her ay tekrar etmez. Gün Payı bunları tek seferlik plan yapar. Cep Payı'nda karşılığı yoktur, `parseBill` null döner.

**Bilinen sınır.** "Kasko yılda bir 15 Mart'ta" cümlesi fatura olarak anlaşılmaz. Yıllık fatura, sayfadan sıklık 12 seçilerek eklenir.

**Harcamayla karışmaz.** "Elektrik faturası 450 TL" gün içermediği için fatura değil harcamadır, `parseBill` null döner ve bugünkü akış sürer.

## 11. Gözden kaçan durumlar

Bunların her biri Gün Payı'nda yaşandı ya da denemede çıktı.

1. **Yılbaşı.** 28 Aralık - 5 Ocak dönemi 2 Ocak'ta açık olmalı, ocak değil aralık anahtarıyla ödenmeli.
2. **Şubat.** 30-5 faturası 28 Şubat - 5 Mart olur. 31-31 şubatta 28'i, artık yılda 29'udur.
3. **Günleri değiştirilen ödenmiş fatura** (2.4). `moveDays` olmadan sıradaki dönem ödenmiş görünür ve hatırlatma gelmez.
4. **Ertelenmişken saati değişen fatura.** Erteleme düşer, yeni saatle sürer.
5. **"Yarın" ertelemesi ile yarının kendi hatırlatması** aynı ana denk gelirse tek mesaj gider.
6. **İki gün ertelenen** faturada aradaki gün sessizdir.
7. **Ödendi sonra geri alındı:** kalan günlerin hatırlatması geri gelir.
8. **Uygulama ve Telegram aynı anda:** uygulamada tutar yazılırken Telegram'dan "Ödedim" gelirse ikisi de kalmalı.
9. **Kısa süreli bağlantı kaybında çift gönderim.** Aynı dönemin aynı günü iki kez kuyruğa girmemeli.
10. **Türkçe büyük-küçük harf:** "ICLOUD" ve "iCloud", "İnternet" ve "internet" aynı bulunmalı. Ek A desenleri `fold()` uygulanmış yazıya bakar.
11. **Kesme işareti:** iPhone klavyesi `’` yazar, desenler `'` bekler. Ek B kendisi çevirir.
12. **"5 dk" ile "5'te"** farklıdır: biri süre, öbürü 17:00.

## 12. Cep Payı'na yerleştirme

### 12.1 Dosyalar

| Dosya | Durum |
|---|---|
| `web/js/bills.js` | Ek A, hazır |
| `web/js/billtext.js` | Ek B, hazır |
| `web/js/domain.js`, `web/js/sync.js`, `worker/ledger.js` | Ek C, hazır ekler |
| `tests/bills.test.mjs` | Ek D, hazır |
| `web/js/billsview.js` | Yazılacak: Bölüm 5 ve 6 |
| `web/js/photo.js`, `crop.js`, `viewer.js` | Ek G'den al |
| `web/app.css` | Ek E |
| `web/js/icons.js` | Ek F |
| `worker/telegram.js`, `worker/index.js`, `ledger.js` içindeki `receive` ve `drain` | Yazılacak: Bölüm 12.4 ve 12.5 |

**`npm run check` neye takılır**

- `web`, `worker`, `scripts` ve `tests` içinde uzun ya da orta tire (U+2013, U+2014) yasaktır. Bu belgedeki kod buna uyar. `viewer.js` 52. satırdaki açıklamada bir tane var, alırken sil.
- `<select>`, `<datalist>`, `showPicker` ve `type="date"` ya da `type="time"` yasaktır.
- `web` altındaki her yeni dosya `sw.js` listesinde olmalıdır.
- `sw.js` önbellek adı `package.json` sürümüyle aynı olmalıdır. Sürüm yazısı `worker/index.js` içindeki `/health` ve ayarların altında da geçer.

**Ortak yardımcılar.** Gün Payı'ndaki `addMonths` yerine `monthAt`, `zonedMs` yerine `localTime`, `shortDate` yerine `short`, `dayAdd` yerine `add` kullanıldı. 1.728 ay hesabında fark çıkmadı.

### 12.2 Kayıt işlemleri

Üç yeni işlem türü (Ek A, `applyBill`):

| `kind` | `value` | Sürüm denetimi |
|---|---|---|
| `bill` | faturanın tamamı ve `today` | Var. `base`, kayıtlı `rev` ile aynı olmalı, yeni kayıtta boş |
| `bill-remove` | `{ id }` | Var |
| `period` | `{ id, key, patch }` | **Yok**, alan alan birleşir. `null` alanı siler |

`period` ayrı olduğu için Telegram'dan gelen "Ödedim" ile uygulamadaki tutar birbirini ezmez ve eşitleme çakışması çıkmaz.

`today`, gün değiştirme hesabının telefonda ve sunucuda aynı çıkması için gönderilir. Kaydedilmez.

**Eklenmesi gereken yerler.** Şu an bilinmeyen alanlar sessizce düşüyor:

- `Ledger.read()` yalnız `prefs` ve `entries` döner. `bills` eklenmezse sunucu faturayı hiç görmez.
- `firstLink()` ilk bağlantıda yalnız ayar ve hareketleri gönderir. Her fatura için bir `bill` işlemi eklenmezse **telefondaki faturalar ilk bağlantıda kaybolur.** Dönemler `value.periods` içinde gider. İkisinin de hazır hâli Ek C'de.
- `reconcile()` kaydı `entries` içinde arar. `bill` ve `bill-remove` için `bills` içinde aramalı. Silinmiş faturanın `period` işlemi atılmalı. Korunan fatura sunucuda yoksa `add` değil yeni kimlikli `bill` olmalı.
- `initial()` içine `bills: []` eklenmeli. Eski kayıtlarda alan olmayabilir, okurken `state.bills || []` kullan.
- CSV ya da yedek dışa aktarımı varsa faturalar da girmeli.

**Sürüm geçişi.** Önce sunucu, sonra uygulama yayınlanmalı. Eski sunucu `bill` işlemini "Geçersiz kayıt." diye reddeder. Eski uygulama yeni sunucudan gelen faturaları görmez ama silmez.

### 12.3 Tablolar (öneri)

```sql
CREATE TABLE IF NOT EXISTS bills (id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bill_msgs (mid INTEGER PRIMARY KEY, bill TEXT NOT NULL, period TEXT NOT NULL,
  kind TEXT NOT NULL, photo INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bill_photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL,
  file_id TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
```

`kind`: `r` hatırlatma, `x` kullanıcının yazdığı ya da ipucu mesajı (erteleme tamamlanınca silinir). Açık Ertele menüsü tek değerdir, `kv` içinde durabilir: `{ bill, period, at }`.

### 12.4 Zamanlama ve gönderim

Her fatura için `events` tablosunda **tek satır** yeter: `bill:<id>` ve sıradaki an.

Fatura, dönem ya da erteleme her değiştiğinde ve her gönderimden sonra yeniden hesaplanır (`planBill`). Hazır ve denenmiş hâli Ek C'de.

Dikkat edilecekler:

- **`tick()` tanımadığı olayı hareket sanıp siler.** Denendi: `bill:` olayı hiçbir mesaj üretmeden kayboldu. Ek C'deki `type === 'bill'` dalı bunun için.
- Bu dalda `setEvent` **kullanma.** `setEvent` aynı olayın kuyruktaki mesajını da siler, az önce kuyruğa koyduğun hatırlatma gider. Mevcut `rule` dalı da bu yüzden doğrudan `INSERT` yapıyor.
- Zamanı gelenler `dueBills(bill, ts, when)` ile bulunur. `when`, olayın kurulduğu andır. Her dönem için en çok bir sonuç verir, 30 dakika ve bir gün sınırını kendisi uygular. `when` verilmezse son yarım saatte işlenmiş hatırlatma ikinci kez gelebilir.
- Zamanı gelmiş ama henüz işlenmemiş olay varken fatura değişirse o olay korunur. `planBill` bunu yapar.
- Kuyruğa hazır yazı değil `{ bill, period }` koy, yazıyı **gönderirken** üret. O anda dönem hâlâ bekliyor mu ve erteleme ileri bir ana mı alınmış, yeniden bak. Değilse işi sil, gönderme.
- Aynı fatura ve dönem kuyrukta bekliyorsa ikincisini ekleme.
- Gönderim başarılı olunca `message_id` değerini `bill_msgs`e yaz, sonra aynı dönemin eski `r` mesajlarını sil.
- `drain()` 400 hatası alan düzenlemeyi **yeni mesaj** olarak yeniden gönderiyor. Fatura kartı düzenlemelerinde bunu yapma: silinmiş bir kart için yeni bildirim çıkar.
- `tg()` Telegram'ın hata açıklamasını atıyor. "no text" ve "bot was blocked" ayrımı için `description` hataya eklenmeli.
- `deliver()` bugün yalnız `sendMessage`, `editMessageText` ve grafik için `sendPhoto` biliyor. Gerekenler: `deleteMessage`, `editMessageReplyMarkup`, `editMessageCaption`, fotoğrafı dosya ya da `file_id` ile gönderme.

### 12.5 Düğmeler

- `webhook()` her düğmeyi **boş yanıtla** hemen onaylıyor. Düğme bir kez yanıtlandığı için sonradan gönderilen "Ödendi ✓" görünmez. `bd`, `be`, `bz`, `bb` için bu otomatik yanıtı atla, işlemden sonra yazılı yanıt ver.
- `receive()` tanımadığı düğmeye "Bu taslak artık geçerli değil." diyor. Fatura düğmeleri bu denetimden **önce** ele alınmalı.
- "Ödedim" sunucuda `period` işlemi olarak yazılır: `{ status: 'done', paidOn: bugün }`. Uygulama sonraki eşitlemede görür.
- `/odenecek` komutu `setMyCommands` listesine eklenmeli. Liste yalnız bot kaydı değişince yeniden gönderiliyor, eklenen komutun gitmesi için bir sürüm denetimi gerekir.

### 12.6 Fotoğraf yolu

- `/api/*` gövdesi 150.000 karakterle sınırlı. 600 KB'lık resim base64 olarak yaklaşık 800.000 karakterdir. Fotoğraf için ayrı yol ve sınır aç (ör. `/api/photo`, en çok 1 MB resim). Genel sınırı büyütme.
- Yüklemeyi yalnız bağlı cihazdan ve yalnız Telegram'a gidecek bir döneme bağlı kimlik için kabul et.
- `/api/sync` yanıtına `needPhotos: [kimlik]` ekle.
- `web/_headers` içindeki `default-src 'self'` kuralı `blob:` resimleri engeller, kırpma ve küçük resim görünmez. `img-src 'self' blob:` ekle.

### 12.7 Görünüm

İki uygulamanın renk değişkenleri ve sınıf adları büyük ölçüde aynı. Şu farklar var:

- Anahtar (`switch`) Cep Payı'nda `role="switch"` ve `aria-checked` ile çalışır. Cep Payı'nın kendi bileşenini kullan.
- Saat seçimi için `picker(..., 'time')` ve onay için `confirmDanger` hazır.
- Para `₺452,30` değil `452,30 TL` yazılır (`money`).
- Tire yerine `10-15 Aralık` ve `28 Aralık - 5 Ocak` yazılır (`spanText`). Gün Payı ekranda orta tire kullanır, Cep Payı'nın denetimi buna izin vermez.

## 13. Kullanıcıya sorulacak kararlar

Gün Payı bir hatırlatıcı olduğu için bunların orada karşılığı yok. Yanıt gelmeden kodlama.

**Karar 1: "Ödedim" deyince harcama kaydı oluşsun mu?**
Öneri: Evet, tutar girilmişse. Tek bir harcama kaydı oluşur, tarihi ödendiği gün, kategorisi türün kategorisidir (Bölüm 4). Kaydın kimliği dönemin `entry` alanında durur. "Geri al" bu kaydı da siler. İkinci kez basmak ikinci kayıt oluşturmaz. Kullanıcı o harcamayı elle de eklediyse iki kez sayılır, bu yüzden "Ödedim" yanıtında kaydın oluştuğu yazmalı.

**Karar 2: Tutar girilmeden "Ödedim" denirse?**
Öneri: Dönem hemen ödendi sayılır ve susar. Bot bir kez "Ne kadar ödedin? Yazarsan harcamalarına eklerim." diye sorar. Yanıt gelmezse bir şey olmaz. Bu soru açıkken yazılan sayı tutardır, erteleme değildir.

**Karar 3: Kredi kartı ödemesi harcama sayılsın mı?**
Öneri: Hayır. Kartla yapılan alışverişler zaten tek tek giriliyorsa ekstre ödemesi aynı parayı ikinci kez sayar. `kart` türünün kategorisi bu yüzden boş (`null`). Kullanıcı alışverişlerini tek tek girmiyorsa yanıt değişir.

**Karar 4: Yaklaşan faturalar bütçede ayrılmış para olarak görünsün mü?**
Öneri: İlk sürümde hayır. Önce hatırlatma denensin.

**Karar 5: Her ay aynı olan tutar (kira, Spotify) kendiliğinden gelsin mi?**
Gün Payı'nda her dönem boş başlar. Öneri: Son ödenen tutar alanda soluk ipucu olarak görünsün, kendiliğinden kaydedilmesin.

**Not:** Cep Payı 1 Ocak 2027'den itibaren sayıyor. 28 Aralık - 5 Ocak faturası aralıkta ödenirse harcama kaydı bütçe başlangıcından önceye düşer. Beklenen budur, kullanıcıya söyle.

## 14. Kabul listesi

**Otomatik**

- [ ] `npm test`: Ek D'deki 9 test ve eskiler geçiyor.
- [ ] `npm run check` geçiyor.
- [ ] `npm run test:worker`: fatura olayı doğru saatte tek mesaj üretiyor, "Ödedim" sonrası üretmiyor.
- [ ] İlk bağlantıda (`firstLink`) telefondaki faturalar ve dönemleri sunucuya geçiyor.

**Uygulamada** (iPhone SE, 375x667)

- [ ] 28'e, sonra "Bir sonraki ayın günleri"nden 5'e dokun. Yazı "Her ayın 28'i ile sonraki ayın 5'i arası", önizleme "28 Aralık - 5 Ocak her gün · 8 Ocak".
- [ ] 10-15 faturasını 28-5'e çevir. Ödenmiş dönem yanlış aya geçmiyor.
- [ ] Ödenmemiş fatura yalnız "Şimdi ödenecek"te, ötekiler yalnız "Yaklaşan"da.
- [ ] Geçmiş'te bir aya dokununca o ayın listesi ve toplamı geliyor.
- [ ] Koyu temada ve dar ekranda yazılar taşmıyor.
- [ ] Uzun faturanın fotoğrafı ekrana sığıyor, iki parmakla yakınlaşıyor.

**Telegram'da** (Cep Payı'nın kendi botunda)

- [ ] Aralığın her günü bir mesaj geliyor, sohbette yalnız sonuncusu duruyor.
- [ ] Ertele, 10 dk: mesaj "Ertelendi" oluyor, 10 dakika sonra yeniden geliyor.
- [ ] Ertele, ← Geri: menü kapanıyor.
- [ ] Hiçbir düğmeye basmadan `45 dk` yaz: erteleniyor, yazdığın mesaj siliniyor, harcama taslağı **açılmıyor**.
- [ ] `yarın 10'da`, `cuma akşam 8`, `2 Ocak`, `1 gün 5 saat` doğru ana erteliyor.
- [ ] Hatırlatma beklerken `Migros 245 TL` yaz: harcama taslağı açılıyor.
- [ ] Ödedim: "Ödendi ✓" görünüyor, mesaj siliniyor, ertesi gün mesaj gelmiyor.
- [ ] Uygulamada ödendi işaretle: Telegram'daki mesaj siliniyor.
- [ ] Tutar ve fotoğraf ekli dönem fotoğraflı geliyor, Ertele menüsü fotoğraflı mesajda da çalışıyor.
- [ ] Tik kapalıyken fotoğraf gitmiyor.

## 15. Geçiş

1. Fatura sistemi Cep Payı'nda kurulur. Gün Payı'ndaki faturalara dokunulmaz.
2. Kullanıcı bir iki faturayı Cep Payı'na girip dener. **Aynı fatura iki uygulamada da kayıtlıysa iki bot da hatırlatır.** Bu beklenen bir şeydir.
3. Kullanıcı onaylayınca kalan faturalar Cep Payı'na girilir. Otomatik aktarım istenirse Gün Payı'nın yedek dosyası (JSON) Bölüm 3.2'deki tabloyla çevrilebilir. Fotoğraflar yedekte yoktur.
4. En son, kullanıcı ayrıca isterse fatura sistemi Gün Payı'ndan kaldırılır.

## Ek A. web/js/bills.js

Dönem hesabı, türler, listeler, geçmiş tablosu, hatırlatma günleri, metinler ve kayıt işlemleri. Uygulama ve Worker aynı dosyayı kullanır.

```js
// Dönemsel ödemeler: faturalar, abonelikler, kira, kart. Uygulama ve Worker aynı hesabı kullanır.
// Dönemin anahtarı, başladığı ayın ilk günüdür: 28 Aralık - 5 Ocak dönemi '2026-12-01' altında durur.
import { add, monthAt, short, validDate, cleanText, now } from './domain.js';
import { localTime } from './repeat.js';

const MINUTE = 60000,
  DAY = 86400000;
export const monthKey = (d) => d.slice(0, 8) + '01';
export const monthsBetween = (a, b) => (b.slice(0, 4) - a.slice(0, 4)) * 12 + (b.slice(5, 7) - a.slice(5, 7));
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export const BILL_GROUPS = { ev: 'Ev ve Hat', dijital: 'Dijital Abonelikler', odeme: 'Ödemeler ve Diğer' };
// Görünüm: simge, renk, emoji
const LOOK = {
  power: ['bolt', '#f5a300', '💡'],
  flame: ['flame', '#ff6b35', '🔥'],
  water: ['drop', '#32ade6', '💧'],
  wifi: ['wifi', '#0a84ff', '🌐'],
  mobile: ['mobile', '#34c759', '📱'],
  home: ['home', '#a2845e', '🏠'],
  ai: ['sparkle', '#10a37f', '🤖'],
  tv: ['tv', '#ff3b30', '📺'],
  music: ['music', '#1db954', '🎵'],
  cloud: ['cloud', '#0a84ff', '☁️'],
  sub: ['sub', '#8e5cf7', '🔄'],
  game: ['game', '#5e5ce6', '🎮'],
  pay: ['card', '#5856d6', '💳'],
  shield: ['shield', '#30b0c7', '🛡️'],
  sport: ['run', '#ff9500', '🏃'],
  study: ['book', '#af52de', '📚'],
};
// Sıra önemlidir, ilk eşleşen tür seçilir: "Apple iCloud" iCloud'dur. Desenler fold() uygulanmış metne bakar.
// [grup, kısa ad, başlık, görünüm, harcama kategorisi, desen]
const T = {
  elektrik: ['ev', 'Elektrik', 'Elektrik faturası', 'power', 'fatura', /elektri[kg]/],
  dogalgaz: ['ev', 'Doğalgaz', 'Doğalgaz faturası', 'flame', 'fatura', /dogal ?gaz/],
  su: ['ev', 'Su', 'Su faturası', 'water', 'fatura', /\bsu\b/],
  isinma: ['ev', 'Isınma', 'Isınma bedeli', 'flame', 'fatura', /isinma|merkezi isi/],
  internet: ['ev', 'Ev interneti', 'Ev interneti faturası', 'wifi', 'fatura', /internet/],
  telefon: ['ev', 'Telefon', 'Telefon faturası', 'mobile', 'fatura', /telefon|gsm|\bhat(ti)?\b/],
  kira: ['ev', 'Kira', 'Kira', 'home', 'ev', /\bkira(?![lz])/],
  aidat: ['ev', 'Aidat', 'Aidat', 'home', 'ev', /aidat/],
  chatgpt: ['dijital', 'ChatGPT', 'ChatGPT aboneliği', 'ai', 'abonelik', /chat ?gpt|cet ?gpt|openai/],
  claude: ['dijital', 'Claude', 'Claude aboneliği', 'ai', 'abonelik', /claude|klod|clod/],
  gemini: ['dijital', 'Gemini', 'Gemini aboneliği', 'ai', 'abonelik', /gemini|cemini/],
  youtube: ['dijital', 'YouTube', 'YouTube Premium', 'tv', 'abonelik', /you ?tube|yutu[pb]/],
  netflix: ['dijital', 'Netflix', 'Netflix aboneliği', 'tv', 'abonelik', /netfli[xks]/],
  disney: ['dijital', 'Disney+', 'Disney+ aboneliği', 'tv', 'abonelik', /disney|dizni/],
  prime: ['dijital', 'Prime Video', 'Amazon Prime aboneliği', 'tv', 'abonelik', /amazon|\bprime\b/],
  max: ['dijital', 'HBO Max', 'HBO Max aboneliği', 'tv', 'abonelik', /hbo|blu ?tv|\bmax\b/],
  exxen: ['dijital', 'Exxen', 'Exxen aboneliği', 'tv', 'abonelik', /exxen|ekzen/],
  tod: ['dijital', 'TOD', 'TOD aboneliği', 'tv', 'abonelik', /\btod\b|bein/],
  spotify: ['dijital', 'Spotify', 'Spotify Premium', 'music', 'abonelik', /spotif[aiy]/],
  icloud: ['dijital', 'iCloud+', 'iCloud+ depolama', 'cloud', 'abonelik', /i ?cloud|ay ?kla[uv]d/],
  apple: ['dijital', 'Apple', 'Apple aboneliği', 'sub', 'abonelik', /apple|app ?store|\bepil/],
  google: ['dijital', 'Google One', 'Google One depolama', 'cloud', 'abonelik', /google|gugil/],
  microsoft: ['dijital', 'Microsoft 365', 'Microsoft 365 aboneliği', 'cloud', 'abonelik', /microsoft|office ?365|one ?drive/],
  adobe: ['dijital', 'Adobe', 'Adobe aboneliği', 'sub', 'abonelik', /adobe|photoshop|lightroom/],
  oyun: ['dijital', 'Oyun', 'Oyun aboneliği', 'game', 'abonelik', /playstation|ps ?plus|xbox|game ?pass|nintendo|steam|\boyun/],
  abonelik: ['dijital', 'Diğer abonelik', 'Abonelik', 'sub', 'abonelik', /abone|premium/],
  kart: ['odeme', 'Kredi kartı', 'Kredi kartı ödemesi', 'pay', null, /kredi ?kart|ekstre/],
  sigorta: ['odeme', 'Sigorta', 'Sigorta', 'shield', 'diger', /sigorta|kasko|police/],
  spor: ['odeme', 'Spor salonu', 'Spor salonu', 'sport', 'saglik', /spor ?salon|\bgym|fitness/],
  kurs: ['odeme', 'Okul, kurs', 'Kurs ödemesi', 'study', 'egitim', /\bokul|kurs|dershane/],
  kredi: ['odeme', 'Kredi taksiti', 'Kredi taksiti', 'pay', 'diger', /kredi|taksit/],
  diger: ['odeme', 'Diğer', 'Fatura', 'pay', 'fatura', /(?!)/],
};
export const BILL_TYPES = Object.fromEntries(
  Object.entries(T).map(([key, [group, label, title, look, category, match]]) => {
    const [glyph, color, emoji] = LOOK[look];
    return [key, { group, label, title, glyph, color, emoji, category, match, auto: group === 'dijital' }];
  }),
);
export const billTypeOf = (folded) =>
  Object.keys(BILL_TYPES).find((k) => BILL_TYPES[k].match.test(folded)) || 'diger';

// ---------- Kayıt ----------
const validId = (id) => typeof id === 'string' && /^[a-z0-9]{24}$/.test(id);
const validTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const validDay = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
function check(ok, message = 'Geçersiz fatura.') {
  if (!ok) throw Error(message);
}
const dayList = (v) =>
  [...new Set((Array.isArray(v) ? v : []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 3650))]
    .sort((a, b) => a - b)
    .slice(0, 100);
// Aralıkta her gün zaten hatırlatır. Net günde ve otomatik çekimde bir gün önceden de haber ver.
export function newBill(type = 'diger', from = 10, to = 15, auto = BILL_TYPES[type].auto) {
  return { type, from, to, before: from === to || auto ? [1] : [], after: auto ? [] : [3], auto, tgPhoto: true };
}
function cleanPeriod(p) {
  const out = {};
  if (p.status === 'done' || p.status === 'skip') out.status = p.status;
  if (out.status === 'done' && validDate(p.paidOn)) out.paidOn = p.paidOn;
  if (Number.isSafeInteger(p.cents) && p.cents > 0 && p.cents < 1e10) out.cents = p.cents;
  if (validId(p.photo)) out.photo = p.photo;
  if (validId(p.entry)) out.entry = p.entry;
  const z = p.snooze;
  if (z && Number.isSafeInteger(z.until) && Number.isSafeInteger(z.at) && typeof z.for === 'string')
    out.snooze = { until: z.until, at: z.at, for: z.for.slice(0, 20) };
  return out;
}
export function cleanBill(raw, rev) {
  const title = cleanText(raw.title);
  check(validId(raw.id) && validId(rev));
  check(title && title.length <= 64, 'Fatura adı 1 ile 64 karakter arasında olmalı.');
  check(validDay(raw.from) && validDay(raw.to), 'Ödeme günlerini kontrol et.');
  check(Number.isInteger(raw.interval) && raw.interval >= 1 && raw.interval <= 120, 'Sıklığı kontrol et.');
  check(validDate(raw.first) && raw.first === monthKey(raw.first) && validTime(raw.time));
  const periods = {};
  for (const [key, p] of Object.entries(raw.periods || {})) {
    check(validDate(key) && key === monthKey(key));
    const clean = cleanPeriod(p);
    if (Object.keys(clean).length) periods[key] = clean;
  }
  return {
    id: raw.id,
    rev,
    title,
    type: Object.hasOwn(BILL_TYPES, raw.type) ? raw.type : 'diger',
    from: raw.from,
    to: raw.to,
    interval: raw.interval,
    first: raw.first,
    time: raw.time,
    before: dayList(raw.before),
    after: dayList(raw.after),
    auto: raw.auto === true,
    tgPhoto: raw.tgPhoto !== false,
    periods,
  };
}
// Aynı türden ikinci kayıt "Telefon faturası 2" olur.
export function freshTitle(type, bills) {
  const base = BILL_TYPES[type].title,
    low = (s) => s.trim().toLocaleLowerCase('tr'),
    taken = new Set(bills.map((b) => low(b.title)));
  if (!taken.has(low(base)) && !bills.some((b) => b.type === type)) return base;
  let n = 2;
  while (taken.has(low(base + ' ' + n))) n++;
  return base + ' ' + n;
}

// ---------- Dönem ----------
// Bitiş başlangıçtan küçükse aralık bir sonraki ayda biter. 29, 30, 31 kısa aylarda ayın son günüdür.
export const billSpan = (b, key) => ({
  start: monthAt(key, 0, b.from),
  end: monthAt(key, b.to < b.from ? 1 : 0, b.to),
});
export function isCycle(b, key) {
  const n = monthsBetween(b.first, key);
  return key === monthKey(key) && n >= 0 && n % b.interval === 0;
}
// İlk dönem: bugün aralığın içindeyse o dönem, değilse sıradaki
export function firstCycle(b, today) {
  for (let n = -1; n <= 1; n++) {
    const key = monthAt(today, n);
    if (billSpan(b, key).end >= today) return key;
  }
  return monthAt(today, 1);
}
export function periodOf(b, key) {
  return { bill: b, key, ...billSpan(b, key), status: 'pending', ...b.periods[key] };
}
// Bugünü kapsayan ya da sıradaki dönem
export function cycleNow(b, today) {
  for (let i = -2; i <= 12 * b.interval + 1; i++) {
    const key = monthAt(today, i);
    if (isCycle(b, key) && billSpan(b, key).end >= today) return key;
  }
  return '';
}
// Ödeme günleri değişince ödendi, tutar ve fotoğraf bilgisi en yakın yeni döneme taşınır.
export function moveDays(old, days, today) {
  if (old.from === days.from && old.to === days.to) return { first: old.first, shift: 0, periods: old.periods };
  const diff = days.from - old.from,
    near = diff > 15 ? -1 : diff < -15 ? 1 : 0,
    entries = Object.entries(old.periods),
    begun = billSpan(old, old.first).start <= today,
    planned = !begun && old.first !== firstCycle(old, today); // bilerek ileri bir aydan başlatılmış
  const first = planned || (begun && entries.length) ? monthAt(old.first, near) : firstCycle(days, today);
  const shift = begun ? near : monthsBetween(old.first, first);
  return { first, shift, periods: Object.fromEntries(entries.map(([k, p]) => [monthAt(k, shift), p])) };
}

// ---------- Listeler ----------
// Başlamış ve ödenmemiş dönemler, her faturadan en çok son üç. Otomatik çekim, son hatırlatması geçince düşer.
export function openBills(bills, today) {
  const out = [];
  for (const b of bills) {
    let found = 0;
    for (let i = 0; i < 24 * b.interval && found < 3; i++) {
      const key = monthAt(today, -i);
      if (monthsBetween(b.first, key) < 0) break;
      if (!isCycle(b, key)) continue;
      const o = periodOf(b, key);
      if (o.start > today || o.status !== 'pending') continue;
      if (b.auto && today > add(o.end, Math.max(0, ...b.after))) break;
      out.push(o);
      found++;
    }
  }
  return out.sort((a, b) => a.end.localeCompare(b.end) || a.bill.time.localeCompare(b.bill.time));
}
// Henüz başlamamış ve ödenmemiş ilk dönem
export function upcoming(b, today) {
  const from = b.first > today ? b.first : monthKey(today);
  for (let i = 0; i <= 12 * b.interval + 1; i++) {
    const key = monthAt(from, i);
    if (!isCycle(b, key)) continue;
    const o = periodOf(b, key);
    if (o.start > today && o.status === 'pending') return o;
  }
  return null;
}
// Geçmiş tablosu: satır fatura, sütun dönemin başladığı ay. page: kaç sayfa geriye gidildi
export function billTable(bills, today, page = 0, size = 5) {
  if (!bills.length) return null;
  const paid = bills.flatMap((b) => Object.keys(b.periods).filter((k) => b.periods[k].status === 'done' && isCycle(b, k)));
  const first = bills.map((b) => b.first).sort()[0],
    last = [monthKey(today), ...paid].sort().pop(),
    from = monthAt(last, 1 - size * (page + 1)),
    months = Array.from({ length: size }, (_, i) => monthAt(from, i));
  const state = (o) =>
    o.status !== 'pending' ? o.status : o.start > today ? 'next' : o.end >= today ? 'due' : o.bill.auto ? 'auto' : 'late';
  const rows = bills
    .map((bill) => ({
      bill,
      cells: months.map((k) => {
        if (!isCycle(bill, k)) return null;
        const o = periodOf(bill, k);
        return { o, state: state(o) };
      }),
    }))
    .filter((r) => r.cells.some((c) => c && c.state !== 'next'))
    .sort((a, b) => a.bill.from - b.bill.from || a.bill.title.localeCompare(b.bill.title, 'tr'));
  const lit = months.filter((_, i) => rows.some((r) => r.cells[i] && r.cells[i].state !== 'next')).pop();
  return { months, rows, month: lit || months.at(-1), older: from > first, newer: page > 0 };
}
export function billState(o, today) {
  if (o.status === 'done') return { text: o.bill.auto ? 'Çekildi' : 'Ödendi', cls: 'ok' };
  if (o.status === 'skip') return { text: 'Atlandı', cls: '' };
  const toStart = daysBetween(today, o.start),
    toEnd = daysBetween(today, o.end);
  if (toStart > 60) return { text: Math.round(toStart / 30) + ' ay sonra', cls: '' };
  if (toStart > 0) return { text: toStart === 1 ? 'Yarın başlıyor' : toStart + ' gün sonra', cls: '' };
  if (toEnd > 0) return { text: toEnd === 1 ? 'Son gün yarın' : `Son ${toEnd} gün`, cls: 'due' };
  if (toEnd === 0) return { text: o.start === o.end ? 'Bugün' : 'Bugün son gün', cls: 'due' };
  return { text: o.bill.auto ? 'Çekim günü geçti' : -toEnd + ' gün gecikti', cls: 'late' };
}

// ---------- Hatırlatma ----------
// Dönemin hatırlatma günleri: önce, aralıktaki her gün, bitişten sonra
export function cycleDays(b, key) {
  const { start, end } = billSpan(b, key),
    out = new Set(b.before.map((n) => add(start, -n)));
  for (let d = start; d <= end; d = add(d, 1)) out.add(d);
  for (const n of b.after) out.add(add(end, n));
  return [...out].sort();
}
// Erteleme kurulduğu gün ve saate bağlıdır. Faturanın günü ya da saati değişirse kendiliğinden düşer.
const stampOf = (b, key) => billSpan(b, key).start + 'T' + b.time;
export const makeSnooze = (b, key, until, at) => ({ until, at, for: stampOf(b, key) });
export const snoozeOf = (b, key) => {
  const z = b.periods[key]?.snooze;
  return z && z.for === stampOf(b, key) ? z : null;
};
// [from, to] arasındaki gönderimler. Ertelenen ana kadar (o an dahil) eski hatırlatma çalmaz.
export function billTimes(b, from, to) {
  const out = [],
    keys = new Set(Object.keys(b.periods)),
    last = monthKey(add(now(to).date, Math.max(0, ...b.before)));
  for (let k = monthAt(add(now(from).date, -Math.max(0, ...b.after)), -1); k <= last; k = monthAt(k, 1)) keys.add(k);
  for (const key of keys) {
    if (!isCycle(b, key) || b.periods[key]?.status) continue;
    const z = snoozeOf(b, key);
    for (const day of cycleDays(b, key)) {
      const due = localTime(day, b.time);
      if (due >= from && due <= to && !(z && due <= z.until)) out.push({ key, due });
    }
    if (z && z.until >= from && z.until <= to) out.push({ key, due: z.until, snoozed: true });
  }
  return out.sort((x, y) => x.due - y.due);
}
// Zamanı gelenler, her dönem için yalnız sonuncusu. since: olayın kurulduğu an, daha öncekiler zaten işlendi.
// 30 dakikadan fazla gecikmiş hatırlatma atlanır, ertelenen bir güne kadar yine gider.
export function dueBills(b, ts, since = ts - DAY) {
  const last = new Map();
  for (const j of billTimes(b, Math.max(since, ts - DAY), ts))
    if (j.snoozed || j.due >= ts - 30 * MINUTE) last.set(j.key, j);
  return [...last.values()];
}
export function nextBill(b, ts) {
  for (const days of [62, 430, 4000]) {
    const hit = billTimes(b, ts + 1, ts + days * DAY)[0];
    if (hit) return hit;
  }
  return null;
}

// ---------- Metinler ----------
export function daySuffix(n) {
  const last = n % 10;
  if (!last) return { 10: 'u', 20: 'si', 30: 'u' }[n];
  return ['', 'i', 'si', 'ü', 'ü', 'i', 'sı', 'si', 'i', 'u'][last];
}
export function spanText(start, end) {
  if (start === end) return short(start);
  return start.slice(0, 7) === end.slice(0, 7) ? +start.slice(8) + '-' + short(end) : short(start) + ' - ' + short(end);
}
export function billText({ from, to, interval: n }) {
  const every = n === 1 ? 'Her ay' : n === 12 ? 'Yılda bir' : n + ' ayda bir',
    day = (d) => `${d}'${daySuffix(d)}`;
  if (to < from)
    return `${n === 1 ? 'Her ayın' : every + ', ayın'} ${from === 31 ? 'son günü' : day(from)} ile sonraki ayın ${day(to)} arası`;
  if (from !== to) return `${every} ${from}-${to} arası`;
  if (from === 31) return every + ', ayın son günü';
  return n === 1 ? 'Her ayın ' + day(from) : every + ', ayın ' + day(from);
}
export function remindText(b) {
  return [
    b.before.length ? b.before.join(', ') + ' gün önce' : '',
    b.from === b.to ? 'o gün' : 'aralıkta her gün',
    b.after.length ? 'bitince ' + b.after.join(', ') + ' gün sonra' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
export const periodName = (key) => short(key).slice(2);
export const paidWord = (b) => (b.auto ? 'Çekildi' : 'Ödedim');
// Bir an: "20:35", "Yarın 09:15", "30 Aralık Çarşamba 09:00"
export function whenText(ts, at = Date.now()) {
  const t = now(ts),
    today = now(at).date,
    diff = daysBetween(today, t.date);
  if (!diff) return t.time;
  if (diff === 1) return 'Yarın ' + t.time;
  const name = new Date(t.date + 'T12:00Z').toLocaleDateString('tr-TR', { weekday: 'long', timeZone: 'UTC' });
  return `${short(t.date)} ${name}${t.date.slice(0, 4) !== today.slice(0, 4) ? ' ' + t.date.slice(0, 4) : ''} ${t.time}`;
}
// Mesajın son satırı: "🔔 Sonraki: Yarın, 30, 31 Aralık, 1, 2, 3 Ocak · 09:00 +3"
export function nextLine(dues, at, max = 6) {
  const today = now(at).date,
    list = [...new Set(dues)].sort((a, b) => a - b).map(now),
    shown = list.slice(0, max),
    more = list.length - shown.length;
  if (!shown.length) return '';
  const name = (d) => (daysBetween(today, d) === 1 ? 'Yarın' : short(d));
  let text;
  if (shown.length > 1 && shown.every((x) => x.time === shown[0].time && x.date !== today)) {
    const days = shown.map((x, i) => {
      const next = shown[i + 1]?.date;
      const alone = !next || next.slice(0, 7) !== x.date.slice(0, 7) || name(next) === 'Yarın';
      return name(x.date) === 'Yarın' || alone ? name(x.date) : String(+x.date.slice(8));
    });
    text = days.join(', ') + ' · ' + shown[0].time;
  } else text = shown.map((x) => (x.date === today ? x.time : name(x.date) + ' ' + x.time)).join(' · ');
  return '🔔 Sonraki: ' + text + (more ? ' +' + more : '');
}

// ---------- Kayıt işlemleri ----------
// Fatura tanımı sürüm denetimlidir. Dönem bilgisi alan alan birleşir: uygulama kapalıyken Telegram'dan
// "Ödedim" demek ile uygulamada tutar yazmak çakışmaz. Alanı silmek için null gönderilir.
export function applyBill(state, op) {
  const bills = state.bills || [],
    v = op.value,
    prev = bills.find((b) => b.id === v.id);
  const put = (b) => ({ ...state, bills: prev ? bills.map((x) => (x.id === b.id ? b : x)) : [...bills, b] });
  if (op.kind === 'period') {
    check(prev && validDate(v.key) && isCycle(prev, v.key), 'Bu fatura artık yok.');
    const periods = { ...prev.periods, [v.key]: { ...prev.periods[v.key], ...v.patch } };
    return put(cleanBill({ ...prev, periods }, prev.rev));
  }
  check(prev ? prev.rev === op.base : !op.base && op.kind === 'bill', 'Bu kayıt başka bir yerde değişti.');
  if (op.kind === 'bill-remove') return { ...state, bills: bills.filter((b) => b.id !== v.id) };
  // Günler değiştiyse dönemleri sunucu da telefon da aynı güne (v.today) göre taşır.
  const { first, periods } = prev ? moveDays(prev, v, v.today) : { first: v.first, periods: v.periods || {} };
  return put(cleanBill({ ...v, first, periods }, op.id));
}
```

## Ek B. web/js/billtext.js

Fatura cümlesi (`parseBill`) ve yazarak erteleme (`parseWhen`).

```js
// Yazıyla ya da sesle: fatura cümlesi ve erteleme zamanı. Anlaşılmazsa null döner, tahmin yürütmez.
import { add, monthAt, fold, now, validDate } from './domain.js';
import { localTime } from './repeat.js';
import { BILL_TYPES, billTypeOf, newBill, firstCycle, monthsBetween, daysBetween } from './bills.js';

// Uzunluğu değişmeyen sadeleştirme: eşleşen yer özgün yazıdan da silinebilsin. Kesme işareti ' olarak kalır.
const plain = (text) => [...text].map((c) => (/['’‘`´]/.test(c) ? "'" : fold(c) || c)).join('');
const ONES = ['bir', 'iki', 'uc', 'dort', 'bes', 'alti', 'yedi', 'sekiz', 'dokuz'],
  TENS = ['on', 'yirmi', 'otuz', 'kirk', 'elli', 'altmis', 'yetmis', 'seksen', 'doksan'];
const one = ONES.join('|') + '|dord';
const NUM = `(?:\\d{1,4}|(?:${TENS.join('|')})(?:\\s?(?:${one}))?|${one})`;
function number(word) {
  if (/^\d/.test(word)) return parseFloat(word.replace(',', '.'));
  if (word === 'yarim') return 0.5;
  if (word === 'ceyrek') return 0.25;
  let w = word.replace(/\s/g, '').replace('dord', 'dort'),
    n = 0;
  const ten = TENS.findLastIndex((t) => w.startsWith(t));
  if (ten >= 0) {
    n = (ten + 1) * 10;
    w = w.slice(TENS[ten].length);
  }
  return w ? n + ONES.indexOf(w) + 1 : n;
}
const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
const MON = `(${MONTHS.join('|')}|ocag|aralig)`;
const month = (w) => MONTHS.indexOf(w.replace('ocag', 'ocak').replace('aralig', 'aralik'));
const START = '(?<![a-z0-9])',
  END = '(?![a-z0-9])';

// ---------- Fatura cümlesi ----------
const WORD = new RegExp(
  START +
    '(?:fatura|kira(?![lz])|aidat|abone|taksit|ekstre|isinma|dogal ?gaz|kredi kart|netflix|spotif|i ?cloud|you ?tube|disney|hbo|blu ?tv|exxen|amazon|prime|apple|google one|gemini|microsoft|office ?365|adobe|playstation|ps ?plus|xbox|game ?pass|sigorta|kasko|chat ?gpt|cet ?gpt|claude|klod|clod|premium)',
);
const D = `(${NUM})`;
const S = "('?(?:s?[iu](?:n(?:de|da|den|dan|e|a|i|u)?)?|n?c[iu]|de|da|te|ta|den|dan|ten|tan))?";
const NEXT = '(?:bir )?(?:sonraki|gelecek|obur|oteki|diger|ertesi|onumuzdeki|takip eden) ay(?:in)?';
const AY = '(?:(?:her|bu|bir) ay(?:in)?|ayin)';
const ONCE = '(?<!(?:bu|sonraki|gelecek|obur|oteki|diger|ertesi|onumuzdeki) )';
const TAIL = '(?: ?(?:aras|aralig|kadar)[a-z]*)';
const CASE = "(?:'?(?:[dt][ae]n|[iu]n|[iuea]))?";
const DM = `(?:${D} ?${S} ${MON}${CASE}|${MON}${CASE} ${D} ?${S})`;
export function parseBill(text, today) {
  const raw = String(text).normalize('NFC').replace(/\s+/g, ' ').trim();
  let s = plain(raw);
  if (!WORD.test(s) && !(/\bher ay/.test(s) && /\bode/.test(s))) return null;
  const type = billTypeOf(s),
    cut = [...raw];
  let days = null,
    named = null;
  const take = (pattern, fn) => {
    const re = new RegExp(START + '(?:' + pattern + ')' + END, 'g');
    let m;
    // Tutmayan eşleşmede bir harf sonrasından yeniden dene: "2 ayda bir 10'u ile 20'si"
    while ((m = re.exec(s)) && fn(m) === false) re.lastIndex = m.index + 1;
    if (!m) return;
    s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length);
    cut.fill(' ', m.index, m.index + m[0].length);
  };
  // "15'inden sonraki ayın 15'ine" tam bir aydır. Dönemler üst üste binmesin diye bir gün önce biter.
  const range = (a, b, next) => {
    if (days || ![a, b].every((n) => n >= 1 && n <= 31)) return false;
    days = next && b >= a ? [a, a === 1 ? 31 : a - 1] : [a, b];
  };
  take(`${DM} ?(?:-|\\u2013|ile|ila|ve|y?l[ae](?= ))? ?${DM}${TAIL}?`, (m) => {
    const from = month(m[3] || m[4]),
      gap = (month(m[9] || m[10]) - from + 12) % 12,
      a = number(m[1] || m[5]),
      b = number(m[7] || m[11]);
    if (gap > 1 || (!gap && b < a) || !/-|\u2013|ile|ila|l[ae] |aras|aralig|kadar/.test(m[0])) return false;
    if (range(a, b, gap === 1) === false) return false;
    named = from;
  });
  take(`(?:${AY} )?${D} ?${S} ?basl[a-z]*[ ,]*(?:ve )?(?:(${NEXT}) |ayin )?${D} ?${S} ?(?:bit[a-z]*|sona er[a-z]*)`, (m) =>
    range(number(m[1]), number(m[4]), m[3]),
  );
  take(`(?:${AY}|ay) son(?:u|gunu| gunu)[a-z]* ?(?:(?:-|ile|ila) )?${NEXT} ${D} ?${S}${TAIL}?`, (m) => range(31, number(m[1]), true));
  take(`(?:(${AY}) )?${D} ?${S} ?(-|\\u2013|ile|ila|ve|y?l[ae](?= ))? ?(?:(${NEXT}) |ayin )?${D} ?${S}(${TAIL})?`, (m) => {
    const [all, ay, a, s1 = '', sep, next, b, s2 = '', tail] = m,
      at = m.index,
      ordinal = (x) => /^'?s?[iu]/.test(x);
    if (/(saat|sabah|aksam|oglen?|gece|[:.]\d*) *$/.test(s.slice(0, at))) return false;
    if (!tail && /^ *(?:[:.]\d|dakika|dk|saat|kere|kez|gun )/.test(s.slice(at + all.length))) return false;
    if (sep === 've' && !tail) return false;
    if (!sep && !(tail && (next || (/[dt][ae]n$/.test(s1) && /kadar/.test(tail))))) return false;
    if (!ay && !tail && !next && !(ordinal(s1) && ordinal(s2))) return false;
    return range(number(a), number(b), next);
  });
  take(`${ONCE}(?:her ay(?:in)?|ayin) son(?:u|unda| gunu(?:nde)?)`, () => range(31, 31));
  take(`${ONCE}(her ay(?:in)?|ayin) ${D} ?${S}`, (m) => (!m[3] && !m[1].endsWith('in') ? false : range(number(m[2]), number(m[2]))));
  if (!days) return null;

  let auto = BILL_TYPES[type].auto,
    after = null,
    before = null,
    interval = 1,
    time = '09:00';
  take(`${D} gun sonra(?:sinda|si|dan)?`, (m) => void (after = [number(m[1])]));
  take(`${D} gun once(?:den|si)?`, (m) => void (before = [number(m[1])]));
  take(`${D} ayda bir`, (m) => void (interval = number(m[1])));
  take('yilda bir|her yil', () => void (interval = 12));
  take('(?:kendiliginden|otomatik)(?: olarak| odeme[a-z]*)?', () => void (auto = true));
  take('(?:para )?(?:cekiliyor|cekiyor|cekilir|cekilecek|aliniyor)', () => void (auto = true));
  take(CLOCK, (m) => void (time = clock(m) || time));
  const bill = { ...newBill(type, days[0], days[1], auto), interval, time };
  if (after) bill.after = after;
  if (before) bill.before = before;
  // Ay adı söylendiyse o aydan başlar. Ay yeni geçtiyse sıradaki dönemden.
  bill.first = firstCycle(bill, today);
  if (named !== null) {
    const ahead = (named - (bill.first.slice(5, 7) - 1) + 12) % 12;
    if (ahead <= 6 || interval >= 12) bill.first = monthAt(bill.first, ahead);
  }
  const drop =
    /^(?:her|ay|ayin|odemez[a-z]*|odemedi[a-z]*|odenmez[a-z]*|bitince|tekrar|hatirlat[a-z]*|bana|lutfen|ekle|kaydet|ve|ile|arasi[a-z]*|tarih[a-z]*|gunleri|odeniyor|oduyorum|geliyor|oluyor|var|para|gidiyor|cikiyor|kesiliyor|yatiyor|saat)$/;
  const words = cut.join('').replace(/[,.;]/g, ' ').split(/\s+/).filter((w) => w && !drop.test(fold(w)));
  const title = words.join(' '),
    base = BILL_TYPES[type].title;
  // Yalnız türün adı söylendiyse tam adını yaz: "Elektrik" yerine "Elektrik faturası". "Kasko" adını korur.
  const short = words.length <= 1 && (!title || (type !== 'diger' && fold(base).startsWith(fold(title).slice(0, 4))));
  bill.title = short ? base : title[0].toLocaleUpperCase('tr') + title.slice(1);
  return bill;
}

// ---------- Erteleme ----------
const UNITS = { sn: 1 / 60, saniye: 1 / 60, dk: 1, dak: 1, dakika: 1, dakka: 1, d: 1, sa: 60, saat: 60, s: 60 };
Object.assign(UNITS, { gun: 1440, g: 1440, hafta: 10080, hf: 10080 });
const AMOUNT = `(\\d+(?:[.,]\\d+)?|yarim|ceyrek|${NUM})( bucuk)?`;
// Uzun birim ek alabilir ("20 dakikaya"), tek harf alamaz ("9 da" süre değildir).
const UNIT = "(?:(saniye|dakika|dakka|saat|hafta|sene|gun|yil|dak|dk|sn|sa|hf|ay)(?:'?(?:y?[ae]|ligi?ne))?|([gsd]))";
const PART = `${AMOUNT} ?${UNIT}?`;
// Süre: "42 dk", "1 gün 5 saat", "bir buçuk saat", "1G". Birimsiz sayı yalnız `bare` iken dakikadır.
function duration(s, at, bare) {
  const parts = [];
  const rest = s.replace(new RegExp(START + PART + END, 'g'), (_, n, half, unit, letter) => {
    parts.push([number(n) + (half ? 0.5 : 0), unit || letter || '']);
    return '';
  });
  if (!parts.length || rest.trim() || (!parts[0][1] && (!bare || parts.length > 1))) return null;
  let months = 0,
    minutes = 0;
  for (const [n, unit] of parts) {
    if (unit === 'ay' || unit === 'yil' || unit === 'sene') months += n * (unit === 'ay' ? 1 : 12);
    else minutes += n * (UNITS[unit] ?? 1);
  }
  if (!Number.isInteger(months) || months > 120 || minutes > 5256000 || !(months || minutes)) return null;
  const today = now(at).date,
    day = +today.slice(8);
  return at + (months ? daysBetween(today, monthAt(today, months, day)) * 86400000 : 0) + Math.round(minutes * 60000);
}
const PERIOD = { sabah: 9, 'ogleden sonra': 15, oglen: 12, ogle: 12, ikindi: 16, 'aksam ustu': 17, aksamustu: 17, aksam: 19, gece: 22 };
const PER = Object.keys(PERIOD).join('|');
const CLOCK = `(?:(${PER})[a-z]* )?(?:(saat) )?(?:([01]?\\d|2[0-3]) ?[:.] ?([0-5]\\d)|(${NUM})( bucuk)?)(?: ?'?(?:d[ae]|t[ae]|y?[ae]))?`;
// "5'te" öğleden sonradır, "9'da" sabahtır. "akşam 8" 20:00, "gece 1" 01:00 olur.
function clock([, per, word, hh, mm, n, half]) {
  const h = hh ? +hh : number(n);
  if (h > 23) return '';
  let hour = h;
  if (h <= 12) {
    const kind = per?.replace(/^aksam.*|^ogleden sonra$|^ikindi$/, 'pm');
    if (kind === 'sabah' || kind === 'gece') hour = h === 12 ? 0 : kind === 'gece' && h > 6 ? h + 12 : h;
    else if (kind === 'pm') hour = h === 12 ? 12 : h + 12;
    else if (!hh && h <= 6) hour = h + 12;
  }
  return String(hour).padStart(2, '0') + ':' + (mm || (half ? '30' : '00'));
}
const WEEK = ['pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi', 'pazar'];
const TO = "(?:'?(?:n?[dt][ae]n?|y?[aeiu]|n[ae]))?(?: gunu(?:ne|nde)?)?";
// Yazılan an: süre, saat ya da gün. Hepsi mesajın gönderildiği andan (at) sayılır.
export function parseWhen(text, at = Date.now(), bare = false) {
  let s = plain(String(text).normalize('NFC'))
    .replace(/[!?…]|[.,;](?!\d)/g, ' ')
    .replace(/(?<![a-z])(?:ertele|otele|hatirlat)[a-z]*|(?<![a-z])(?:bana|beni|bunu|lutfen|tekrar|daha|kadar)(?![a-z])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const today = now(at).date;
  if (!s) return null;
  const digits = bare && (/^([01]\d|2[0-3])([0-5]\d)$/.exec(s) || /^([01]?\d|2[0-3]) ([0-5]\d)$/.exec(s));
  if (digits) s = digits[1] + ':' + digits[2];
  const exact = /^(?:saat )?([01]?\d|2[0-3]) ?[:.] ?[0-5]\d$/.test(s);
  const span = !exact && duration(s.replace(/(?<![a-z])(?:sonra[a-z]*|ve)(?![a-z])/g, ' ').replace(/\s+/g, ' ').trim(), at, bare);
  if (span) return span;

  let date = null,
    weekly = false;
  const wd = (new Date(today + 'T12:00Z').getUTCDay() + 6) % 7;
  const eat = (pattern, fn) => {
    const m = date === null && new RegExp(START + '(?:' + pattern + ')' + END).exec(s);
    if (!m || fn(m) === false) return;
    s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
  };
  const named = (y, m, d) => {
    // Yıl söylenmemiş geçmiş gün: yanlışlıkla bir yıl sonraya ertelemesin
    const make = (year) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const list = y ? [make(y)] : [make(+today.slice(0, 4)), make(+today.slice(0, 4) + 1)];
    const hit = list.find((x) => validDate(x) && x >= today);
    if (!hit || (!y && daysBetween(today, hit) > 330)) return false;
    date = hit;
  };
  eat(`(\\d{1,2})[./](\\d{1,2})[./](20\\d\\d)`, (m) => named(+m[3], +m[2], +m[1]));
  eat(`(\\d{1,2}) ${MON}${TO}(?: (20\\d\\d))?`, (m) => named(+m[3] || 0, month(m[2]) + 1, +m[1]));
  eat(`(?:haftaya|gelecek hafta|onumuzdeki hafta)(?: (${WEEK.join('|')})${TO}| bugun)?`, (m) => {
    date = add(today, m[1] ? 7 - wd + WEEK.indexOf(m[1]) : 7);
  });
  eat(`(?:(?:bu|gelecek|onumuzdeki) )?(${WEEK.join('|')})${TO}`, (m) => {
    date = add(today, (WEEK.indexOf(m[1]) - wd + 7) % 7);
    weekly = true;
  });
  eat('(?:obur|ertesi) gun[a-z]*', () => void (date = add(today, 2)));
  eat(`yarin${TO}|bir sonraki gun[a-z]*`, () => void (date = add(today, 1)));
  eat(`bugun${TO}`, () => void (date = today));
  eat(`(${NUM}) (gun|hafta) sonra(?:ya)?`, (m) => void (date = add(today, number(m[1]) * (m[2] === 'gun' ? 1 : 7))));
  eat(`(?:ayin )?(\\d{1,2})'?s?[iu]n?(?:d[ae]|[ae])?`, (m) => {
    if (+m[1] < 1 || +m[1] > 31) return false;
    date = [0, 1].map((n) => monthAt(today, n, +m[1])).find((x) => x >= today);
  });

  let time = '';
  if (s) {
    const m = new RegExp('^' + CLOCK + '$').exec(s),
      per = new RegExp(`^(${PER})[a-z]*$`).exec(s);
    // "15" tek başına ne saattir ne gün. Saat için "saat 15", "15'te" ya da 15:00 gerekir.
    if (m && !(date === null && !m[1] && !m[2] && !m[3] && /^[\da-z ]+$/.test(s) && !/ ?[dt][ae]$| bucuk$/.test(s))) time = clock(m);
    else if (per) time = String(PERIOD[per[1]]).padStart(2, '0') + ':00';
    if (!time) return null;
    if (date && m?.[1] === 'gece' && time === '00:00') date = add(date, 1);
  }
  if (date === null) {
    if (!time) return null;
    const due = localTime(today, time);
    return due > at ? due : localTime(add(today, 1), time);
  }
  let due = time ? localTime(date, time) : at + daysBetween(today, date) * 86400000;
  if (due <= at && weekly) due += 7 * 86400000;
  return due > at ? due : null;
}
```

## Ek C. Mevcut dosyalara ekler

Cep Payı 0.4.0'a (`baec266`) göre fark. `git apply` ile uygulanabilir. Depo ilerlediyse elle yerleştir.

`domain.js` ile `bills.js` birbirini içe aktarır. Üç yükleme sırasıyla da denendi, sorun çıkmadı.

```diff
--- a/web/js/domain.js
+++ b/web/js/domain.js
@@ -1,2 +1,3 @@
+import { applyBill } from './bills.js';
 import { SYMBOLS, COLORS, suggestIcon } from './symbols.js';
 // Tutarlar kuruş, günler İstanbul saatine göre YYYY-MM-DD olarak saklanır.
@@ -20,4 +21,5 @@
 export const initial = () => ({
   entries: [],
+  bills: [],
   prefs: {
     rev: '',
@@ -324,4 +326,5 @@
     return { ...state, prefs };
   }
+  if (['bill', 'bill-remove', 'period'].includes(op.kind)) return applyBill(state, op);
   check(['add', 'edit', 'remove'].includes(op.kind));
   const prev = state.entries.find((e) => e.id === op.value.id);
--- a/web/js/sync.js
+++ b/web/js/sync.js
@@ -8,4 +8,5 @@
     queue.push({ ...operation('add', { ...e, rev: '' }, e.id), history: true });
   }
+  for (const b of state.bills || []) queue.push(operation('bill', { ...b, rev: '' }, b.id));
   return { queue, state: queue.reduce(apply, initial()) };
 }
--- a/web/sw.js
+++ b/web/sw.js
@@ -16,4 +16,6 @@
   '/js/icons.js',
   '/js/domain.js',
+  '/js/bills.js',
+  '/js/billtext.js',
   '/js/parse.js',
   '/js/store.js',
--- a/worker/ledger.js
+++ b/worker/ledger.js
@@ -1,2 +1,3 @@
+import { nextBill, dueBills } from '../web/js/bills.js';
 import {
   apply,
@@ -27,4 +28,5 @@
     this.run('CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
     this.run('CREATE TABLE IF NOT EXISTS seen (id TEXT PRIMARY KEY)');
+    this.run('CREATE TABLE IF NOT EXISTS bills (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
     this.run(
       "CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, due INTEGER NOT NULL, attempts INTEGER DEFAULT 0, status TEXT DEFAULT 'pending')",
@@ -48,4 +50,5 @@
       prefs: this.get('prefs') || initial().prefs,
       entries: this.run('SELECT data FROM entries ORDER BY rowid DESC').map((x) => JSON.parse(x.data)),
+      bills: this.run('SELECT data FROM bills ORDER BY rowid').map((x) => JSON.parse(x.data)),
     };
   }
@@ -81,4 +84,12 @@
     }
   }
+  // Fatura başına tek olay: sıradaki an. Zamanı gelmiş ama işlenmemiş olay varsa o korunur.
+  planBill(bill, ts = Date.now()) {
+    const id = 'bill:' + bill.id,
+      old = this.run('SELECT due FROM events WHERE id=?', id)[0],
+      next = nextBill(bill, Math.min(ts, (old?.due ?? Infinity) - 1));
+    this.run('DELETE FROM events WHERE id=?', id);
+    if (next) this.run('INSERT INTO events VALUES (?,?)', id, next.due);
+  }
   // Bir zaman dilimini kuyruğa alma ve sıradaki zamanı belirleme bölünmez bir işlemdir.
   tick(ts = Date.now()) {
@@ -98,4 +109,14 @@
           const stamp = now(nextRun(r, when) <= ts ? ts : when);
           for (const msg of scheduledReport(state, r, stamp)) this.enqueue({ ...msg, event: id }, ts);
+        } else if (type === 'bill') {
+          const b = state.bills.find((b) => b.id === key);
+          if (!b) continue;
+          this.planBill(b, ts);
+          // Yazı burada üretilmez. Gönderirken dönemin son durumuna yeniden bakılır.
+          for (const j of dueBills(b, ts, when)) {
+            const same = "json_extract(data,'$.bill')=? AND json_extract(data,'$.period')=? AND status='pending'";
+            if (!this.run('SELECT 1 FROM jobs WHERE ' + same, b.id, j.key).length)
+              this.enqueue({ bill: b.id, period: j.key }, ts);
+          }
         } else {
           const e = state.entries.find((e) => e.id === key);
@@ -123,4 +144,15 @@
     const before = this.read(),
       after = apply(before, op);
+    if (['bill', 'bill-remove', 'period'].includes(op.kind)) {
+      const b = after.bills.find((b) => b.id === op.value.id);
+      if (b) {
+        this.run('INSERT OR REPLACE INTO bills VALUES (?,?)', b.id, JSON.stringify(b));
+        this.planBill(b);
+      } else {
+        this.run('DELETE FROM bills WHERE id=?', op.value.id);
+        this.run('DELETE FROM events WHERE id=?', 'bill:' + op.value.id);
+      }
+      return;
+    }
     if (op.kind === 'prefs') {
       this.plan(before.prefs, after.prefs);
```

`tick()` kuyruğa `{ bill, period }` koyar. **`drain()` ve `deliver()` bu işi henüz tanımaz**, Bölüm 12.4'e göre yazılmadan yayınlama: `text` alanı olmayan bir mesaj göndermeye çalışır.

## Ek D. tests/bills.test.mjs

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, initial, UID, now, money } from '../web/js/domain.js';
import { localTime } from '../web/js/repeat.js';
import * as B from '../web/js/bills.js';
import { parseBill, parseWhen } from '../web/js/billtext.js';

const id = 'a'.repeat(24),
  rev = 'b'.repeat(24);
const make = (from, to, extra = {}) => {
  const b = { ...B.newBill('elektrik', from, to), id, title: 'Elektrik faturası', interval: 1, time: '09:00', ...extra };
  return B.cleanBill({ first: B.firstCycle(b, '2026-12-24'), ...b }, rev);
};
const at = (day, time = '09:00') => localTime(day, time);
const said = (ts) => now(ts).date + ' ' + now(ts).time;
const op = (kind, value, base = '') => ({ kind, id: UID(), base, value });

test('aralık ay içinde ya da bir sonraki ayda biter', () => {
  const span = (b, key) => Object.values(B.billSpan(b, key)).join(' ');
  assert.equal(span(make(10, 15), '2026-12-01'), '2026-12-10 2026-12-15');
  assert.equal(span(make(28, 5), '2026-12-01'), '2026-12-28 2027-01-05');
  assert.equal(span(make(30, 5), '2027-02-01'), '2027-02-28 2027-03-05');
  assert.equal(span(make(31, 31), '2027-02-01'), '2027-02-28 2027-02-28');
  assert.equal(B.billText(make(28, 5)), "Her ayın 28'i ile sonraki ayın 5'i arası");
  assert.equal(B.billText(make(10, 15)), 'Her ay 10-15 arası');
  assert.equal(B.billText(make(31, 31)), 'Her ay, ayın son günü');
});

test('dönem başladığı aya aittir, yılbaşından sonra da', () => {
  assert.equal(make(10, 15).first, '2027-01-01');
  assert.equal(make(28, 5).first, '2026-12-01');
  assert.equal(B.firstCycle({ from: 28, to: 5 }, '2027-01-02'), '2026-12-01');
  assert.equal(B.cycleNow(make(28, 5), '2027-01-05'), '2026-12-01');
  assert.equal(B.cycleNow(make(28, 5), '2027-01-06'), '2027-01-01');
});

test('aralıktaki her gün hatırlatır, ödenince susar', () => {
  const b = make(28, 5);
  const days = B.billTimes(b, at('2026-12-24'), at('2027-01-20')).map((j) => now(j.due).date.slice(5));
  assert.deepEqual(days, ['12-28', '12-29', '12-30', '12-31', '01-01', '01-02', '01-03', '01-04', '01-05', '01-08']);
  const paid = B.cleanBill({ ...b, periods: { '2026-12-01': { status: 'done', paidOn: '2026-12-29' } } }, rev);
  assert.equal(said(B.nextBill(paid, at('2026-12-29')).due), '2027-01-28 09:00');
});

test('ertelenen ana kadar susar, sonra aralık kaldığı yerden sürer', () => {
  const b = make(28, 5),
    ts = at('2026-12-29', '09:12'),
    until = parseWhen('1 gün 5 saat', ts, true);
  const z = B.cleanBill({ ...b, periods: { '2026-12-01': { snooze: B.makeSnooze(b, '2026-12-01', until, ts) } } }, rev);
  const list = B.billTimes(z, ts + 1, at('2027-01-01')).map((j) => said(j.due));
  assert.deepEqual(list, ['2026-12-30 14:12', '2026-12-31 09:00', '2027-01-01 09:00']);
  assert.equal(B.snoozeOf({ ...z, time: '10:00' }, '2026-12-01'), null, 'saat değişince erteleme düşer');
  assert.equal(B.dueBills(z, at('2026-12-30')).length, 0, 'ertelenen gün sabahı çalmaz');
  assert.equal(B.dueBills(z, at('2026-12-31', '08:00'))[0].snoozed, true, 'ertelenen bir gün gecikse de gider');
  assert.equal(B.dueBills(b, at('2026-12-28', '09:29'))[0].due, at('2026-12-28'));
  assert.equal(B.dueBills(b, at('2026-12-28', '09:31')).length, 0);
  // Üst üste binen iki dönem ayrı ayrı gelir, işlenmiş olan yeniden gelmez
  const two = make(1, 3, { first: '2026-12-01', after: [29] });
  assert.deepEqual(B.dueBills(two, at('2027-01-01')).map((j) => j.key), ['2026-12-01', '2027-01-01']);
  assert.equal(B.dueBills(two, at('2027-01-01', '09:10'), at('2027-01-01', '09:05')).length, 0);
});

test('ödeme, tutar ve gün değişikliği birbirini ezmez', () => {
  let s = { ...initial(), bills: [] };
  s = apply(s, op('bill', make(10, 15)));
  s = apply(s, op('period', { id, key: '2027-01-01', patch: { cents: 45230 } }));
  s = apply(s, op('period', { id, key: '2027-01-01', patch: { status: 'done', paidOn: '2027-01-11' } }));
  assert.deepEqual(s.bills[0].periods['2027-01-01'], { status: 'done', paidOn: '2027-01-11', cents: 45230 });
  s = apply(s, op('period', { id, key: '2027-01-01', patch: { status: null, paidOn: null } }));
  assert.throws(() => apply(s, op('bill', s.bills[0], 'eski')), /değişti/);
  s = apply(s, op('bill', { ...s.bills[0], from: 28, to: 5, today: '2026-12-24' }, s.bills[0].rev));
  assert.deepEqual([s.bills[0].first, s.bills[0].periods], ['2026-12-01', { '2026-12-01': { cents: 45230 } }]);
  assert.equal(apply(s, op('bill-remove', { id }, s.bills[0].rev)).bills.length, 0);
});

test('ödenecekler, yaklaşanlar ve geçmiş tablosu', () => {
  const b = make(28, 5, { periods: { '2026-12-01': { status: 'done', paidOn: '2027-01-02', cents: 45230 } } });
  assert.equal(B.openBills([make(28, 5)], '2027-01-02')[0].key, '2026-12-01');
  assert.equal(B.openBills([b], '2027-01-02').length, 0);
  assert.equal(B.upcoming(b, '2027-01-02').start, '2027-01-28');
  const t = B.billTable([b], '2027-01-02');
  assert.deepEqual(t.months, ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01']);
  assert.deepEqual(t.rows[0].cells.map((c) => c && c.state), [null, null, null, 'done', 'next']);
  assert.equal(B.billState(B.periodOf(make(10, 15), '2026-12-01'), '2026-12-24').text, '9 gün gecikti');
});

test('mesajın son satırı', () => {
  const b = make(28, 5),
    ts = at('2026-12-28');
  const dues = B.billTimes(b, ts + 1, at('2027-01-20')).map((j) => j.due);
  assert.equal(B.nextLine(dues, ts), '🔔 Sonraki: Yarın, 30, 31 Aralık, 1, 2, 3 Ocak · 09:00 +3');
  assert.equal(B.spanText('2026-12-28', '2027-01-05') + ' · ' + money(45230), '28 Aralık - 5 Ocak · 452,30 TL');
});

test('fatura cümlesi', () => {
  const p = (t) => {
    const b = parseBill(t, '2026-12-24');
    return b && [b.title, b.from, b.to, b.first, b.auto].join('|');
  };
  const want = 'Elektrik faturası|28|5|2026-12-01|false';
  assert.equal(p("Elektrik faturası her ayın 28'i ile bir sonraki ayın 5'i arası"), want);
  assert.equal(p('Elektrik faturası 28 Aralık ile 5 Ocak arası'), want);
  assert.equal(p("Spotify her ayın 18'inde çekiliyor"), 'Spotify Premium|18|18|2027-01-01|true');
  for (const t of ['Elektrik faturası 450 TL', 'Migros 245 TL', "Gelecek ayın 5'inde faturayı öde"]) assert.equal(p(t), null, t);
});

test('yazarak erteleme', () => {
  const ts = at('2026-12-28', '09:12');
  const w = (t, bare = true) => {
    const u = parseWhen(t, ts, bare);
    return u && B.whenText(u, ts);
  };
  const cases = { '45 dk': '09:57', 15: '09:27', '1 gün 5 saat': 'Yarın 14:12', 'bir buçuk saat': '10:42', 2130: '21:30' };
  Object.assign(cases, { 'akşam 8': '20:00', yarın: 'Yarın 09:12', "yarın 10'da": 'Yarın 10:00', "5'te": '17:00' });
  Object.assign(cases, { '2 Ocak': '2 Ocak Cumartesi 2027 09:12', '5 ocağa ertele': '5 Ocak Salı 2027 09:12' });
  for (const [t, label] of Object.entries(cases)) assert.equal(w(t), label, t);
  for (const t of ['Migros 245 TL', 'kahve 120', 'Market', '27 Aralık', 'ertele']) assert.equal(w(t), null, t);
  assert.equal(w('15', false), null, 'çıplak sayı yalnız süre beklenirken dakikadır');
});
```

## Ek E. Stiller

Gün Payı'nın `web/app.css` dosyasından, değiştirilmeden. Renk değişkenleri (`--card`, `--accent`, `--grad`, `--label`, `--s-low`, `--sep`, `--green`, `--orange`, `--red`, `--spring`) Cep Payı'nda aynı adla var. `.seg`, `.group`, `.cell`, `.task`, `.tile`, `.section-h`, `.section-f`, `.big-btn` ve `pulse` animasyonu da var, buraya alınmadı. `npm run format` ile Cep Payı biçimine çevir.

```css
/* Ortak parçalar: Cep Payı'nda olmayanlar */
.tile.lg { width: 56px; height: 56px; border-radius: 18px; }
.tile.lg .i { width: 28px; height: 28px; }
.task-main { flex: 1; min-width: 0; }
.task-title { font-size: 16px; line-height: 21px; font-weight: 700; letter-spacing: -.01em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; text-decoration: line-through transparent; text-decoration-thickness: 1.5px; transition: color .3s, text-decoration-color .3s; }
.tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
.tag { max-width: 100%; display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border-radius: 11px; background: var(--s-low); font-size: 11px; font-weight: 600; color: var(--label-2); white-space: nowrap; }
.tag .i { width: 12px; height: 12px; stroke-width: 2.4; color: var(--accent); }
.empty { padding: 26px 20px; text-align: center; color: var(--label-2); background: var(--card); border-radius: 20px; font-size: 14px; box-shadow: var(--card-shadow); }
.empty .em-ic { width: 60px; height: 60px; margin: 0 auto 12px; border-radius: 20px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); }
.empty .em-ic .i { width: 30px; height: 30px; }
.empty b { display: block; color: var(--label); font-size: 17px; font-weight: 800; margin-bottom: 2px; }
.empty button { margin-top: 14px; height: 40px; padding: 0 18px; border-radius: 20px; background: var(--accent-soft); color: var(--accent); font-weight: 700; font-size: 14px; }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 13px; border-radius: 17px; background: var(--card); font-size: 13px; font-weight: 700; color: var(--label); box-shadow: inset 0 0 0 1px var(--sep); transition: transform .2s var(--spring), background .2s, color .2s; white-space: nowrap; }
.chip:active { transform: scale(.94); }
.chip .i { width: 16px; height: 16px; color: var(--accent); stroke-width: 2.2; }
.chip.on { background: var(--grad); color: #fff; box-shadow: none; }
.chip.on .i { color: #fff; }
.picker-row { display: flex; flex-wrap: wrap; gap: 8px; }
.picker .chip, .exp .chip, .group.pad .chip { box-shadow: none; background: var(--s-low); }
.picker .chip.on, .exp .chip.on, .group.pad .chip.on { background: var(--grad); }
.rem-custom { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sep); }
.rc-l { font-size: 12px; font-weight: 700; color: var(--label-2); margin-right: 2px; }
.rc-b { width: 34px; height: 34px; border-radius: 17px; display: grid; place-items: center; background: var(--s-low); color: var(--accent); }
.rc-b { touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; transition: transform .15s var(--spring), background .15s; }
.rc-b:active { transform: scale(.88); background: var(--accent-soft); }
.rc-b .i { width: 16px; height: 16px; stroke-width: 2.6; pointer-events: none; }
.rem-custom input { width: 64px; height: 34px; border: 0; border-radius: 12px; background: var(--s-low); text-align: center; font-size: 15px; font-weight: 800; outline: none; -moz-appearance: textfield; }
.rem-custom input::-webkit-inner-spin-button, .rem-custom input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.rc-add { height: 34px; padding: 0 15px; border-radius: 17px; background: var(--grad); color: #fff; font-size: 13px; font-weight: 800; }
.ico { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 6px 2px; border-radius: 16px; font-size: 11px; font-weight: 600; color: var(--label-2); transition: background .2s, transform .2s var(--spring); }
.ico:active { transform: scale(.92); }
.ed-head { display: flex; align-items: center; gap: 12px; padding: 10px 12px; background: var(--card); border-radius: 20px; box-shadow: var(--card-shadow); }
.title-input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; font-size: 19px; font-weight: 800; letter-spacing: -.01em; padding: 6px 0; }
.tag > b { min-width: 0; font-weight: inherit; overflow: hidden; text-overflow: ellipsis; }
.rem-custom .unit-seg { flex: 1 0 100%; justify-content: space-between; }
.rem-custom .unit-seg button { flex: 1; padding: 0 2px; }
.picker-row + .rem-custom, .wdays + .rem-custom { margin-top: 12px; }
.pk-note { margin: 0 2px 10px; font-size: 12px; line-height: 1.4; color: var(--label-3); font-weight: 600; }
.tile.sm { width: 30px; height: 30px; border-radius: 10px; }
.tile.sm .i { width: 16px; height: 16px; }

/* Giriş düğmesi ve rozet */
.bills-btn { position: relative; }
.bills-btn i { position: absolute; top: -3px; right: -3px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--red); color: #fff; font: 800 10px/17px var(--font); text-align: center; }

/* Ödenecek ve Yaklaşan */
.pay-btn { flex: none; height: 34px; padding: 0 12px; border-radius: 17px; background: var(--grad); color: #fff; font-size: 13px; font-weight: 800; white-space: nowrap; transition: transform .2s var(--spring); }
.pay-btn:active { transform: scale(.92); }
.pay-btn.quiet { background: var(--accent-soft); color: var(--accent); }
.bill-row { padding: 0 12px 0 0; gap: 6px; }
.bill-row:active { transform: none; }
.bill-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 13px 0 13px 14px; text-align: left; }
.bill-open .task-main, .bill-open .task-title { display: block; }
.bill-open .tags { display: flex; }
.bill-sum { display: flex; align-items: center; gap: 14px; padding: 18px; border-radius: 22px; background: var(--grad); color: #fff; box-shadow: var(--glow); }
.bill-sum .i { width: 34px; height: 34px; flex: none; }
.bill-sum b { display: block; font-size: 17px; font-weight: 800; }
.bill-sum span { display: block; margin-top: 2px; font-size: 12px; line-height: 1.35; opacity: .9; }
.bill-tabs button { display: flex; align-items: center; justify-content: center; gap: 6px; }
.bill-tabs .i { width: 16px; height: 16px; stroke-width: 2.3; }
.group > .bill-row { display: flex; align-items: center; gap: 6px; padding-right: 12px; }
.group > .bill-row + .bill-row { border-top: 1px solid var(--sep); }
.bill-side { flex: none; display: grid; justify-items: end; gap: 6px; }
.bill-st { flex: none; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 16px; font-weight: 700; color: var(--label-3); white-space: nowrap; }
.bill-st .i { width: 13px; height: 13px; stroke-width: 2.6; }
.bill-st.late { color: var(--red); }
.bill-st.due { color: color-mix(in srgb, var(--orange) 78%, var(--label)); }
.bill-row .tag .i { width: 13px; height: 13px; }

/* Geçmiş tablosu */
.bt { padding: 6px 10px 12px; }
.bt-nav { display: flex; align-items: center; justify-content: space-between; height: 42px; font-size: 14px; }
.bt-nav button { width: 44px; height: 42px; display: grid; place-items: center; color: var(--accent); }
.bt-nav button:disabled { opacity: .22; }
.bt-nav .i { width: 18px; height: 18px; }
.bt-grid { display: grid; grid-template-columns: minmax(0, 1fr) repeat(var(--n), 38px); align-items: stretch; }
.bt-h { height: 30px; font-size: 12px; font-weight: 700; color: var(--label-3); border-radius: 12px 12px 0 0; }
.bt-h.on { font-weight: 800; color: var(--label); }
.bt-h.cur, .bt-h.on.cur { color: var(--accent); }
.bt-t { display: flex; align-items: center; gap: 8px; min-width: 0; padding-right: 4px; }
.bt-t > span:last-child { min-width: 0; font-size: 13px; line-height: 16px; font-weight: 700; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.bt-c { min-height: 46px; display: grid; place-items: center; }
.bt-c.end { border-radius: 0 0 12px 12px; }
.bt-h.on, .bt-c.on { background: var(--s-low); }
.bt-m { width: 28px; height: 28px; flex: none; display: grid; place-items: center; border-radius: 50%; color: var(--label-3); }
.bt-m .i { width: 15px; height: 15px; stroke-width: 3; }
.bt-m.done { background: var(--green); color: #fff; }
.bt-m.late { background: var(--red); color: #fff; }
.bt-m.due { background: color-mix(in srgb, var(--orange) 22%, var(--card)); color: color-mix(in srgb, var(--orange) 78%, var(--label)); }
.bt-m.auto, .bt-m.skip { background: var(--s); }
.bt-c.on .bt-m.auto, .bt-c.on .bt-m.skip { background: var(--s-high); }
.bt-m.next { width: 22px; height: 22px; box-shadow: inset 0 0 0 2px var(--line); }
.bt-m.none { width: 5px; height: 5px; background: var(--s-high); }
.bt-key { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 10px; padding: 10px 4px 0; border-top: 1px solid var(--sep); font-size: 12px; font-weight: 600; color: var(--label-2); }
.bt-key span { display: inline-flex; align-items: center; gap: 5px; }
.bt-key .bt-m { width: 16px; height: 16px; }
.bt-key .bt-m .i { width: 10px; height: 10px; }
.bt-dh { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 4px 0; margin-bottom: -4px; font-size: 15px; }
.bt-dh b { display: inline-flex; align-items: center; gap: 7px; font-weight: 800; }
.bt-dh .i { width: 17px; height: 17px; color: var(--accent); }
.bt-dh span { font-size: 13px; font-weight: 800; color: var(--accent); }
.bt-r { width: 100%; display: flex; align-items: center; gap: 12px; padding: 11px 16px 11px 14px; text-align: left; }
.bt-r + .bt-r { border-top: 1px solid var(--sep); }
.bt-r b { display: block; font-size: 15px; line-height: 20px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bt-r small { display: flex; align-items: center; gap: 4px; margin-top: 2px; font-size: 12px; line-height: 16px; font-weight: 700; color: var(--label-3); }
.bt-r small .i { width: 13px; height: 13px; stroke-width: 3; }
.bt-r small.done { color: color-mix(in srgb, var(--green) 80%, var(--label)); }
.bt-r small.late { color: var(--red); }
.bt-r small.due { color: color-mix(in srgb, var(--orange) 78%, var(--label)); }
.bt-a { flex: none; font-size: 14px; font-weight: 800; font-variant-numeric: tabular-nums; }
.bt-e { margin: 0; padding: 16px; font-size: 13px; color: var(--label-3); }
.bt-f { margin-top: 10px; }

/* Tür ızgarası, gün seçici, önizleme */
.bill-types { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 4px; padding: 10px 6px; border-radius: 20px; background: var(--card); box-shadow: var(--card-shadow); }
.bill-types .ico { position: relative; justify-content: flex-start; text-align: center; line-height: 1.2; }
.bill-types .ico em { position: absolute; top: 1px; left: calc(50% + 12px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: #fff; font: 800 11px/18px system-ui, sans-serif; font-style: normal; box-shadow: 0 0 0 2px var(--card); }
.same-f { margin: 4px 0 6px; }
.bill-kind { margin-bottom: 12px; }
.bd-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px 0; margin-bottom: 8px; }
.bd-h { margin: 0 2px 4px; font-size: 12px; font-weight: 800; color: var(--label-2); }
.bd:disabled { opacity: .28; }
.bd { height: 38px; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
.bd.in-range { background: var(--accent-soft); color: var(--accent); }
.bd.edge { background: var(--grad); color: #fff; font-weight: 800; }
.bd.start { border-top-left-radius: 19px; border-bottom-left-radius: 19px; }
.bd.end { border-top-right-radius: 19px; border-bottom-right-radius: 19px; }
.bd.anchor { animation: pulse 1.4s ease-in-out infinite; }
.bill-next { display: flex; gap: 12px; padding: 14px 16px; border-radius: 18px; background: var(--accent-soft); }
.bill-next .i { color: var(--accent); }
.bill-next b { display: block; font-size: 13px; font-weight: 800; }
.bill-next span { display: block; margin-top: 2px; font-size: 12px; line-height: 1.4; color: var(--label-2); }
.big-btn.soft { background: var(--accent-soft); color: var(--accent); box-shadow: none; }

/* Dönem kutusu: tutar ve fotoğraf */
.bill-per { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.bill-per .pk-note { margin-bottom: 0; }
.amount-in { display: flex; align-items: center; gap: 10px; height: 50px; padding: 0 14px 0 9px; border-radius: 14px; background: var(--s-low); }
.amount-in input { flex: 1; min-width: 0; width: 100%; border: 0; outline: 0; background: none; font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--label); }
.amount-in input::placeholder { color: var(--label-3); font-weight: 700; }
.amount-in b { font-size: 18px; font-weight: 800; color: var(--label-2); }
.ph-add { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 64px; padding: 10px 14px; border-radius: 14px; border: 1.5px dashed var(--sep); text-align: left; color: var(--accent); }
.ph-add .i { width: 26px; height: 26px; flex: none; }
.ph-add b { display: block; font-size: 15px; font-weight: 800; color: var(--label); }
.ph-add small { display: block; margin-top: 1px; font-size: 12px; font-weight: 600; color: var(--label-3); }
.ph-add:active { background: var(--s-low); }
.ph-row { display: flex; align-items: center; gap: 12px; }
.ph-thumb { width: 76px; height: 76px; flex: none; border-radius: 14px; overflow: hidden; background: var(--s-low); }
.ph-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph-thumb.missing::after { content: 'Bu telefonda yok'; display: grid; place-items: center; height: 100%; padding: 4px; font-size: 10px; font-weight: 700; text-align: center; color: var(--label-3); }
.ph-thumb.missing img { display: none; }
.ph-acts { display: flex; flex-wrap: wrap; gap: 8px; }

/* Tam ekran fotoğraf ve kırpma */
.pv-title { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 800; padding: 0 2px; }
.pv-title span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pv-ico { border-radius: 14px; transition: transform .25s var(--spring); }
.pv-ico .tile { width: 38px; height: 38px; border-radius: 12px; }
.pv-ico .tile .i { width: 19px; height: 19px; }
.pv-ico:active { transform: scale(.88); }
@keyframes phIn { from { opacity: 0; } }
html.pv-open, html.pv-open body { overflow: hidden; }
.pv { position: fixed; inset: 0; z-index: 230; overflow: hidden; touch-action: none; background: rgba(0, 0, 0, calc(.94 * var(--dim, 1))); animation: phIn .2s ease; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.pv.out { opacity: 0; transition: opacity .2s; }
.pv img { position: absolute; max-width: none; transform-origin: 0 0; will-change: transform; border-radius: 6px; -webkit-user-drag: none; }
.pv-x { position: absolute; top: calc(env(safe-area-inset-top) + 10px); right: 12px; width: 40px; height: 40px; border-radius: 20px; display: grid; place-items: center; background: rgba(40, 40, 40, .55); color: #fff; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
.pv-x .i { width: 20px; height: 20px; }
html.dc-open, html.dc-open body { overflow: hidden; }
.dc { position: fixed; inset: 0; z-index: 220; display: flex; flex-direction: column; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); background: #000; color: #fff; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; animation: phIn .2s ease; }
.dc.out { opacity: 0; transition: opacity .18s; }
.dc-bar { display: flex; align-items: center; justify-content: space-between; height: 52px; padding: 0 6px; flex: none; }
.dc-bar h2 { margin: 0; font-size: 17px; font-weight: 800; }
.dc-bar button { min-width: 84px; height: 44px; padding: 0 12px; font-size: 16px; font-weight: 600; color: #fff; text-align: left; }
.dc-bar .strong { color: #FFD60A; font-weight: 800; text-align: right; }
.dc-bar button:disabled { opacity: .45; }
.dc-stage { position: relative; flex: 1; min-height: 0; overflow: hidden; touch-action: none; }
.dc-img { position: absolute; display: block; }
.dc-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.dc-svg .dim { fill: rgba(0, 0, 0, .58); }
.dc-svg .frame { fill: rgba(255, 214, 10, .13); stroke: #FFD60A; stroke-width: 2.5; stroke-linejoin: round; }
.dc-svg .mid rect { fill: #FFD60A; stroke: rgba(0, 0, 0, .35); stroke-width: 1; }
.dc-svg .mid rect.act { fill: #fff; }
.dc-svg .corner circle { fill: rgba(255, 214, 10, .28); stroke: #FFD60A; stroke-width: 3; transition: r .12s; }
.dc-loupe { position: absolute; left: 0; top: 0; width: 112px; height: 112px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 8px 24px rgba(0, 0, 0, .55); pointer-events: none; opacity: 0; transform: scale(.6); transition: opacity .12s, transform .12s; }
.dc-loupe.on { opacity: 1; transform: none; }
.dc-wait { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 20px; text-align: center; font-weight: 700; color: rgba(255, 255, 255, .75); }
.dc-hint { flex: none; margin: 0; padding: 8px 20px 0; min-height: 26px; text-align: center; font-size: 13px; font-weight: 600; color: rgba(255, 255, 255, .72); }
.dc-tools { flex: none; display: flex; justify-content: space-around; padding: 8px 10px 12px; }
.dc-tools button { display: grid; justify-items: center; gap: 4px; min-width: 88px; padding: 8px 4px; border-radius: 14px; font-size: 12px; font-weight: 700; color: #fff; }
.dc-tools button .i { width: 26px; height: 26px; }
.dc-tools button.on { color: #FFD60A; }
.dc-tools button:active { background: rgba(255, 255, 255, .12); }
```

## Ek F. Simgeler

24x24 çizgi simgeler, renk `currentColor`. `icon(ad)` şu kalıba yerleştirir: `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">...</svg>`. Stil: `fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round`.

**Cep Payı'nda olmayan 5 simge,** `web/js/icons.js` içine eklenecek:

```js
  alert: '<path d="M12 5.5v8M12 18.2v.1"/>',
  crop: '<path d="M7 3v12.5A1.5 1.5 0 0 0 8.5 17H21"/><path d="M3 7h12.5A1.5 1.5 0 0 1 17 8.5V21"/>',
  rotate: '<path d="M20 11.5A8 8 0 1 1 17.7 6L20 8.3"/><path d="M20 3.5v4.8h-4.8"/>',
  scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8.5 9h7M8.5 12h7M8.5 15h4.5"/>',
  frame: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M4 15h16M9 4v16M15 4v16" opacity=".35"/>',
```

**Nerede hangisi:**

| Simge | Kullanıldığı yer | Cep Payı'nda |
| --- | --- | --- |
| `bill` | Ödenecek sekmesi, giriş düğmesi, özet kartı, boş ekran | var |
| `cal` | Geçmiş sekmesi, aralık etiketi, ay başlığı | var |
| `plus` | Ekle sekmesi, artırma | var |
| `check` | ödendi işareti, bekleyen yok, Ödedim | var |
| `clock` | bekliyor, durum yazısı, hatırlatma saati | var |
| `alert` | gecikti | **yok, ekle** |
| `repeat` | otomatik (tabloda) | var |
| `minus` | atlandı (tabloda), azaltma | var |
| `card` | tutar | var |
| `camera` | fotoğraf etiketi, Fotoğraf ekle, Değiştir | var |
| `crop` | Kırp | **yok, ekle** |
| `trash` | Kaldır | var |
| `sub` | Otomatik çekiliyor | var |
| `bell` | önizleme kutusu | var |
| `skip` | Bu dönem fatura yok | var |
| `undo` | Geri al | var |
| `chevL` | önceki aylar | var |
| `chevR` | sonraki aylar, satır oku | var |
| `chevD` | açılır satır | var |
| `rotate` | kırpma: Döndür | **yok, ekle** |
| `scan` | kırpma: Kenarları bul | **yok, ekle** |
| `frame` | kırpma: Tamamı | **yok, ekle** |
| `x` | fotoğrafı kapat | var |

**Tür simgeleri** (hepsi Cep Payı'nda var, çizimleri aynı). Renkli kutu: `<span class="tile" style="--c:#f5a300">` içinde simge. Kutunun zemini rengin yüzde 14'ü, simge rengin kendisidir.

```js
  bolt: '<path d="M13.2 2.8 4.8 13.5h6L10 21.2l9.2-11.4h-6.3l.3-7Z"/>',
  flame: '<path d="M12 21c-4 0-6.8-2.8-6.8-6.7 0-3 1.7-4.8 3.2-6.8.5 1.6 1.2 2.6 2.3 3.2C10.3 7.6 11 4.8 13.5 3c.2 4.3 5.3 5.7 5.3 11.3 0 3.9-2.8 6.7-6.8 6.7Z"/>',
  drop: '<path d="M12 3.2s6.2 6.6 6.2 11.2a6.2 6.2 0 0 1-12.4 0C5.8 9.8 12 3.2 12 3.2Z"/>',
  wifi: '<path d="M3 9.5a13 13 0 0 1 18 0M6.3 13a8.2 8.2 0 0 1 11.4 0M9.6 16.4a3.5 3.5 0 0 1 4.8 0"/><circle cx="12" cy="19.4" r="1" fill="currentColor" stroke="none"/>',
  mobile: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.8"/><path d="M10.5 18h3"/>',
  home: '<path d="M3.5 11 12 3.8l8.5 7.2M5.8 9.3v11h12.4v-11M10 20.3v-5.5h4v5.5"/>',
  sparkle: '<path d="M12 3.5 13.8 9l5.7 1.5-5.7 1.6L12 17.5l-1.8-5.4-5.7-1.6L10.2 9 12 3.5ZM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z"/>',
  tv: '<rect x="3" y="5" width="18" height="13" rx="3"/><path d="M8.5 21h7M10.2 9v5.4l4.6-2.7-4.6-2.7Z"/>',
  music: '<path d="M9 17.5V6l11-2.5V15"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="15" r="2.5"/>',
  cloud: '<path d="M7.2 18.5h10.3a4 4 0 0 0 .7-7.94 6 6 0 0 0-11.5-1.1A4.6 4.6 0 0 0 7.2 18.5Z"/>',
  sub: '<rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M15.6 10A4 4 0 0 0 8.2 11M8.4 14a4 4 0 0 0 7.4-1M15.8 7.8V10h-2.2M8.2 16.2V14h2.2"/>',
  game: '<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.3" r="1" fill="currentColor" stroke="none"/><circle cx="17.7" cy="13.7" r="1" fill="currentColor" stroke="none"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.8 12.2 2.2 2.2 4.2-4.4"/>',
  run: '<circle cx="14.5" cy="4.5" r="2"/><path d="M7 20.5l3.2-5.2 3 2.2v3.5M5.5 11.5l3.5-3.2 4.2 1.2 2 3.2 3.3.8M10.2 15.3l2.2-6"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15Z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7.5h6"/>',
  bill: '<path d="M5.5 3.5h13v17.3l-2.2-1.6-2.1 1.6-2.2-1.6-2.2 1.6-2.1-1.6-2.2 1.6V3.5ZM9 8h6M9 12h6M9 15.5h3"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  repeat: '<path d="M17 2.5 20.5 6 17 9.5"/><path d="M3.5 11.5V10a4 4 0 0 1 4-4h13M7 21.5 3.5 18 7 14.5"/><path d="M20.5 12.5V14a4 4 0 0 1-4 4h-13"/>',
  minus: '<path d="M5 12h14"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.5-2h4.4l1.5 2h1.8A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z"/><circle cx="12" cy="12.5" r="3.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 1.9h7a2 2 0 0 0 2-1.9l1-12M9 7V4.5h6V7"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20.5a2 2 0 0 0 4 0"/>',
  skip: '<path d="M5 5l9 7-9 7V5ZM18 5v14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  chevL: '<path d="m14.5 5-7 7 7 7"/>',
  chevR: '<path d="m9.5 5 7 7-7 7"/>',
  chevD: '<path d="m6 9.5 6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
```

## Ek G. Gün Payı kaynakları

Bağlantılar belirli bir sürüme gider. Fatura sistemi ileride Gün Payı'ndan kaldırılsa da açılır. Hepsini birden almak için:

```bash
git clone https://github.com/dgdfurkan/gun-payi-telegram.git gun-payi && git -C gun-payi checkout 7e3d7f4
```

| Dosya | İçinde ne var |
| --- | --- |
| [web/js/billsview.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/billsview.js) | Bölüm 5 ve 6: bütün fatura ekranları |
| [web/js/photo.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/photo.js) | Fotoğraf yükleme, perspektif düzeltme, kâğıt bulma, sıkıştırma |
| [web/js/crop.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/crop.js) | Kırpma ekranı |
| [web/js/viewer.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/viewer.js) | Tam ekran görüntüleme |
| [web/js/bills.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/bills.js) | Dönem hesabının özgün hâli |
| [web/js/jobs.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/jobs.js) | Hatırlatma zamanlarının özgün hâli |
| [web/js/parse.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/parse.js) | Fatura cümlesi ve erteleme yazısının özgün hâli |
| [web/js/store.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/store.js) | Telefonda fotoğraf saklama |
| [web/js/api.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/web/js/api.js) | Fotoğraf yükleme sırası |
| [worker/hub.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/worker/hub.js) | Düğmeler (`callback`), yazarak erteleme (`typedSnooze`), gönderim (`alarm`), fotoğraf, temizlik |
| [worker/telegram.js](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/worker/telegram.js) | Mesaj metinleri ve düğme satırları |
| [tests/parse.test.mjs](https://raw.githubusercontent.com/dgdfurkan/gun-payi-telegram/7e3d7f4/tests/parse.test.mjs) | Fatura cümlesi örnekleri |
