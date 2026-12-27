# Gün Payı

iPhone'da uygulama gibi çalışan kişisel ajanda (PWA). Gününü planla, söyle eklensin, saatinde Telegram'dan hatırlatsın.

- **Söyle, eklensin:** "Her cuma 12'de babaannemi ara, 10 ve 15 dk önce hatırlat" yazman ya da söylemen yeter. Gün, saat, tekrar ve hatırlatma cümleden çıkarılır, kaydetmeden önce dokunup düzeltilebilir.
- **Telegram hatırlatması:** Uygulama kapalıyken de gelir, Mi Band gibi saatlere Telegram bildirimi olarak ulaşır. Bota yazarak ya da sesli mesajla da plan eklenir.
- **Akıllı Takip:** "Çamaşırları makineden al" işini bitirince biraz sonra "Çamaşırları astın mı?" diye sorar; Evet dersen kuruyunca katlamayı kendisi hatırlatır. Düzenli yaptığın işleri ve kendi sıranı zamanla öğrenir, çalışma ve uyku saatine denk getirmez.
- **Namaz vakitleri (isteğe bağlı):** İlini ve ilçeni seç, her vakit için girince ya da kaç dakika önce hatırlatacağını belirle. İstersen yanında besmeleyle başlayan ayetler gelir: okunuşu ve Türkçesi, birinci ayetten başlayıp her biri kendi satırında. Kendi surelerini seçersen sırayla ilerler; Kısa Tefsir'i açarsan ne zaman indiği ve ne anlattığı da yazar.
- **Zamanı sana bırak:** "Kedinin kumunu değiştir, bu hafta hatırlat" dersen sakin bir gün ve boş bir saat seçilir, iş ayrıca notlara yazılır.
- **Ana ekran widget'ı:** iOS Kısayollar widget'ıyla uygulamayı açmadan sesle ekleme.
- **Veriler telefonda:** Hesap yok. Sunucuya yalnız hatırlatma için planların kopyası gider.

Uygulama ve API aynı Cloudflare Worker'da, aynı adreste çalışır: <https://gun-payi-telegram.frkngndz60.workers.dev>

## Bir kerelik kurulum

1. Telegram'da **@BotFather** → `/newbot` ile bir bot aç, tokenı al.
2. Cloudflare → **Workers & Pages → gun-payi-telegram → Settings → Variables and Secrets → Add**: tür **Secret**, ad `BOT_TOKEN`, değer bot tokenı. Kaydet.
3. Yayın: `main`'e push'tan sonra `npx wrangler deploy` (Cloudflare push'ta kendiliğinden derlemiyor).

Webhook, bot komutları ve Workers AI ayrıca ayar istemez. Webhook ilk "Telegram'a Bağlan" dokunuşunda kendiliğinden kurulur.

## Telefonda

1. Eski uygulamada **Ayarlar → Yedeği Kopyala**.
2. Safari'de yukarıdaki adresi aç → **Paylaş → Ana Ekrana Ekle**.
3. Yeni uygulamada **Eski Uygulamadan Yedeğim Var** → yapıştır.
4. **Telegram'a Bağlan** → Telegram açılır → **Başlat**. Token ya da ID girilmez.
5. İstersen **Ayarlar → Ana Ekrandan Ekle** adımlarıyla sesli ekleme kısayolunu kur.

## Geliştirme

```bash
npm ci
npm run dev      # http://localhost:8787 (Workers AI yerelde kapalı)
npm test         # çözümleyici, uygulama ve Worker testleri
npm run check    # sözdizimi
```

Derleme adımı yok: `web/` olduğu gibi sunulur, `worker/` aynı dosyaları (çekirdek ve çözümleyici) içe aktarır. Ayrıntılar [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), son durum [docs/HANDOFF.md](docs/HANDOFF.md).
