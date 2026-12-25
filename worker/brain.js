// Akıllı Takip'in hesap kısmı: ne yapıldığını hatırlar, düzeni bulur, uygun zamanı seçer. Ağ ve Telegram bilmez.
//
// Kayıt (s.brain):
//   log    son işler: { k: anahtar, t: başlık, id, a: eklendiği an, p: planlanan an, d: yapıldığı an, x: 1 = kendim ekledim, r: 1 = tekrarlayan plan }
//   links  bir işin devamı: { [k]: { to, title, ask, after, mode, src: 'bilgi' | 'ai', yes, no, skip, off } }
//   seqs   kullanıcının art arda yaptığı işler: { ['a>b']: { yes, no, off } }
//   habits düzenli işler: { [kimlik]: { asked: gün, no, off, plan } }
//   none   AI'ın "devamı yok" dediği işler, asks açık sorular, hours hangi saatlerde uyanık olunduğu
import { MINUTE, DAY_MS, DAY_NAMES, dayAdd, dayAt, clockAt, zonedMs, daysBetween, weekday, toMin, fromMin } from '../web/js/dates.js';
import { itemsOn } from '../web/js/core.js';
import { stepById, taskKey, fold } from './steps.js';

const HOUR = 60 * MINUTE;
export const newBrain = () => ({ log: [], links: {}, seqs: {}, habits: {}, none: {}, asks: [], hours: {}, count: { day: '', asks: 0, ai: 0 } });
const LOG_MAX = 600, LOG_DAYS = 180;

export const knownKeys = b => [...new Set([...b.log.map(e => e.k), ...Object.keys(b.links), ...Object.values(b.links).map(l => l.to)].filter(Boolean))];
export const keyOf = (b, title) => taskKey(title, knownKeys(b));

export function trim(b, now) {
  const old = now - LOG_DAYS * DAY_MS;
  b.log = b.log.filter(e => (e.d || e.p || e.a || 0) > old).slice(-LOG_MAX);
  const none = Object.entries(b.none);
  if (none.length > 400) b.none = Object.fromEntries(none.sort((x, y) => y[1] - x[1]).slice(0, 300));
}
const plannedMs = (item, prefs) => (item.date && item.time ? zonedMs(item.date, item.time, prefs.timeZone) : 0);

export function logAdd(b, item, prefs, now, { own = false } = {}) {
  if (item.repeat !== 'none' || b.log.some(e => e.id === item.id)) return;
  b.log.push({ k: keyOf(b, item.title), t: item.title, id: item.id, a: now, p: plannedMs(item, prefs), d: 0, ...(own ? { x: 1 } : {}) });
  trim(b, now);
}
export function logDone(b, { id = '', title, key = '', at, repeating = false, own = false }) {
  const k = key || keyOf(b, title);
  const e = id && !repeating ? b.log.find(x => x.id === id) : null;
  if (e) { e.d = at; e.k = k; } else b.log.push({ k, t: title, id, a: 0, p: 0, d: at, ...(repeating ? { r: 1 } : {}), ...(own ? { x: 1 } : {}) });
  trim(b, at);
  return k;
}
// İlk açılışta eldeki planlardan başlanır; öğrenme sıfırdan değil, geçmişten sürer.
export function seed(items, prefs, now) {
  const b = newBrain();
  const list = items.filter(i => i.repeat === 'none' && i.status !== 'cancelled' && Date.parse(i.createdAt) > now - LOG_DAYS * DAY_MS)
    .sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  for (const i of list) {
    const d = i.status === 'done' ? Date.parse(i.updatedAt) || 0 : 0;
    b.log.push({ k: keyOf(b, i.title), t: i.title, id: i.id, a: Date.parse(i.createdAt) || 0, p: plannedMs(i, prefs), d });
  }
  trim(b, now);
  return b;
}

