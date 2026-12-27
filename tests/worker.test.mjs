import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { ReminderHub } from '../worker/index.js';
import { webhookSecret } from '../worker/hub.js';
import { nextLine } from '../worker/telegram.js';
import { BESMELE, BESMELE_OKU, VERSES, SHORTS, readVerse, verseTitle, verseBlock, packMessages } from '../worker/ayet.js';
import { cleanPrayer } from '../web/js/prayer.js';
import { okunus } from '../worker/okunus.js';
import { KISA, nuzul } from '../worker/tefsir.js';
import { readEzan, readDiyanet, cleanDays, fetchDays } from '../worker/vakit.js';
import { MONTHS, dayAdd, cleanPrefs, clockAt, fromMin, zonedMs, dayAt, hmAt, cleanItem, patchOccurrence, makeSnooze, sureOf } from '../web/js/core.js';
import { applyEvent } from '../web/js/store.js';
import { existsSync } from 'node:fs';
import { taskKey, reported, yesNo, sameWords, fold } from '../worker/steps.js';
import { newBrain, habitsOf, atClock, busyTimes } from '../worker/brain.js';
import { readNext } from '../worker/ai.js';

class Storage {
  constructor() { this.m = new Map(); this.alarm = null; }
  async get(k) {
    if (Array.isArray(k)) return new Map(k.filter(x => this.m.has(x)).map(x => [x, structuredClone(this.m.get(x))]));
    return structuredClone(this.m.get(k));
  }
  async put(k, v) {
    if (typeof k === 'object') for (const [a, b] of Object.entries(k)) this.m.set(a, structuredClone(b));
    else this.m.set(k, structuredClone(v));
  }
  async delete(k) { for (const x of [k].flat()) this.m.delete(x); }
  async list({ prefix = '' } = {}) { return new Map([...this.m].filter(([k]) => k.startsWith(prefix))); }
  async setAlarm(t) { this.alarm = t; }
  async deleteAlarm() { this.alarm = null; }
  async deleteAll() { this.m.clear(); }
}

function setup({ ai = true } = {}) {
  const hubs = new Map();
  const calls = [];
  const env = {
    BOT_TOKEN: '123456:TEST-TOKEN',
    HUB: {
      idFromName: n => n,
      get(id) {
        if (!hubs.has(id)) hubs.set(id, new ReminderHub({ storage: new Storage() }, env));
        return hubs.get(id);
      },
    },
    AI: ai ? {
      async run(model, input) {
        calls.push({ ai: model, input });
        if (model.includes('whisper')) return { text: "Her cuma saat 12'de babaannemi ara" };
        return { response: { kind: 'event', title: 'Saç kestir', date: '2026-11-20', time: '', repeat: 'weekly', weekdays: [5], reminders: [] } };
      },
    } : undefined,
  };
  let nextMid = 100, t;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.includes('api.telegram.org')) return outside(t, u);
    if (u.includes('/file/bot')) return new Response(new Uint8Array([1, 2, 3]));
    const method = u.split('/').pop();
    const body = init.body ? JSON.parse(init.body) : {};
    if (method === 'sendMessage' && t.failSend) { calls.push({ method, body }); return new Response(JSON.stringify({ ok: false, description: 'Internal Server Error' })); }
    const id = method === 'sendMessage' ? ++nextMid : undefined;
    calls.push({ method, body, id });
    const result = { getMe: { username: 'GunPayiBot', first_name: 'Gün Payı' }, getFile: { file_path: 'voice/a.oga' }, sendMessage: { message_id: id } }[method] ?? true;
    return new Response(JSON.stringify({ ok: true, result }));
  };
  const call = (path, { method = 'POST', body, auth, headers = {} } = {}) => worker.fetch(new Request('https://gp.example.dev' + path, {
    method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer ' + auth } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
  const hook = async (update, secret) => worker.fetch(new Request('https://gp.example.dev/telegram/webhook', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret ?? await webhookSecret(env) }, body: JSON.stringify(update),
  }), env);
  t = { env, hubs, calls, call, hook, out: [], down: new Set(), failSend: false };
  return t;
}

// Vakit ve ayet servislerinin sahte yanıtı. t.down: yanıt vermeyen servisler, t.out: dışarı giden istekler
const VAKIT = ['06:48', '08:20', '13:09', '15:27', '17:48', '19:14'];
function outside(t, u) {
  t.out.push(u);
  const url = new URL(u);
  if ([...t.down].some(d => url.host.includes(d))) return new Response('error code: 1015', { status: 429 });
  const days = Array.from({ length: 32 }, (_, i) => dayAdd(dayAt(Date.now(), 'Europe/Istanbul'), i - 1));
  if (url.host === 'ezanvakti.emushaf.net') return new Response(JSON.stringify(days.map(d => ({ MiladiTarihKisa: d.split('-').reverse().join('.'), Imsak: VAKIT[0], Gunes: VAKIT[1], Ogle: VAKIT[2], Ikindi: VAKIT[3], Aksam: VAKIT[4], Yatsi: VAKIT[5] }))));
  if (url.host === 'namazvakitleri.diyanet.gov.tr') return new Response(days.map(d => `<tr>\n <td>${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)} Cuma</td>\n <td>16 Recep 1448</td>\n ${VAKIT.map(x => `<td>${x}</td>`).join('\n ')}\n</tr>`).join('\n'));
  if (url.host === 'api.alquran.cloud') {
    const sure = +url.pathname.split('/')[3], from = +url.searchParams.get('offset') + 1, n = +url.searchParams.get('limit');
    const total = sureOf(sure).ayet;
    const ayahs = f => Array.from({ length: Math.min(n, total - from + 1) }, (_, i) => ({ numberInSurah: from + i, text: f(from + i) }));
    return Response.json({ code: 200, data: [
      { number: sure, numberOfAyahs: 300, edition: { identifier: 'quran-simple' }, ayahs: ayahs(a => (a === 1 && sure !== 1 ? BESMELE + ' ' : '') + `آية ${sure}:${a}`) },
      { number: sure, numberOfAyahs: 300, edition: { identifier: 'tr.transliteration' }, ayahs: ayahs(a => `ḳul lehû ${'bcç'[a % 3]}a. sûre`) },
    ] });
  }
  if (url.host === 'quranenc.com') {
    const [key, sure] = url.pathname.split('/').slice(-2);
    return Response.json({ result: Array.from({ length: sureOf(sure).ayet }, (_, i) => ({ sura: String(sure), aya: String(i + 1), translation: `${key === 'turkish_rwwad' ? 'Meal' : 'Tefsir'} ${sure}:${i + 1} <b>`, footnotes: null })) });
  }
  throw Error('beklenmeyen istek: ' + u);
}
let updateId = 1;
const message = (text, extra = {}) => ({ update_id: updateId++, message: { message_id: updateId, chat: { id: 42, type: 'private' }, from: { id: 42, first_name: 'Furkan' }, text, ...extra } });

async function linked(t) {
  const start = await (await t.call('/api/link/start')).json();
  assert.equal(start.bot, 'GunPayiBot');
  assert.match(start.code, /^[A-Za-z0-9]{12}$/);
  assert.equal((await (await t.call('/api/link/check', { body: { code: start.code, secret: start.secret } })).json()).status, 'pending');
  await t.hook(message('/start ' + start.code));
  const check = await (await t.call('/api/link/check', { body: { code: start.code, secret: start.secret } })).json();
  assert.equal(check.status, 'linked');
  assert.equal(check.chatId, 42);
  return `${check.chatId}.${start.secret}`;
}

test('bağlantı linki: kod → /start → anahtar', async () => {
  const t = setup();
  const auth = await linked(t);
  assert.ok(t.calls.some(c => c.method === 'setWebhook' && c.body.url === 'https://gp.example.dev/telegram/webhook'));
  assert.ok(t.calls.some(c => c.method === 'sendMessage' && /Bağlandı/.test(c.body.text)));
  const status = await (await t.call('/api/status', { method: 'GET', auth })).json();
  assert.equal(status.linked, true);
  assert.equal(status.name, 'Furkan');
  const bad = await t.call('/api/status', { method: 'GET', auth: '42.' + 'a'.repeat(64) });
  assert.equal(bad.status, 401);
});

test('webhook gizli anahtarı yanlışsa reddedilir', async () => {
  const t = setup();
  const res = await t.hook(message('/bugun'), 'yanlis');
  assert.equal(res.status, 403);
});

test('bağlı olmayan sohbet yönlendirilir', async () => {
  const t = setup();
  await t.hook(message('merhaba'));
  assert.ok(t.calls.some(c => c.method === 'sendMessage' && /Telegram'a Bağlan/.test(c.body.text)));
});

const press = async (t, data, mid) => t.hook({ update_id: updateId++, callback_query: { id: 'cb' + updateId, from: { id: 42 }, data, message: { message_id: mid ?? t.calls.filter(c => c.method === 'sendMessage').at(-1)?.id ?? 7, chat: { id: 42, type: 'private' } } } });
const deleted = t => t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id);
const lastSent = t => t.calls.filter(c => c.method === 'sendMessage' || c.method === 'editMessageText').at(-1);
const btn = (msg, label) => msg.body.reply_markup.inline_keyboard.flat().find(b => b.text.includes(label))?.callback_data;

test('Telegram serbest metni önce taslak olur, Ekle ile plana girer', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message("Her cuma saat 12'de babaannemi ara, 10 ve 15 dakika önce hatırlat"));
  const draft = lastSent(t);
  assert.match(draft.body.text, /Taslak/);
  assert.match(draft.body.text, /📞 <b>Babaannemi ara<\/b>/);
  assert.match(draft.body.text, /Her Cuma/);
  assert.match(draft.body.text, /10, 15 dk önce/);
  let sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.equal(sync.ok, true, 'taslak onaylanmadan plan eklenmez');
  await press(t, btn(draft, 'Ekle'));
  assert.match(lastSent(t).body.text, /✅/);
  sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.equal(sync.events.length, 1);
  const item = sync.events[0].item;
  assert.deepEqual(item.weekdays, [5]);
  assert.deepEqual(item.reminders, [15, 10]);
  const second = await (await t.call('/api/sync', { auth, body: { proto: 3, cursor: sync.cursor, items: [item], prefs: { timeZone: 'Europe/Istanbul' } } })).json();
  assert.equal(second.ok, true);
  assert.ok(t.hubs.get('chat:42').store.alarm > Date.now());
});

test('taslak düğmelerle ve yazarak düzeltilir', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message('Spor'));
  const draft = lastSent(t);
  await press(t, btn(draft, 'Saat'));
  const timeMenu = lastSent(t);
  assert.ok(btn(timeMenu, '19:00'));
  await press(t, btn(timeMenu, '19:00'));
  assert.match(lastSent(t).body.text, /🕐 19:00/);
  await press(t, btn(lastSent(t), 'Hatırlat'));
  await press(t, btn(lastSent(t), '1 dk'));
  assert.match(lastSent(t).body.text, /1, 10 dk önce/);
  await press(t, btn(lastSent(t), 'Geri'));
  await press(t, btn(lastSent(t), 'Tekrar'));
  await press(t, btn(lastSent(t), 'Hafta İçi'));
  assert.match(lastSent(t).body.text, /Hafta İçi Her Gün/);
  await t.hook(message("yarın 10'da"));
  const fixed = lastSent(t);
  assert.match(fixed.body.text, /Yarın/);
  assert.match(fixed.body.text, /🕐 10:00/);
  await press(t, btn(fixed, 'Ekle'));
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.equal(sync.events[0].item.time, '10:00');
  assert.equal(sync.events[0].item.repeat, 'none');
  await t.hook(message('Kitap oku'));
  const card = t.calls.filter(c => c.method === 'sendMessage').at(-1).id;
  await press(t, btn(lastSent(t), 'Vazgeç'));
  assert.ok(deleted(t).includes(card), 'vazgeçilen taslak silinir');
});

