# İstekler ve kapsam

Güncellik: **26 Aralık 2026**. Son istek, eski briefteki çelişen tercihin önüne geçer. Eski istek ve kararların kaydı `docs/history/` altındadır.

## Çekirdek

| İstek | Karşılık |
| --- | --- |
| Sade, şık, modern; az düğmeyle çok iş | 4 sekme + ortada ekle. Tek ekleme alanı her şeyi anlar. |
| iPhone SE 2'de PWA, gerçek uygulama hissi | iOS sistem fontu ve ölçüleri, büyük başlık, bulanık sekme çubuğu, kart modal, sürükle-kapat, titreşim, dokunma tepkileri, tek açılış (ikinci yükleme ekranı yok), açık/koyu tema. 375×667 denendi. |
| Gün planlama, gün akışı, yapılacaklar | Gün görünümü (hafta şeridi + zaman sıralı liste + Yapılacaklar), Hafta, Ay. |
| Düzenli haftalık işler | Günlük, hafta içi, hafta sonu, seçili günler, aylık tekrar. Tek günü atla/taşı. |
| Notlar, ay takvimi, haftalık değerlendirme | Kaldı. Gelişim hedefleri kaldırıldı (kullanıcı kararı). |
| Veriler lokalde | IndexedDB. Sunucuya yalnız hatırlatma için plan kopyası gider. |
| Pil ve performans | Derleme yok, küçük modüller, kabuk önbelleği, arka plan zamanlayıcısı yok, senkron yalnız açılış/değişiklikte. |

## Ses ve doğal dil

| İstek | Karşılık |
| --- | --- |
| "Her cuma saat 12'de babaannemi ara" | Her Cuma · 12:00 · Babaannemi ara |
| "Her cuma babaannemi aramam için gerekli olan şeyi ekle" | Başlık "Babaannemi ara" |
| "Her cumartesi ve pazar sabah 9'da …, 10 ve 15 dk önce" | Hafta sonları · 09:00 · 10, 15 dk önce |
| Mikrofon izni sürekli soruluyor | iOS ana ekran uygulamalarında WebKit hatası; kalıcı yapılamaz. Adres değişmez, oturumda bir kez sorulur. Klavye dikte izin sormaz. Widget Siri dikte kullanır. |
| Çok iyi çalışmalı | Kural tabanlı çözümleyici + şüphede Workers AI yedeği + kaydetmeden önce dokunarak düzeltme. |

## Telegram ve widget

| İstek | Karşılık |
| --- | --- |
| Saat telefona gelen PWA bildirimini almıyor | Hatırlatmalar Telegram botundan gelir. |
| Token/ID ile uğraşmadan bağlansın (JetBarcode gibi) | Varsayılan bot; "Telegram'a Bağlan" → Başlat. |
| Widget, şarj yemeden | iOS Kısayollar widget'ı → `/api/quick`. Uygulama açılmaz. |
| Telegram'dan ekleme | Yazı ve sesli mesaj; komutlar; hatırlatmada Tamamlandı/Ertele. |

## Ayet yazımı ve tefsir (27 Aralık)

| İstek | Karşılık |
| --- | --- |
| Ayetin yazımında ve kaçıncı ayet olduğunda hata olmasın ("Bismillahirrahmanirrahim 44." gibi) | Varsayılan kısa sureler: birinci ayetten başlar, bütün gelir. Tek ayette numara yalnız başlıkta. Okunuş 6236 ayette Arapçayla karşılaştırıldı, kaynağın hataları düzeltildi. |
| Birinci, ikinci, üçüncü; her biri alt satırda | Her ayet kendi satırında, numarasıyla. |
| İnme zamanıyla ilgili kısa tefsir, ayarlardan tiklersem | Ayet Ayarları → Kısa Tefsir, varsayılan kapalı. |

## Öğrenen sistem, ayet düzeni, başlık yazımı (26 Aralık)

