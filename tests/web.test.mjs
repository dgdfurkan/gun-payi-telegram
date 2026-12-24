import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { applyEvent, parseBackup, fresh } from '../web/js/store.js';
import { itemsOn, jobsFor, remindersLabel, repeatLabel, cleanItem, patchOccurrence, zonedMs, dayAdd, dayAt, activeOn, occurrence, cycleDays, remDue, parseAmount, moneyLabel, cycleNow, newBill, moveDays, billLabel, billSpan, spanLabel, openBills, billTable } from '../web/js/core.js';
import { VERSION } from '../web/js/version.js';
import { readMove, checkLossless } from '../web/js/move.js';
import { stepValue, holdDelay } from '../web/js/pickers.js';
import { squareToQuad, warpData, findPaper, convex, rotateQuad, quadSize, fullQuad, sameQuad } from '../web/js/photo.js';
import { fitRect, clampPan, zoomAt } from '../web/js/viewer.js';

const item = (x = {}) => cleanItem({ id: 'a', title: 'Spor', date: '2026-11-18', time: '09:00', repeat: 'none', weekdays: [], ...x });

test('sunucu olayları yerel duruma uygulanır', () => {
  const s = fresh();
  applyEvent(s, { type: 'add', item: item({ repeat: 'weekly', weekdays: [3] }) });
  applyEvent(s, { type: 'patch', id: 'a', origin: '2026-11-18', patch: { status: 'done' } });
  assert.equal(s.items[0].exceptions['2026-11-18'].status, 'done');
  applyEvent(s, { type: 'note', note: { id: 'n', text: 'Fikir', createdAt: '2026-11-18T07:00:00Z' } });
  applyEvent(s, { type: 'note', note: { id: 'n', text: 'Fikir', createdAt: '2026-11-18T07:00:00Z' } });
  assert.equal(s.notes.length, 1, 'aynı not iki kez eklenmez');
  applyEvent(s, { type: 'removeNote', id: 'n' });
  applyEvent(s, { type: 'remove', id: 'a' });
  assert.equal(s.items.length + s.notes.length, 0);
  applyEvent(s, { type: 'add', item: { id: 'bozuk' } });
  assert.equal(s.items.length, 0, 'geçersiz kayıt atlanır');
});

test('eski uygulamanın (schema 1) yedeği içe aktarılır', () => {
  const legacy = {
    schema: 1, revision: 9,
    prefs: { name: 'Furkan', reminderDefaults: [1440, 60], plannerMode: 'list', reviewDay: 0, focus: ['english'] },
    items: [
      { id: 'work-shift', title: 'Depo vardiyası', kind: 'event', date: '2026-11-16', time: '16:00', endTime: '01:00', repeat: 'weekly', weekdays: [1, 2, 3, 4, 5, 6], area: 'work', optional: false, priority: false, status: 'pending', buffer: 0, exceptions: { '2026-11-17': { status: 'postponed' } }, history: [], createdAt: '2026-11-15T10:00:00Z', updatedAt: '2026-11-15T10:00:00Z' },
      { id: 'h1', title: 'Yürüyüş', kind: 'habit', date: '2026-11-15', time: '', repeat: 'daily', weekdays: [], status: 'pending', exceptions: {} },
      { id: 'bad', title: '', date: 'x' },
    ],
    notes: [{ id: 'n1', text: 'Kitap önerisi', tag: 'okuma', kind: 'idea', reviewDates: [], reviewedDates: [], createdAt: '2026-11-15T10:00:00Z', updatedAt: '2026-11-15T10:00:00Z' }],
    goals: [], days: {}, reviews: [{ week: '2026-11-09', answers: ['a', 'b', 'c', 'd', 'e'] }],
  };
  const r = parseBackup(JSON.stringify(legacy));
  assert.equal(r.legacy, true);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.skipped, ['?']);
  const shift = r.items.find(i => i.id === 'work-shift');
  assert.equal(shift.endTime, '01:00');
  assert.equal(shift.exceptions['2026-11-17'].status, 'cancelled');
  assert.equal(r.items.find(i => i.id === 'h1').kind, 'task');
  assert.equal(r.prefs.plannerMode, 'day');
  assert.equal(r.prefs.name, 'Furkan');
  assert.match(r.notes[0].text, /#okuma/);
  assert.equal(r.reviews[0].answers.length, 5);
  assert.throws(() => parseBackup('{"foo":1}'), /Gün Payı yedeği değil/);
  assert.throws(() => parseBackup('merhaba'), /geçerli bir yedek değil/);
});