test('taslakta menüye girince yazılan metin o alana uygulanır', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message('Spor'));
  await press(t, btn(lastSent(t), 'Yazı'));
  assert.match(lastSent(t).body.text, /Yeni başlığı/);
  await t.hook(message('akşam koşusu'));
  assert.match(lastSent(t).body.text, /<b>Akşam koşusu<\/b>/);
  await press(t, btn(lastSent(t), 'Saat'));
  await t.hook(message('1734'));
  assert.match(lastSent(t).body.text, /🕐 17:34/);
  await press(t, btn(lastSent(t), 'Hatırlat'));
  await t.hook(message('1 sa 15 dk'));
  assert.match(lastSent(t).body.text, /1 sa 15 dk önce/);
  await press(t, btn(lastSent(t), 'Hatırlat'));
  await t.hook(message('saçma'));
  assert.match(lastSent(t).body.text, /Süreyi anlayamadım/);
  await t.hook(message('10 ve 30 dk'));
  assert.match(lastSent(t).body.text, /10, 30 dk önce/);
  await press(t, btn(lastSent(t), 'Gün'));
  await t.hook(message('20 Aralık 2027'));
  assert.match(lastSent(t).body.text, /20 Aralık/);
  await press(t, btn(lastSent(t), 'Ekle'));
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  const it = sync.events[0].item;
  assert.equal(it.title, 'Akşam koşusu');
  assert.equal(it.date, '2027-12-20');
  assert.equal(it.time, '17:34');
  assert.deepEqual(it.reminders, [30, 10]);
});

test('gün menüsünde "haftaya cuma" yazılabilir', async () => {
  const t = setup();
  await linked(t);
  await t.hook(message('Toplantı'));
  await press(t, btn(lastSent(t), 'Gün'));
  await t.hook(message('haftaya cuma'));
  assert.match(lastSent(t).body.text, /📅/);
  assert.doesNotMatch(lastSent(t).body.text, /anlayamadım/);
});

test('sohbet temizliği: eklenince ara mesajlar, bitince plan kartı silinir', async () => {
  const t = setup();
  const auth = await linked(t);
  const userMsg = message('Spor');
  await t.hook(userMsg);
  const firstCard = t.calls.filter(c => c.method === 'sendMessage').at(-1).id;
  await press(t, btn(lastSent(t), 'Saat'));
  const typed = message('1734');
  await t.hook(typed);
  const card = t.calls.filter(c => c.method === 'sendMessage').at(-1).id;
  assert.ok(deleted(t).includes(firstCard), 'eski taslak kartı yenisi gelince silinir');
  await press(t, btn(lastSent(t), 'Ekle'));
  const gone = deleted(t);
  assert.ok(gone.includes(userMsg.message.message_id), 'kullanıcının mesajı silinir');
  assert.ok(gone.includes(typed.message.message_id), 'yazılan düzeltme silinir');
  assert.ok(!gone.includes(card), 'plan kartı kalır');
  const first = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  const item = first.events[0].item;
  await t.call('/api/sync', { auth, body: { proto: 3, cursor: first.cursor, items: [item], prefs: {} } });
  await t.call('/api/sync', { auth, body: { proto: 3, cursor: first.cursor, items: [{ ...item, status: 'done' }], prefs: {} } });
  assert.ok(deleted(t).includes(card), 'uygulamada tamamlanınca kart silinir');
});

test('hatırlatmadaki Tamamlandı mesajları siler, eskimiş düğme takılmaz', async () => {
  const t = setup();
  const auth = await linked(t);
  const { day, minutes } = clockAt(Date.now() + 2 * 60000, 'Europe/Istanbul');
  const item = { id: 'r1', title: 'İlaç', date: day, time: fromMin(minutes), repeat: 'none', weekdays: [], reminders: [5], status: 'pending', exceptions: {} };
  await t.call('/api/sync', { auth, body: { proto: 3, cursor: 0, items: [item], prefs: { timeZone: 'Europe/Istanbul' } } });
  await t.hubs.get('chat:42').alarm();
  const reminder = t.calls.filter(c => c.method === 'sendMessage').at(-1);
  await press(t, reminder.body.reply_markup.inline_keyboard[0][0].callback_data, reminder.id);
  assert.ok(deleted(t).includes(reminder.id), 'hatırlatma mesajı silinir');
  await press(t, 'd:yok:2026-01-01', 555);
  assert.ok(deleted(t).includes(555), 'artık olmayan planın düğmesi mesajı kaldırır');
});

test('saatsiz metin yapılacaklara düşer, not komutu not olur', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message('Ekmek al'));
  await press(t, btn(lastSent(t), 'Ekle'));
  await t.hook(message('/not Widget fikri'));
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.equal(sync.events[0].item.date, '');
  assert.equal(sync.events[1].type, 'note');
  assert.equal(sync.events[1].note.text, 'Widget fikri');
});

test('Kısayol uç noktası düz metin döner', async () => {
  const t = setup();
  const auth = await linked(t);
  const res = await t.call('/api/quick', { auth, body: 'yarın 9da spor', headers: { 'content-type': 'text/plain' } });
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /Spor/);
  assert.match(body, /Yarın · 09:00/);
  const json = await t.call('/api/quick', { auth, body: { text: 'Ekmek al' } });
  assert.match(await json.text(), /Ekmek al/);
  const noAuth = await t.call('/api/quick', { body: 'x' });
  assert.equal(noAuth.status, 401);
});

test('sesli mesaj Whisper ile yazıya çevrilir', async () => {
  const t = setup();
  await linked(t);
  await t.hook(message(undefined, { voice: { file_id: 'v1', duration: 3, file_size: 1000 } }));
  assert.ok(t.calls.some(c => c.ai?.includes('whisper') && c.input.language === 'tr'));
  const reply = lastSent(t);
  assert.match(reply.body.text, /🎙/);
  assert.match(reply.body.text, /Babaannemi ara/);
  assert.match(reply.body.text, /Taslak/);
});

test('kuralların anlamadığı cümle AI yedeğine gider', async () => {
  const t = setup();
  await linked(t);
  await t.hook(message('gelecek ayın ilk cumasında saç kestir'));
  assert.ok(t.calls.some(c => c.ai?.includes('llama')));
  const reply = t.calls.filter(c => c.method === 'sendMessage').at(-1);
  assert.match(reply.body.text, /Saç kestir/);
  assert.match(reply.body.text, /AI/);
});

test('alarm zamanı gelen hatırlatmayı gönderir, düğme tamamlar', async () => {
  const t = setup();
  const auth = await linked(t);
  const { day, minutes } = clockAt(Date.now() + 2 * 60000, 'Europe/Istanbul');
  const item = { id: 'i1', title: 'İlaç', date: day, time: fromMin(minutes), repeat: 'none', weekdays: [], reminders: [5], status: 'pending', exceptions: {} };
  await t.call('/api/sync', { auth, body: { proto: 3, cursor: 0, items: [item], prefs: { timeZone: 'Europe/Istanbul' } } });
  const hub = t.hubs.get('chat:42');
  await hub.alarm();
  const sent = t.calls.filter(c => c.method === 'sendMessage').at(-1);
  assert.match(sent.body.text, /💊 <b>İlaç<\/b>/);
  const done = sent.body.reply_markup.inline_keyboard[0][0].callback_data;
  assert.equal(done, `d:i1:${day}`);
  await hub.alarm();
  assert.equal(t.calls.filter(c => c.method === 'sendMessage' && /İlaç/.test(c.body.text)).length, 1, 'aynı hatırlatma iki kez gitmez');
  await press(t, done);
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 3, cursor: 0, items: [item], prefs: {} } })).json();
  assert.equal(sync.events.at(-1).type, 'patch');
  assert.equal(sync.events.at(-1).patch.status, 'done');
});

test('bağlantıyı kesmek sunucu verisini siler', async () => {
  const t = setup();
  const auth = await linked(t);
  await (await t.call('/api/unlink', { auth, body: {} })).json();
  assert.equal((await t.call('/api/status', { method: 'GET', auth })).status, 401);
});

test('sağlık ve statik dosya yönlendirmesi', async () => {
  const t = setup();
  const h = await (await t.call('/health', { method: 'GET' })).json();
  assert.equal(h.service, 'gun-payi');
  assert.equal(h.bot, true);
  t.env.ASSETS = { fetch: () => new Response('index') };
  assert.equal(await (await t.call('/', { method: 'GET' })).text(), 'index');
});

const realNow = Date.now;
const at = ms => { Date.now = () => ms; };
const edits = t => t.calls.filter(c => c.method === 'editMessageReplyMarkup');

test('tamamlanmayan plan tekrar hatırlatılır, sohbette tek hatırlatma kalır', async () => {
  const t = setup();
  const auth = await linked(t);
  const base = realNow();
  try {
    const { day, minutes } = clockAt(base - 25 * 60000, 'Europe/Istanbul');
    const item = { id: 'n1', title: 'Balıkların suyu', date: day, time: fromMin(minutes), repeat: 'none', weekdays: [], reminders: [], nag: { every: 10, times: 5 }, status: 'pending', exceptions: {} };
    await t.call('/api/sync', { auth, body: { proto: 3, cursor: 0, items: [item], prefs: { timeZone: 'Europe/Istanbul' } } });
    const hub = t.hubs.get('chat:42');
    await hub.alarm();
    const nags = () => t.calls.filter(c => c.method === 'sendMessage' && /Balıkların/.test(c.body.text));
    assert.equal(nags().length, 1, 'kaçırılan tekrarlar tek mesajda toplanır');
    const [head, next] = nags()[0].body.text.split('\n🔔 Sonraki: ');
    assert.equal(head, `🐾 <b>Balıkların suyu</b>\n${item.time}`, 'sade: yalnız iş ve saati');
    assert.equal(next.split(' · ').length, 3, 'kalan 3 tekrarın saati alt satırda');
    assert.ok(btn(nags()[0], 'Ertele'));
    at(base + 11 * 60000);
    await hub.alarm();
    assert.equal(nags().length, 2);
    assert.equal(nags()[1].body.text.split('\n')[1], item.time, 'kaçıncı tekrar olduğu yazmaz');
    assert.equal(nags()[1].body.text.split('\n🔔 Sonraki: ')[1].split(' · ').length, 2, 'geçen saat listeden düşer');
    assert.ok(deleted(t).includes(nags()[0].id), 'önceki hatırlatma silinir');
    await press(t, btn(nags()[1], 'Tamamlandı'), nags()[1].id);
    at(base + 40 * 60000);
    await hub.alarm();
    assert.equal(nags().length, 2, 'tamamlanınca tekrar durur');
  } finally { Date.now = realNow; }
});

test('taslakta tekrar hatırlatma düğmeyle ve yazarak seçilir', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message("yarın 20'de balıkların suyunu değiştir"));
  await press(t, btn(lastSent(t), 'Hatırlat'));
  await press(t, btn(lastSent(t), '10dk×5'));
  assert.match(lastSent(t).body.text, /🔁 Tamamlanmazsa 10 dk'da bir · 5 kez/);
  await t.hook(message('yarım saat arayla 2 kez'));
  assert.match(lastSent(t).body.text, /30 dk'da bir · 2 kez/);
  await press(t, btn(lastSent(t), 'Ekle'));
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.deepEqual(sync.events[0].item.nag, { every: 30, times: 2 });
});

