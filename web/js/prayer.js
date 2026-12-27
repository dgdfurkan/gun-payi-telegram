// Namaz vakti hatırlatmaları: ayar, etiketler ve zamanlama. Uygulama ve Worker ortak kullanır.
// Vakitler plan değildir; plan listelerine, sabah özetine ve yedekteki planlara girmez.
import { MINUTE, dayAdd, dayAt, zonedMs } from './dates.js';
import { findPlace } from './places.js';
import { SURELER, sureOf } from './sureler.js';

export const PRAYER_TZ = 'Europe/Istanbul';
// Sıra, Diyanet'in günlük altı vaktiyle aynıdır.
export const VAKITS = [
  { key: 'imsak', name: 'İmsak', to: 'İmsaka', entered: 'İmsak Vakti Girdi', emoji: '🌌', glyph: 'vImsak', color: '#4c5fd5' },
  { key: 'gunes', name: 'Güneş', to: 'Güneşin Doğmasına', entered: 'Güneş Doğdu', emoji: '🌅', glyph: 'vGunes', color: '#f08c00' },
  { key: 'ogle', name: 'Öğle', to: 'Öğleye', entered: 'Öğle Vakti Girdi', emoji: '☀️', glyph: 'vOgle', color: '#e0a100' },
  { key: 'ikindi', name: 'İkindi', to: 'İkindiye', entered: 'İkindi Vakti Girdi', emoji: '🌤', glyph: 'vIkindi', color: '#ee6c2b' },
  { key: 'aksam', name: 'Akşam', to: 'Akşama', entered: 'Akşam Vakti Girdi', emoji: '🌇', glyph: 'vAksam', color: '#d6457a' },
  { key: 'yatsi', name: 'Yatsı', to: 'Yatsıya', entered: 'Yatsı Vakti Girdi', emoji: '🌙', glyph: 'vYatsi', color: '#6a4bc4' },
];
export const vakitOf = key => VAKITS.find(v => v.key === key);
export const PRAYER_REMS = [0, 5, 10, 15, 30, 45, 60];
export const PRAYER_REM_MAX = 180, PRAYER_REM_COUNT = 5;

// Vakte kaç dakika kala; 0 = girince. Uzaktan yakına sıralı, boş kalmaz.
export function cleanPrayerRems(list) {
  const out = [...new Set((Array.isArray(list) ? list : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= PRAYER_REM_MAX))].sort((a, b) => a - b).slice(0, PRAYER_REM_COUNT).reverse();
  return out.length ? out : [0];
}
// Varsayılan kapalıdır. Açılınca beş vakit girince hatırlatır; güneş ve ayetler seçime bağlıdır.
export function cleanPrayer(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const place = findPlace(p.il, p.ilce);
  const vakits = {};
  for (const { key } of VAKITS) {
    const v = p.vakits?.[key];
    vakits[key] = { on: typeof v?.on === 'boolean' ? v.on : key !== 'gunes', rem: cleanPrayerRems(v?.rem), ayet: v?.ayet === true };
  }
  return { on: p.on === true, il: place?.il || '', ilce: place?.ilce || '', vakits, verse: cleanVerse(p.verse) };
}
// Ayetin görünüşü. sureler doluysa onlar baştan sona sırayla gelir; boşsa kaynağa göre bütün kısa sureler ya da
// seçme ayetler karışık sırayla gelir.
export const VERSE_COUNTS = [1, 3, 5, 10], SURE_MAX = 10;
export function cleanVerse(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  const okunus = v.okunus !== false, meal = v.meal !== false, arapca = v.arapca === true, any = okunus || meal || arapca;
  return {
    okunus: okunus || !any, meal: meal || !any, arapca, tefsir: v.tefsir === true,
    kaynak: v.kaynak === 'secme' ? 'secme' : 'kisa',
    duzen: v.duzen === 'toplu' ? 'toplu' : 'ayet',
    sureler: [...new Set((Array.isArray(v.sureler) ? v.sureler : []).filter(n => Number.isInteger(n) && sureOf(n)))].slice(0, SURE_MAX),
    adet: VERSE_COUNTS.includes(v.adet) ? v.adet : 3,
  };
}
export { SURELER, sureOf };
// Hatırlatmanın çalışacağı yer; kapalıysa ya da yer seçilmediyse null
export const prayerPlace = p => (p?.on ? findPlace(p.il, p.ilce) : null);
export const wantsVerse = p => Boolean(prayerPlace(p)) && VAKITS.some(v => p.vakits[v.key].on && p.vakits[v.key].ayet);

export function minutesLabel(n) {
  const h = Math.floor(n / 60), m = n % 60;
  return [h ? `${h} ${m ? 'sa' : 'saat'}` : '', m ? `${m} dk` : ''].filter(Boolean).join(' ');
}
export const prayerRemLabel = (n, key = '') => (n ? `${minutesLabel(n)} önce` : key === 'gunes' ? 'Doğunca' : 'Girince');
// [60, 45, 30, 0] → "1 saat, 45 ve 30 dk önce, girince"
export function prayerRemsLabel(list, key = '') {
  const early = list.filter(Boolean), entry = list.includes(0) ? prayerRemLabel(0, key) : '';
  if (!early.length) return entry;
  const parts = early.map((n, i) => (n < 60 && early[i + 1] < 60 ? String(n) : minutesLabel(n)));
  const last = parts.pop();
  return `${parts.length ? `${parts.join(', ')} ve ` : ''}${last} önce${entry ? `, ${entry.toLocaleLowerCase('tr')}` : ''}`;
}

// days: { 'YYYY-AA-GG': [imsak, güneş, öğle, ikindi, akşam, yatsı] }
export function dayVakits(days, day) {
  const t = days?.[day];
  return t ? VAKITS.map((v, i) => ({ ...v, day, time: t[i], at: zonedMs(day, t[i], PRAYER_TZ) })) : [];
}
// Şu an içinde bulunulan ve sıradaki vakit. Gece yarısından imsaka kadar içinde olunan vakit yatsıdır.
export function nowVakit(days, now) {
  const today = dayAt(now, PRAYER_TZ);
  const list = [-1, 0, 1].flatMap(n => dayVakits(days, dayAdd(today, n)));
  return { current: list.findLast(v => v.at <= now) || (list.length ? vakitOf('yatsi') : null), next: list.find(v => v.at > now) || null };
}
export const daysAhead = (days, now) => Object.keys(days || {}).filter(d => d >= dayAt(now, PRAYER_TZ)).length;

// Gönderilecek hatırlatmalar, zaman sırasıyla. "5 dk kala" vakit girince anlamını yitirir;
// "girdi" en çok 20 dakika geç gider. Ayet, vaktin en son hatırlatmasıyla birlikte gelir.
const LATE = 20 * MINUTE;
export function prayerJobs(prayer, days, now, span = 2) {
  if (!prayerPlace(prayer)) return [];
  const out = [], today = dayAt(now, PRAYER_TZ);
  for (let i = 0; i <= span; i++) {
    for (const v of dayVakits(days, dayAdd(today, i))) {
      const set = prayer.vakits[v.key];
      if (!set.on) continue;
      const last = Math.min(...set.rem);
      for (const rem of set.rem) {
        if (rem ? v.at <= now : v.at < now - LATE) continue;
        out.push({ id: `v:${v.day}:${v.key}:${rem}`, key: v.key, day: v.day, time: v.time, at: v.at, due: v.at - rem * MINUTE, rem, ayet: set.ayet && rem === last });
      }
    }
  }
  return out.sort((a, b) => a.due - b.due);
}
