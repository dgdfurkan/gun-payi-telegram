// Vakit hatırlatmasıyla gelen ayet. Arapça metin ve Türkçe meal her zaman servisten okunur (alquran.cloud);
// burada yalnız hangi ayetlerin geleceği yazar. Liste, mealde önceki ya da sonraki ayete taşmayan bütün ayetlerdir.
// Her ayet besmeleyle başladığı için Tevbe suresinden ayet yoktur.
import { esc } from './telegram.js';

export const VERSES = (
  '1:2-7 2:45-46 2:110 2:152 2:153 2:155 2:156 2:177 2:186 2:201 2:238 2:255 2:261 2:263 2:269 2:277 2:286 3:8 3:92 3:134 3:139 3:159 3:160 3:185 4:36 ' +
  '4:58 4:86 4:103 4:110 6:54 6:59 6:160 7:23 7:31 7:55 7:56 7:199 7:204 7:205 8:2-4 8:46 10:57 10:62 11:6 11:114 11:115 13:28 14:7 14:34 14:40 14:41 ' +
  '15:98-99 16:18 16:90 16:97 16:125 16:128 17:23 17:24 17:36 17:37 17:78 17:79 17:80 17:82 18:46 18:109 19:96 20:14 20:114 20:130 20:132 21:35 21:83 ' +
  '21:87 21:88 21:107 23:1-2 23:118 24:35 24:56 25:63 25:74 27:19 27:62 28:24 28:56 29:45 29:69 30:17-18 30:21 31:17 31:18 33:21 33:35 33:41-42 33:56 ' +
  '33:70-71 35:15 35:34 39:9 39:10 39:53 40:44 40:60 41:34 42:19 42:43 49:10 49:12 49:13 50:16 51:56 51:58 53:39 55:60 57:4 58:11 59:18 59:22 59:23 59:24 ' +
  '62:10 63:9 64:11 67:2 67:15 76:25-26 87:14-15 89:27-30 91:9 93:1-5 94:1-8 95:4-6 97:1-5 98:5 99:7-8 103:1-3 105:1-5 106:1-4 107:1-7 108:1-3 109:1-6 ' +
  '110:1-3 112:1-4 113:1-5 114:1-6'
).split(' ');
const SURE = 'Fatiha,Bakara,Âl-i İmrân,Nisâ,Mâide,En’âm,A’râf,Enfâl,Tevbe,Yûnus,Hûd,Yûsuf,Ra’d,İbrâhîm,Hicr,Nahl,İsrâ,Kehf,Meryem,Tâhâ,Enbiyâ,Hac,Mü’minûn,Nûr,Furkân,Şuarâ,Neml,Kasas,Ankebût,Rûm,Lokmân,Secde,Ahzâb,Sebe’,Fâtır,Yâsîn,Sâffât,Sâd,Zümer,Mü’min,Fussilet,Şûrâ,Zuhruf,Duhân,Câsiye,Ahkâf,Muhammed,Fetih,Hucurât,Kâf,Zâriyât,Tûr,Necm,Kamer,Rahmân,Vâkıa,Hadîd,Mücâdele,Haşr,Mümtehine,Saff,Cuma,Münâfikûn,Teğâbün,Talâk,Tahrîm,Mülk,Kalem,Hâkka,Meâric,Nûh,Cin,Müzzemmil,Müddessir,Kıyâme,İnsân,Mürselât,Nebe’,Nâziât,Abese,Tekvîr,İnfitâr,Mutaffifîn,İnşikâk,Burûc,Târık,A’lâ,Ğâşiye,Fecr,Beled,Şems,Leyl,Duhâ,İnşirâh,Tîn,Alak,Kadir,Beyyine,Zilzâl,Âdiyât,Kâria,Tekâsür,Asr,Hümeze,Fîl,Kureyş,Mâûn,Kevser,Kâfirûn,Nasr,Tebbet,İhlâs,Felak,Nâs'.split(',');
export const sureName = n => SURE[n - 1];

// Servisteki Fatiha 1 metniyle harf harf aynı. Hareke sırası bozulmasın diye kod noktalarıyla yazılır.
export const BESMELE = '\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650';
const sameText = (a, b) => a.normalize('NFC') === b.normalize('NFC');
const BESMELE_TR = 'Rahman ve Rahim olan Allah’ın adıyla';
export const readRef = ref => { const [s, a, b] = ref.split(/[:-]/).map(Number); return { sure: s, from: a, to: b || a }; };

// → { ref, label, rows: [[arapça satırlar, meal]] }. Eksik ya da beklenmedik yanıt ayet sayılmaz.
export async function fetchVerse(ref) {
  const { sure, from, to } = readRef(ref), n = to - from + 1;
  const res = await fetch(`https://api.alquran.cloud/v1/surah/${sure}/editions/quran-simple,tr.diyanet?offset=${from - 1}&limit=${n}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw Error(`ayet ${res.status}`);
  return readVerse(ref, await res.json());
}
export function readVerse(ref, body) {
  const { sure, from, to } = readRef(ref), n = to - from + 1;
  const pick = id => body?.data?.find(d => d.edition?.identifier === id && d.number === sure);
  const ar = pick('quran-simple'), tr = pick('tr.diyanet');
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = ar?.ayahs?.[i], t = tr?.ayahs?.[i];
    let text = String(a?.text || '').trim();
    const meal = String(t?.text || '').trim().replace(/\s+/g, ' ');
    if (a?.numberInSurah !== from + i || t?.numberInSurah !== from + i || !/[\u0621-\u064a]/.test(text) || !meal) throw Error(`ayet eksik: ${ref}`);
    // Servis, sure başındaki besmeleyi ilk ayete ekler; besmele mesajda zaten en üstte.
    if (from + i === 1 && sure !== 1) {
      if (!sameText(text.slice(0, BESMELE.length + 1), BESMELE + ' ')) throw Error(`besmele beklenen yerde değil: ${ref}`);
      text = text.slice(BESMELE.length).trim();
    }
    // Diyanet bazı ayetleri birlikte çevirir ve aynı meali hepsinde yazar: meal bir kez gösterilir.
    const prev = rows.at(-1);
    if (prev && prev[1] === meal) prev[0].push(text); else rows.push([[text], meal]);
  }
  const whole = (from === 1 || (sure === 1 && from === 2)) && to === ar.numberOfAyahs;
  return { ref, label: `${sureName(sure)} suresi${whole ? '' : `, ${from === to ? `${from}. ayet` : `${from}-${to}. ayetler`}`}`, rows };
}
export function verseBlock(v) {
  return [
    `${BESMELE}\n<i>${BESMELE_TR}</i>`,
    ...v.rows.map(([ar, tr]) => `${ar.map(esc).join('\n')}\n${esc(tr)}`),
    `📖 <i>${esc(v.label)} · Diyanet meali</i>`,
  ].join('\n\n');
}
// Karışık sıra; hepsi gelmeden aynı ayet yeniden gelmez.
export function shuffled(list = VERSES) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