// ---------- 5.7: alarm zinciri sahte saatle, hub'ın kurduğu alarmlarla yürür ----------
const TZ = 'Europe/Istanbul';
const ist = (day, time) => zonedMs(day, time, TZ);
async function world(day, time, items = []) {
  const t = setup();
  at(ist(day, time));
  const auth = await linked(t);
  let cursor = 0, local = items.map(i => cleanItem({ repeat: 'none', weekdays: [], status: 'pending', exceptions: {}, ...i }));
  const w = { t, auth, log: [] };
  w.sync = async (change = x => x) => {
    for (let i = 0; i < 4; i++) {
      const r = await (await t.call('/api/sync', { auth, body: { proto: 7, cursor, items: local, prefs: { timeZone: TZ, prayer: w.prayer, assist: w.assist } } })).json();
      w.res = r;
      assert.equal(r.error, undefined, r.error);
      if (!r.events) { cursor = r.cursor; break; }
      const s = { items: local, notes: [] };
      for (const e of r.events) applyEvent(s, e);
      local = s.items; cursor = r.cursor;
    }
    const next = change(local);
    if (next !== local) { local = next; return w.sync(); }
    return local;
  };
  await w.sync();
  w.hub = t.hubs.get('chat:42');
  const sends = () => t.calls.filter(c => c.method === 'sendMessage' && c.id);
  // Alarm zinciri: kurulan alarm ne zamansa o an çalışır (schedule() da sınanır)
  w.run = async (toDay, toTime) => {
    const end = ist(toDay, toTime);
    for (let n = 0; w.hub.store.alarm && w.hub.store.alarm <= end; n++) {
      assert.ok(n < 4000, 'alarm döngüye girmedi');
      at(w.hub.store.alarm);
      const before = sends().length;
      await w.hub.alarm();
      for (const c of sends().slice(before)) w.log.push({ at: `${dayAt(Date.now(), TZ)} ${hmAt(Date.now(), TZ)}`, text: c.body.text, id: c.id, body: c.body, method: c.method });
    }
    at(end);
  };
  w.last = () => w.log.at(-1);
  w.times = () => w.log.map(x => x.at);
  w.say = (text, extra) => t.hook(message(text, extra));
  w.drafts = () => sends().filter(c => /<b>Taslak/.test(c.body.text)).length;
  w.card = () => t.calls.filter(c => c.method === 'editMessageText').at(-1)?.body;
  return w;
}
const timed = (name, fn) => test(name, async () => { try { await fn(); } finally { Date.now = realNow; } });
const fish = (x = {}) => ({ id: 'p1', title: 'Balıkları besle', date: '2026-11-22', time: '20:10', reminders: [0], ...x });

timed('erteleme basılan andan sayılır, tekrarlar da o andan yürür', async () => {
  const w = await world('2026-11-22', '19:00', [fish({ nag: { every: 10, times: 3 } })]);
  await w.run('2026-11-22', '20:15');
  await press(w.t, btn(w.last(), 'Ertele'), w.last().id);
  assert.match(w.card().text, /sohbete yaz/);
  const labels = w.card().reply_markup.inline_keyboard.flat().map(b => b.text);
  assert.deepEqual(labels, ['10 dk', '20 dk', '30 dk', '1 Saat', '2 Saat', 'Yarın', '← Geri'], 'elle gir düğmesi yok');
  await press(w.t, 'z:p1:2026-11-22:20', w.last().id);
  assert.match(w.card().text, /Ertelendi: 20:35/);
  await w.run('2026-11-22', '23:00');
  assert.deepEqual(w.times(), ['10', '35', '45', '55'].map(m => `2026-11-22 20:${m}`).concat('2026-11-22 21:05'));
  assert.deepEqual(w.log.slice(1).map(x => x.text), [
    '🐾 <b>Balıkları besle</b>\n20:35\n🔔 Sonraki: 20:45 · 20:55 · 21:05',
    '🐾 <b>Balıkları besle</b>\n20:35\n🔔 Sonraki: 20:55 · 21:05',
    '🐾 <b>Balıkları besle</b>\n20:35\n🔔 Sonraki: 21:05',
    '🐾 <b>Balıkları besle</b>\n20:35',
  ], 'mesajda yeni saat; altında yalnız gelecek tekrarlar');
  const item = (await w.sync())[0];
  assert.equal(item.snooze.until, ist('2026-11-22', '20:35'));
});

timed('menüde beklerken geçen süre de sayılır: an, düğmeye basılan andır', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await press(w.t, btn(w.last(), 'Ertele'), w.last().id);
  await w.run('2026-11-22', '20:22');
  await press(w.t, 'z:p1:2026-11-22:10', w.last().id);
  await w.run('2026-11-22', '23:00');
  assert.equal(w.last().at, '2026-11-22 20:32');
});

timed('Ertele açıkken sohbete yazılan süre plan olmaz', async () => {
  for (const [typed, expected] of [['15', '22 20:30'], ['42 dakika', '22 20:57'], ['1G', '23 20:15'], ['1 gün 5 dakika', '23 20:20'], ['1 gün ve 5 saat', '24 01:15'], ['21:30', '22 21:30'], ['2130', '22 21:30'], ['yarın 9\'da', '23 09:00'], ['bir buçuk saat sonra ertele', '22 21:45']]) {
    const w = await world('2026-11-22', '19:00', [fish()]);
    await w.run('2026-11-22', '20:15');
    await press(w.t, btn(w.last(), 'Ertele'), w.last().id);
    await w.say(typed);
    assert.equal(w.drafts(), 0, typed);
    await w.run('2026-11-25', '00:00');
    assert.equal(w.last().at, '2026-11-' + expected, typed);
  }
});

timed('Ertele\'ye basmadan da süre yazılır; yanıtlanan hatırlatma ertelenir', async () => {
  const w = await world('2026-11-22', '19:00', [fish(), fish({ id: 'p2', title: 'Fatura öde', time: '20:12' })]);
  await w.run('2026-11-22', '20:15');
  const [first] = w.log;
  await w.say('30 dakika');
  assert.equal(w.hub.s.cal.items[1].snooze.until, ist('2026-11-22', '20:45'), 'son hatırlatma');
  await w.say('5', { reply_to_message: { message_id: first.id } });
  assert.equal(w.hub.s.cal.items[0].snooze.until, ist('2026-11-22', '20:20'), 'yanıtlanan hatırlatma');
  assert.equal(w.drafts(), 0);
});

timed('anlamsız süre sorulur, açıkça yeni plan yazılırsa plan olur', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await press(w.t, btn(w.last(), 'Ertele'), w.last().id);
  await w.say('anlamsız');
  const asked = lastSent(w.t);
  assert.match(asked.body.text, /Süreyi anlayamadım/);
  await w.say('20 dakika');
  assert.ok(deleted(w.t).includes(asked.id), 'uyarı temizlenir');
  await press(w.t, btn({ body: w.card() }, 'Değiştir'), w.last().id);
  await w.say('yarın markete git');
  assert.equal(w.drafts(), 1);
  assert.equal(w.hub.s.snoozeAwait, null);
});

timed('hatırlatma yokken çıplak süre plan yapılmaz, yol gösterilir', async () => {
  const w = await world('2026-11-22', '19:00');
  await w.say('15 dakika');
  assert.equal(w.drafts(), 0);
  assert.match(lastSent(w.t).body.text, /Ertelenecek bir hatırlatma yok/);
});

timed('erken hatırlatmayı ertelemek plan saatini yutmaz, çift de çalmaz', async () => {
  let w = await world('2026-11-22', '19:00', [fish({ reminders: [10, 0] })]);
  await w.run('2026-11-22', '20:01');
  await w.say('5 dk');
  await w.run('2026-11-22', '21:00');
  assert.deepEqual(w.times(), ['2026-11-22 20:00', '2026-11-22 20:06', '2026-11-22 20:10']);
  assert.equal(w.log[0].text, '🐾 <b>Balıkları besle</b>\n20:10\n🔔 Sonraki: 20:10', 'erken hatırlatmanın altında plan anı');
  assert.equal(w.log[1].text, '🐾 <b>Balıkları besle</b>\n20:10\n🔔 Sonraki: 20:10', 'plan saati değişmedi');
  assert.equal(w.log[2].text, '🐾 <b>Balıkları besle</b>\n20:10');
  w = await world('2026-11-22', '19:00', [fish({ reminders: [10, 0] })]);
  await w.run('2026-11-22', '20:00');
  await w.say('10 dk');
  await w.run('2026-11-22', '21:00');
  assert.deepEqual(w.times(), ['2026-11-22 20:00', '2026-11-22 20:10']);
});

timed('uygulamadan erteleme Telegram kartına ve alarma yansır', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await w.sync(list => list.map(i => patchOccurrence(i, i.date, { snooze: makeSnooze(i, Date.now() + 42 * 60000, Date.now()) })));
  assert.match(w.card().text, /Ertelendi: 20:57/);
  await w.run('2026-11-22', '23:00');
  assert.deepEqual(w.times(), ['2026-11-22 20:10', '2026-11-22 20:57']);
});

timed('tekrarlayan planda yalnız o gün ertelenir', async () => {
  const w = await world('2026-11-22', '19:00', [fish({ repeat: 'daily' })]);
  await w.run('2026-11-22', '20:15');
  await w.say('1 saat');
  await w.run('2026-11-23', '23:00');
  assert.deepEqual(w.times(), ['2026-11-22 20:10', '2026-11-22 21:15', '2026-11-23 20:10']);
});

timed('ertelenip tamamlanan plan susar', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await w.say('1 saat');
  await press(w.t, 'd:p1:2026-11-22', w.last().id);
  await w.run('2026-11-23', '23:00');
  assert.equal(w.log.length, 1);
});

timed('nişan: 1 ay ve 1 hafta önce, saatsiz planda da gelir', async () => {
  const w = await world('2026-11-22', '19:00');
  await w.t.call('/api/quick', { auth: w.auth, body: { text: "24 Nisan'da arkadaşımın nişanı var. Bana bunu bir ay önce hatırlat. Bir de bir hafta önce hatırlat" } });
  await w.sync();
  await w.run('2027-05-01', '00:00');
  assert.deepEqual(w.times(), ['2027-03-24 09:00', '2027-04-17 09:00']);
  assert.match(w.log[0].text, /^🎂 <b>Arkadaşımın nişanı<\/b>\n24 Nisan Cumartesi/);
});

timed('28 gün ve 1 yıl önce de gelir', async () => {
  const w = await world('2026-11-22', '19:00', [fish({ id: 'u', date: '2028-03-15', time: '14:00', reminders: ['M12', 40320] })]);
  await w.run('2028-03-16', '00:00');
  assert.deepEqual(w.times(), ['2027-03-15 14:00', '2028-02-16 14:00']);
});

timed('kısayola "20 dakika ertele" denince plan eklenmez', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  const res = await (await w.t.call('/api/quick', { auth: w.auth, body: { text: '20 dakika ertele' } })).text();
  assert.match(res, /Ertelendi: 20:35/);
  assert.equal((await w.sync()).length, 1);
});

timed('5.6\'dan bekleyen erteleme kaybolmaz', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await w.hub.store.put('snooze', [{ id: 'old', itemId: 'p1', origin: '2026-11-22', title: 'Balıkları besle', time: '20:10', due: ist('2026-11-22', '21:40') }]);
  w.hub.s = null;
  await w.hub.load();
  await w.hub.schedule();
  await w.run('2026-11-22', '23:00');
  assert.equal(w.last().at, '2026-11-22 21:40');
});