// ---------- Uyanıklık ve uygun zaman ----------
export function sawAwake(b, now, tz) {
  const { day, minutes } = clockAt(now, tz), h = Math.floor(minutes / 60);
  const days = b.hours[h] || [];
  if (days.includes(day)) return false;
  const old = dayAdd(day, -21);
  b.hours[h] = [...days.filter(d => d > old), day].slice(-21);
  return true;
}
// Meşgul aralıklar: başlangıcı ve bitişi olan planlar, çalışma saatleri, bitişi yazılmamış iş/vardiya (9 saat)
const SHIFT = /\b(ise git|ise gel|vardiya|mesai|is basi)\b/;
export function busyTimes(items, prefs, from, to) {
  const tz = prefs.timeZone, out = [], work = prefs.assist?.work;
  for (let day = dayAdd(dayAt(from, tz), -1), last = dayAt(to, tz); day <= last; day = dayAdd(day, 1)) {
    const add = (a, b) => out.push([zonedMs(day, a, tz), zonedMs(toMin(b) <= toMin(a) ? dayAdd(day, 1) : day, b, tz)]);
    const shift = work?.[weekday(day)];
    if (shift) add(shift.from, shift.to);
    for (const o of itemsOn(items, day)) {
      if (!o.time) continue;
      if (o.endTime) add(o.time, o.endTime);
      else if (SHIFT.test(fold(o.title))) out.push([zonedMs(day, o.time, tz), zonedMs(day, o.time, tz) + 9 * HOUR]);
    }
  }
  return out.filter(([a, b]) => b - a >= 40 * MINUTE).sort((x, y) => x[0] - y[0]);
}
// → { sleep, wake } dakika. Elle yazıldıysa o; yoksa gece biten işten ve kullanım saatlerinden çıkarılır.
export function awake(b, items, prefs, now) {
  const set = prefs.assist?.awake, tz = prefs.timeZone;
  if (set) return { sleep: toMin(set.to), wake: toMin(set.from), auto: false };
  let sleep = 1440, wake = 540; // 00:00, 09:00; gece yarısından sonrası 1440'ın üstüdür
  const recent = dayAdd(dayAt(now, tz), -21);
  const often = h => (b.hours[h] || []).filter(d => d > recent).length >= 3;
  for (const [, end] of busyTimes(items, prefs, now - 3 * DAY_MS, now + 7 * DAY_MS)) {
    const m = clockAt(end, tz).minutes;
    if (m < 10 * 60) sleep = Math.max(sleep, 1440 + m + (m < 5 * 60 ? 90 : 60)); // işten sonra hemen uyunmaz
  }
  for (let h = 0; h < 6; h++) if (often(h)) sleep = Math.max(sleep, 1440 + (h + 1) * 60);
  wake = Math.max(wake, sleep - 1440 + 7 * 60);
  for (let h = 5; h * 60 < wake; h++) if (often(h) && h * 60 >= sleep - 1440 + 4 * 60) { wake = h * 60; break; }
  return { sleep: sleep % 1440, wake: wake % 1440, auto: true };
}
const inSleep = (m, { sleep, wake }) => (sleep < wake ? m >= sleep && m < wake : m >= sleep || m < wake);

export function timing(b, items, prefs, now) {
  const tz = prefs.timeZone, hours = awake(b, items, prefs, now);
  const busy = busyTimes(items, prefs, now - DAY_MS, now + 30 * DAY_MS);
  const asleep = ms => inSleep(clockAt(ms, tz).minutes, hours);
  const during = ms => busy.find(([a, z]) => ms >= a - 10 * MINUTE && ms < z) || null;
  // Uyandıktan `after` dakika sonra, ms'ten sonraki ilk boş sabah
  const morning = (ms, after) => {
    const m = Math.ceil((hours.wake + after) / 30) * 30;
    for (let i = 0, day = dayAt(ms, tz); i < 9; i++, day = dayAdd(day, 1)) {
      const t = zonedMs(day, fromMin(m), tz);
      if (t >= ms && !during(t)) return t;
    }
    return ms;
  };
  return {
    hours,
    // Bir işi hatırlatmak için: aynı saat uygunsa o, değilse (iş, uyku, çok geç) sonraki boş sabah.
    // rest: acelesi olmayan ev işi (kuruyan çamaşır) akşama ve geceye konmaz, sabaha kalır.
    plan(ms, rest = false) {
      const t = Math.ceil(ms / (5 * MINUTE)) * 5 * MINUTE, m = clockAt(t, tz).minutes;
      const late = (rest ? m >= 18 * 60 || m < hours.wake : m > 22 * 60 + 30) || inSleep((m - 30 + 1440) % 1440, hours);
      return asleep(t) || during(t) || late ? morning(t, 60) : t;
    },
    // Soru sormak için: iş bitince ya da uyanınca. Çok geciken soru anlamını yitirir (null).
    ask(ms, urgent = false) {
      if (urgent) return ms;
      let t = ms;
      for (let i = 0, hit; i < 6 && (hit = during(t)); i++) t = hit[1] + 20 * MINUTE;
      if (asleep(t)) t = morning(t, 30);
      return t - ms > 20 * HOUR ? null : t;
    },
  };
}