test('yeni yedek kendi kendine geri okunur', () => {
  const r = parseBackup(JSON.stringify({ app: 'gun-payi', schema: 2, prefs: fresh().prefs, items: [item()], notes: [], reviews: [] }));
  assert.equal(r.items[0].title, 'Spor');
  assert.equal(r.legacy, false);
});

test('aylık tekrar kısa aylarda son güne düşer', () => {
  const i = item({ date: '2026-01-31', time: '', repeat: 'monthly' });
  assert.equal(itemsOn([i], '2026-02-28').length, 1);
  assert.equal(itemsOn([i], '2026-03-31').length, 1);
  assert.equal(itemsOn([i], '2026-03-30').length, 0);
});

test('tamamlanan ve atlanan gerçekleşme hatırlatma üretmez', () => {
  const now = zonedMs('2026-11-18', '08:00', 'Europe/Istanbul');
  let i = item({ repeat: 'daily', reminders: [10, 0] });
  assert.equal(jobsFor([i], {}, now, 1).filter(j => j.origin === '2026-11-18').length, 2);
  i = patchOccurrence(i, '2026-11-18', { status: 'done' });
  assert.equal(jobsFor([i], {}, now, 1).filter(j => j.origin === '2026-11-18').length, 0);
  const moved = patchOccurrence(item({ repeat: 'daily' }), '2026-11-18', { date: '2026-11-19' });
  assert.equal(itemsOn([moved], '2026-11-19').length, 2, 'taşınan gün hedef günde görünür');
});

test('etiketler kısa ve Türkçe', () => {
  assert.equal(remindersLabel([15, 10]), '10, 15 dk önce');
  assert.equal(remindersLabel([0]), 'Vaktinde');
  assert.equal(remindersLabel([0, 10, 60, 1440]), 'Vaktinde · 10 dk · 1 saat · 1 gün önce');
  assert.equal(remindersLabel([]), 'Hatırlatma yok');
  assert.equal(repeatLabel(item({ repeat: 'weekly', weekdays: [6, 0] })), 'Hafta sonları');
  assert.equal(repeatLabel(item({ repeat: 'weekly', weekdays: [5] })), 'Her Cuma');
  assert.equal(repeatLabel(item({ date: '2026-12-05', repeat: 'monthly' })), "Her ayın 5'i");
});

test('service worker kabuk listesi ve sürüm tutarlı', () => {
  const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  assert.match(sw, new RegExp(`const VERSION = '${VERSION.replace(/\./g, '\\.')}'`));
  for (const f of readdirSync(new URL('../web/js/', import.meta.url))) assert.ok(sw.includes(`'/js/${f}'`), `${f} önbellek listesinde`);
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  for (const [, p] of html.matchAll(/(?:href|src)="\/([^"]+)"/g)) assert.ok(existsSync(new URL('../web/' + p, import.meta.url)), `${p} mevcut`);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
});

test('tekrar hatırlatma tamamlanana kadar iş üretir', () => {
  const start = zonedMs('2026-11-18', '20:00', 'Europe/Istanbul');
  let i = item({ time: '20:00', reminders: [10], nag: { every: 10, times: 5 } });
  assert.deepEqual(cleanItem(i).nag, { every: 10, times: 5 });
  assert.equal(cleanItem({ ...i, nag: { every: 0, times: 5 } }).nag, null);
  const jobs = jobsFor([i], {}, start - 15 * 60000, 1).filter(j => j.origin === '2026-11-18');
  assert.deepEqual(jobs.map(j => (j.due - start) / 60000).sort((a, b) => a - b), [-10, 0, 10, 20, 30, 40, 50]);
  assert.deepEqual(jobs.filter(j => j.nag).map(j => j.nag).sort(), [1, 2, 3, 4, 5]);
  assert.ok(jobsFor([i], {}, start + 35 * 60000, 1).some(j => j.nag === 4), 'saat geçse de tekrarlar sürer');
  i = patchOccurrence(i, '2026-11-18', { status: 'done' });
  assert.equal(jobsFor([i], {}, start + 5 * 60000, 1).filter(j => j.origin === '2026-11-18').length, 0, 'tamamlanınca durur');
});