timed('eski sürüm uygulama yeni alanları silemez', async () => {
  const yearly = fish({ repeat: 'yearly' });
  const w = await world('2026-11-22', '19:00', [yearly]);
  const r = await (await w.t.call('/api/sync', { auth: w.auth, body: { cursor: w.hub.s.seq, items: [{ ...yearly, repeat: 'none' }], prefs: {} } })).json();
  assert.match(r.error, /kapatıp yeniden aç/);
  assert.equal(w.hub.s.cal.items[0].repeat, 'yearly');
});

timed('hatırlatma geldikten sonra tekrarlıya çevrilen plan bozulmaz', async () => {
  const w = await world('2026-11-22', '19:00', [fish()]);
  await w.run('2026-11-22', '20:15');
  await w.sync(list => list.map(i => cleanItem({ ...i, repeat: 'daily' })));
  await w.say('15 dakika');
  assert.ok(w.hub.s.cal.items.every(i => !('' in i.exceptions)), 'boş günlü istisna yazılmaz');
  assert.equal((await w.sync()).length, 1);
});

test('ekleme sayfası: önbelleğe girmez, güncel açılış görselini verir, anahtar istemez', async () => {
  const t = setup();
  const light = await t.call('/api/kur', { method: 'GET' });
  assert.equal(light.status, 200);
  assert.match(light.headers.get('cache-control'), /no-store/);
  const html = await light.text();
  assert.match(html, /href="\/manifest\.webmanifest"/);
  assert.match(html, /\/icons\/splash-750x1334\.png/);
  assert.doesNotMatch(html, /<script/, 'uygulama kodu çalışmaz, eşitleme yapmaz');
  const dark = await (await t.call('/api/kur?koyu=1', { method: 'GET' })).text();
  assert.match(dark, /\/icons\/splash-koyu-750x1334\.png/);
  for (const [, p] of (html + dark).matchAll(/href="\/(icons\/[^"]+)"/g)) assert.ok(existsSync(new URL('../web/' + p, import.meta.url)), p);
});

timed('sonraki hatırlatmalar: ertelemede ve uygulamadaki değişiklikte güncellenir', async () => {
  const w = await world('2026-11-22', '19:00', [fish({ nag: { every: 10, times: 3 } })]);
  await w.run('2026-11-22', '20:10');
  assert.equal(w.last().text, '🐾 <b>Balıkları besle</b>\n20:10\n🔔 Sonraki: 20:20 · 20:30 · 20:40');
  await w.say('1 saat');
  assert.equal(w.card().text, '🐾 <b>Balıkları besle</b>\n20:10\n⏰ Ertelendi: 21:10\n🔔 Sonraki: 21:20 · 21:30 · 21:40', 'ertelenince liste ertelenen andan');
  await w.sync(list => list.map(i => cleanItem({ ...i, nag: { every: 5, times: 2 } })));
  assert.equal(w.card().text, '🐾 <b>Balıkları besle</b>\n20:10\n⏰ Ertelendi: 21:10\n🔔 Sonraki: 21:15 · 21:20', 'uygulamada değişince kart da değişir');
  await press(w.t, btn({ body: w.card() }, 'Değiştir'), w.last().id);
  assert.equal(w.card().text, '🐾 <b>Balıkları besle</b>\n21:10\n🔔 Sonraki: 21:15 · 21:20\n\n<i>Süreye dokun ya da sohbete yaz: 45 dk, 3 saat, 1 gün</i>', 'menüde ertelenen an tekrar yazılmaz');
});

test('sonraki satırı: ay geçişi, aynı dakika tek, en fazla 6', () => {
  const tz = 'Europe/Istanbul', d = (day, hm) => zonedMs(day, hm, tz);
  assert.equal(nextLine([d('2026-11-30', '09:00'), d('2026-12-01', '09:00')], tz, '2026-11-28'), '\n🔔 Sonraki: 30 Kasım, 1 Aralık · 09:00');
  assert.equal(nextLine([d('2026-11-28', '20:20'), d('2026-11-28', '20:20'), d('2026-11-29', '08:00')], tz, '2026-11-28'), '\n🔔 Sonraki: 20:20 · Yarın 08:00');
  assert.equal(nextLine(Array.from({ length: 9 }, (_, i) => d('2026-11-28', `2${Math.floor(i / 6)}:${i % 6}0`)), tz, '2026-11-28'), '\n🔔 Sonraki: 20:00 · 20:10 · 20:20 · 20:30 · 20:40 · 20:50 +3');
  assert.equal(nextLine([], tz, '2026-11-28'), '');
});

test('"bu hafta hatırlat": taslak zamanı ben seçtim der, Ekle not da düşer, Geri al ikisini siler', async () => {
  const t = setup();
  const auth = await linked(t);
  await t.hook(message('Kedinin kumunu değiştir, bana bu hafta hatırlat!'));
  const draft = lastSent(t);
  assert.match(draft.body.text, /<b>Kedinin kumunu değiştir!<\/b>/);
  assert.match(draft.body.text, /🎲 Günü ve saati ben seçtim, notlara da yazacağım/);
  assert.ok(!t.calls.some(c => c.ai), 'AI gerekmez');
  await press(t, btn(draft, 'Ekle'));
  const added = lastSent(t);
  assert.match(added.body.text, /📝 Notlara da yazıldı/);
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  const [add, note] = sync.events;
  assert.equal(add.type, 'add');
  assert.match(add.item.time, /^\d\d:\d\d$/);
  assert.deepEqual(add.item.reminders, [0]);
  assert.equal(note.type, 'note');
  assert.match(note.note.text, /^Kedinin kumunu değiştir!\nHatırlatma: \d+ \S+ \S+ \d\d:\d\d$/);
  await press(t, btn(added, 'Geri Al'), added.body.message_id);
  const after = await (await t.call('/api/sync', { auth, body: { proto: 3, cursor: sync.cursor, items: [add.item], prefs: {} } })).json();
  assert.deepEqual(after.events.map(e => [e.type, e.id]), [['remove', add.item.id], ['removeNote', note.note.id]]);
});

test('Kısayol: sürpriz zamanlı plan nota da yazılır', async () => {
  const t = setup();
  const auth = await linked(t);
  const res = await t.call('/api/quick', { auth, body: 'önümüzdeki ay kombi bakımını hatırlat', headers: { 'content-type': 'text/plain' } });
  const body = await res.text();
  assert.match(body, /Kombi bakımı/);
  assert.match(body, /Notlara da yazıldı/);
  const sync = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } })).json();
  assert.deepEqual(sync.events.map(e => e.type), ['add', 'note']);
});

// ---------- 6.0: faturalar kalktı, namaz vakitleri geldi ----------
timed('5.x faturaları sunucudan, sohbetten ve kuyruktan kendiliğinden kalkar', async () => {
  const w = await world('2026-12-09', '19:00', [fish({ date: '2026-12-10' })]);
  const bill = { id: 'b', title: 'Elektrik', date: '2026-12-10', repeat: 'monthly', weekdays: [], exceptions: { '2026-12-01': { amount: 452.3, photo: 'ph1abc' } }, bill: { type: 'elektrik', from: 10, to: 15, before: [], after: [3] } };
  const st = w.hub.store, cal = await st.get('cal');
  delete cal.prefs.prayer; // 5.14 kaydında bu alan yoktu
  await st.put({
    cal: { ...cal, items: [...cal.items, bill] }, photos: { ph1abc: { parts: 2 } }, 'ph:ph1abc:0': new Uint8Array(3), 'ph:ph1abc:1': new Uint8Array(3),
    msgs: { b: [[501, Date.now(), '2026-12-01', 'r', 'p']], 'draft:d1': [[502, Date.now(), '', '']] }, drafts: { d1: { id: 'd1', at: Date.now(), item: { ...bill, id: 'b2' } } },
    events: [{ type: 'add', item: { ...bill, id: 'b3' }, seq: 7 }, { type: 'patch', id: 'b', origin: '2026-12-01', patch: { status: 'done' }, seq: 8 }, { type: 'note', note: { id: 'n1', text: 'Kalsın', createdAt: '2026-12-09T10:00:00Z' }, seq: 9 }], seq: 9,
  });
  w.hub.s = null;
  await w.hub.alarm();
  assert.deepEqual(w.hub.s.cal.items.map(i => i.id), ['p1']);
  assert.deepEqual(w.hub.s.events.map(e => e.type), ['note'], 'not kaybolmaz');
  assert.deepEqual([...st.m.keys()].filter(k => k.startsWith('ph')), []);
  assert.deepEqual(w.hub.s.drafts, {});
  assert.deepEqual(w.t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id).sort(), [501, 502]);
  await w.run('2026-12-20', '00:00');
  assert.deepEqual(w.times(), ['2026-12-10 20:10'], 'fatura artık hatırlatmaz, plan hatırlatır');
  // Eski uygulamanın yeniden gönderdiği fatura sıradan plana dönüşmez
  const again = await (await w.t.call('/api/sync', { auth: w.auth, body: { proto: 4, cursor: 9, items: [bill, fish()], prefs: {} } })).json();
  assert.equal(again.ok, true);
  assert.deepEqual(w.hub.s.cal.items.map(i => i.id), ['p1']);
});

const vakit = (x = {}, place = {}) => ({ on: true, il: 'İstanbul', ilce: 'Kadıköy', ...place, vakits: Object.fromEntries(['imsak', 'gunes', 'ogle', 'ikindi', 'aksam', 'yatsi'].map(k => [k, { on: false, ...x[k] }])) });
async function prayerWorld(day, time, prayer, items) {
  const w = await world(day, time, items);
  w.set = async p => { w.prayer = p; await w.sync(); };
  await w.set(prayer);
  return w;
}

timed('vakit: varsayılan kapalı, hiçbir servise istek gitmez', async () => {
  const w = await world('2026-12-24', '12:00');
  assert.equal(w.hub.s.cal.prefs.prayer.on, false);
  await w.run('2026-12-26', '12:00');
  assert.deepEqual([w.log.length, w.t.out.length], [0, 0]);
});

timed('vakit: 5 dk kala ve girince gelir, sohbette yalnız sonuncusu kalır', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ikindi: { on: true, rem: [0, 5] }, aksam: { on: true, rem: [0] } }));
  await w.run('2026-12-24', '15:25');
  assert.deepEqual([w.last().at, w.last().text], ['2026-12-24 15:22', '🌤 <b>İkindiye 5 Dakika Kaldı</b>\n15:27 · Kadıköy']);
  await w.run('2026-12-24', '23:59');
  assert.deepEqual(w.times(), ['15:22', '15:27', '17:48'].map(x => '2026-12-24 ' + x));
  assert.equal(w.log[1].text, '🌤 <b>İkindi Vakti Girdi</b>\n15:27 · Kadıköy');
  assert.equal(w.log[2].text, '🌇 <b>Akşam Vakti Girdi</b>\n17:48 · Kadıköy');
  assert.equal(w.log[2].body.reply_markup, undefined);
  const gone = w.t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id);
  assert.deepEqual(gone, [w.log[0].id, w.log[1].id], 'yenisi gelince sade vakit mesajı kalkar');
  await w.run('2026-12-27', '00:00');
  assert.equal(w.log.length, 9, 'her gün üç hatırlatma');
  assert.ok(!w.t.out.some(u => /alquran|quranenc/.test(u)), 'ayet seçilmediyse ayet servisine gidilmez');
  assert.equal(w.t.out.length, 1, 'aylık vakit tek istekle alınır');
  assert.equal(w.t.out[0], 'https://ezanvakti.emushaf.net/vakitler/9541', 'yalnız yer numarası gider');
});