| İstek | Karşılık |
| --- | --- |
| Öğrenen, anlayan, tamamen ücretsiz bir sistem; ben eklemeden anlasın | Akıllı Takip: bilinen ev işi adımları, kullanıcının kendi sırası ve düzenli günleri; bilinmeyen işte Workers AI (ücretsiz pay, günde en çok 60 soru). |
| Çamaşırı makineden aldıktan yarım saat sonra "astın mı?", Evet/Hayır | Telegram'da düğmeli soru; yazarak da yanıtlanır. Hayır'da ne zaman tekrar sorulacağı seçilir ve süre öğrenilir. |
| Evet dersem kuruyunca "topla, katla, dolaba diz"; cuma akşamı değil cumartesi sabahı | Bir gün sonrasına plan kendiliğinden eklenir; akşam, gece, iş ve uyku saatine denk gelirse ertesi sabaha kalır. "Ekleme" düğmesiyle kalkar. |
| Şu gün şu saatte çamaşır yıkadığımı öğren | İki ayrı haftada aynı gün yapılan iş önceden sorulur; istenirse düzenli plana çevrilir. |
| Bazı günler farklı saatlerde çalışıyorum | Her çalışma gününün kendi başlama ve çıkış saati; aynı saatler tek seferde başka günlere de yazılır. |
| Arapçası okunabilir olsun (Bismillahirrahmanirrahim gibi) | Türkçe okunuş varsayılan; Arap harfleri ayrı anahtar, kapalı. |
| Ayetler 1, 2, 3 diye numaralı | Her ayet kendi numarasıyla. |
| Ayet ayet mi, önce hepsi okunuş sonra Türkçe mi: ayarlanabilsin | Ayet Ayarları: Ayet Ayet / Bölüm Bölüm, canlı önizlemeyle. |
| Beğendiğim sureyi seçeyim, ayetler sırayla gelsin | En çok 10 sure, vakit başına 1/3/5/10 ayet, kaldığı yerden sürer. |
| Başlıklar C2 Türkçesiyle: "Yatsı Vakti Girdi", "Kevser Suresi" | Bütün başlık, satır adı ve düğmeler başlık yazımında; test denetler. |

## Yalnız hatırlatıcı ve namaz vakitleri (25 Aralık)

Aşağıdaki bölümlerde geçen fatura istekleri artık Cep Payı'nda; Gün Payı'nda karşılıkları kaldırıldı.

| İstek | Karşılık |
| --- | --- |
| Faturalar Gün Payı'ndan tamamen kalksın, aktif faturalarım kendiliğinden silinsin | Ekran, türler, fotoğraf ve hatırlatmalar kalktı; kayıtlar telefonda ilk açılışta, sunucuda ilk çalışmada silinir. Gizli kopya 30 gün telefonda durur. |
| Namaz vakti hatırlatması, başta kapalı, isteyen açsın | Ayarlar → Namaz Vakitleri, varsayılan kapalı. |
| İl ve ilçe açılır listeyle seçilsin | 81 il, 973 ilçe, iPhone'un kendi listesi. |
| Girince mi, 5 dk önce mi; süreler seçilebilsin | Vakit başına girince, 5–60 dk önce ve özel süre; birden fazla seçilir. |
| Her vaktin kendi ikonu | Altı ayrı simge ve renk; Telegram mesajında emojisi. |
| Günlük, haftalık, aylık tabloda görünmesin, ayrı ve göz yormayan yer | Kendi sayfası; plan listelerine ve özete girmez. |
| İstersem yanında ayet: API'den, besmeleyle, doğru Arapça, Türkçesi satır satır | Vakit başına "Ayet de Gelsin" tiki, varsayılan kapalı. |

## Hatırlatma ve faturalar (22 Kasım)