test('aylık 31, aralıklı ve yıllık tekrar doğru güne düşer', () => {
  const m = item({ date: '2026-11-30', monthDay: 31, repeat: 'monthly' });
  assert.equal(itemsOn([m], '2026-12-31').length, 1);
  assert.equal(itemsOn([m], '2026-12-30').length, 0);
  const two = item({ date: '2026-11-18', repeat: 'weekly', interval: 2, weekdays: [3] });
  assert.deepEqual(['2026-11-25', '2026-12-02'].map(d => itemsOn([two], d).length), [0, 1]);
  const y = item({ date: '2028-02-29', repeat: 'yearly' });
  assert.deepEqual(['2029-02-28', '2029-03-28'].map(d => itemsOn([y], d).length), [1, 0]);
});

// Hızlı pencere hesabı, bütün günleri tek tek deneyen kaba hesapla aynı sonucu vermeli
test('zamanlama: rastgele 1500 planda kaba hesapla birebir', () => {
  const tz = 'Europe/Istanbul';
  let seed = 7;
  const rnd = n => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const REMS = [0, 1, 15, 75, 1440, 10080, 40320, 'M1', 'M2', 'M12', 'M1+4320'];
  for (let n = 0; n < 1500; n++) {
    const date = dayAdd('2026-01-01', rnd(500));
    const repeat = ['none', 'daily', 'weekly', 'monthly', 'yearly'][rnd(5)];
    const bill = rnd(5) === 0 ? { type: 'su', from: 1 + rnd(31), to: 1 + rnd(31), before: rnd(2) ? [1 + rnd(10)] : [], after: rnd(2) ? [1 + rnd(40)] : [] } : null;
    const it = item({ date, time: ['00:05', '09:00', '20:10', '23:59'][rnd(4)], repeat, interval: 1 + rnd(3), weekdays: repeat === 'weekly' ? [rnd(7)] : [], reminders: [REMS[rnd(REMS.length)], REMS[rnd(REMS.length)]], bill });
    const now = zonedMs(dayAdd('2026-06-01', rnd(500)), '12:00', tz) + rnd(86400) * 1000;
    const lo = now - 30 * 60000, hi = now + 8 * 86400000, want = new Set();
    const base = dayAdd(dayAt(now, tz), it.bill ? -110 : -2);
    for (let i = 0; i < (it.bill ? 180 : 420); i++) {
      const day = dayAdd(base, i);
      if (!activeOn(it, day)) continue;
      const o = occurrence(it, day), start = zonedMs(o.date, o.time, tz);
      const dues = it.bill ? cycleDays(it.bill, day).map(d => zonedMs(d, o.time, tz)) : start >= now - 5 * 60000 ? it.reminders.map(v => remDue(v, o.date, o.time, tz)) : [];
      for (const due of dues) if (due >= lo && due <= hi) want.add(`${day}@${due}`);
    }
    const got = new Set(jobsFor([it], { timeZone: tz }, now, 8).map(j => `${j.origin}@${j.due}`));
    assert.deepEqual([...got].sort(), [...want].sort(), JSON.stringify(it) + ' @' + new Date(now).toISOString());
  }
});

test('taşıma: planlar, faturalar, uzun not, ödeme bilgisi ve bağlantı kayıpsız', () => {
  const bill = cleanItem({ id: 'b', title: 'Elektrik faturası', date: '2026-11-10', repeat: 'monthly', bill: { type: 'elektrik', from: 10, to: 15, before: [], after: [3] }, exceptions: { '2026-11-01': { status: 'done', doneOn: '2026-11-12' } } });
  const state = { ...fresh(), items: [item({ reminders: ['M1', 43200] }), bill], notes: [{ id: 'n', text: 'x'.repeat(9000), createdAt: '2026-11-22T10:00:00Z', updatedAt: '2026-11-22T10:00:00Z' }] };
  const link = { chatId: 42, secret: 'a'.repeat(64), name: 'Deneme', bot: 'TestBot', at: 5 };
  const avatar = { img: 'data:image/jpeg;base64,AAAA', frame: 'gold' };
  const text = JSON.stringify({ app: 'gun-payi', schema: 2, prefs: state.prefs, items: state.items, notes: state.notes, reviews: [], move: { v: 1, cursor: 17, link, avatar } });
  assert.ok(checkLossless(text, state));
  const back = parseBackup(text);
  assert.deepEqual(back.items, state.items);
  assert.equal(back.notes[0].text.length, 9000);
  assert.deepEqual(readMove(JSON.parse(text)), { cursor: 17, link, avatar });
  assert.equal(checkLossless(text, { ...state, items: [...state.items, bill] }), false, 'eksik veriyle taşıma başlamaz');
});

