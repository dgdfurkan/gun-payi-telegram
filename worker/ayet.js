// Vakit hatırlatmasıyla gelen ayet. Arapçası ve okunuşu alquran.cloud'dan, meali ve ayet tefsiri QuranEnc.com'dan
// okunur. İkisi de her ayeti tek tek verir; numara ile yazı bu yüzden hiç kaymaz. Dışarıya yalnız sure ve ayet
// numarası gider. Meal ve tefsir metni olduğu gibi yazılır (QuranEnc koşulu), kaynağı Ayet Ayarları'nda yazar.
import { esc } from './telegram.js';
import { okunus } from './okunus.js';
import { KISA, tefsirBlock } from './tefsir.js';
import { sureOf } from '../web/js/sureler.js';

// "Kısa Sureler": birinci ayetten başlayıp bütün gelir.
export const SHORTS = Object.keys(KISA).map(no => `${no}:1-${sureOf(no).ayet}`);
// "Seçme Ayetler": anlamı tek başına anlaşılan ayetler. Besmeleyle başladığı için Tevbe suresinden ayet yoktur.
export const VERSES = (
  '2:45-46 2:110 2:152 2:153 2:155 2:156 2:177 2:186 2:201 2:238 2:255 2:261 2:263 2:269 2:277 2:286 3:8 3:92 3:134 3:139 3:159 3:160 3:185 4:36 4:58 ' +
  '4:86 4:103 4:110 6:54 6:59 6:160 7:23 7:31 7:55 7:56 7:199 7:204 7:205 8:2-4 8:46 10:57 10:62 11:6 11:114 11:115 13:28 14:7 14:34 14:40 14:41 15:98-99 ' +
  '16:18 16:90 16:97 16:125 16:128 17:23 17:24 17:36 17:37 17:78 17:79 17:80 17:82 18:46 18:109 19:96 20:14 20:114 20:130 20:132 21:35 21:83 21:87 21:88 ' +
  '21:107 23:1-2 23:118 24:35 24:56 25:63 25:74 27:19 27:62 28:24 28:56 29:45 29:69 30:17-18 30:21 31:17 31:18 33:21 33:35 33:41-42 33:56 33:70-71 35:15 ' +
  '35:34 39:9 39:10 39:53 40:44 40:60 41:34 42:19 42:43 49:10 49:12 49:13 50:16 51:56 51:58 53:39 55:60 57:4 58:11 59:18 59:22 59:23 59:24 62:10 63:9 ' +
  '64:11 67:2 67:15 76:25-26 87:14-15 89:27-30 91:9'
).split(' ');

// Servisteki Fatiha 1 metniyle harf harf aynı. Hareke sırası bozulmasın diye kod noktalarıyla yazılır.
export const BESMELE = '\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650';
const sameText = (a, b) => a.normalize('NFC') === b.normalize('NFC');
export const BESMELE_OKU = 'Bismillâhirrahmânirrahîm', BESMELE_TR = 'Rahman ve Rahim olan Allah’ın adıyla';
export const readRef = ref => { const [s, a, b] = ref.split(/[:-]/).map(Number); return { sure: s, from: a, to: b || a }; };

