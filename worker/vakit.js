// Diyanet namaz vakitleri. İki kaynak aynı veriyi verir: önce JSON servisi, olmazsa Diyanet'in kendi sayfası.
// Dışarıya yalnız yer numarası gider; kullanıcıya ait hiçbir bilgi gitmez.
import { dayAdd, dayAt, isTime, isDate, pad, MONTHS } from '../web/js/dates.js';
import { PRAYER_TZ } from '../web/js/prayer.js';

const KEEP_DAYS = 45;
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; vakit)', 'accept-language': 'tr' };
const get = async url => {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw Error(`${new URL(url).host} ${res.status}`);
  return res.text();
};
export function readEzan(text) {
  const out = {};
  for (const d of JSON.parse(text)) {
    const [a, b, c] = String(d.MiladiTarihKisa).split('.');
    out[`${c}-${b}-${a}`] = [d.Imsak, d.Gunes, d.Ogle, d.Ikindi, d.Aksam, d.Yatsi];
  }
  return out;
}
export function readDiyanet(html) {
  const out = {};
  for (const [, d, m, y, cells] of html.matchAll(/<td>(\d{1,2}) (\p{L}+) (\d{4})[^<]*<\/td>\s*<td>[^<]*<\/td>\s*((?:<td>\d{2}:\d{2}<\/td>\s*){6})/gu)) {
    out[`${y}-${pad(MONTHS.indexOf(m) + 1)}-${pad(d)}`] = [...cells.matchAll(/\d{2}:\d{2}/g)].map(x => x[0]);
  }
  return out;
}
// Bozuk ya da eksik satır hatırlatmaya giremez: altı saat, gün içinde artan sırada olmalı.
export function cleanDays(raw, today) {
  const out = {};
  for (const [day, t] of Object.entries(raw)) {
    if (!isDate(day) || day < today || day > dayAdd(today, KEEP_DAYS)) continue;
    if (Array.isArray(t) && t.length === 6 && t.every(isTime) && t.every((x, i) => !i || x > t[i - 1])) out[day] = t;
  }
  return out;
}
const SOURCES = [
  id => get(`https://ezanvakti.emushaf.net/vakitler/${id}`).then(readEzan),
  id => get(`https://namazvakitleri.diyanet.gov.tr/tr-TR/${id}`).then(readDiyanet),
];
export async function fetchDays(id, now = Date.now()) {
  const today = dayAt(now, PRAYER_TZ);
  let best = {};
  for (const source of SOURCES) {
    try {
      const days = cleanDays(await source(id), today);
      if (days[today] && Object.keys(days).length >= 7) return days;
      if (Object.keys(days).length > Object.keys(best).length) best = days;
    } catch (e) { console.log('vakit', e?.message); }
  }
  if (best[today]) return best;
  throw Error('Namaz vakitleri şu an alınamadı. Biraz sonra yeniden dene.');
}
