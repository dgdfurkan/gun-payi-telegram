// Vakit hatırlatmasıyla gelen ayet. Arapçası, okunuşu ve meali her zaman servisten okunur (alquran.cloud);
// burada yalnız karışık seçimde hangi ayetlerin geleceği yazar. O liste, mealde önceki ya da sonraki ayete
// taşmayan ayetlerden oluşur. Besmeleyle başladığı için Tevbe suresinden seçme ayet yoktur.
import { esc } from './telegram.js';
import { sureOf } from '../web/js/sureler.js';

export const VERSES = (
  '1:2-7 2:45-46 2:110 2:152 2:153 2:155 2:156 2:177 2:186 2:201 2:238 2:255 2:261 2:263 2:269 2:277 2:286 3:8 3:92 3:134 3:139 3:159 3:160 3:185 4:36 ' +
  '4:58 4:86 4:103 4:110 6:54 6:59 6:160 7:23 7:31 7:55 7:56 7:199 7:204 7:205 8:2-4 8:46 10:57 10:62 11:6 11:114 11:115 13:28 14:7 14:34 14:40 14:41 ' +
  '15:98-99 16:18 16:90 16:97 16:125 16:128 17:23 17:24 17:36 17:37 17:78 17:79 17:80 17:82 18:46 18:109 19:96 20:14 20:114 20:130 20:132 21:35 21:83 ' +
  '21:87 21:88 21:107 23:1-2 23:118 24:35 24:56 25:63 25:74 27:19 27:62 28:24 28:56 29:45 29:69 30:17-18 30:21 31:17 31:18 33:21 33:35 33:41-42 33:56 ' +
  '33:70-71 35:15 35:34 39:9 39:10 39:53 40:44 40:60 41:34 42:19 42:43 49:10 49:12 49:13 50:16 51:56 51:58 53:39 55:60 57:4 58:11 59:18 59:22 59:23 59:24 ' +
  '62:10 63:9 64:11 67:2 67:15 76:25-26 87:14-15 89:27-30 91:9 93:1-5 94:1-8 95:4-6 97:1-5 98:5 99:7-8 103:1-3 105:1-5 106:1-4 107:1-7 108:1-3 109:1-6 ' +
  '110:1-3 112:1-4 113:1-5 114:1-6'
).split(' ');

// Servisteki Fatiha 1 metniyle harf harf aynı. Hareke sırası bozulmasın diye kod noktalarıyla yazılır.
export const BESMELE = '\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650';
const sameText = (a, b) => a.normalize('NFC') === b.normalize('NFC');
export const BESMELE_OKU = 'Bismillâhirrahmânirrahîm';
const BESMELE_TR = 'Rahman ve Rahim olan Allah’ın adıyla';
export const readRef = ref => { const [s, a, b] = ref.split(/[:-]/).map(Number); return { sure: s, from: a, to: b || a }; };