test('taşıma: panodan gelen zararlı alanlar alınmaz', () => {
  const r = readMove({ move: { v: 1, cursor: -4, link: { chatId: '1"><b>', secret: 'kısa' }, avatar: { img: 'x" onerror="alert(1)', frame: '<svg>' } } });
  assert.deepEqual(r, { cursor: 0, link: null, avatar: { frame: 'none' } });
  assert.equal(readMove({ schema: 2, items: [] }), null);
});

test('artı eksi birer birer, basılı tutunca hızlanır', () => {
  assert.deepEqual([1, 10, 20, 29, 999].map(v => stepValue(v, 1)), [2, 11, 21, 30, 1000]);
  assert.deepEqual([30, 11, 2, 1].map(v => stepValue(v, -1)), [29, 10, 1, 1]);
  assert.equal(stepValue(999, 1, 1, 999), 999);
  let total = 0, steps = 0;
  while (total < 2000) total += holdDelay(steps++);
  assert.ok(steps > 40, `2 saniyede ${steps} adım`);
  assert.ok(holdDelay(0) > holdDelay(10));
});

test('fatura tutarı: Türkçe yazım okunur, kısa gösterilir, dönemde saklanır', () => {
  const cases = { '452,30': 452.3, '1.234,56': 1234.56, '1,234.56': 1234.56, '1234.5': 1234.5, '450 TL': 450, '₺ 1.250': 1250, '12,5': 12.5, '3.000.000': 3000000 };
  for (const [raw, n] of Object.entries(cases)) assert.equal(parseAmount(raw), n, raw);
  assert.equal(parseAmount(''), null);
  for (const bad of ['abc', '0', '-5', '1,2,3']) assert.ok(Number.isNaN(parseAmount(bad)), bad);
  assert.equal(moneyLabel(452.3), '₺452,30');
  assert.equal(moneyLabel(1250), '₺1.250');
  assert.equal(moneyLabel(1234567.8), '₺1.234.567,80');
  const item = cleanItem({ id: 'e', title: 'Elektrik', date: '2026-12-10', repeat: 'monthly', bill: newBill('elektrik', 10, 15), exceptions: { '2026-12-01': { amount: '452.3', photo: 'ph1abc' }, '2027-01-01': { amount: -1, photo: '../x' } } });
  assert.deepEqual(item.exceptions, { '2026-12-01': { amount: 452.3, photo: 'ph1abc' }, '2027-01-01': {} });
  assert.equal(item.bill.tgPhoto, true, 'Telegram tiki varsayılan açık');
  assert.equal(cleanItem({ ...item, bill: { ...item.bill, tgPhoto: false } }).bill.tgPhoto, false);
  assert.equal(occurrence(item, '2026-12-01').amount, 452.3);
  assert.equal(cycleNow(item, '2026-12-12'), '2026-12-01', 'aralık sürerken o dönem');
  assert.equal(cycleNow(item, '2026-12-21'), '2027-01-01', 'bitince sıradaki');
  const patched = patchOccurrence(item, '2026-12-01', { status: 'done', doneOn: '2026-12-12' });
  assert.equal(patched.exceptions['2026-12-01'].photo, 'ph1abc', 'ödeyince tutar ve fotoğraf kalır');
});

// Koyu zeminde eğik duran açık renkli fatura, üstünde koyu yazı satırları
function paperScene(W, H, P, { floor = 55, paper = 235 } = {}) {
  const data = new Uint8ClampedArray(W * H * 4);
  const inside = (x, y) => P.every((A, i) => { const B = P[(i + 1) % 4]; return (B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0]) >= 0; });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, inP = inside(x + 0.5, y + 0.5);
    const v = inP ? (y % 14 < 3 && x > 60 && x < 130 ? 40 : paper) : floor + ((x * 7 + y * 13) % 20);
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}