const EDITIONS = ['quran-simple', 'tr.transliteration'], MEAL = 'turkish_rwwad', TEFSIR = 'turkish_mokhtasar';
async function read(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error(`ayet ${res.status}`);
  return res.json();
}
const ask = (sure, from, n) => read(`https://api.alquran.cloud/v1/surah/${sure}/editions/${EDITIONS.join(',')}?offset=${from - 1}&limit=${n}`);
// Seçilen sure birkaç mesaja bölündüğünde her parça için yeniden istenmez.
const recent = new Map();
function enc(key, sure) {
  const url = `https://quranenc.com/api/v1/translation/sura/${key}/${sure}`;
  if (!recent.has(url)) {
    if (recent.size > 3) recent.delete(recent.keys().next().value);
    recent.set(url, read(url).catch(e => { recent.delete(url); throw e; }));
  }
  return recent.get(url);
}
async function fetchRange(sure, from, to) {
  const ref = `${sure}:${from}${to > from ? `-${to}` : ''}`;
  const whole = from === 1 && to === sureOf(sure).ayet && KISA[sure];
  // Tefsir gelmezse ayet yine gelir; meal ya da okunuş eksikse gelmez.
  const [body, meal, tefsir] = await Promise.all([ask(sure, from, to - from + 1), enc(MEAL, sure), whole ? null : enc(TEFSIR, sure).catch(() => null)]);
  return readVerse(ref, body, meal, tefsir);
}
export const fetchVerse = ref => { const { sure, from, to } = readRef(ref); return fetchRange(sure, from, to); };
// Kısa sure bölünmez; uzun surede her mesajda `adet` ayet gelir, çok uzun ayetlerde mesaj erken biter.
export const SHORT_SURE = 11;
const ROOM = 3300;
export async function fetchChunk(sure, from, adet) {
  const total = sureOf(sure).ayet;
  const v = await fetchRange(sure, from, total <= SHORT_SURE ? total : Math.min(from + adet - 1, total));
  let size = 0;
  const cut = v.ayet.findIndex((a, i) => (size += a.oku.length + a.tr.length) > ROOM && i > 0);
  if (cut < 0) return v;
  const to = from + cut - 1;
  return { ref: `${sure}:${from}${to > from ? `-${to}` : ''}`, ayet: v.ayet.slice(0, cut) };
}
// Muhtasar, sure başındaki harflerde yalnız Bakara'nın başına gönderme yapar; onun yerine kısa bilgi yazılır.
const HURUF = /^(\([^)]*\)\s*)?\S.{0,40}bir açıklama Bakara suresinin başında zikredilmiştir\.\s*/;
const HURUF_NOT = 'Bunlar “hurûf-ı mukattaa” denen harflerdir; ne anlama geldiklerini en iyi Allah bilir.';
// → { ref, ayet: [{ no, ar, oku, tr, tef }] }. Eksik ya da beklenmedik yanıt ayet sayılmaz.
export function readVerse(ref, body, meal, tefsir) {
  const { sure, from, to } = readRef(ref), n = to - from + 1;
  const [ar, oku] = EDITIONS.map(id => body?.data?.find(d => d.edition?.identifier === id && d.number === sure)?.ayahs);
  const clean = x => String(x || '').replace(/\s*\[\d+\]/g, '').trim().replace(/\s+/g, ' ');
  const row = (list, no) => clean(list?.result?.find(x => Number(x.sura) === sure && Number(x.aya) === no)?.translation);
  const ayet = [];
  for (let i = 0; i < n; i++) {
    const no = from + i;
    let a = clean(ar?.[i]?.text), o = clean(oku?.[i]?.text), t = row(meal, no);
    if (ar?.[i]?.numberInSurah !== no || oku?.[i]?.numberInSurah !== no || !/[\u0621-\u064a]/.test(a) || !o || !t) throw Error(`ayet eksik: ${ref}`);
    // Servis, sure başındaki besmeleyi ilk ayetin Arapçasına ekler; besmele mesajda zaten en üstte.
    if (no === 1 && sure !== 1 && sure !== 9) {
      if (!sameText(a.slice(0, BESMELE.length + 1), BESMELE + ' ')) throw Error(`besmele beklenen yerde değil: ${ref}`);
      a = a.slice(BESMELE.length).trim();
    }
    const bes = sure === 1 && no === 1;
    ayet.push({ no, ar: a, oku: bes ? `${BESMELE_OKU}.` : okunus(o, a), tr: bes ? `${BESMELE_TR}.` : t, tef: row(tefsir, no).replace(HURUF, `${HURUF_NOT} `).trim() });
  }
  return { ref, ayet };
}
const isWhole = ({ sure, from, to }) => from === 1 && to === sureOf(sure).ayet;
// "Kevser Suresi", "Yâsîn Suresi, 13-15. Ayetler"
export function verseTitle(ref) {
  const r = readRef(ref), { sure, from, to } = r;
  return `${sureOf(sure).ad} Suresi${isWhole(r) ? '' : `, ${from === to ? `${from}. Ayet` : `${from}-${to}. Ayetler`}`}`;
}
// set: { okunus, meal, arapca, tefsir, duzen: 'ayet' | 'toplu' }. Paragraflar ayrı döner; uzun mesaj paragraftan bölünür.
export function verseBlock(v, set) {
  const r = readRef(v.ref), { sure, from } = r, out = [`📖 <b>${esc(verseTitle(v.ref))}</b>`];
  // Tek ayetin numarası başlıkta yazar; besmelenin altında "44." diye durup sıra numarası sanılmasın.
  const num = a => (v.ayet.length > 1 ? `<b>${a.no}.</b> ` : '');
  // Fatiha'da besmele birinci ayettir; Tevbe besmeleyle başlamaz.
  const basmala = !(from === 1 && (sure === 1 || sure === 9));
  if (set.duzen === 'toplu') {
    const part = (title, first, key) => out.push(`<b>${title}</b>${basmala ? `\n${first}\n` : ''}\n${v.ayet.map(a => num(a) + esc(a[key])).join('\n')}`);
    if (set.arapca) part('Arapçası', BESMELE, 'ar');
    if (set.okunus) part('Okunuşu', BESMELE_OKU, 'oku');
    if (set.meal) part('Türkçesi', BESMELE_TR, 'tr');
  } else {
    if (basmala) out.push([set.arapca && BESMELE, set.okunus && BESMELE_OKU, set.meal && `<i>${BESMELE_TR}</i>`].filter(Boolean).join('\n'));
    for (const a of v.ayet) {
      const lines = [set.arapca && esc(a.ar), set.okunus && esc(a.oku)].filter(Boolean);
      if (set.meal) lines.push(lines.length ? `<i>${esc(a.tr)}</i>` : esc(a.tr));
      out.push(num(a) + lines.join('\n'));
    }
  }
  if (set.tefsir) out.push(tefsirBlock(v, sure, isWhole(r)));
  return out;
}
// Telegram bir mesajda en çok 4096 karakter alır; etiketler satır içinde kapandığı için satırdan bölmek güvenlidir.
const QUOTE = '<blockquote>';
export function packMessages(blocks, max = 3900) {
  const out = [];
  let cur = '';
  const put = (text, sep) => {
    if (cur && cur.length + sep.length + text.length > max) { out.push(cur); cur = ''; }
    cur += (cur ? sep : '') + text;
  };
  for (const b of blocks) {
    if (b.length <= max) { put(b, '\n\n'); continue; }
    if (!b.startsWith(QUOTE)) { b.split('\n').forEach((line, i) => put(line, i ? '\n' : '\n\n')); continue; }
    // Alıntı kutusu bölünürse her parça kendi kutusunda kalır.
    let part = '';
    const close = () => { put(`${QUOTE}${part.trim()}</blockquote>`, '\n\n'); part = ''; };
    for (const line of b.slice(QUOTE.length, -13).split('\n')) {
      if (part && part.length + line.length + 30 > max) close();
      part += (part ? '\n' : '') + line;
    }
    close();
  }
  if (cur) out.push(cur);
  return out;
}
// Karışık sıra; hepsi gelmeden aynı ayet yeniden gelmez.
export function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
