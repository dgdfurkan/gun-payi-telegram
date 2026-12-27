# Mimari

## Depo

| Yol | Görev |
| --- | --- |
| `web/index.html`, `app.css` | Uygulama kabuğu, iOS hissi veren tasarım sistemi (açık/koyu tema) |
| `web/js/core.js` | **Ortak:** plan modeli, tekrar, etiketler, doğrulama; `dates`, `jobs` ve `prayer` modüllerini yeniden dışa aktarır |
| `web/js/assist.js` | **Ortak:** Akıllı Takip ayarının temizlenmesi (`prefs.assist`) |
| `web/js/sureler.js` | **Ortak:** 114 surenin adı ve ayet sayısı |
| `web/js/dates.js` | **Ortak:** tarih, saat dilimi, takvim ayı ilkelleri (bağımlılıksız) |
| `web/js/prayer.js` | **Ortak:** namaz vakitleri: ayar temizleme, etiketler, sıradaki vakit, hatırlatma işleri |
| `web/js/places.js` | **Ortak:** 81 il, 973 ilçe ve Diyanet yer numaraları (üretilmiş dosya) |
| `web/js/jobs.js` | **Ortak:** hatırlatma zamanlaması (plan, tekrar, erteleme) tek yerde |
| `web/js/move.js` | Açılış ekranını yenileme: veriyi eski simgeden yenisine kayıpsız taşıma |
| `web/js/prayerview.js` | Namaz vakitleri sayfası: yer, günün vakitleri, vakit başına süre ve ayet |
| `web/js/verseview.js` | Ayet Ayarları sayfası: önizleme, yazı türleri, düzen, sure seçimi, sıradaki |
| `web/js/assistview.js` | Akıllı Takip sayfası: sıradakiler, öğrenilenler, çalışma ve uyku saatleri |
| `web/js/parse.js` | **Ortak:** Türkçe doğal dil çözümleyici (kural tabanlı) |
| `web/js/store.js` | IndexedDB durumu, sunucu olaylarını uygulama, yedek (eski schema 1 dahil) |
| `web/js/api.js` | Telegram bağlantısı, senkron, test/duraklat |
| `web/js/app.js` | Sekmeler, olay yönlendirme, karşılama, açılış |
| `web/js/plan.js` | Gün / Hafta / Ay görünümleri, tamamlama |
| `web/js/compose.js` | Ekleme sayfası (canlı çözümleme, ses), plan ve not düzenleme |
| `web/js/pages.js` | Notlar, Özet (haftalık değerlendirme), Ayarlar, widget kurulumu |
| `web/js/chrome.js` | Üst çubuk, başlık bölümü, Telegram durum rozeti |
| `web/js/pickers.js` | Takvim, saat çarkı, hatırlatma (özel sn/dk/saat/gün), tekrar, ikon seçici |
| `web/js/categories.js` | **Ortak:** başlıktan kategori/ikon/emoji tahmini |
| `web/js/ui.js`, `icons.js`, `voice.js` | Alt sayfa (klavye takibi), işlem menüsü, bildirim, titreşim, tema; ikonlar; Web Speech |
| `web/kisayol.shortcut`, `web/_headers` | İmzalı iOS kısayolu (widget) ve indirme başlıkları |
| `web/sw.js` | Kabuk önbelleği (sürüm `web/js/version.js` ile aynı olmalı) |
| `worker/index.js` | Yönlendirme: `/api/*`, `/telegram/webhook`, `/health`, gerisi statik dosya |
| `worker/hub.js` | Durable Object `ReminderHub`: `meta` (bağlantı kodları, bot) ve `chat:<id>` (plan aynası, olaylar, alarm) |
| `worker/install.js` | `GET /api/kur`: önbelleksiz, betiksiz Ana Ekrana Ekle sayfası |
| `worker/vakit.js`, `ayet.js` | Diyanet vakitleri (iki kaynak) ve ayet servisi (`api.alquran.cloud`: Arapça ve okunuş, `quranenc.com`: meal ve tefsir); dışarıya yalnız yer/ayet numarası gider |
| `worker/okunus.js` | Bilimsel çeviriyazıyı Türkçe okunuşa çevirir; kaynağın yazım hataları `DUZELT` listesinde |
| `worker/tefsir.js` | Surelerin iniş sırası ve dönemi, kısa surelerin iniş sebebi ve özeti |
| `worker/steps.js` | Ev işi bilgisi (hangi işin devamı ne, ne zaman), aynı işi tanıma, evet/hayır anlama |
| `worker/brain.js` | Akıllı Takip'in hesabı: geçmiş, sıra ve düzen bulma, uygun saat. Ağ ve Telegram bilmez |
| `worker/follow.js` | Akıllı Takip'in Telegram tarafı; `ReminderHub.prototype`'a eklenir |
| `worker/telegram.js`, `ai.js` | Bot API ve mesaj biçimleri; Workers AI (Whisper, yedek çözümleme) |
| `wrangler.jsonc` | Üretim: assets + DO + AI + rate limit. `wrangler.dev.jsonc` yerel (AI'sız) |

## Yerel veri

IndexedDB `gun-payi` v1, store `local`, anahtar `state`:

```
{ schema: 2, revision, onboarded, prefs, items, notes, reviews, sync: { cursor } }
```

- **Plan:** `id, title, kind, date ('' = Yapılacaklar), time, endTime, repeat (none|daily|weekly|monthly|yearly), interval (her N), monthDay (kısa ayda kırpılan 29-31), weekdays, until, reminders, nag, snooze, icon, status, exceptions{origin: {status,date,time,snooze,doneOn}}, note`.
- **Hatırlatma değeri:** sayı = dakika (kesirli = saniye); `"M1"`, `"M1+4320"` = takvim ayı + dakika. `null` = saatli planda varsayılan, saatsiz planda yok. Saatsiz planın saati `prefs.allDayTime`.
- **Erteleme:** `{until, at, for}`; tek seferlik planda `snooze`, tekrarlıda `exceptions[origin].snooze`. `for` o günkü tarih+saattir, plan taşınırsa erteleme geçersizleşir. `until` ≥ plan saati ise plan o ana taşınmış sayılır (saat ve tekrarlar oradan). Daha erkense yalnız `until`'e kadarki hatırlatmalar susar.
- **Namaz vakitleri:** `prefs.prayer {on, il, ilce, vakits{imsak|gunes|ogle|ikindi|aksam|yatsi: {on, rem[dk], ayet}}}`. Vakit saatleri telefonda `localStorage['gp-vakit']` (çevrimdışı gösterim), yedeğe girmez.
- **Eski faturalar:** 6.0 ile plandan kalkar; `old-bills` ve `photo:*` anahtarlarında 30 gün durur, sonra silinir.
- Tekrarlayan planda tek günlük değişiklik `exceptions` içinde tutulur. Bitiş saati başlangıçtan küçükse ertesi güne taşar (16:00–01:00 vardiya).
- `prefs`: `name, timeZone, reminderDefaults, allDayTime, plannerMode, digest{on,time}, reviewDay, color, mode, prayer, assist`.
- **Akıllı Takip ayarı:** `prefs.assist {on, work: {<gün 0-6>: {from, to}} | null, awake: {from, to} | null}`; her günün çalışma saati ayrıdır, olmayan gün izindir. `awake: null` saatleri kendisi bulsun demektir. Ayet ayarı `prefs.prayer.verse {okunus, meal, arapca, tefsir, duzen: ayet|toplu, sureler, adet, kaynak: kisa|secme}`.
- Telegram bağlantı anahtarı `localStorage['gp-link']` içindedir, yedeğe girmez.

## Senkron protokolü

1. Uygulama `POST /api/sync {proto: 7, cursor, items, prefs}` gönderir. `proto` göndermeyen çok eski önbellek 5.7 alanlarını, 5'ten küçük olan namaz vakti ayarını silerdi; böyle bir durumda istek reddedilir (`proto: 5` kabul edilir, sunucudaki `assist` ve `prayer.verse` korunur; `proto: 6`da yalnız `verse.tefsir` ve `verse.kaynak` korunur) ve "Gün Payı güncellendi" uyarısı çıkar. Gelen faturalar yok sayılır.
2. Sunucuda `cursor`'dan yeni olay varsa (Telegram/Kısayol ekledi, tamamlandı…) yalnız olayları döner; uygulama uygular, cursor'u ilerletir, tekrar gönderir.
3. Olay kalmayınca sunucu plan aynasını değiştirir, alarmı yeniden kurar.

Senkron yalnız açılışta, değişiklikten 1,5 sn sonra ve uygulama öne gelince (en fazla 20 sn'de bir) çalışır. Arka planda zamanlayıcı yoktur.

## Telegram

- Tek varsayılan bot (`BOT_TOKEN` secret). Bağlanma: `POST /api/link/start` → `{code, secret}` → `t.me/<bot>?start=<code>` → kullanıcı Başlat → webhook kodu `chat:<id>`'ye bağlar → uygulama `link/check` ile `chatId` alır. Anahtar `chatId.secret`, sunucuda yalnız SHA-256 özeti tutulur.
- Webhook gizli başlığı tokendan türetilir; yalnız özel sohbet ve `from.id === chat.id` kabul edilir; `update_id` tekrarları atlanır.
- Serbest metin/ses düğmeli **taslak** olur (`drafts`, 24 saat); `x:<id>:<işlem>` geri çağrıları gün/saat/hatırlatma/tekrarı düzenler, **Ekle** plana yazar. Taslak açıkken yalnız zaman içeren mesaj taslağı düzeltir.
- Hatırlatma mesajı sadedir: emoji, iş, planın saati (başka günse gün etiketi). Not: başta `Not`/`Not al`/`Not olarak ekle` ya da sonda `not olarak ekle`, metin olduğu gibi saklanır. Göreli saat (`N dakika/saat sonra`) o anın üstüne eklenir.
- Sürpriz zaman: "bu hafta hatırlat" gibi cümlede `parse` planla birlikte `surprise` döner; zaman `pickSlot` ile o anki planlara göre seçilir (sunucuda `s.cal.items`, uygulamada yerel planlar). Taslak `surprise` taşır; Ekle, Kısayol ve uygulama planla birlikte not olayı da yazar.
- Çözümleme: önce `parse.js`; başlıkta anlaşılmayan zaman kelimesi kalırsa Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, JSON şeması) yedeği. Saatsiz metin Yapılacaklar'a, `not:` ile başlayan nota gider.
- Sesli mesaj: `getFile` → Whisper (`@cf/openai/whisper-large-v3-turbo`, `tr`) → aynı yol.
- Komutlar: `/bugun`, `/yarin`, `/hafta`, `/tamam N`, `/not`, `/duraklat`, `/devam`. Hatırlatmada **Tamamlandı** ve **Ertele**.
- Ertele: menü açılır açılmaz sohbet süre bekler (`snoozeAwait`, 15 dk). Menü açık değilken de yalnız süre yazılırsa son hatırlatma, yanıtlanan mesaj varsa o ertelenir. Öncelik: yanıtlanan hatırlatma, en son açılan menü (Ertele / taslak menüsü), açık taslak, son hatırlatma. Süre her zaman basılan ya da yazılan andan sayılır (`parseUntil`).
- Tekrar hatırlatma (`item.nag = {every, times}`): plan anında (ertelendiyse ertelenen anda) ve sonrasında. Alarm aynı gerçekleşmede gecikenlerden yalnız sonuncusunu gönderir; yenisi ulaşınca önceki mesajı siler (`msgs` türü `r`).
- Hatırlatma mesajının son satırı aynı gerçekleşmenin sonraki hatırlatma saatleridir (`upcoming`: `jobsFor`, 60 gün, gönderilmemiş, şu andan sonra). Uygulamadan gelen saat, hatırlatma, tekrar ya da erteleme değişikliği canlı kartları yeniden yazar.
- Alarm: `jobsFor` en yakın işi bulur, `storage.setAlarm`. Gönderilen iş kimlikleri 3 gün tutulur; başarısız gönderim 3 denemeden sonra bırakılır.

## Namaz vakitleri

- Ayar senkronla gider (`prefs.prayer`). `chat:<id>` örneği vakitleri `vakit:<yer>` adlı ortak örnekten alır; o da kaynağa haftada bir gider, bozuk satırı (altı artan saat değilse) atar, eski veriyi yedek tutar.
- `prayerJobs` gönderilecek işleri üretir (`v:<gün>:<vakit>:<dk>`), alarm planlarla aynı alarmdır. Planlardan tamamen ayrıdır: günlük listeye, özete ve sıradaki planlara karışmaz.
- Ayet, vaktin son hatırlatmasıyla gelir. Sıradakiler önceden çekilir (`s.ayet.ready`); eksikse yalnız o mesaj ayetsiz gider. Sure seçiliyse kaldığı ayetten sürer, sure bitince sıradakine geçer; seçili değilse `kaynak` havuzu (kısa sureler ya da seçme ayetler) karışık sırayla, tükenene kadar tekrarsız gelir. Yükleme sürerken ayar değişirse yeni ayarla baştan yüklenir. 4096 sınırını aşan metin birden çok mesaja bölünür.

## Akıllı Takip

- Durum `s.brain` içindedir (`KEYS`), sunucudaki o sohbete aittir; `/api/unlink` ve "Öğrendiklerini Unut" siler.
- **Tamamlandı** (düğme, uygulama, `/tamam`, "yaptım" yazmak) `learnDone`'a düşer. Devam sırası: kullanıcının kendi sırası (`sequenceOf`, en az 2 kez), bilinen adım (`steps.js`), en son AI (`aiNext`, yalnız iş başlığı gider, sonuç saklanır).
- `mode: 'ask'` soru sorar (`q:<id>:<işlem>` düğmeleri), `mode: 'plan'` işi kendisi ekler. Sorular planlarla aynı alarmdadır.
- Zaman `timing`: `ask` işte ve uykuda sormaz, iş bitince ya da sabah sorar; 20 saatten çok gecikecekse hiç sormaz. `plan(ms, rest)` işe, uykuya, geç saate denk geleni sabaha atar; bir gün ve sonrasına kalan işte (`rest`) akşam da sayılmaz.
- Düzen `habitsOf`: aynı haftanın günü iki ayrı haftada ya da eşit aralıkla; saatler 120 dakikadan çok dağılmışsa düzen sayılmaz.
- Sınırlar: günde 10 soru, 60 AI çağrısı; üst üste 3 kez yanıtsız kalan ya da kapatılan soru bir daha sorulmaz; yanıtsız soru 20 saat sonra sohbetten kalkar.

## API

| Yol | Kimlik | İşlev |
| --- | --- | --- |
| `GET /api/kur[?koyu=1]` | yok | Ana Ekrana Ekle sayfası (kullanıcı verisi yok) |
| `GET /health` | yok | `{service, version, alarm, bot, ai}` |
| `GET /api/config` | yok | bot ve AI hazır mı |
| `POST /api/link/start`, `/api/link/check` | yok (rate limit) | Telegram bağlantısı |
| `POST /api/sync` | Bearer | olaylar / ayna |
| `GET /api/status` | Bearer | sıradaki hatırlatma, son hata |
| `POST /api/test {delay}` | Bearer | anlık ya da 60 sn sonra deneme |
| `GET /api/vakit?yer=<numara>` | yok (rate limit) | listedeki yerin günlük vakitleri |
| `POST /api/vakit-test {key}` | Bearer | seçilen vaktin deneme mesajı |
| `POST /api/ayet` | Bearer | sıradaki ayet; baştan başlatma |
| `POST /api/akil` | Bearer | Akıllı Takip'in gördüğü; aç/kapat, soruyu kaldır, unut |
| `POST /api/quick` | Bearer | Kısayollar: metin → plan, düz metin yanıt |
| `POST /api/parse` | Bearer | uygulamanın AI yedeği |
| `POST /api/pause`, `/api/unlink` | Bearer | duraklat; bağlantıyı kes (son cihazsa sunucu verisi silinir) |

## iOS notları

- Ana ekran uygulamasında mikrofon izni her soğuk açılışta tekrar sorulabilir (WebKit hatası 327237). Uygulama adresi hiç değiştirmez (hash/pushState yok), böylece oturum içinde tekrar sorulmaz. Klavyedeki dikte düğmesi izin sormaz; Kısayol widget'ı Siri dikte kullanır.
- Titreşim: iOS 18+ gizli `switch` etiketi; Android'de `navigator.vibrate`.
- Tasarım 375×667 (iPhone SE 2) ölçüsünde denendi; safe-area ve reduced-motion gözetilir.
