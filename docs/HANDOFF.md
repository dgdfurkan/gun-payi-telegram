# Devir notu

Güncelleme: **27 Aralık 2026**. Sürüm **6.2.0**. Canlıdaki sürüm: `GET /health`.

## Ne değişti (4.x → 5.0)

Kullanıcı arayüzün sadeleşmesini, iPhone SE 2'de gerçek uygulama hissini, sesle eklemenin çok iyi çalışmasını, Telegram'a token/ID girmeden bağlanmayı, widget'ı ve düşük pil tüketimini istedi. Arayüz baştan yazıldı:

- **Barındırma:** ChatGPT Sites'tan Cloudflare'e taşındı. Uygulama ve API tek Worker'da, tek adreste (`gun-payi-telegram.frkngndz60.workers.dev`). Yayın bu Mac'ten `npx wrangler deploy` (Workers Builds push'ta tetiklenmiyor). Eski Sites adresi ayrı yaşamaya devam eder; yeni adres eski IndexedDB'ye erişemez, veri pano yedeğiyle taşınır (schema 1 içe aktarma var).
- **Kapsam:** Plan (Gün/Hafta/Ay), Notlar, Özet (haftalık değerlendirme), Ayarlar. Gelişim hedefleri kullanıcı kararıyla kaldırıldı.
- **Sesle ekleme:** `web/js/parse.js` Türkçe kural tabanlı çözümleyici (gün, saat, aralık, tekrar, aylık, hatırlatma listeleri, fiil kalıbı temizliği). Şüphe kalırsa Workers AI yedeği. Uygulamada canlı önizleme çipleri.
- **Telegram:** varsayılan bot + `t.me/<bot>?start=<kod>` derin linkiyle tek dokunuş bağlantı. Bota yazı ve sesli mesaj (Whisper). Hatırlatmada Tamamlandı / 10 dk ertele. Sabah özeti isteğe bağlı.
- **Widget:** `/api/quick` uç noktası; Ayarlar'da Kısayollar kurulum adımları.

## 5.1 (kullanıcı geri bildirimi)

- **Tema:** varsayılan Aydınlık; Ayarlar → Görünüm'de Aydınlık, Lavanta, Nane, Okyanus, Gün batımı, Karanlık, Sistem. `prefs.theme` + `localStorage['gp-theme']` (ilk boyamadan önce uygulanır).
- **Ekleme paneli:** kompakt alt sayfa, klavye kendiliğinden açılmaz, büyük mikrofon. Klavye açılınca panel `visualViewport` ile üstüne çıkar. Uygulamayı küçülten pahalı animasyon kaldırıldı.
- **Seçiciler (`web/js/pickers.js`):** yerel tarih/saat girişi iOS'ta yeniden çizimde kapandığı için uygulama içi takvim, kaydırmalı saat çarkı, özel hatırlatma (sn/dk/saat/gün). Hatırlatmalar dakika cinsinden, saniye için kesirli (0.25 = 15 sn).
- **İkonlar (`web/js/categories.js`):** başlıktan kategori (arama → telefon, spor, ilaç, ödeme…), elle seçilebilir (`item.icon`). Bot mesajlarında emoji.
- **Ses:** sürekli dinleme, 1,8 sn sessizlikte durur; iOS'un birikimli sonuçları tekrar yazılmaz.
- **Telegram taslak:** serbest metin/ses önce düğmeli taslak olur (Ekle, Vazgeç, Gün, Saat, Hatırlat, Tekrar); taslak açıkken "yarın 10'da" yazmak taslağı düzeltir. Widget (`/api/quick`) doğrudan ekler.
- **Widget:** imzalı `web/kisayol.shortcut` (imza sertifikasında kişisel bilgi yok, yalnız Apple'ın anonim kimliği). Uygulama kodu panoya kopyalayıp dosyayı açar; Kısayollar soruda kodu ister.

## 6.2

- **Neden:** "Karışık" ayetler surelerin ortasından tek ayet getiriyordu (40:44, 7:56) ve numara besmelenin hemen altına "44." diye yazılıyordu. Okunuş kaynağının kendi yazım hataları vardı, eski meal de birleşik ayetlerde aynı cümleyi tekrarlıyordu.
- **Ayet kaynağı üç seçenek** (`prefs.prayer.verse.kaynak`): Kısa Sureler (varsayılan; Fatiha, Duhâ, İnşirâh, Tîn ve Kadr'den Nâs'a 22 sure, birinci ayetten başlayıp bütün gelir), Seçme Ayetler (130 kaynak), Kendi Seçtiğim. Tek ayette numara yalnız başlıkta yazar: "Mü'min Suresi, 44. Ayet".
- **Okunuş** `worker/okunus.js`: kaynaşan sesleri Arapçaya bakarak açar (`yekül lehû` → `yekün lehû`, `vecettüm` → `vecedtüm`), "ve"yi ayırır, kaynağın yazım hatalarını `DUZELT` listesiyle giderir. 6236 ayetin okunuşu Arapça harf ve harekeyle karşılaştırıldı; kalan 134 fark yalnız durakta okunuş farkıdır.
- **Meal ve tefsir** QuranEnc.com'dan (`turkish_rwwad`, `turkish_mokhtasar`). Metin değiştirilmez, kaynak Ayet Ayarları'nda yazar (kullanım şartı). `tr.diyanet` bırakıldı: 841 ayette birleşik meal tekrarlanıyordu.
- **Kısa Tefsir** (`verse.tefsir`, varsayılan kapalı): `worker/tefsir.js`. Ne zaman indi (Mekke/Medine, iniş sırası) her surede; kısa surelerde iniş sebebi ve özet elle yazıldı, diğer ayetlerde Muhtasar Tefsir. Tefsir gelmezse ayet yine gider.
- **Düzeltilen yarış:** ayet yüklenirken ayar değişirse mesaj ayetsiz gidiyor ya da eski surenin parçası sıraya giriyordu (`refill`, `verseKey`).
- **`proto` 7:** eski önbellek `tefsir` ve `kaynak` ayarını silmesin diye. 5 ve 6 kabul edilir. 6.1'den kalan hazır ayetler ilk açılışta yeniden yüklenir.
- **Denenmedi:** gerçek Telegram, Mi Band ve iPhone.

## 6.1

- **Akıllı Takip** (`worker/steps.js`, `brain.js`, `follow.js`; ekran `assistview.js`): biten işin devamını sorar ya da kendisi planlar, kullanıcının sırasını ve düzenli günlerini öğrenir. Varsayılan açık. Kurallar ve sınırlar ARCHITECTURE.md'de. Çalışma saatleri Ayarlar → Akıllı Takip'ten girilir; plandaki bitiş saatli işler ve "vardiya", "mesai", "işe git" gibi başlıklar da sayılır.
- **AI modeli:** devam sorusu `@cf/google/gemma-4-26b-a4b-it`, düşünme kapalı, JSON şeması. Yalnız iş başlığı gider. AI yanıt vermezse sistem bilinen adımlarla sürer.
- **Ayet:** Arap harfleri yerine Türkçe okunuş (`tr.transliteration` → `okunus()`), numaralı ayetler, düzen ve sure seçimi. Meali ortak olan ayetler bölünmez. 6236 ayetin okunuşu ve 114 surenin baştan sona yürüyüşü denendi.
- **Başlık yazımı:** başlık, satır adı ve düğmelerde her sözcük büyük harfle başlar (ve, ile, ya da, de, dk küçük). Cümle, açıklama, bildirim ve kullanıcının iş adları cümle yazımında kalır. `tests/web.test.mjs` denetler.
- **`proto` 6:** eski önbellek yeni ayarları silmesin diye. 5 kabul edilir.
- **Denenmedi:** gerçek Telegram, Mi Band ve iPhone.

## 6.0

- **Faturalar kaldırıldı.** Para ile ilgili her şey Cep Payı'nda (aktarım belgesi: `docs/CEP_PAYI_FATURA_AKTARIM.md`). Gün Payı yalnız hatırlatıcıdır. Silinen dosyalar: `bills.js, billsview.js, photo.js, crop.js, viewer.js`. Aşağıdaki 5.7–5.14 notlarında geçen fatura kodu artık yok; gerekirse `7e3d7f4` sürümüne bakılır.
- **Aktif faturalar kendiliğinden silinir:** telefonda ilk açılışta (`retireBills`, store.js) plandan çıkar, kopyası ve fotoğrafları IndexedDB'de `old-bills` + `photo:*` olarak 30 gün gizli durur, sonra silinir ("Bütün verileri sil" hemen siler). Sunucuda ilk `load()`'da aynadan, kuyruktan, taslaklardan, `ph:*` parçalarından ve sohbetteki fatura mesajlarından temizlenir. `cleanItem` faturayı reddeder: eski uygulama ya da yedek geri getiremez.
- **Namaz vakitleri** (`prayer.js` ortak, `prayerview.js` ekran, `places.js` il/ilçe, `worker/vakit.js` kaynak): varsayılan kapalı. Ayarlar → Namaz vakitleri; açıkken Plan üst çubuğunda cami simgesi. İl ve ilçe yerel açılır liste. Vakit başına aç/kapat, en çok 5 süre (girince, 5–60 dk, özel 1–180 dk), ayet tiki, "Hepsine uygula", "Şimdi dene". Plan listelerine, sabah özetine ve `/bugun`'a girmez.
- **Vakit kaynağı:** önce `ezanvakti.emushaf.net`, olmazsa Diyanet'in kendi sayfası; ikisi aynı veriyi verir (30 ortak gün birebir tuttu). İkisi de yalnız yer numarası alır. 973 ilçenin 839'unun kendi vakti var, kalanlar (ör. Kadıköy) il vaktini kullanır, ekranda yazar. Liste elle değil betikle üretildi. emushaf IP başına sınırlar (1015); bu yüzden yer başına ortak DO önbelleği (`vakit:<id>`).
- **Ayet** (`worker/ayet.js`): seçilmiş 147 kaynak, `api.alquran.cloud` (`quran-simple` Arapça, `tr.diyanet` meal). Besmele + meali, sonra her ayet için Arapça satır ve Türkçe satır, altta sure adı. Altı ayet önceden hazır tutulur; servis o an çalışmazsa vakit mesajı ayetsiz gider, gecikmez. **`BESMELE` sabitini elle yazmayın:** hareke sırası servisinkiyle aynı olmalı, bu yüzden `\u` kodlarıyla duruyor.
- **Mesajlar:** sade vakit mesajını yenisi siler, ayetli mesaj sohbette kalır. "5 dk kala" vakit girdikten sonra gitmez; "girdi" en çok 20 dk geç gider.
- **Senkron 5:** vakitler açıkken eski uygulama (senkron ≤ 4) reddedilir, yoksa ayarı silerdi.

## 5.14

- **Faturalar üç sekme:** Ödenecek (şimdi ödenecek + yaklaşan), Geçmiş (tablo + seçili ayın ödemeleri), Ekle (türler). 5.13'te hepsi alt alta tek sayfadaydı, karışık geliyordu. Fatura yokken sekme yerine doğrudan türler açılır; yeni fatura eklenince Ödenecek'e dönülür.
- **İkonlar:** her satırda türün renkli ikonu (tabloda `tile sm`); durum düğmenin üstünde saat/ünlem ikonuyla. Tabloda sayı yerine işaret (`MARKS`): ✓ ödendi, saat bekliyor, ! gecikti, döngü otomatik (çekim günü geçti, işaretlenmedi), – atlandı, boş halka günü gelmedi, küçük nokta o ay fatura yok. Altında yalnız görünen işaretlerin açıklaması.
- **`billTable`:** 5 ay, son sütun bu ay (erken ödenen varsa o ay); günü gelmemiş faturalar geçmişe girmez.
- Sayfa içi sekmelerde `data-tab` kullanma: `app.js` bütün belgede dinler ve alt menüyü değiştirir. Burada `data-view` var.

## 5.13

- **Faturalar ekranı:** aynı fatura hem "Sıradaki dönem"de hem "Son ödenenler"de aynı kartla çıkıyordu. Artık her fatura üstte tek yerde: başlamış ve ödenmemişse **Ödenecekler**, değilse **Yaklaşan ödemeler** (başlangıç günü önde; "Ödedim" yalnız 10 günden yakınsa, uzaktakine dokununca sayfası açılır).
- **Ödeme tablosu** (`billTable` core.js, `tableHTML` billsview.js): satır fatura, sütun dönemin başladığı ay, 6 ay; oklarla geçmişe gidilir. Hücre: ✓ ödendi, ! gecikti, turuncu = sürüyor, çerçeveli = otomatik çekim günü geçti (işaretlenmemiş), – atlandı, düz sayı = başlayacağı gün. Aya dokununca altında o ayın ödemeleri açılır: ödeme günü, tutar, toplam. Satıra dokununca o dönem açılır ("Geri al" orada).
- `npm test`: 120 test.

## 5.12

- **Sonraki aya taşan fatura aralığı (28 Aralık – 5 Ocak):** `bill.to < bill.from` ise bitiş sonraki aydadır; dönem başladığı ayın anahtarını taşır (28 Aralık – 5 Ocak = aralık dönemi, `2026-12-01`). Model eskiden de böyleydi, ekranda ve cümlede belli değildi.
- **Gün seçici** aralık modunda iki bölüm: "Ayın günleri" ve "Bir sonraki ayın günleri" (`data-next`). Başlangıçtan önceki günler alttan seçilir; başlangıç seçiliyken alttaki güne tek dokunuş yalnız bitişi değiştirir. Etiket: "Her ayın 28'i ile sonraki ayın 5'i arası".
- **`moveDays` (bills.js):** kayıtlı faturanın günleri değişince istisnalar (ödendi, tutar, fotoğraf) başlangıcı en yakın yeni döneme kayar (15 günden büyük fark = bir ay). Önceden 10–15 → 28–5 değişikliğinde ödenmiş aralık, yaklaşan 28 Aralık – 5 Ocak dönemini de ödenmiş sayıyordu; ocak için girilen tutar da bir dönem geç kalıyordu.
- **Cümle:** "28'i ile bir sonraki ayın 5'i arası", "28'inden gelecek ayın 5'ine kadar", "28'inde başlıyor, öbür ayın 5'inde bitiyor", "28 Aralık ile 5 Ocak arası" (ay adı ilk dönemi belirler). "15'inden sonraki ayın 15'ine" 15→14 olur, dönemler üst üste binmez.
- **Düzeltilen:** "gelecek ayın 5'inde faturayı öde" her ay tekrar eden kayıt oluyordu, artık tek seferlik ve ayın başında söylense de gelecek ayı seçer. Tutar anlaşılamazsa "Ödedim" artık işaretlemez, uyarır.
- `npm test`: 119 test. Senkron sürümü değişmedi (4).

## 5.11.1

- **Fotoğraf aşağı kayıyordu:** eski bakış `display: grid` içinde `max-height: 100%` kullanıyordu; yüzde, içeriğe göre boyutlanan satırda çözülmediği için uzun (kırpılmış) fatura ekrandan taşıyordu (375×667'de 751×1600 resim 748 px). Yeni görüntüleyici (`web/js/viewer.js`) sığdırmayı hesaplar (`fitRect`).
- **Yakınlaştırma:** iki parmakla 1–5 kat (sınır dışına esner, bırakınca döner), yakınken tek parmakla kaydırma (kenar ekranın içine giremez, `clampPan`), çift dokunuş 2,5 kat / geri, normal boyutta tek dokunuş ya da aşağı çekme kapatır, sağ üstte kapat düğmesi. Masaüstünde tekerlek. `touch-action: none` ve `gesturestart` engeli Safari'nin sayfa yakınlaştırmasını kapatır.
- **iOS tuval belleği:** kırpmanın büyük ara tuvalleri (2048 px çalışma kopyası, döndürülmüş kopyalar, düzeltilmiş sonuç, küçültme kademeleri) iş bitince `release` ile boşaltılır; Safari'de art arda kırpmada bellek sınırı aşılıp resmin boş çıkmasını önler.
- `npm test`: 116 test.

## 5.11

- **Fatura fotoğrafını kırpma (`web/js/crop.js`):** fotoğraf seçilince (ve eklenmiş fotoğrafta "Kırp" ile) iPhone'un belge tarayıcısı gibi siyah ekran: sarı dörtgen, köşelerde halka, kenar ortalarında tutamaç. Köşe serbest sürüklenir; eğik çekilen fatura düz belgeye açılır (perspektif düzeltme, `photo.js`: `squareToQuad`, `warpData`). Kenar tutamacı kenarı yalnız içe/dışa kaydırır (sağı solu kesmek için). Köşe tutulurken 2,4 kat büyüteç parmağın üstünde, yer yoksa yanında. Dörtgen dışbükey kalmazsa ya da kenar 36 pt'den kısalırsa hareket yok sayılır.
- **Kenar bulma (`findPaper`):** 320 px kopyada Otsu eşiği, en büyük açık bölge, x+y / x−y uç noktalarından dört köşe, 1 px içeri (masa görünmesin). Bölge küçük, her yeri kaplıyor, dörtgene benzemiyor ya da zeminle farkı azsa tahmin yok, çerçeve tüm fotoğraf. Alt çubuk: Döndür (çeyrek tur), Kenarları bul, Tamamı.
- Kırpılmamış asıl dosya düzenleyici açıkken bellekte tutulur; "Kırp" aynı oturumda kesilen yerleri geri getirir. Önceden kaydedilmiş fotoğraf kırpılmış hâliyle açılır. Her kırpma yeni fotoğraf kimliği alır (sunucu ve Telegram eski `file_id`'yi kullanmasın); eskisi kaydedince silinir. Vazgeç: fotoğraf eklenmez.
- Çalışma tuvali en uzun kenar 2048, sonuç en uzun kenar 1600 JPEG. CSS adları `dc-*` (profil fotoğrafının `.crop` sınıflarıyla çakışmasın).
- `npm test`: 115 test.

## 5.10

- **Dönem tutarı ve fotoğrafı (isteğe bağlı):** fatura düzenleyicide "<Ay> faturası" bölümü: tutar (`parseAmount`: "452,30", "1.234,56", "450 TL") ve fotoğraf (kamera ya da galeri; `<input type=file accept="image/*">`, `capture` yok ki iOS ikisini de sunsun). Listeden açılan dönem, yoksa bugünü kapsayan ya da sıradaki dönem (`cycleNow`). Yeni faturada ilk döneme yazılır. Listede `₺1.234,56` ve kamera etiketi.
- **Saklama:** `exceptions[dönem] = {amount, photo}`; `photo` yalnız kimliktir. Resim `photo.js` ile JPEG'e küçültülür (en uzun kenar 1600 px, ≤ ~600 KB) ve IndexedDB'de `photo:<id>` anahtarında durur (plan verisine, yedeğe ve taşımaya girmez; taşınan telefonda küçük resim "Bu telefonda yok" der). Açılışta hiçbir dönemin göstermediği fotoğraflar silinir (`prunePhotos`); editörde eklenip kaydedilmeyen ya da değiştirilen fotoğraf hemen silinir.
- **Telegram:** `bill.tgPhoto` (varsayılan açık, "Fotoğrafı Telegram'da gönder" tiki). Hatırlatma satırında tutar: `10–15 Aralık · ₺452,30` (sabah özeti ve gün listesinde de). Fotoğraf varsa ve tik açıksa hatırlatma `sendPhoto` olur: altyazı aynı metin, aynı düğmeler; bildirimde resim görünür. İlk gönderim dosya yükler (multipart, `tgForm`), Telegram'ın verdiği `file_id` sonra yeniden kullanılır. Bot API ücretsizdir; depolama Durable Object'te, ek hizmet yok. Fotoğraf gitmezse hatırlatma düz yazıyla gider.
- **Sunucuya yükleme:** senkron yanıtı `needPhotos` döner (tik açık, ödenmemiş/atlanmamış, süresi geçmemiş dönemlerin sunucuda olmayan fotoğrafları); uygulama `POST /api/photo {id, type, data(base64)}` ile yükler. Sunucu 100 KB parçalara böler (`ph:<id>:<n>`, en çok 1 MB), istenmeyen olanı senkronda siler (ödenince, tik kapanınca, dönem geçince).
- **Fotoğraflı kartın düzenlenmesi:** mesaj takibinde 5. alan `'p'`; Ertele menüsü ve erteleme `editMessageCaption` kullanır (iz yoksa hata mesajına göre öbür yol).
- **Senkron 4:** 5.9 uygulaması (senkron 3) tutarı, fotoğrafı ve kapalı tiki silerdi; aynada ya da kuyrukta bunlar varken reddedilir.
- `npm test`: 113 test. Gerçek workerd + SQLite DO ile uçtan uca: yükleme, parçalama, `sendPhoto` dosyası, altyazı, caption düzenleme, tik kapanınca silme.

## 5.9

- **Sürpriz zaman (`parse.js`: `VAGUE`, `pickSlot`, `surpriseNote`):** cümlede `hatırlat`/`haber ver` varken gün ya da saat açık bırakılırsa zamanı uygulama seçer. Pencereler: bu hafta (içinde, boyunca, bir ara), bu/gelecek hafta sonu, bu/gelecek hafta içi, haftaya, bu ay, bu ay sonu, gelecek ay (başı, ortası, sonu), N gün/hafta içinde, birkaç gün içinde, bir ara, yakında. Gün söylenip saat söylenmezse ("haftaya çarşamba hatırlat") yalnız saat seçilir. Gün dilimi (akşam 18:30–21:30 …) ya da saat aralığı ("akşam 7 ile 9 arası") saat penceresi olur; yoksa 10:00–20:30.
- **Seçim:** pencerede en az planı olan gün (birden çok gün varsa bugün seçilmez), o gün saatli planların 45 dk dışında 5 dakikalık bir saat, en erken şimdi + 45 dk. Aynı cümle aynı sonucu verir (başlıktan tohum), önizleme ile kayıt tutar. Vakit kalmadıysa ertesi gün. Hatırlatma vaktinde (`[0]`).
- **Not:** sürpriz zamanlı plan ayrıca nota yazılır: `Başlık\nHatırlatma: 29 Kasım Pazar 19:05` (tam tarih, "yarın" değil). Uygulamada önizleme çipi "Gün ve saat benden · Nota da yazılır"; Telegram taslağında 🎲 satırı, eklenince "📝 Notlara da yazıldı", Geri al ikisini de siler (`u:<plan>:<not>`). Kısayol yanıtı da aynı.
- Sürpriz değil: saat verilmiş, "1 gün önce hatırlat" gibi önceden hatırlatması olan, tekrarlı, fatura, "hatırlatma yok". `hatırlat` olmadan "bu hafta sonu" artık her hafta sonu tekrarı değil, o cumartesidir; çıplak "hafta sonu" tekrar olarak kalır.
- **Ünlem:** `cleanTitle` cümleleri bölerken `!` ve `?` atıyordu ("Ekmek al!" → "Ekmek al"). Artık kalır; boş kalan cümlenin işareti öncekine geçer ("Ekmek al, bana hatırlat!" → "Ekmek al!"). `aramayı hatırlat` → `ara`.
- **Faturalar:** türler üç grupta (`BILL_GROUPS`: Ev ve hat, Dijital abonelikler, Ödemeler ve diğer). Yeni: Gemini, YouTube, Netflix, Disney+, Prime Video, HBO Max, Exxen, TOD, Spotify, iCloud+, Apple, Google One, Microsoft 365, Adobe, Oyun, kredi taksiti, sigorta, spor salonu, okul/kurs. Yeni kategoriler `ai, tv, music, cloud, game, shield`. `billTypeOf` Türkçe ve İngilizce küçültmeye bakar ("ICLOUD"). Aynı türden ikinci kayıt `freshBillTitle` ile "ChatGPT aboneliği 2" olur, editörde ayırt edici ad ipucu, ızgarada sayı rozeti. Tek kelimelik başlık türün adının başıysa tam ada döner ("YouTube" → "YouTube Premium"), değilse korunur ("Kasko").
- **Senkron 3:** 5.8.1 uygulaması (senkron 2) yeni fatura türlerini "Diğer"e çevirirdi; aynada ya da kuyrukta yeni tür varken reddedilir. Senkron 1 için eski kural sürer.
- `npm test`: 110 test.

## 5.8.1

- Telegram hatırlatmasının son satırı aynı gerçekleşmenin gelecek hatırlatmaları: `🔔 Sonraki: 20:20 · 20:30` (faturada `Yarın, 12, 13 Aralık · 09:00`, en fazla 6, sonra `+N`). Ayrı mesaj ya da düğme değildir. Ertelemede, Ertele menüsünde ve uygulamada saat/hatırlatma değişince kart yeniden yazılır (`upcoming`, `nextLine`).
- `npm test`: 103 test.

## 5.8

- **Siyah zeminde logo:** 5.0'ın `splash-750x1334-dark.png` görseliydi. iOS `apple-touch-startup-image`'ı yalnız Ana Ekrana Ekle anında simgenin içine (`<uuid>.webclip/startup.png`) kopyalar; siteyi değiştirmek kurulu simgeyi etkilemez (WebApp.framework kodu ve simülatörde birebir deneyle doğrulandı). 5.7'deki "iOS çiziyor" teşhisi yanlıştı.
- **Açılış görseli kuralı:** ortasına logo koyma, saydamlık kullanma, boyut tam ekran pikseli olsun. Koyu mod medya sorgusuyla görsel seçtirme: kurulum anındaki mod kalıcı olur.
- **Yenileme akışı (`web/js/move.js`, `worker/install.js`):** Ayarlar → Açılış Ekranını Yenile. Veri + bağlantı + fotoğraf + imleç panoya gider; eski kopya `gp-moving` ile donar ve eşitlemez; `/api/kur` Safari'deki eski service worker'ı atlar; yeni simgede "Eski simgeden taşı". Taşımadan simge silinirse yerel veri gider.
- `x-safari-https` yalnız https içindir; `x-safari-http` yoktur (yerel denemede düğme hata verir).
- iOS'un kabuk zemini (uygulama tamamen kapalıyken açılıştaki ~0,3 sn) sistem arka planıdır, web'den değiştirilemez. Simülatör açık modda Apple uygulamalarında bile siyah çizer, renk için kanıt sayılmaz.
- Özel süre: dk / sa / gün; artı eksi birer birer, basılı tutunca hızlanır (`bindHold`). Ay ve hafta hazır çiplerde ve cümlede duruyor.

## 5.7

- **Erteleme:** 5.6'da tekrarlar eski plan saatinden sürüyor ve mesaj eski saati yazıyordu. Artık basılan/yazılan andan; tekrarlar ve mesajdaki saat de oradan. "Süre yaz" düğmesi kalktı, süre doğrudan sohbete yazılır. Aynısı uygulamada plan sayfasında. Bekleyen 5.6 ertelemeleri ilk `load()`'da plana taşınır.
- **Sınırlar:** hatırlatma saniyeden 10 yıla (takvim ayı/yıl dahil), en çok 100 tane; tekrar hatırlatma 1 yılda bir / 1000 kez; her N gün/hafta/ay/yıl. Saatsiz tarihli plan istenen hatırlatmayı `allDayTime`'da gönderir (önceden hiç göndermiyordu).
- **Faturalar:** Plan üst çubuğunda. Aralık/net gün, sıklık, otomatik çekim, önce/sonra günleri, dönem başına Ödedim. Cümleyle de eklenir.
- **Söyleyiş:** "20'yi 10 geçe", "9'a 10 kala", "1 gün 5 saat sonra".
- **Açılış:** `#splash` animasyonu kaldırıldı. Siyah ekran teşhisi 5.8'de düzeltildi.

## 5.6.1

- Kısayoldan gelen "Bugün saat 3'te … 3 kere hatırlat" cümlesinin tamamı başlık olmuştu. iOS metni ayrık Unicode (ü = u + ¨) ve farklı kesme işaretleriyle (ʼ ′) gönderebiliyor; çözümleyici artık girdiyi NFC'ye çevirip kesme işaretlerini birleştiriyor (`normText`). Kesin sebep sunucu verisine bakılmadan doğrulanamadı; bu iki durum yerelde aynı sonucu üretiyordu.
- "3 kere hatırlat" ("tekrar" demeden) tekrar hatırlatma olur.
- Başlıkta "yükleyeceğim / arayacağım / ödemeliyim" → "yükle / ara / öde".
- AI yedeğinin başlığı da kural temizliğinden geçer (cümlenin tamamını başlık yaparsa zaman ve komut kelimeleri ayıklanır).

## 5.6

- **Tamamlanmazsa tekrar hatırlat:** `item.nag = {every, times}` (dakika 1-1440, 1-20 kez). Cümleden okunur: "tekrar hatırlat 10 dakika içinde 5 kere", "yarım saat içinde 2 kere", "5 kere 10 dakikada bir", "1 saat arayla 2 kez", yalnız "tekrar hatırlat" (10 dk × 3). Plan saatinde haber verilir, sonra her aralıkta bir kez daha; tamamlanınca durur. Sohbette her zaman yalnız son hatırlatma durur.
- **Ertele (Telegram):** hatırlatmada ✓ Tamamlandı ve ⏰ Ertele. Ertele: 10 dk, 20 dk, 30 dk, 1 saat, 2 saat, Yarın, ✏️ Süre yaz ("42 dk", "1G", "1 gün 5 saat", "1 hafta", "21:30", "yarın 9'da"). Ertelenince düğme "⏰ 21:40" olur; ertelenmişken ara tekrarlar susar.
- **Taslakta:** Hatırlat menüsünde 🔁 10dk×3, 10dk×5, 30dk×2, Tekrarsız; ya da "10 dk içinde 5 kere" yazılır.
- **Sade hatırlatma mesajı:** yalnız emoji, iş ve planın saati ("🐾 Balıkların suyunu değiştir / 20:00"; başka günse "Yarın 20:00"). "10 dk sonra", "geçti", kaçıncı tekrar olduğu yazılmaz. Eklendi kartında ayarlar tek satır: "🔔 10 dk önce · 🔁 10 dk × 5".
- **Sesle not:** iki nokta gerekmez. Başta "Not", "Not al", "Not olarak ekle" ya da sonda "… not olarak ekle" → not; metin olduğu gibi kalır (içindeki saat silinmez), ilk harf büyür. "Not defteri al", "Notları oku" plan kalır.
- **Göreli saat:** "20 dakika sonra", "2 saat sonra", "yarım saat sonra", "bir buçuk saat sonra", "1 saat 15 dakika sonra" (en fazla 48 saat). Önceden hatırlatma söylenmediyse tam o anda haber verilir (`reminders: [0]`).
- **Uygulamada:** hatırlatma seçicisinde "Tamamlanmazsa tekrar hatırlat" (Kapalı, 5/10/15/30 dk, 1 sa; 2/3/5/10 kez), ekleme önizlemesinde ve plan kartında "10 dk × 5" etiketi. "balık", "akvaryum" evcil hayvan ikonu alır.

## 5.5

- **Telegram sohbet temizliği:** DO her planın mesajlarını izler (`msgs`: taslak kartı, kullanıcının mesajı, yazılan düzeltmeler, ara cevaplar, Eklendi kartı, hatırlatmalar). Ekle'de ara mesajlar silinir, plan başına tek kart kalır. Vazgeç taslağı tamamen siler. Plan uygulamada ya da Telegram'da tamamlanınca/silinince kartı ve hatırlatmaları silinir; tekrarlayan planda yalnız o günün hatırlatmaları. Senkronda eski/yeni ayna karşılaştırılır (`finishedPlans`). Telegram yalnız 48 saatten yeni mesajları sildirir; eskilerin düğmeleri kaldırılır. Eskimiş "Tamamlandı" düğmesi mesajı kaldırır.

## 5.4

- **Kaydırma iOS tarzı:** kart kayınca yanında ayrı, yuvarlak köşeli düğme açılır (sola: kırmızı Sil, sağa: Tamamla). Dokunmak ya da sonuna kadar çekmek işlemi yapar; tamamlanan silinmez, üstü çizilir.
- **Tamamlananlar:** `prefs.showDone` (varsayılan gizli), Plan üst çubuğunda göz düğmesi. Gizliyken listelerden, sayılardan, gün şeridi ve ay noktalarından çıkar (`visibleOn`).
- Sayı etiketleri büyük harfle ("2 Plan", "Bu Ay 7 Plan"); "Telegram bağlı" rozeti kaldırıldı.
- **Profil fotoğrafı** (`web/js/avatar.js`): seç, daire içinde kaydır/yakınlaştır, çerçeve (Yok, Altın, Gümüş, Rose gold, Tema, Neon). `localStorage['gp-avatar']` (360 px JPEG, yaklaşık 10-30 KB); yedeğe girmez. Üst çubukta ve Ayarlar'da görünür.

## 5.3

- **Kaydırma:** plan kartında sola kaydırma "Sil" düğmesini açar, kartın yarısından fazla kaydırma otomatik siler (tekrarlayan planda "Sadece bu gün / Tüm seri" sorulur). Sağa kaydırma tamamlar. Her ikisinde de geri al bildirimi var. İlk kaydırmaya kadar küçük bir ipucu görünür.
- **Tik düğmesi kaldırıldı:** tamamlananlar listeden düşer; altta "N tamamlandı · göster" ile açılır, orada sağa kaydırma geri alır. Düzenleme sayfasında "Tamamlandı" düğmesi var.
- **Telegram taslağı:** ✏️ Yazı ile başlık düzeltilir. Gün / Saat / Hatırlat menüsü açıkken yazılan metin o alana uygulanır: "20 Aralık 2027", "haftaya cuma", "1734", "17:34", "30 dk", "1 sa 15 dk", "10 ve 15 dk". Saat menüsünde ±5 / ±15 dk ve ±1 sa. `parseDurations`, `parseClock` (`web/js/parse.js`).

## 5.2 (Stitch tasarımı)

- Kullanıcının Stitch'te hazırladığı "Gelişmiş Arayüz Tasarımı" sistemi uyarlandı: tonlu renk aileleri (koyu ana ton, canlı vurgu, pastel kaplar), Plus Jakarta Sans, ayrı görev kartları, saat hapı, günlük ilerleme, yükselen ekle düğmesi, aylık takvimde kategori renginde noktalar ve şeritli ajanda, boş gün kartı ve hızlı başlangıç çipleri. Stitch'teki fotoğraflı ilham kartları dışarıdan görsel ve uydurma içerik gerektirdiği için alınmadı.
- Tema artık `prefs.color` (yesil, indigo, mor, mavi, gunbatimi) + `prefs.mode` (light, dark, system). Eski `prefs.theme` değerleri otomatik taşınır. `<html data-color data-theme>`; koyu modda yüzeyler renge hafifçe boyanır.
- Ayarlar → Görünüm sadeleşti: renk noktaları + Açık/Koyu/Sistem.
- Açılış animasyonu (`#splash`, güneş doğuşu). iOS açılış görüntüsü düz zemin, animasyon onun üstünden başlar.
- Yazı tipi Google Fonts'tan; service worker `gp-fonts` önbelleğinde tutar.

## 5.1.1

- **Ses:** iOS bazen `onend` göndermiyor ya da izin penceresinden sonra sessizce düşüyordu; uygulama hâlâ dinliyor sanıp sonraki dokunuşu "durdur" sayıyordu. Artık her oturum kimlikli, eski olaylar yok sayılıyor, bekçi zamanlayıcılar (başlama 12 sn, durdurma 1,5 sn) takılan oturumu kapatıyor, arka plana geçince oturum sıfırlanıyor. iOS'ta tek cümle modu. `tests/voice.test.mjs` bu durumları taklit eder.
- **Widget:** ana ekran uygulaması dış bağlantıyı kendi içindeki tarayıcıda açıyor ve o pencere `.shortcut` dosyasını Kısayollar'a veremiyor. Düğme artık `x-safari-https://` ile gerçek Safari'yi açıyor (Apple belgelemiyor, yaygın olarak çalıştığı bildiriliyor). Yanına kurulumsuz yol eklendi: Telegram widget'ı → bot sohbeti → sesli mesaj → taslak.

## Doğrulananlar

- `npm test`: 101 test (sahte saatle aylar süren alarm zinciri, 1500 rastgele planlık zamanlama karşılaştırması, taşıma dahil). 5.8 taşıması iOS 18.1 simülatöründe 5.0 kurulumundan uçtan uca denendi.
- `wrangler deploy --dry-run` paketleme ve bağlamalar.
- `wrangler dev` ile 375×667 tarayıcıda karşılama, ekleme, çip düzenleme, tamamlama, düzenleme, hafta/ay, notlar, özet, ayarlar; açık ve koyu tema.
- Canlı (18 Kasım): sürüm 5.0.0 `wrangler deploy` ile yayında, `BOT_TOKEN` tanımlı (bot: @hatirlat_gunduz_bot), webhook kuruldu. Kullanıcı telefondan bağlandı ve anlık deneme mesajını aldı.
- Not: Cloudflare Workers Builds `main` push'larında derleme tetiklemiyor (son otomatik derleme ilk kurulumdaydı). Yayın şimdilik bu Mac'ten `npx wrangler deploy`.

## Henüz doğrulanmayanlar

Bunlar gerçek cihaz/hesap ister, yapıldı denmemeli:

1. Uygulama kapalıyken zamanlı hatırlatma ("1 dk sonra dene" ve gerçek plan).
2. Mesajın Mi Band'e ulaşması.
3. Llama JSON modunun (AI yedeği) gerçek yanıtı. Telegram sesli mesajın Whisper ile yazıya dökülmesi kullanıcı tarafından doğrulandı.
4. iPhone'da mikrofon izni davranışı, klavye dikte, iOS 18+ titreşim, açılış ekranı.
5. İmzalı kısayolun iPhone'da içe aktarılması ve widget'tan `/api/quick` çağrısı.
6. Saat çarkının iOS'ta kaydırma hissi, panelin klavyeyle yer değiştirmesi, tema geçişi.
7. Telegram taslak düğmelerinin gerçek botta akışı.
8. Tekrar hatırlatmanın ve Ertele menüsünün gerçek botta zamanında gelmesi.
9. 5.7: gerçek botta sohbete yazarak erteleme, gerçek iPhone'da açılış ve 5.6.1'den service worker güncellemesi.
10. 5.8: gerçek iPhone'da açılış yenileme ve taşıma, kabuk zemininin rengi.
11. 6.0: vakit hatırlatmasının ve ayetin gerçek Telegram'da, Mi Band'de (Arapça yazı) görünüşü; iPhone'da il/ilçe açılır listesi; faturaların kullanıcının telefonunda kendiliğinden kalkması.
12. 6.2: ayet ve tefsir kutusunun gerçek Telegram'da ve Mi Band'de görünüşü.

## Sıradaki olası işler

- Kısayol dosyası adresi sabit (`gun-payi-telegram.frkngndz60.workers.dev`); adres değişirse Mac'te yeniden üretip `shortcuts sign --mode anyone` ile imzalanmalı.
- Desteklenmeyen tekrarlar ("her ayın ilk cuması") AI yedeğine kalır. Tekrar bitiş tarihi (`until`) için arayüz yok.