// Bilimsel çeviriyazıyı Türkçede alışılmış okunuşa çevirir:
// "innâ a`ṭaynâke-lkevŝer." → "İnnâ a'taynâkel kevser."
const PLAIN = { ḥ: 'h', ḫ: 'h', ḳ: 'k', ṣ: 's', ŝ: 's', ṭ: 't', ẕ: 'z', ż: 'z', ḍ: 'd', '`': "'" };
const SES = 'aeıioöuüâîû';
export function okunus(raw) {
  const t = String(raw || '').normalize('NFC').toLocaleLowerCase('tr').replace(/[ḥḫḳṣŝṭẕżḍ`]/g, c => PLAIN[c]).trim()
    .replace(/yâ-sîn/g, 'yâsîn').replace(/tâ-hâ/g, 'tâhâ')
    .replace(/-(?=ll[âa]h|sm[eiü]|bn[eiüâ])/g, '')                          // hüve-llâhü → hüvellâhü
    .replace(new RegExp(`-([^${SES}\\s'-])(?=[^${SES}\\s])`, 'g'), '$1 ')     // rabbi-l'âlemîn → rabbil 'âlemîn
    .replace(/-/g, ' ')
    .replace(/(^|\s)'+/g, '$1').replace(/'+(?=[\s.]|$)/g, '')                // baştaki ve sondaki kesme okunmaz
    .replace(/(^|\s)allâh/g, '$1Allâh').replace(/\s+/g, ' ');
  return t.replace(/(^|\.\s*)(\p{Ll})/gu, (m, a, b) => a + b.toLocaleUpperCase('tr'));
}

// Karışık seçimde hazır liste, sure seçildiyse sıradaki ayetler.
const EDITIONS = ['quran-simple', 'tr.transliteration', 'tr.diyanet'];
async function ask(sure, from, n) {
  const res = await fetch(`https://api.alquran.cloud/v1/surah/${sure}/editions/${EDITIONS.join(',')}?offset=${from - 1}&limit=${n}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error(`ayet ${res.status}`);
  return res.json();
}
export async function fetchVerse(ref) {
  const { sure, from, to } = readRef(ref);
  return readVerse(ref, await ask(sure, from, to - from + 1));
}
// Kısa sure bölünmez; uzun surede her mesajda `adet` ayet gelir. Diyanet'in birlikte çevirdiği ayetler
// ayrılmaz (en çok 12 ayettir), çok uzun ayetlerde mesaj erken biter.
export const SHORT_SURE = 8;
const ROOM = 3300;
export async function fetchChunk(sure, from, adet) {
  const total = sureOf(sure).ayet, want = total <= SHORT_SURE ? total - from + 1 : adet;
  const n = Math.min(want + 12, total - from + 1);
  const all = readVerse(`${sure}:${from}-${from + n - 1}`, await ask(sure, from, n)).ayet;
  let end = 0, size = 0;
  while (end < all.length && (end < want || all[end].tr === all[end - 1].tr)) {
    size += all[end].oku.length + (all[end].tr === all[end - 1]?.tr ? 0 : all[end].tr.length);
    if (end && size > ROOM && all[end].tr !== all[end - 1].tr) break;
    end++;
  }
  const to = from + end - 1;
  return { ref: `${sure}:${from}${to > from ? `-${to}` : ''}`, ayet: all.slice(0, end) };
}
// → { ref, ayet: [{ no, ar, oku, tr }] }. Eksik ya da beklenmedik yanıt ayet sayılmaz.
export function readVerse(ref, body) {
  const { sure, from, to } = readRef(ref), n = to - from + 1;
  const [ar, oku, tr] = EDITIONS.map(id => body?.data?.find(d => d.edition?.identifier === id && d.number === sure)?.ayahs);
  const ayet = [];
  for (let i = 0; i < n; i++) {
    const no = from + i, row = [ar?.[i], oku?.[i], tr?.[i]];
    let [a, o, t] = row.map(x => String(x?.text || '').trim().replace(/\s+/g, ' '));
    if (row.some(x => x?.numberInSurah !== no) || !/[\u0621-\u064a]/.test(a) || !o || !t) throw Error(`ayet eksik: ${ref}`);
    // Servis, sure başındaki besmeleyi ilk ayetin Arapçasına ekler; besmele mesajda zaten en üstte.
    if (no === 1 && sure !== 1 && sure !== 9) {
      if (!sameText(a.slice(0, BESMELE.length + 1), BESMELE + ' ')) throw Error(`besmele beklenen yerde değil: ${ref}`);
      a = a.slice(BESMELE.length).trim();
    }
    ayet.push({ no, ar: a, oku: sure === 1 && no === 1 ? `${BESMELE_OKU}.` : okunus(o), tr: t });
  }
  return { ref, ayet };
}
// "Kevser Suresi", "Yâsîn Suresi, 13-15. Ayetler"
export function verseTitle(ref) {
  const { sure, from, to } = readRef(ref), s = sureOf(sure);
  const whole = (from === 1 || (sure === 1 && from === 2)) && to === s.ayet;
  return `${s.ad} Suresi${whole ? '' : `, ${from === to ? `${from}. Ayet` : `${from}-${to}. Ayetler`}`}`;
}
// set: { okunus, meal, arapca, duzen: 'ayet' | 'toplu' }. Paragraflar ayrı döner; uzun mesaj paragraftan bölünür.
export function verseBlock(v, set) {
  const { sure, from } = readRef(v.ref), out = [`📖 <b>${esc(verseTitle(v.ref))}</b>`];
  // Birlikte çevrilen ayetlerin meali bir kez yazılır.
  const groups = [];
  for (const a of v.ayet) { const g = groups.at(-1); if (g && g.tr === a.tr) g.list.push(a); else groups.push({ tr: a.tr, list: [a] }); }
  const num = (g, multi = '') => `<b>${g.list.length > 1 ? `${g.list[0].no}-${g.list.at(-1).no}` : g.list[0].no}.</b>${multi} `;
  // Fatiha'da besmele birinci ayettir; Tevbe besmeleyle başlamaz.
  const basmala = !(from === 1 && (sure === 1 || sure === 9));
  if (set.duzen === 'toplu') {
    const part = (title, first, lines) => out.push(`<b>${title}</b>\n${[...(basmala ? [first] : []), ...lines].join('\n')}`);
    if (set.arapca) part('Arapçası', BESMELE, v.ayet.map(a => `<b>${a.no}.</b> ${esc(a.ar)}`));
    if (set.okunus) part('Okunuşu', BESMELE_OKU, v.ayet.map(a => `<b>${a.no}.</b> ${esc(a.oku)}`));
    if (set.meal) part('Türkçesi', BESMELE_TR, groups.map(g => `${num(g)}${esc(g.tr)}`));
    return out;
  }
  if (basmala) out.push([set.arapca && BESMELE, set.okunus && BESMELE_OKU, set.meal && `<i>${BESMELE_TR}</i>`].filter(Boolean).join('\n'));
  for (const g of groups) {
    const lines = g.list.flatMap(a => {
      const own = [set.arapca && esc(a.ar), set.okunus && esc(a.oku)].filter(Boolean);
      return own.map((x, i) => (i ? x : `<b>${a.no}.</b> ${x}`));
    });
    if (set.meal) lines.push(lines.length ? `<i>${esc(g.tr)}</i>` : `${num(g)}${esc(g.tr)}`);
    out.push(lines.join('\n'));
  }
  return out;
}
// Telegram bir mesajda en çok 4096 karakter alır; etiketler satır içinde kapandığı için satırdan bölmek güvenlidir.
export function packMessages(blocks, max = 3900) {
  const out = [];
  let cur = '';
  const put = (text, sep) => {
    if (cur && cur.length + sep.length + text.length > max) { out.push(cur); cur = ''; }
    cur += (cur ? sep : '') + text;
  };
  for (const b of blocks) {
    if (b.length <= max) put(b, '\n\n');
    else b.split('\n').forEach((line, i) => put(line, i ? '\n' : '\n\n'));
  }
  if (cur) out.push(cur);
  return out;
}
// Karışık sıra; hepsi gelmeden aynı ayet yeniden gelmez.
export function shuffled(list = VERSES) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