test('kırpma: dört köşe dönüşümü, eğik faturayı düzleştirme, döndürme', () => {
  const q = [[10, 20], [90, 15], [95, 80], [5, 85]];
  const [a, b, c, d, e, f, g, h] = squareToQuad(q);
  const at = (u, v) => { const den = g * u + h * v + 1; return [(a * u + b * v + c) / den, (d * u + e * v + f) / den]; };
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => { const p = at(u, v); assert.ok(Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) < 1e-9, `köşe ${i}`); });
  assert.ok(convex(q) && !convex([q[0], q[2], q[1], q[3]]), 'çapraz dörtgen olmaz');
  assert.ok(!convex([[0, 0], [10, 0], [10, 10], [0, 10]], 20), 'çok küçük kenar olmaz');

  const P = [[40, 30], [165, 45], [150, 235], [30, 220]];
  const img = paperScene(200, 260, P);
  const [W, H] = quadSize(P, 400);
  assert.deepEqual([W, H], [126, 191], 'boy karşılıklı kenarların uzunundan');
  const out = warpData(img, P, W, H);
  for (let y = 1; y < H - 1; y++) for (const x of [1, W - 2]) assert.ok(out[(y * W + x) * 4] > 150, 'kenarda zemin kalmaz');
  assert.equal(out[3], 255);
  assert.deepEqual(quadSize(P, 100), [66, 100], 'en uzun kenar sınırlanır');
  assert.ok(sameQuad(rotateQuad(fullQuad(100, 50), 50), fullQuad(50, 100)), 'döndürünce tam kare yine tam kare');
  const r4 = [0, 1, 2, 3].reduce(([qq, w, hh]) => [rotateQuad(qq, hh), hh, w], [P, 200, 260])[0];
  assert.ok(sameQuad(r4, P, 1e-9), 'dört çeyrek tur başa döner');
});

test('kırpma: faturanın kenarı bulunur, emin değilse çerçeve tüm fotoğraf kalır', () => {
  const P = [[40, 30], [165, 45], [150, 235], [30, 220]];
  const found = findPaper(paperScene(200, 260, P));
  assert.ok(found, 'koyu zeminde bulunur');
  found.forEach((p, i) => assert.ok(Math.hypot(p[0] - P[i][0], p[1] - P[i][1]) < 2, `köşe ${i}: ${p} ~ ${P[i]}`));
  const tall = [[60, 0], [140, 0], [140, 260], [60, 260]];
  const long = findPaper(paperScene(200, 260, tall));
  assert.ok(long, 'boydan boya uzun fatura da bulunur');
  long.forEach((p, i) => assert.ok(Math.hypot(p[0] - tall[i][0], p[1] - tall[i][1]) < 2));
  assert.equal(findPaper(paperScene(200, 260, P, { floor: 225 })), null, 'zemin de açıksa tahmin etmez');
  assert.equal(findPaper(paperScene(200, 260, [[95, 120], [105, 120], [105, 130], [95, 130]])), null, 'küçük parlak leke fatura sayılmaz');
  const flat = { data: new Uint8ClampedArray(200 * 260 * 4).fill(200), width: 200, height: 260 };
  assert.equal(findPaper(flat), null, 'düz renk');
});