// ---------- Bir işin devamı ----------
// Bilinen adım + kullanıcının yanıtlarıyla değişen süre ve durum. off ise null.
export function linkOf(b, key) {
  const saved = b.links[key], base = key[0] === '#' ? stepById(key.slice(1))?.next : null;
  if (!base && !saved) return null;
  const l = { yes: 0, no: 0, skip: 0, src: 'bilgi', mode: 'ask', ...(base ? { ...base, to: '#' + base.to } : {}), ...saved };
  return l.off ? null : l;
}
export function touchLink(b, key, fn) {
  const base = key[0] === '#' ? stepById(key.slice(1))?.next : null;
  if (!base && !b.links[key]) return null;
  const l = (b.links[key] ??= { src: 'bilgi' });
  for (const k of ['yes', 'no', 'skip']) l[k] ||= 0;
  fn(l, base?.after || l.base || l.after);
  return l;
}
// "Hayır, daha değil" dedikten sonra yapıldıysa gerçek süreye yaklaşır; bir dahakine daha doğru anda sorar.
export function learnDelay(b, key, minutes) {
  touchLink(b, key, (l, base) => {
    const was = l.after || base;
    l.after = Math.round(Math.min(base * 6, Math.max(base / 2, (was + minutes) / 2)) / 5) * 5 || base;
  });
}

// ---------- Kullanıcının kendi sırası ----------
// A bittikten sonra B'yi eklemeyi alışkanlık edindiyse (en az 2 kez ve çoğunlukla) → { to, title, after, n }
export function sequenceOf(b, key, now) {
  const done = b.log.filter(e => e.k === key && e.d && e.d < now - MINUTE).slice(-6);
  if (done.length < 2) return null;
  const own = b.log.filter(e => !e.x && !e.r && e.k !== key && (e.a || e.d));
  const seen = new Map();
  for (const a of done) {
    const got = new Set();
    for (const e of own) {
      const at = e.p || e.d || e.a, gap = at - a.d;
      if ((e.a || at) < a.d - 5 * MINUTE || gap < 0 || gap > 72 * HOUR || got.has(e.k)) continue;
      got.add(e.k);
      const s = seen.get(e.k) || { to: e.k, gaps: [], title: '' };
      s.gaps.push(gap / MINUTE); s.title = e.t;
      seen.set(e.k, s);
    }
  }
  let best = null;
  for (const s of seen.values()) {
    const n = s.gaps.length, total = own.filter(e => e.k === s.to).length;
    const state = b.seqs[`${key}>${s.to}`];
    // Zaten sürekli yapılan bir iş, bunun devamı sayılmaz.
    if (n < 2 || n / done.length < 0.6 || total > n * 1.5 + 1 || state?.off) continue;
    const after = median(s.gaps);
    if (s.gaps.some(g => Math.abs(g - after) > Math.max(180, after * 0.6))) continue;
    if (!best || n > best.n) best = { to: s.to, title: s.title, after: Math.max(5, Math.round(after / 5) * 5), n, yes: state?.yes || 0 };
  }
  return best;
}