timed('vakit: ay boyunca kesilmez, veri bitmeden kendini tazeler', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ogle: { on: true, rem: [0] } }));
  await w.run('2027-02-24', '12:00');
  assert.equal(w.log.length, 62);
  assert.ok(w.t.out.length >= 3 && w.t.out.length < 30, String(w.t.out.length));
});

timed('vakit: ayet yalnız istenen vakitte, besmeleyle ve en son hatırlatmada gelir', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ogle: { on: true, rem: [0] }, ikindi: { on: true, rem: [15, 5], ayet: true }, aksam: { on: true, rem: [0, 5], ayet: true } }, { verse: { kaynak: 'secme' } }));
  assert.equal(w.hub.s.ayet.ready.length, 6, 'bir günlük ayet önceden hazır');
  w.t.down.add('alquran'); // servis sonradan düşse de ayet gelir
  await w.run('2026-12-24', '23:00');
  const verse = w.log.map(x => x.text.includes(BESMELE_OKU));
  assert.deepEqual([w.times().map(x => x.slice(11)), verse], [['13:09', '15:12', '15:22', '17:43', '17:48'], [false, false, true, false, true]]);
  const [head, title, bes, ...rest] = w.log[2].text.split('\n\n');
  assert.equal(head, '🌤 <b>İkindiye 5 Dakika Kaldı</b>\n15:27 · Kadıköy');
  assert.match(title, /^📖 <b>\S+( \S+)? Suresi(, \d+(\. Ayet|-\d+\. Ayetler))?<\/b>$/);
  assert.equal(bes, `${BESMELE_OKU}\n<i>Rahman ve Rahim olan Allah’ın adıyla</i>`);
  assert.match(rest[0], /^(<b>\d+\.<\/b> )?Kul lehû [bcç]a, sûre\.\n<i>Meal \d+:\d+ &lt;b&gt;<\/i>$/, 'okunuş, altında Türkçe');
  assert.doesNotMatch(w.log[2].text, /\p{Script=Arabic}/u, 'istenmedikçe Arap harfi yok');
  assert.equal(w.log[2].text.split(BESMELE_OKU).length, 2, 'besmele bir kez');
  const gone = w.t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id);
  assert.ok(!gone.includes(w.log[2].id) && !gone.includes(w.log[4].id), 'ayetli mesaj okunmak için kalır');
});

timed('vakit: ayet servisi hiç yanıt vermezse hatırlatma ayetsiz ama vaktinde gelir', async () => {
  const w = await world('2026-12-24', '12:00');
  w.t.down.add('alquran');
  w.prayer = vakit({ ikindi: { on: true, rem: [0], ayet: true } });
  await w.sync();
  await w.run('2026-12-24', '16:00');
  assert.deepEqual(w.log.map(x => [x.at, x.text]), [['2026-12-24 15:27', '🌤 <b>İkindi Vakti Girdi</b>\n15:27 · Kadıköy']]);
  w.t.down.clear();
  await w.run('2026-12-25', '16:00');
  assert.ok(w.last().text.includes(BESMELE_OKU), 'servis dönünce ayet de döner');
});

timed('vakit: ayetler tükenene kadar tekrar etmez', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ogle: { on: true, rem: [0], ayet: true } }));
  const seen = [];
  const all = async n => { seen.length = 0; for (let i = 0; i < n; i++) { const v = await w.hub.takeVerse(); seen.push(v.ref); if (w.hub.s.ayet.ready.length < 3) await w.hub.fillVerses(); } return new Set(seen); };
  assert.deepEqual([...await all(SHORTS.length)].sort(), [...SHORTS].sort(), 'başta yalnız kısa sureler, bütün gelir');
  await w.set(vakit({ ogle: { on: true, rem: [0], ayet: true } }, { verse: { kaynak: 'secme' } }));
  assert.equal((await all(VERSES.length)).size, VERSES.length);
  assert.ok(seen.every(r => VERSES.includes(r)), 'kaynak değişince eskisinden kalan gelmez');
});

timed('vakit: ilk kaynak düşerse Diyanet sayfası, ikisi de düşerse yeniden deneme', async () => {
  const w = await world('2026-12-24', '12:00', [fish({ date: '2026-12-24', time: '12:10' })]);
  w.t.down.add('emushaf'); w.t.down.add('diyanet');
  w.prayer = vakit({ ikindi: { on: true, rem: [0] } });
  await w.sync();
  await w.run('2026-12-24', '12:30');
  assert.deepEqual(w.times(), ['2026-12-24 12:10'], 'vakit alınamasa da planlar aksamaz');
  w.t.down.delete('diyanet');
  await w.run('2026-12-24', '16:00');
  assert.equal(w.last().at, '2026-12-24 15:27');
  assert.ok(w.t.out.length < 40, 'kaynak düşükken aralıklı denenir: ' + w.t.out.length);
});

timed('vakit: ayar açılınca geçmiş vakit için mesaj gelmez, gönderim düşerse yeniden dener', async () => {
  const w = await prayerWorld('2026-12-24', '15:30', vakit({ ikindi: { on: true, rem: [0] }, aksam: { on: true, rem: [0, 180], ayet: true } }));
  await w.run('2026-12-24', '17:00');
  assert.equal(w.log.length, 0, 'üç dakika önce giren ikindi ve geçmiş "3 saat kala" sessiz');
  w.t.failSend = true;
  await w.run('2026-12-24', '17:48');
  w.t.failSend = false;
  await w.run('2026-12-24', '18:30');
  assert.deepEqual(w.times(), ['2026-12-24 17:49']);
  assert.ok(w.last().text.includes(BESMELE_OKU), 'düşen gönderimin ayeti kaybolmaz');
});

timed('vakit: kapatınca ve duraklatınca susar, planlara ve sabah özetine karışmaz', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ikindi: { on: true, rem: [0] }, aksam: { on: true, rem: [0] } }));
  await w.run('2026-12-24', '15:30');
  await w.say('/bugun');
  assert.doesNotMatch(w.t.calls.at(-1).body.text, /İkindi|Akşam/);
  await w.say('10 dakika ertele');
  assert.match(w.t.calls.filter(c => c.method === 'sendMessage').at(-1).body.text, /Ertelenecek bir hatırlatma yok/, 'vakit mesajı plan sanılmaz');
  await w.t.call('/api/pause', { auth: w.auth, body: { paused: true } });
  await w.run('2026-12-24', '20:00');
  await w.t.call('/api/pause', { auth: w.auth, body: { paused: false } });
  await w.set({ ...w.prayer, on: false });
  assert.ok(w.t.calls.some(c => c.method === 'deleteMessage' && c.body.message_id === w.log[0].id), 'kapatınca sohbetteki vakit mesajı da kalkar');
  await w.run('2026-12-26', '20:00');
  assert.equal(w.log.length, 1);
  assert.equal(w.hub.s.vakit, null);
});

timed('vakit: eski uygulama ayarı silemez, deneme mesajı seçime uyar', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ikindi: { on: true, rem: [0], ayet: true }, yatsi: { on: true, rem: [0] } }));
  const old = await (await w.t.call('/api/sync', { auth: w.auth, body: { proto: 4, cursor: 0, items: [], prefs: {} } })).json();
  assert.match(old.error, /kapatıp yeniden aç/);
  assert.equal(w.hub.s.cal.prefs.prayer.on, true);
  const a = await (await w.t.call('/api/vakit-test', { auth: w.auth, body: { key: 'ikindi' } })).json();
  assert.deepEqual(a, { ok: true, verse: true });
  const sent = w.t.calls.filter(c => c.method === 'sendMessage').at(-1).body.text;
  assert.match(sent, /^🌤 <b>İkindi Vakti Girdi<\/b>\n15:27 · Kadıköy/);
  assert.match(sent, /<i>Bu bir deneme\.<\/i>$/);
  const b = await (await w.t.call('/api/vakit-test', { auth: w.auth, body: { key: 'yatsi' } })).json();
  assert.equal(b.verse, false);
  await w.set({ on: true });
  const c = await w.t.call('/api/vakit-test', { auth: w.auth, body: { key: 'yatsi' } });
  assert.equal(c.status, 400);
});

test('vakit adresi: anahtar istemez, yalnız bilinen yeri sorar, aynı yer önbellekten gelir', async () => {
  const t = setup();
  const ok = await (await t.call('/api/vakit?yer=9541', { method: 'GET' })).json();
  const today = dayAt(Date.now(), 'Europe/Istanbul');
  assert.deepEqual(ok.days[today], ['06:48', '08:20', '13:09', '15:27', '17:48', '19:14']);
  await Promise.all([1, 2, 3].map(() => t.call('/api/vakit?yer=9541', { method: 'GET' })));
  assert.equal(t.out.length, 1);
  for (const q of ['', '?yer=1', '?yer=abc', '?yer=9541.5']) assert.equal((await t.call('/api/vakit' + q, { method: 'GET' })).status, 400, q);
  t.down.add('emushaf'); t.down.add('diyanet');
  const down = await t.call('/api/vakit?yer=9535', { method: 'GET' });
  assert.equal(down.status, 400);
  assert.match((await down.json()).error, /alınamadı/);
  assert.equal(t.out.length, 3);
  await t.call('/api/vakit?yer=9535', { method: 'GET' });
  assert.equal(t.out.length, 3, 'bir dakika dolmadan yeniden sorulmaz');
});

test('vakit kaynağı: bozuk satır alınmaz', () => {
  const t = ['06:48', '08:20', '13:09', '15:27', '17:48', '19:14'];
  const raw = { '2026-12-25': t, '2026-12-26': ['06:48', '08:20', '13:09', '15:27', '17:48'], '2026-12-27': ['06:48', '05:20', '13:09', '15:27', '17:48', '19:14'], '2026-12-24': t, '2028-01-01': t, undefined: t, '2026-12-28': [undefined, ...t.slice(1)] };
  assert.deepEqual(Object.keys(cleanDays(raw, '2026-12-25')), ['2026-12-25']);
  assert.throws(() => readEzan('error code: 1015'));
  assert.deepEqual(readDiyanet('<html>bakım</html>'), {});
});