test('fotoğraf görüntüleyici: uzun fatura ekrana sığar, yakınlaşınca kenar ekrandan içeri girmez', () => {
  // 5.11'de 751×1600 fatura 375×667 ekranda 748 px boyunda açılıp aşağı taşıyordu
  const fit = fitRect(751, 1600, 375, 667, 12);
  assert.ok(fit.h <= 667 - 24 + 1e-9 && fit.w <= 375 - 24 + 1e-9, 'ekrana sığar');
  assert.ok(Math.abs(fit.y - (667 - fit.h) / 2) < 1e-9 && fit.y >= 12, 'dikeyde ortada');
  assert.deepEqual(clampPan(fit, 1, 50, -80, 375, 667), [0, 0], 'normal boyutta hep ortada');
  // 3 kat: resim ekrandan büyük, sol/üst kenar 0'ın sağına, sağ/alt kenar ekranın soluna geçemez
  const s = 3, [tx, ty] = clampPan(fit, s, 1e6, 1e6, 375, 667);
  assert.equal(fit.x + tx, 0);
  assert.equal(fit.y + ty, 0);
  const [bx, by] = clampPan(fit, s, -1e6, -1e6, 375, 667);
  assert.ok(Math.abs(fit.x + bx + fit.w * s - 375) < 1e-9);
  assert.ok(Math.abs(fit.y + by + fit.h * s - 667) < 1e-9);
  // Parmakların altındaki nokta yakınlaşınca yerinde kalır
  const f = [120, 400], t1 = zoomAt(fit, 1, [0, 0], 2.5, f);
  const before = [(f[0] - fit.x) / 1, (f[1] - fit.y) / 1], after = [(f[0] - fit.x - t1[0]) / 2.5, (f[1] - fit.y - t1[1]) / 2.5];
  assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < 1e-9);
  const wide = fitRect(1600, 700, 375, 667, 12);
  assert.ok(Math.abs(wide.w - (375 - 24)) < 1e-9 && wide.h < 667, 'yatay fotoğraf enine sığar');
});

test('sonraki aya taşan fatura aralığı: 28 Aralık – 5 Ocak tek dönemdir', () => {
  const tz = 'Europe/Istanbul', bill = newBill('elektrik', 28, 5);
  const it = cleanItem({ id: 'e', title: 'Elektrik', date: '2026-12-28', bill });
  assert.equal(billLabel(it), "Her ayın 28'i ile sonraki ayın 5'i arası");
  assert.equal(billLabel({ interval: 2, bill: newBill('su', 31, 5) }), "2 ayda bir, ayın son günü ile sonraki ayın 5'i arası");
  const open = d => openBills([it], d).map(o => spanLabel(o.date, o.end));
  assert.deepEqual([open('2026-12-27'), open('2026-12-28'), open('2027-01-05')], [[], ['28 Aralık – 5 Ocak'], ['28 Aralık – 5 Ocak']]);
  assert.deepEqual([cycleNow(it, '2027-01-03'), cycleNow(it, '2027-01-06')], ['2026-12-01', '2027-01-01'], 'ocak başında hâlâ aralık dönemi');
  // Yılbaşından sonra ödenince aralık dönemi kapanır, ocağın dönemi 28 Ocak'ta başlar
  const paid = patchOccurrence(it, '2026-12-01', { status: 'done', doneOn: '2027-01-02' });
  const days = jobsFor([paid], { timeZone: tz, allDayTime: '09:00' }, zonedMs('2027-01-02', '12:00', tz), 40).map(j => dayAt(j.due, tz));
  assert.equal(days[0], '2027-01-28');
  const all = jobsFor([it], { timeZone: tz, allDayTime: '09:00' }, zonedMs('2026-12-24', '12:00', tz), 20).map(j => [dayAt(j.due, tz), j.origin]);
  assert.deepEqual([all[0], all.at(-1), all.length], [['2026-12-28', '2026-12-01'], ['2027-01-08', '2026-12-01'], 10], '9 gün her gün, bitince 3 gün sonra bir kez');
  const feb = billSpan(newBill('kira', 30, 5), '2027-02-01');
  assert.equal(spanLabel(feb.start, feb.end), '28 Şubat – 5 Mart');
});

