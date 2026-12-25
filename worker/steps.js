// Akıllı Takip'in baştan bildikleri: hangi işin ardından ne gelir. Listede olmayan iş için AI'a sorulur,
// kullanıcının kendi düzeni ise brain.js içinde öğrenilir.
import { normText } from '../web/js/parse.js';

const FOLD = { ı: 'i', ş: 's', ç: 'c', ğ: 'g', ö: 'o', ü: 'u', â: 'a', î: 'i', û: 'u' };
// "Çamaşırları Makineden al!" → "camasirlari makineden al". Kalıplar bu sade hâl üzerinde çalışır.
export const fold = t => normText(t).toLocaleLowerCase('tr').replace(/[ışçğöüâîû]/g, c => FOLD[c]).replace(/[^a-z0-9]+/g, ' ').trim();

// next.after: dakika. mode 'ask': yapıldı mı diye sorar; 'plan': uygun zamana kendisi ekler.
// urgent: uyku ve iş saatine bakmadan sorulur (ocak, fırın, su). next yoksa iş orada biter.
const STEPS = [
  { id: 'camasir.katla', re: /\bcamasir\w*\b.*\b(katla|topla|dur|diz|kaldir|yerlestir)\b|\bcamasir\w*\b.*\bipten\b/ },
  { id: 'camasir.as', re: /\bcamasir\w*\b.*\b(as|ser)\b/, next: { to: 'camasir.katla', after: 1440, mode: 'plan', title: 'Çamaşırları topla, katla, dolaba diz', why: 'Kurumuş olur' } },
  { id: 'camasir.al', re: /\bcamasir\w*\b.*\b(makineden|makinesinden|makinadan)\b.*\b(al|cikar)\b|\bmakinede(n|ki)\b.*\bcamasir\w*\b.*\b(al|cikar)\b|\bcamasir makinesini bosalt\b|\bcamasirlari (al|cikar)\b/, habit: 'çamaşır yıkıyorsun', next: { to: 'camasir.as', after: 30, ask: 'Çamaşırları astın mı?', title: 'Çamaşırları as' } },
  { id: 'camasir.kurut', re: /\bkurutma\w*\b.*\b(at|koy|calistir|baslat)\b/, next: { to: 'camasir.katla', after: 90, ask: 'Kurutma makinesindekileri çıkarıp katladın mı?', title: 'Kurutma makinesindekileri katla' } },
  { id: 'camasir.yika', re: /\b(camasir|nevresim|carsaf)\w*\b.*\b(yika|makineye (at|koy|doldur))\b|\bcamasir makine\w*\b.*\b(calistir|baslat|doldur|kur)\b/, not: /\belde\b/, habit: 'çamaşır yıkıyorsun', next: { to: 'camasir.as', after: 75, ask: 'Çamaşırları makineden alıp astın mı?', title: 'Çamaşırları makineden al, as' } },
  { id: 'utu', re: /\butu\w*\b.*\byap\b|\butule\b/, next: { to: 'utu.fis', after: 5, urgent: true, ask: 'Ütünün fişini çektin mi?', title: 'Ütünün fişini çek' } },
  { id: 'bulasik.bosalt', re: /\bbulasik\w*\b.*\b(bosalt|makineden (al|cikar)|yerlestir)\b/, not: /\bmakineye\b/ },
  { id: 'bulasik.yika', re: /\bbulasik makine\w*\b.*\b(calistir|baslat|doldur|kur)\b|\bbulasik\w*\b.*\bmakineye\b.*\b(at|koy|diz|doldur|yerlestir)\b/, next: { to: 'bulasik.bosalt', after: 150, ask: 'Bulaşık makinesini boşalttın mı?', title: 'Bulaşık makinesini boşalt' } },
  { id: 'firin', re: /\bfirina\b.*\b(koy|at|ver|sur)\b/, next: { to: 'firin.kapat', after: 35, urgent: true, ask: 'Fırındakini çıkarıp fırını kapattın mı?', title: 'Fırını kapat' } },
  { id: 'ocak', re: /\bocaga\b.*\bkoy\b|\bocagi\b.*\b(ac|yak)\b/, next: { to: 'ocak.kapat', after: 30, urgent: true, ask: 'Ocağı kapattın mı?', title: 'Ocağı kapat' } },
  { id: 'buzluk', re: /\b(buzluktan|dondurucudan)\b.*\b(cikar|al|indir)\b/, next: { to: 'buzluk.kaldir', after: 240, ask: 'Çözüleni pişirdin ya da buzdolabına kaldırdın mı?', title: 'Çözüleni pişir ya da buzdolabına kaldır' } },
  { id: 'yogurt', re: /\byogurt\w*\b.*\bmayala\b/, next: { to: 'yogurt.kaldir', after: 300, ask: 'Yoğurdu buzdolabına kaldırdın mı?', title: 'Yoğurdu buzdolabına kaldır' } },
  { id: 'hamur', re: /\bhamur\w*\b.*\b(yogur|mayala|dinlendir)\b/, next: { to: 'hamur.pisir', after: 60, ask: 'Hamuru pişirdin mi?', title: 'Hamuru pişir' } },
  { id: 'sarj', re: /\bsarja\b.*\b(tak|koy|at)\b/, next: { to: 'sarj.cikar', after: 120, ask: 'Şarjdan çıkardın mı?', title: 'Şarjdan çıkar' } },
  { id: 'su', re: /\b(hortum|fiskiye|sulama|musluk|muslug)\w*\b.*\bac\b/, next: { to: 'su.kapat', after: 30, urgent: true, ask: 'Suyu kapattın mı?', title: 'Suyu kapat' } },
  { id: 'isitici', re: /\b(isitici|soba|klima)\w*\b.*\b(ac|yak|calistir)\b/, next: { to: 'isitici.kapat', after: 180, ask: 'Kapattın mı?', title: 'Isıtıcıyı ya da klimayı kapat' } },
  { id: 'kargo.ver', re: /\bkargo\w*\b.*\b(ver|gonder|yolla|birak|teslim et)\b/, next: { to: 'kargo.ulasti', after: 4320, ask: 'Gönderdiğin kargo yerine ulaştı mı?', title: 'Kargonun ulaştığına bak' } },
  { id: 'siparis', re: /\bsiparis\w*\b.*\b(ver|et)\b/, not: /\b(yemek|pizza|doner|kebap|su|damacana)\b/, next: { to: 'siparis.geldi', after: 4320, ask: 'Siparişin geldi mi?', title: 'Siparişin gelip gelmediğine bak' } },
  { id: 'odunc.ver', re: /\bodunc\b.*\bver\b/, next: { to: 'odunc.geri', after: 20160, ask: 'Ödünç verdiğini geri aldın mı?', title: 'Ödünç verdiğini geri iste' } },
  { id: 'odunc.al', re: /\bodunc\b.*\bal\b/, next: { to: 'odunc.iade', after: 20160, ask: 'Ödünç aldığını geri verdin mi?', title: 'Ödünç aldığını geri ver' } },
  { id: 'tahlil', re: /\b(tahlil\w*|kan|idrar)\b.*\b(ver|yaptir)\b/, next: { to: 'tahlil.sonuc', after: 1440, ask: 'Tahlil sonuçların çıktı mı?', title: 'Tahlil sonuçlarına bak' } },
  { id: 'basvuru', re: /\bbasvur(u|usu|usunu|uyu)?( yap)?$/, next: { to: 'basvuru.yanit', after: 10080, ask: 'Başvurundan haber geldi mi?', title: 'Başvurunun durumuna bak' } },
  { id: 'randevu', re: /\brandevu\w*\b.*\bal\b/, next: { to: 'randevu.ekle', after: 5, ask: 'Randevunun gününü plana ekledin mi?', title: 'Randevuyu plana ekle', hint: 'Eklemediysen buraya yazman yeter: “12 Ocak 14:30 diş randevusu”' } },
];
const byId = new Map(STEPS.map(s => [s.id, s]));
export const stepById = id => byId.get(id) || null;
export const stepCount = STEPS.filter(s => s.next).length;
export function stepOf(folded) {
  return STEPS.find(s => s.re.test(folded) && !s.not?.test(folded)) || null;
}