| İstek | Karşılık |
| --- | --- |
| Erteleme, bastığım andan sayılsın | Süre, sonraki tekrarlar ve mesajdaki saat o andan. |
| Süreyi "elle gir" düğmesi olmadan yazayım | Telegram'da doğrudan sohbete, uygulamada hazır sürelerin altındaki alana. |
| Sınırlar kalksın (1 ay, 1 hafta, 28 gün önce) | Her sayı ve birim yazılabilir; saatsiz planda da çalışır. |
| Faturalar: 10-15 arası her gün, ödeyince sus, sonraki ay yine, 15'inden 3 gün sonra bir daha | Faturalar ekranı, "Ödedim", bitişten sonra ek hatırlatma. |
| Çift açılış ekranı olmasın | Uygulamanın yükleme animasyonu kaldırıldı. |
| Siyah ekranda logo olmasın | Ayarlar → Açılış Ekranını Yenile; veriler taşınır. |
| Artı eksi birer birer, basılı tutunca hızlı; dk, saat, gün | Bütün artı eksi alanlarında. |

## Sürpriz zaman, ünlem, abonelikler (26 Kasım)

| İstek | Karşılık |
| --- | --- |
| "Bana bu hafta hatırlat": önce nota ekle, sakin bir gün ve sürpriz bir saat seç | Plan en az planı olan güne, boş bir saate kurulur; ayrıca nota yazılır. |
| "Önümüzdeki ay hatırlat", "haftaya çarşamba hatırlat" (saati sen seç), "bu hafta akşam şu saatler arasında" | Ay, hafta sonu, hafta içi, bir ara; gün belliyse yalnız saat; gün dilimi ya da aralık saat penceresi olur. |
| Notlarda ünlem kayboluyor | Başlıkta `!` ve `?` kalır. |
| Dijital abonelikler (YouTube, Spotify, iCloud…), aynı türden birden fazla | Üç grupta 32 tür; ikinci kayıt numaralı ad ve ipucuyla. |

## Fatura tutarı ve fotoğrafı (21 Aralık)

| İstek | Karşılık |
| --- | --- |
| Faturayı eklerken o ayın tutarını girebileyim ya da fotoğrafını çekebileyim | Fatura sayfasında "<Ay> faturası": tutar ve fotoğraf (kamera ya da galeri). |
| Girilmezse hatırlatma her zamanki gibi gelsin, fotoğraf zorunlu olmasın | İkisi de isteğe bağlı; boşsa mesaj değişmez. |
| Girildiyse Telegram'da fotoğraf bildirimde görünsün, tutar da yazsın | Hatırlatma fotoğraflı mesaj olur, altyazıda tutar ve düğmeler. |
| Ücretsiz olsun | Telegram Bot API ve Durable Object depolaması; ek hizmet yok. |
| Fotoğrafın Telegram'a gidip gitmeyeceği için tik | "Fotoğrafı Telegram'da gönder" (fatura başına, varsayılan açık). |
| Fotoğrafın sağını solunu kırpayım, iPhone'un belge tarayıcısındaki sarı dört kenar gibi | Fotoğraf seçilince sarı çerçeveli kırpma ekranı: köşeler ve kenarlar sürüklenir, eğik fatura düzelir, kenarlar kendiliğinden bulunur; sonradan "Kırp". |
| Kırptığım fotoğrafa dokununca aşağı kayıyor; yakınlaştırıp uzaklaştırayım, kaydırayım | Fotoğraf ekrana sığar; iki parmakla yakınlaşır, tek parmakla kayar, çift dokunuş yakınlaştırır, aşağı çekince kapanır. |

## Sonraki aya taşan fatura (24 Aralık)

| İstek | Karşılık |
| --- | --- |
| Fatura bir ayın 28'i ile bir sonraki ayın 5'i arasında olabilsin, o ayın aralığı gibi algılansın | Gün seçicide "Bir sonraki ayın günleri" bölümü; 28 Aralık – 5 Ocak tek dönemdir ve aralık faturası sayılır. Sesle ve Telegram'dan da anlaşılır. |
| Sıradaki dönem ile son ödenenler birbirine karışıyor; tarihli, görsel tablo gibi mantıklı göster | Her fatura üstte tek yerde (Ödenecekler ya da Yaklaşan ödemeler); ödenenler aylık ödeme tablosunda, aya dokununca tarihi ve tutarıyla. |
| Tabloda ikon yok, hâlâ iç içe ve karışık | Üç sekme (Ödenecek, Geçmiş, Ekle); her satırda türün renkli ikonu, tabloda işaret ikonları ve açıklaması. |