// ---------- Düzenli işler ----------
const median = list => { const s = [...list].sort((x, y) => x - y), i = Math.floor(s.length / 2); return s.length % 2 ? s[i] : Math.round((s[i - 1] + s[i]) / 2); };
// Gece yarısını aşan saatlerin ortası da doğru çıksın diye ilk saate göre fark alınır.
function clockMedian(mins) {
  const diff = mins.map(m => ((m - mins[0] + 720 + 1440) % 1440) - 720), mid = median(diff);
  const far = diff.map(d => Math.abs(d - mid)).sort((x, y) => x - y);
  const spread = far.length >= 4 ? far.at(-2) : far.at(-1); // dört kayıttan sonra tek sapma hoş görülür
  return { min: (Math.round((mins[0] + mid) / 5) * 5 + 1440) % 1440, spread };
}
export function habitsOf(b, now, tz) {
  const today = dayAt(now, tz), since = now - 70 * DAY_MS, byKey = new Map(), out = [];
  for (const e of b.log) {
    const at = e.p || e.d;
    if (e.x || e.r || !at || at < since || at > now) continue;
    const { day, minutes } = clockAt(at, tz), list = byKey.get(e.k) || [];
    if (!list.some(x => x.day === day)) list.push({ day, min: minutes, lead: e.p && e.a ? (e.p - e.a) / MINUTE : 0, t: e.t });
    byKey.set(e.k, list);
  }
  for (const [k, raw] of byKey) {
    const list = raw.sort((x, y) => x.day.localeCompare(y.day));
    const shape = (id, l, more) => {
      const { min, spread } = clockMedian(l.map(x => x.min)), leads = l.map(x => x.lead).filter(x => x >= 5 && x <= 180);
      if (spread > 120) return;
      out.push({ id, k, title: l.at(-1).t, min, n: l.length, lead: leads.length * 2 > l.length ? Math.round(median(leads) / 5) * 5 : 0, last: l.at(-1).day, ...more });
    };
    const days = list.slice(-6).map(x => x.day), gaps = days.slice(1).map((d, i) => daysBetween(days[i], d)), gap = gaps.length ? median(gaps) : 0;
    const steady = gaps.length >= (gap === 1 ? 3 : 2) && gaps.every(g => Math.abs(g - gap) <= (gap < 4 ? 0 : Math.max(1, gap * 0.25)));
    if (gap && gap <= 2 && list.length >= 4) { if (steady) shape(`${k}@n`, list.slice(-6), { every: gap }); continue; }
    // Aynı haftanın günü: iki ayrı haftada bir kez yeter, sonra haftaların çoğunda sürmeli.
    let weekly = false;
    for (let wd = 0; wd < 7; wd++) {
      const l = list.filter(x => weekday(x.day) === wd).slice(-8);
      if (l.length < 2) continue;
      const weeks = Math.floor(daysBetween(l[0].day, dayAdd(today, -1)) / 7) + 1;
      if (l.length / Math.max(weeks, l.length) < 0.6 || daysBetween(l.at(-1).day, today) > 21) continue;
      weekly = true;
      shape(`${k}@${wd}`, l, { wd });
    }
    if (!weekly && steady) shape(`${k}@n`, list.slice(-6), { every: gap });
  }
  return out;
}
// Yaklaşan düzenli işler: { ...düzen, day, at, askAt }. Alarm en çok 6 gün ileri kurulur; bir haftaya bakmak yeter.
export function habitsDue(b, items, prefs, now, days = 7) {
  const tz = prefs.timeZone, today = dayAt(now, tz), out = [], list = habitsOf(b, now, tz);
  const when = list.length ? timing(b, items, prefs, now) : null;
  for (const h of list) {
    const state = b.habits[h.id];
    if (state?.off || state?.plan) continue;
    for (let i = 0; i <= days; i++) {
      const day = dayAdd(today, i), since = daysBetween(h.last, day);
      if (h.wd !== undefined ? weekday(day) !== h.wd || since < 1 : since < h.every || since > h.every + Math.max(1, Math.round(h.every * 0.25))) continue;
      const at = zonedMs(day, fromMin(h.min), tz), early = at - (h.lead || 60) * MINUTE, free = when.ask(early);
      // Uykuya ya da işe denk gelen soru biraz sonraya kalır; o da geç kalıyorsa işten hemen önce sorulur.
      const askAt = free && free <= at - 10 * MINUTE ? free : at - 10 * MINUTE;
      if (state?.asked >= day || at < now + 5 * MINUTE) continue;
      // O gün için zaten eklenmiş ya da yapılmışsa sorulmaz.
      if (b.log.some(e => e.k === h.k && [e.d, e.p].some(t => t && dayAt(t, tz) === day))) continue;
      if (itemsOn(items, day).some(o => keyOf(b, o.title) === h.k)) continue;
      out.push({ ...h, day, at, askAt });
      break;
    }
  }
  return out.sort((x, y) => x.askAt - y.askAt);
}
export const habitWhen = h => (h.wd !== undefined ? `${DAY_NAMES[h.wd]} günleri` : h.every === 1 ? 'Her gün' : h.every % 7 === 0 ? `${h.every / 7} haftada bir` : `${h.every} günde bir`);

// 21:00'de, 19:30'da, 18:45'te: ek, saatin okunuşuna uyar.
export function atClock(hm) {
  const n = +hm.slice(3) || +hm.slice(0, 2);
  const s = n % 10 ? ['', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da'][n % 10] : ['da', 'da', 'de', 'da', 'ta', 'de'][n / 10];
  return `${hm}'${s}`;
}