test('fatura günleri değişince ödenen dönem, tutar ve fotoğraf en yakın döneme taşınır', () => {
  const make = (from, to, date, exceptions = {}, x = {}) => cleanItem({ id: 'e', title: 'E', date, bill: newBill('elektrik', from, to), exceptions, ...x });
  const move = (it, from, to, day) => { const m = moveDays(it, { ...it.bill, from, to }, day); return [m.date, m.shift, m.exceptions]; };
  const t = '2026-12-24';
  // Ocak için girilen tutar, günler 28–5 olunca yaklaşan 28 Aralık – 5 Ocak dönemine geçer
  assert.deepEqual(move(make(10, 15, '2027-01-10', { '2027-01-01': { amount: 450 } }), 28, 5, t), ['2026-12-28', -1, { '2026-12-01': { amount: 450 } }]);
  // Ödenmiş 10–15 Aralık, 28 Aralık – 5 Ocak dönemini ödenmiş yapmaz
  assert.deepEqual(move(make(10, 15, '2026-11-10', { '2026-11-01': { status: 'done' }, '2026-12-01': { status: 'done' } }), 28, 5, t), ['2026-10-28', -1, { '2026-10-01': { status: 'done' }, '2026-11-01': { status: 'done' } }]);
  // Tersi: ödenmiş 28 Kasım – 5 Aralık, 10–15 Aralık'ı gecikmiş göstermez
  assert.deepEqual(move(make(28, 5, '2026-11-28', { '2026-11-01': { status: 'done' } }), 10, 15, t), ['2026-12-10', 1, { '2026-12-01': { status: 'done' } }]);
  // Küçük düzeltme ve yalnız bitişin değişmesi dönemi kaydırmaz
  assert.deepEqual(move(make(10, 15, '2026-11-10', { '2026-12-01': { status: 'done' } }), 12, 20, t), ['2026-11-12', 0, { '2026-12-01': { status: 'done' } }]);
  // 2 Ocak'ta 28–31'i 28–5 yapan, içinde olduğu dönemi görür
  assert.deepEqual(move(make(28, 31, '2027-01-28', { '2027-01-01': { amount: 9 } }), 28, 5, '2027-01-02'), ['2026-12-28', -1, { '2026-12-01': { amount: 9 } }]);
  // İleri bir aydan başlayan kayıt bugüne çekilmez
  assert.equal(move(make(28, 5, '2027-03-28', {}, { interval: 12 }), 27, 5, t)[0], '2027-03-27');
  // Günler aynıysa hiçbir şey değişmez
  const same = make(28, 5, '2026-12-28', { '2026-12-01': { amount: 5 } });
  assert.deepEqual(move(same, 28, 5, t), ['2026-12-28', 0, same.exceptions]);
});

test('ödeme tablosu: satır fatura, sütun ay; ödenen, geciken, bekleyen ve gelecek dönem', () => {
  const t = '2026-12-24', mk = (id, from, to, date, exceptions = {}, x = {}) => cleanItem({ id, title: id, date, bill: { ...newBill('diger', from, to), ...x }, exceptions });
  assert.equal(billTable([], t), null);
  const done = d => ({ status: 'done', doneOn: d });
  const items = [
    mk('elektrik', 28, 5, '2026-06-28', { '2026-11-01': done('2026-12-03') }),
    mk('su', 10, 15, '2026-10-10', { '2026-10-01': { status: 'cancelled' }, '2026-11-01': done('2026-11-12') }),
    mk('internet', 20, 26, '2026-12-20'), mk('spotify', 18, 18, '2026-12-18', {}, { auto: true }),
  ];
  const tb = billTable(items, t);
  assert.deepEqual(tb.months.map(m => m.slice(0, 7)), ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'], 'geçmiş: son sütun bu ay');
  const row = id => tb.rows.find(r => r.item.id === id).cells.map(c => c?.state || '');
  assert.deepEqual(row('su'), ['', '', 'skip', 'done', 'late']);
  assert.deepEqual(row('internet'), ['', '', '', '', 'due']);
  assert.deepEqual(row('spotify')[4], 'auto');
  assert.deepEqual(row('elektrik'), ['late', 'late', 'late', 'done', 'next'], '28 Kasım – 5 Aralık kasım sütununda');
  assert.deepEqual([tb.month, tb.older, tb.newer], ['2026-12-01', true, false], 'başlamış son ay seçili gelir');
  const old = billTable(items, t, 1);
  assert.deepEqual([old.months[0], old.months[4], old.older, old.newer], ['2026-03-01', '2026-07-01', false, true]);
  // Günü gelmemiş yeni fatura geçmişte görünmez; erken ödenen ileri dönem görünür
  assert.equal(billTable([mk('kira', 1, 5, '2027-01-01')], t).rows.length, 0);
  const one = billTable([mk('kira', 1, 5, '2027-01-01', { '2027-01-01': done('2026-12-24') })], t);
  assert.deepEqual([one.months[4], one.month, one.rows[0].cells[4].state], ['2027-01-01', '2027-01-01', 'done']);
});