// --- Aynı iş mi? -----------------------------------------------------------
const SKIP = new Set(['ve', 'ile', 'bir', 'icin', 'da', 'de', 'bu', 'bana', 'sana', 'hemen', 'biraz', 'yine', 'tekrar']);
const words = f => { const all = f.split(' ').filter(w => w.length > 1 || /\d/.test(w)), kept = all.filter(w => !SKIP.has(w)); return kept.length ? kept : all; };
// Ek farkı aynı sayılır: "kumunu" ile "kumu", "ekmek" ile "ekmeği". "Babaannemi" ile "babamı" ayrıdır.
function near(a, b) {
  if (a === b) return true;
  let p = 0;
  while (p < a.length && a[p] === b[p]) p++;
  return p >= 3 && p >= Math.min(a.length, b.length) - 2 && p >= 0.55 * Math.max(a.length, b.length);
}
export function sameWords(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length || !near(x.at(-1), y.at(-1))) return false; // iş, son kelimedeki fiildir
  const rest = [...y];
  let hit = 0;
  for (const w of x) { const i = rest.findIndex(v => near(w, v)); if (i >= 0) { rest.splice(i, 1); hit++; } }
  return (2 * hit) / (x.length + y.length) >= 0.75;
}
// Bilinen işler '#kimlik', diğerleri sade metniyle anılır. known: daha önce görülen anahtarlar
export function taskKey(title, known = []) {
  const f = fold(title), step = stepOf(f);
  if (step) return '#' + step.id;
  const key = f.slice(0, 80).trim();
  return known.find(k => k === key) || known.find(k => k[0] !== '#' && sameWords(k, key)) || key;
}

// "Çamaşırları astım" → "Çamaşırları as". Birinci tekil geçmiş zaman değilse ''.
export function reported(text) {
  const t = normText(text).trim().replace(/[.!…]+$/, '').replace(/\s+/g, ' ');
  if (/\?|m[ae]d[ıi]m$/iu.test(t)) return ''; // soru ya da olumsuz
  const m = t.match(/^(.*?)(\p{L}{2,}?)[dt][ıiuü]m$/iu);
  if (!m || t.split(' ').length > 8) return '';
  const body = (m[1] + m[2]).replace(/^(?:tamam|evet|az önce|şimdi|demin|bugün)[,\s]+/iu, '');
  return body ? body[0].toLocaleUpperCase('tr') + body.slice(1) : '';
}
// Açık bir soruya sohbetten verilen yanıt: 'y', 'n' ya da ''
export function yesNo(text) {
  const f = fold(text);
  if (f.split(' ').length > 4) return '';
  if (/^(hayir|yok|olmadi|yapmadim|henuz|daha degil|unuttum)\b/.test(f) || /\b(m[ae]d[iu]m|degil)$/.test(f)) return 'n';
  return /^(evet|e+ evet|tabii?|tamam|oldu|yaptim|hallettim|bitti|aynen)\b/.test(f) ? 'y' : '';
}