const verseBody = (sure, ar, oku, from = 1) => ({ data: [['quran-simple', ar], ['tr.transliteration', oku]].map(([identifier, list]) => ({ number: sure, edition: { identifier }, ayahs: list.map((text, i) => ({ numberInSurah: from + i, text })) })) });
const encBody = (sure, list, from = 1) => ({ result: list.map((translation, i) => ({ sura: String(sure), aya: String(from + i), translation })) });
const LOOK = { okunus: true, meal: true, arapca: false, tefsir: false, duzen: 'ayet' };
test('ayet: birinci ayetten başlar, her ayet kendi satırında ve kendi numarasıyla', () => {
  const ihlas = readVerse('112:1-4', verseBody(112, [BESMELE + ' قُلْ', 'اللَّهُ', 'لَمْ', 'وَلَمْ'], ['ḳul', 'allâh', 'lem', 'velem']), encBody(112, ['De ki', 'Bir', 'İki', 'Üç[1]']), encBody(112, ['a', 'b', 'c', 'd']));
  assert.deepEqual(ihlas.ayet[0], { no: 1, ar: 'قُلْ', oku: 'Kul.', tr: 'De ki', tef: 'a' });
  assert.deepEqual(verseBlock(ihlas, LOOK), ['📖 <b>İhlâs Suresi</b>', `${BESMELE_OKU}\n<i>Rahman ve Rahim olan Allah’ın adıyla</i>`, '<b>1.</b> Kul.\n<i>De ki</i>', '<b>2.</b> Allâh.\n<i>Bir</i>', '<b>3.</b> Lem.\n<i>İki</i>', '<b>4.</b> Ve lem.\n<i>Üç</i>']);
  assert.deepEqual(verseBlock(ihlas, { ...LOOK, duzen: 'toplu' }).slice(1), [`<b>Okunuşu</b>\n${BESMELE_OKU}\n\n<b>1.</b> Kul.\n<b>2.</b> Allâh.\n<b>3.</b> Lem.\n<b>4.</b> Ve lem.`, '<b>Türkçesi</b>\nRahman ve Rahim olan Allah’ın adıyla\n\n<b>1.</b> De ki\n<b>2.</b> Bir\n<b>3.</b> İki\n<b>4.</b> Üç']);
  assert.equal(verseBlock(ihlas, { ...LOOK, meal: false, arapca: true }).at(-1), '<b>4.</b> وَلَمْ\nVe lem.');
  assert.throws(() => readVerse('112:1-4', verseBody(112, ['قُلْ', 'ا', 'ل', 'و'], ['a', 'b', 'c', 'd']), encBody(112, ['a', 'b', 'c', 'd'])), /besmele/);
  assert.ok(VERSES.every(r => !r.startsWith('9:')) && new Set(VERSES).size === VERSES.length);
  assert.ok(SHORTS.length === 22 && SHORTS.every(r => /^\d+:1-\d+$/.test(r)));
});
test('ayet: tek ayetin numarası başlıkta yazar, besmelenin altında sıra numarası gibi durmaz', () => {
  const v = readVerse('40:44', verseBody(40, ['يَا'], ['yâ'], 44), encBody(40, ['Meal'], 44), encBody(40, ['Açıklama <x>'], 44));
  for (const duzen of ['ayet', 'toplu']) {
    const text = verseBlock(v, { ...LOOK, tefsir: true, duzen }).join('\n');
    assert.ok(text.startsWith('📖 <b>Mü’min Suresi, 44. Ayet</b>'));
    assert.equal(text.match(/44\./g).length, 1, text);
    assert.ok(text.endsWith('<b>💡 Kısa Tefsir</b>\nAçıklama &lt;x&gt;</blockquote>'), text);
  }
});
test('ayet: numarası tutmayan, okunuşu ya da meali eksik yanıt gönderilmez; tefsir eksikse ayet yine gelir', () => {
  const meal = encBody(2, ['Ey'], 153), go = (body, m = meal, t = null) => readVerse('2:153', body, m, t);
  assert.throws(() => go(verseBody(2, ['يَا'], ['yâ'], 154)), /eksik/);
  assert.throws(() => go(verseBody(2, ['Not found'], ['yâ'], 153)), /eksik/);
  assert.throws(() => go(verseBody(2, ['يَا'], [], 153)), /eksik/);
  assert.throws(() => go(verseBody(2, ['يَا'], ['yâ'], 153), encBody(2, ['Ey'], 154)), /eksik/, 'meal başka ayetinse');
  assert.throws(() => go({}), /eksik/);
  const v = go(verseBody(2, ['يَا'], ['yâ'], 153));
  assert.equal(v.ayet[0].tef, '');
  const last = verseBlock(v, { ...LOOK, tefsir: true }).at(-1);
  assert.ok(last.includes('Medine döneminde indi. İniş sırasına göre 87. suredir.') && !last.includes('Kısa Tefsir'));
});
test('tefsir: kısa surede iniş sebebi ve özet, sure başındaki harflerde anlaşılır not', () => {
  const kevser = readVerse('108:1-3', verseBody(108, [BESMELE + ' إِنَّا', 'فَ', 'إِنَّ'], ['innâ', 'fe', 'inne']), encBody(108, ['a', 'b', 'c']), null);
  assert.equal(verseBlock(kevser, { ...LOOK, tefsir: true }).at(-1), `<blockquote><b>🕊 Ne Zaman İndi?</b>\nMekke döneminde indi. İniş sırasına göre 15. suredir. ${KISA[108][0]}\n\n<b>💡 Kısa Tefsir</b>\n${KISA[108][1]}</blockquote>`);
  assert.ok(!verseBlock(kevser, LOOK).join('').includes('Tefsir'), 'tik kapalıysa tefsir gelmez');
  const harf = readVerse('36:1', verseBody(36, [BESMELE + ' يس'], ['yâ-sîn.']), encBody(36, ['Yâ Sîn.[1]']), encBody(36, ['(Yâ Sîn) Bu hususta benzer bir açıklama Bakara suresinin başında zikredilmiştir.']));
  assert.deepEqual([harf.ayet[0].oku, harf.ayet[0].tr], ['Yâsîn.', 'Yâ Sîn.']);
  assert.match(harf.ayet[0].tef, /^Bunlar “hurûf-ı mukattaa”/);
  const order = Array.from({ length: 114 }, (_, i) => +nuzul(i + 1).match(/(\d+)\. suredir/)[1]);
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 114 }, (_, i) => i + 1), 'her sure iniş sırasında bir kez');
  assert.deepEqual([order[95], order[109], order[1]], [1, 114, 87]);
  assert.ok(Object.values(KISA).flat().every(t => t.length > 20 && !/[—"]/.test(t)));
});
test('okunuş: kaynaşan sesler açılır, "ve" ayrı yazılır, alışılmış yazım', () => {
  const T = [
    ['innâ a`ṭaynâke-lkevŝer.', 'إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ', "İnnâ a'taynâkel kevser."],
    ['velem yekül lehû küfüven eḥad.', 'وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ', 'Ve lem yekün lehû küfüven ehad.'],
    ['tebbet yedâ ebî lehebiv vetebb.', 'تَبَّتْ يَدَا أَبِي لَهَبٍ وَتَبَّ', 'Tebbet yedâ ebî lehebin ve tebb.'],
    ['veḳur rabbi zidnî `ilmâ.', 'وَقُلْ رَبِّ زِدْنِي عِلْمًا', 'Ve kul rabbi zidnî ilmâ.'],
    ['selâmün. hiye ḥattâ maṭle`i-lfecr.', 'سَلَامٌ هِيَ حَتَّىٰ مَطْلَعِ الْفَجْرِ', "Selâmün, hiye hattâ matle'il fecr."],
    ['veylül likülli hümezeti-llümezeh.', 'وَيْلٌ لِكُلِّ هُمَزَةٍ لُمَزَةٍ', null],
    ['yâ eyyühe-lleẕîne âmenû', 'يَا أَيُّهَا الَّذِينَ آمَنُوا', 'Yâ eyyühellezîne âmenû.'],
    ['rabbene-ftaḥ beynenâ', 'رَبَّنَا افْتَحْ بَيْنَنَا', 'Rabbeneftah beynenâ.'],
    ['ihdine-ṣṣirâṭa-lmüsteḳîm.', 'اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ', 'İhdines sırâtal müstekîm.'],
    ['allâhu-ṣṣamed.', 'اللَّهُ الصَّمَدُ', 'Allâhüs samed.'],
  ];
  // Kaynağın yazım hataları ve d-t kaynaşması
  T.push(['feḳad ûtiye ḫayran keŝîâ.', 'فَقَدْ أُوتِيَ خَيْرًا كَثِيرًا', 'Fekad ûtiye hayran kesîrâ.'],
    ['müẕâmmetân.', 'مُدْهَامَّتَانِ', 'Müdhâmmetân.'],
    ['ḥayŝü vecettümûhüm.', 'حَيْثُ وَجَدْتُمُوهُمْ', 'Haysü vecedtümûhüm.'],
    ['velâ ene `âbidüm mâ `abettüm.', 'وَلَا أَنَا عَابِدٌ مَا عَبَدْتُمْ', 'Ve lâ ene âbidün mâ abedtüm.'],
    ['ḳat tebeyyene-rruşdü', 'قَدْ تَبَيَّنَ الرُّشْدُ', 'Kad tebeyyener ruşd.'],
    ['fî sebîli-llâhi emvâh. bel aḥyâ\'.', 'فِي سَبِيلِ اللَّهِ أَمْوَاتٌ بَلْ أَحْيَاءٌ', 'Fî sebîlillâhi emvât, bel ahyâ.'],
    ['innâ enşe\'nâhünne inşââ.', 'إِنَّا أَنْشَأْنَاهُنَّ إِنْشَاءً', "İnnâ enşe'nâhünne inşâen."]);
  for (const [raw, ar, want] of T) if (want) assert.equal(okunus(raw, ar), want);
  assert.ok(okunus('veylül likülli', 'وَيْلٌ لِكُلِّ').startsWith('Veylün likülli'), 'kökü v olan kelime bölünmez');
  assert.equal(okunus('elif-lâm-mîm.', 'الم'), 'Elif lâm mîm.');
  assert.equal(okunus('ḳul hüve-llâhü eḥad.'), 'Kul hüvellâhü ehad.', 'Arapçası olmadan da okunur');
});
test('ayet: başlıklar büyük harfle yazılır, uzun mesaj satır ve kutu bozulmadan bölünür', () => {
  assert.deepEqual(['108:1-3', '1:1-7', '2:255', '36:1-5'].map(verseTitle), ['Kevser Suresi', 'Fatiha Suresi', 'Bakara Suresi, 255. Ayet', 'Yâsîn Suresi, 1-5. Ayetler']);
  const packed = packMessages(['a'.repeat(3000), 'b'.repeat(2000), Array(60).fill('c'.repeat(100)).join('\n')]);
  assert.ok(packed.every(m => m.length <= 3900));
  assert.equal(packed.join('\n').split('c'.repeat(100)).length, 61, 'bölünen mesajda satır kaybolmaz');
  const quote = packMessages(['a'.repeat(3000), `<blockquote>${Array(60).fill('d'.repeat(100)).join('\n')}</blockquote>`]);
  assert.ok(quote.every(m => m.length <= 3900 && m.split('<blockquote>').length === m.split('</blockquote>').length));
  assert.equal(quote.join('\n').split('d'.repeat(100)).length, 61);
});
timed('ayet: yükleme sürerken ayar değişirse mesaj yine yeni ayarın ayetiyle gelir', async () => {
  const on = { ogle: { on: true, rem: [0], ayet: true } };
  const w = await prayerWorld('2026-12-24', '12:00', vakit(on));
  const set = verse => { w.hub.s.cal.prefs.prayer = cleanPrayer(vakit(on, { verse })); };
  const go = async (from, to) => {
    set(from); w.hub.s.ayet.ready = []; w.hub.s.ayet.tried = 0;
    const old = w.hub.fillVerses(true);
    set(to);
    const v = await w.hub.takeVerse();
    await old;
    return v;
  };
  assert.ok(VERSES.includes((await go({}, { kaynak: 'secme' })).ref));
  assert.ok(SHORTS.includes((await go({ kaynak: 'secme' }, {})).ref));
  assert.equal((await go({}, { sureler: [67], adet: 3 })).ref, '67:1-3');
  assert.ok(SHORTS.includes((await go({ sureler: [67], adet: 3 }, {})).ref));
  assert.ok(w.hub.s.ayet.ready.every(v => SHORTS.includes(v.ref)), 'eski ayarın ayeti sırada kalmaz');
});
timed('ayet: 6.1’den kalan hazır ayetler eski yazımla gitmez, sıradaki yer korunur', async () => {
  const p = vakit({ ogle: { on: true, rem: [0], ayet: true } }, { verse: { sureler: [67], adet: 3, tefsir: true } });
  const w = await prayerWorld('2026-12-24', '12:00', p);
  const old = w.hub.s.ayet;
  old.ready = [{ ref: '67:13-15', ayet: [{ no: 13, ar: 'x', oku: 'ESKİ', tr: 'ESKİ' }] }, { ref: '67:16-18', ayet: [{ no: 16, ar: 'x', oku: 'ESKİ', tr: 'ESKİ' }] }];
  old.marks[67] = 19;
  await w.hub.save('ayet');
  w.hub.s = null;
  await w.run('2026-12-24', '14:00');
  assert.match(w.last().text, /Mülk Suresi, 13-15\. Ayetler/);
  assert.ok(!w.last().text.includes('ESKİ') && w.last().text.includes('Tefsir 67:13 &lt;b&gt;'));
  // Eski sürüm açık kalırsa yeni tikleri silmez
  await w.t.call('/api/sync', { auth: w.auth, body: { proto: 6, cursor: w.hub.s.seq, items: [], prefs: { prayer: { ...p, verse: { sureler: [67], adet: 3 } } } } });
  assert.equal(w.hub.s.cal.prefs.prayer.verse.tefsir, true);
});
timed('ayet: seçilen sureler sırayla gelir, bitince öbürüne geçer, deneme sırayı bozmaz', async () => {
  const p = vakit({ ogle: { on: true, rem: [0], ayet: true } });
  const w = await prayerWorld('2026-12-24', '12:00', { ...p, verse: { sureler: [67, 108], adet: 10 } });
  const title = () => w.last().text.match(/📖 <b>(.+?)<\/b>/)[1];
  await w.t.call('/api/vakit-test', { auth: w.auth, body: { key: 'ogle' } });
  assert.match(lastSent(w.t).body.text, /Mülk Suresi, 1-10\. Ayetler/);
  const seen = [];
  for (let d = 24; d < 30; d++) { await w.run(`2026-12-${d}`, '14:00'); seen.push(title()); }
  assert.deepEqual(seen, ['Mülk Suresi, 1-10. Ayetler', 'Mülk Suresi, 11-20. Ayetler', 'Mülk Suresi, 21-30. Ayetler', 'Kevser Suresi', 'Mülk Suresi, 1-10. Ayetler', 'Mülk Suresi, 11-20. Ayetler']);
  // Ayet sayısı değişince kaldığı yerden sürer
  await w.set({ ...p, verse: { sureler: [67, 108], adet: 3 } });
  await w.run('2026-12-30', '14:00');
  assert.equal(title(), 'Mülk Suresi, 21-23. Ayetler');
  assert.equal((await (await w.t.call('/api/ayet', { auth: w.auth, body: {} })).json()).next, 'Mülk Suresi, 24-26. Ayetler');
  assert.equal((await (await w.t.call('/api/ayet', { auth: w.auth, body: { do: 'restart' } })).json()).next, 'Mülk Suresi, 1-3. Ayetler');
  await w.set({ ...p, verse: { sureler: [] } });
  await w.run('2026-12-31', '14:00');
  assert.ok(SHORTS.includes(w.hub.s.ayet.ready[0].ref), 'kısa surelere dönünce hazır bekleyen sıra ayetleri kalkar');
});

// Servisin gerçek yanıtı (İhlâs, 112). Hareke sırası elle yazılan metinden farklı olabildiği için uydurma veri yetmez.
test('ayet: gerçek yanıtta sure başındaki besmele ayrılır', () => {
  const MEAL = encBody(112, ['De ki: O Allah birdir.', "Allah Samed'dir.", 'Doğurmamıştır, doğurulmamıştır.', "O'nun hiçbir dengi yoktur."]);
  const v = readVerse('112:1-4', {"data": [{"number": 112, "numberOfAyahs": 4, "edition": {"identifier": "quran-simple"}, "ayahs": [{"numberInSurah": 1, "text": "\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650 \u0642\u064f\u0644\u0652 \u0647\u064f\u0648\u064e \u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0623\u064e\u062d\u064e\u062f\u064c"}, {"numberInSurah": 2, "text": "\u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0627\u0644\u0635\u0651\u064e\u0645\u064e\u062f\u064f"}, {"numberInSurah": 3, "text": "\u0644\u064e\u0645\u0652 \u064a\u064e\u0644\u0650\u062f\u0652 \u0648\u064e\u0644\u064e\u0645\u0652 \u064a\u064f\u0648\u0644\u064e\u062f\u0652"}, {"numberInSurah": 4, "text": "\u0648\u064e\u0644\u064e\u0645\u0652 \u064a\u064e\u0643\u064f\u0646\u0652 \u0644\u064e\u0647\u064f \u0643\u064f\u0641\u064f\u0648\u064b\u0627 \u0623\u064e\u062d\u064e\u062f\u064c"}]}, {"number": 112, "numberOfAyahs": 4, "edition": {"identifier": "tr.transliteration"}, "ayahs": [{"numberInSurah": 1, "text": "ḳul hüve-llâhü eḥad."}, {"numberInSurah": 2, "text": "allâhu-ṣṣamed."}, {"numberInSurah": 3, "text": "lem yelid velem yûled."}, {"numberInSurah": 4, "text": "velem yekül lehû küfüven eḥad."}]}]}, MEAL);
  assert.deepEqual(v.ayet.map(a => a.oku), ['Kul hüvellâhü ehad.', 'Allâhüs samed.', 'Lem yelid ve lem yûled.', 'Ve lem yekün lehû küfüven ehad.']);
  assert.equal(v.ayet[0].ar, '\u0642\u064f\u0644\u0652 \u0647\u064f\u0648\u064e \u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0623\u064e\u062d\u064e\u062f\u064c');
  assert.equal(v.ayet[3].tr, "O'nun hiçbir dengi yoktur.");
});

// ---------- 6.1: Akıllı Takip ----------
const LAUNDRY = 'Çamaşırları makineden al, 1 saat sonra bana hatırlat';
const quick = async (w, text) => (await w.t.call('/api/quick', { auth: w.auth, body: { text } })).text();
const lastCard = w => w.t.calls.filter(c => c.method === 'sendMessage' && c.id).at(-1);
const plans = w => w.hub.s.cal.items.filter(i => i.status === 'pending').map(i => `${i.date} ${i.time} ${i.title}`);
// 2026-12-24 perşembe. Akşam 17:00'de başlayıp gece 01:00'de biten iş, cuma ve cumartesi.
const NIGHT = { work: { 5: { from: '17:00', to: '01:00' }, 6: { from: '17:00', to: '01:00' } } };

timed('akıllı takip: çamaşır zinciri eklenmeden yürür, katlama işe ve uykuya denk gelmez', async () => {
  const w = await world('2026-12-24', '20:00');
  w.assist = NIGHT;
  await w.sync();
  assert.match(await quick(w, LAUNDRY), /Çamaşırları makineden al/);
  await w.run('2026-12-24', '21:01');
  assert.deepEqual(w.times(), ['2026-12-24 21:00']);
  await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
  await w.run('2026-12-24', '21:40');
  assert.deepEqual([w.last().at, w.last().text], ['2026-12-24 21:31', '🧺 <b>Çamaşırları astın mı?</b>']);
  assert.deepEqual(w.last().body.reply_markup.inline_keyboard.flat().map(b => b.text), ['✅ Evet', '❌ Hayır']);
  await press(w.t, btn(w.last(), 'Evet'), w.last().id);
  assert.match(w.card().text, /Harika.*Çamaşırları topla, katla, dolaba diz<\/b>\nCumartesi 10:30/s);
  assert.deepEqual(plans(w), ['2026-12-26 10:30 Çamaşırları topla, katla, dolaba diz'], 'cuma akşamı işte, cumartesi sabahı evde');
  assert.equal((await w.sync()).length, 2, 'plan uygulamada da görünür');
  await w.run('2026-12-26', '10:30');
  assert.deepEqual([w.log.length, w.last().at], [3, '2026-12-26 10:30']);
  await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
  await w.run('2026-12-28', '00:00');
  assert.equal(w.log.length, 3, 'zincir orada biter');
});

timed('akıllı takip: her günün kendi çalışma saati geçerlidir', async () => {
  const w = await world('2026-12-24', '08:00');
  // Perşembe gündüz, cuma gece; cumartesi izin.
  w.assist = { work: { 4: { from: '09:00', to: '18:00' }, 5: { from: '17:00', to: '01:00' } } };
  await w.sync();
  const busy = busyTimes([], w.hub.s.cal.prefs, zonedMs('2026-12-24', '00:00', TZ), zonedMs('2026-12-26', '23:00', TZ)).map(r => r.map(ms => `${dayAt(ms, TZ)} ${hmAt(ms, TZ)}`));
  assert.deepEqual(busy, [['2026-12-24 09:00', '2026-12-24 18:00'], ['2026-12-25 17:00', '2026-12-26 01:00']]);
});

timed('akıllı takip: çalışma saati girilmemişse de katlama akşama değil ertesi sabaha kalır', async () => {
  const w = await world('2026-12-24', '20:00');
  await w.sync();
  await quick(w, LAUNDRY);
  await w.run('2026-12-24', '21:01');
  await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
  await w.run('2026-12-24', '21:40');
  await press(w.t, btn(w.last(), 'Evet'), w.last().id);
  assert.deepEqual(plans(w), ['2026-12-26 10:00 Çamaşırları topla, katla, dolaba diz']);
});

timed('akıllı takip: Hayır deyince süre sorulur, yazarak da söylenir, sonraki sefer daha doğru sorar', async () => {
  const w = await world('2026-12-24', '12:00', [fish({ title: 'Çamaşırları makineden al', date: '2026-12-24', time: '13:00' })]);
  await w.run('2026-12-24', '13:00');
  await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
  await w.run('2026-12-24', '13:35');
  const ask = w.last().id;
  await press(w.t, btn(w.last(), 'Hayır'), ask);
  assert.match(w.card().text, /Ne zaman tekrar sorayım/);
  await w.say('45 dk');
  assert.equal(w.drafts(), 0, 'süre yeni plan sanılmaz');
  assert.ok(deleted(w.t).includes(ask));
  await w.run('2026-12-24', '15:00');
  assert.equal(w.last().at, '2026-12-24 14:20');
  await w.say('evet');
  assert.match(plans(w)[0], /2026-12-25 15:00 Çamaşırları topla/);
  assert.equal(w.hub.s.brain.links['#camasir.al'].after, 75, 'soru erken geldi, bir dahakine geç sorar');
});

timed('akıllı takip: yazılan "astım" anlaşılır, kendisi eklenince sormaz, iki kez silinince önermez', async () => {
  const w = await world('2026-12-24', '12:00');
  await w.say('Çamaşırları astım');
  assert.equal(w.drafts(), 0);
  assert.match(lastCard(w).body.text, /Çamaşırları topla/);
  const undo = btn(lastCard(w), 'Ekleme');
  await press(w.t, undo, lastCard(w).id);
  assert.deepEqual(plans(w), []);
  await w.run('2026-12-24', '14:00');
  await w.say('çamaşırları astım');
  await press(w.t, btn(lastCard(w), 'Ekleme'), lastCard(w).id);
  await w.run('2026-12-24', '16:00');
  await w.say('çamaşırları astım');
  assert.deepEqual(plans(w), [], 'iki kez istenmedi');
  // Sorulacak işi kullanıcı kendisi planladıysa soru düşer
  await w.say('Bulaşık makinesini çalıştırdım');
  assert.equal(w.hub.s.brain.asks.length, 1);
  assert.match(await quick(w, 'Bulaşıkları yarın 10da makineden çıkar'), /Bulaşık/);
  assert.equal(w.hub.s.brain.asks.length, 0);
});

timed('akıllı takip: uygulamada bitirilen işin devamı sorulur, geri alınınca soru düşer', async () => {
  const w = await world('2026-12-24', '12:00', [fish({ id: 'c1', title: 'Çamaşırları makineden al', date: '2026-12-24', time: '11:30' })]);
  const mark = status => w.sync(list => list.map(i => (i.id === 'c1' && i.status !== status ? { ...i, status, updatedAt: new Date(Date.now()).toISOString() } : i)));
  await mark('done');
  assert.equal(w.hub.s.brain.asks.length, 1);
  await mark('pending');
  assert.equal(w.hub.s.brain.asks.length, 0);
  await mark('done');
  await w.run('2026-12-24', '12:40');
  assert.match(w.last().text, /astın mı/);
  await w.say('hayır');
  w.assist = { on: false };
  await w.sync();
  assert.ok(deleted(w.t).includes(w.last().id), 'kapatınca bekleyen soru kalkar');
  await w.run('2026-12-27', '12:00');
  assert.equal(w.log.length, 1);
});

timed('akıllı takip: aynı gün ve saatte yapılan iş öğrenilir ve önceden sorulur', async () => {
  const w = await world('2026-12-03', '20:00');
  for (const day of ['2026-12-03', '2026-12-10']) {
    await w.run(day, '20:00');
    await quick(w, LAUNDRY);
    await w.run(day, '21:00');
    await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
    await w.run(day, '21:31');
    await press(w.t, btn(w.last(), 'Evet'), w.last().id);
  }
  await w.run('2026-12-17', '20:01');
  assert.equal(w.last().at, '2026-12-17 20:00');
  assert.match(w.last().text, /^🧺 <b>Çamaşırları makineden al<\/b>\nPerşembe günleri çamaşır yıkıyorsun\. Bugün de 21:00'de hatırlatayım mı\?$/);
  await press(w.t, btn(w.last(), 'Evet'), w.last().id);
  assert.ok(plans(w).includes('2026-12-17 21:00 Çamaşırları makineden al'), plans(w).join());
  const view = await (await w.t.call('/api/akil', { auth: w.auth, method: 'GET' })).json();
  assert.deepEqual(view.habits.map(h => [h.title, h.when, h.time]), [['Çamaşırları makineden al', 'Perşembe günleri', '21:00']]);
  // Bir hafta sonra düzenli plana çevrilir, bir daha sorulmaz
  await w.run('2026-12-24', '20:01');
  await press(w.t, btn(w.last(), 'Her Perşembe'), w.last().id);
  const weekly = w.hub.s.cal.items.find(i => i.repeat === 'weekly');
  assert.deepEqual([weekly.title, weekly.weekdays, weekly.time], ['Çamaşırları makineden al', [4], '21:00']);
  const n = w.log.length;
  await w.run('2026-12-31', '20:30');
  assert.ok(!w.log.slice(n).some(x => /hatırlatayım mı/.test(x.text)));
});

timed('akıllı takip: listede olmayan işin devamını AI bulur, sonucu saklar; ilgisizse susar', async () => {
  const w = await world('2026-12-24', '12:00');
  const asked = [];
  w.t.env.AI.run = async (model, input) => {
    const title = input.messages.at(-1).content; asked.push(title);
    const out = /halı/i.test(title) ? { devam: true, is: 'Halıyı yıkamacıdan al', soru: 'Halıyı yıkamacıdan aldın mı?', dakika: 60, emin: 5 } : { devam: false, is: '', soru: '', dakika: 0, emin: 5 };
    return { choices: [{ message: { content: JSON.stringify(out) } }] };
  };
  const add = async (title, time) => { await quick(w, `${title} bugün ${time}`); await w.run('2026-12-24', time); await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id); };
  await add('Halıyı yıkamaya ver', '13:00');
  await add('Kediye mama ver', '13:10');
  await add('Kediye mama ver', '13:20');
  assert.deepEqual(asked, ['Halıyı yıkamaya ver', 'Kediye mama ver'], 'aynı iş ikinci kez sorulmaz');
  await w.run('2026-12-24', '14:01');
  assert.match(w.last().text, /Halıyı yıkamacıdan aldın mı\?.*Bunu ben tahmin ettim/s);
  await press(w.t, btn(w.last(), 'Hayır'), w.last().id);
  await press(w.t, `q:${w.hub.s.brain.asks[0].id}:m`, w.last().id);
  assert.equal(w.hub.s.brain.asks.length, 0);
  await add('Halıyı yıkamaya ver', '15:00');
  await w.run('2026-12-24', '23:00');
  assert.equal(w.last().at, '2026-12-24 14:50', 'bir daha sorma denince sormaz');
  assert.equal(asked.length, 2);
});

timed('akıllı takip: kullanıcının kendi sırası öğrenilir', async () => {
  const w = await world('2026-12-07', '09:00');
  w.t.env.AI.run = async () => ({ choices: [{ message: { content: '{"devam":false,"is":"","soru":"","dakika":0,"emin":5}' } }] });
  for (const day of ['07', '09', '14']) {
    await w.run('2026-12-' + day, '10:00');
    await quick(w, 'Arabayı yıkat bugün 11:00');
    await w.run('2026-12-' + day, '11:00');
    await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
    if (day === '14') break;
    await w.run('2026-12-' + day, '11:20');
    await quick(w, 'Lastiklere hava bas bugün 13:00');
    await w.run('2026-12-' + day, '13:00');
    await press(w.t, btn(w.last(), 'Tamamlandı'), w.last().id);
  }
  await w.run('2026-12-14', '11:05');
  assert.match(w.last().text, /Lastiklere hava bas<\/b>\n“Arabayı yıkat” bitince genelde bunu da yapıyorsun\. Bugün 13:00 için ekleyeyim mi\?/);
  await press(w.t, btn(w.last(), 'Evet'), w.last().id);
  assert.ok(plans(w).includes('2026-12-14 13:00 Lastiklere hava bas'));
});

timed('akıllı takip: "yaptım" son hatırlatmayı bitirir, yanıtsız soru kalkar, üçüncüden sonra sorulmaz', async () => {
  const w = await world('2026-12-20', '08:00', [20, 21, 22, 23].map(d => fish({ id: 'b' + d, title: 'Bulaşık makinesini çalıştır', date: `2026-12-${d}`, time: '12:00' })));
  for (const d of [20, 21, 22]) {
    await w.run(`2026-12-${d}`, '12:01');
    await w.say('yaptım');
    assert.equal(w.hub.s.cal.items.find(i => i.id === 'b' + d).status, 'done');
    await w.run(`2026-12-${d}`, '15:00');
    assert.match(w.last().text, /boşalttın mı/);
  }
  await w.run('2026-12-23', '12:00');
  await w.say('yaptım');
  await w.run('2026-12-23', '23:00');
  assert.equal(w.last().at, '2026-12-23 12:00', 'üç kez yanıtsız kalan soru bırakılır');
  await w.run('2026-12-24', '12:00');
  assert.match(w.last().text, /Her gün bu saatlerde yapıyorsun\. Bugün de 12:00'de hatırlatayım mı/);
  assert.equal(w.drafts(), 0);
});

timed('akıllı takip: eski uygulama yeni ayarları silemez, öğrenilenler unutulur', async () => {
  const w = await world('2026-12-24', '12:00');
  w.assist = NIGHT;
  await w.sync();
  await w.t.call('/api/sync', { auth: w.auth, body: { proto: 5, cursor: 0, items: [], prefs: {} } });
  assert.deepEqual(w.hub.s.cal.prefs.assist.work, NIGHT.work);
  await w.say('çamaşır makinesini çalıştırdım');
  let v = await (await w.t.call('/api/akil', { auth: w.auth, body: {} })).json();
  assert.deepEqual([v.waiting.length, v.awake.from, v.awake.to, v.on], [1, '09:30', '02:30', true]);
  v = await (await w.t.call('/api/akil', { auth: w.auth, body: { do: 'forget' } })).json();
  assert.deepEqual([v.waiting.length, v.seen, v.links.length], [0, 0, 0]);
});

test('akıllı takip: aynı iş tanınır, benzemeyenler karışmaz', () => {
  const key = t => taskKey(t);
  assert.deepEqual(['Çamaşırları makineden al', 'Çamaşırları as', 'Çamaşır makinesini çalıştır', 'Kan tahlili ver'].map(key), ['#camasir.al', '#camasir.as', '#camasir.yika', '#tahlil']);
  for (const t of ['Çamaşır suyu al', 'Çamaşır makinesi al', 'Kanepe ver', 'Ocak ayı raporunu yaz', 'Yemek sipariş et', 'Bulaşıkları yıka']) assert.notEqual(key(t)[0], '#', t);
  assert.ok(sameWords(fold('kedinin kumunu değiştir'), fold('Kedi kumu değiştir')));
  assert.ok(!sameWords(fold('Ahmeti ara'), fold('Mehmeti ara')) && !sameWords(fold('süt al'), fold('ekmek al')));
  assert.deepEqual(['Çamaşırları astım.', 'Kedinin kumunu değiştirmedim', 'Çamaşırları astın mı?', 'yarın gideceğim'].map(reported), ['Çamaşırları as', '', '', '']);
  assert.deepEqual(['Evet', 'evet astım', 'Hayır', 'daha değil', 'yok olmadı', 'Evet market listesi hazırlanacak yarın akşama'].map(yesNo), ['y', 'y', 'n', 'n', 'n', '']);
  assert.deepEqual(['21:00', '19:30', '18:45', '10:00', '09:20', '06:00', '13:40', '04:00', '00:00'].map(atClock), ["21:00'de", "19:30'da", "18:45'te", "10:00'da", "09:20'de", "06:00'da", "13:40'ta", "04:00'te", "00:00'da"]);
});
test('akıllı takip: AI önerisi denetlenir, dağınık saatlerden alışkanlık çıkmaz', () => {
  const ok = { devam: true, is: 'Halıyı al', soru: 'Halıyı aldın mı?', dakika: 60, emin: 5 };
  assert.deepEqual(readNext('Halıyı yıkamaya ver', ok), { title: 'Halıyı al', ask: 'Halıyı aldın mı?', after: 60 });
  for (const bad of [{ emin: 2 }, { soru: 'Halıyı al' }, { dakika: 0 }, { is: '' }, { devam: false }]) assert.equal(readNext('Halıyı yıkamaya ver', { ...ok, ...bad }), false);
  assert.equal(readNext('Halıyı al', ok), false, 'aynı iş yeniden önerilmez');
  const b = newBrain(), now = ist('2026-12-24', '12:00');
  const put = (k, day, time) => b.log.push({ k, t: k, id: k + day + time, a: 0, p: 0, d: ist(day, time) });
  put('a', '2026-12-10', '09:00'); put('a', '2026-12-17', '20:00');          // saat tutmuyor
  put('b', '2026-11-05', '20:00'); put('b', '2026-12-17', '20:00');          // haftaların çoğunda yok
  for (const d of ['21', '22', '23']) put('c', '2026-12-' + d, '08:00');     // üç gün yetmez
  for (const d of ['04', '09', '14', '19']) put('d', '2026-12-' + d, '18:00'); // beş günde bir
  assert.deepEqual(habitsOf(b, now, TZ).map(h => [h.k, h.every, h.min]), [['d', 5, 1080]]);
});
