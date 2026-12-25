import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { ReminderHub } from '../worker/index.js';
import { webhookSecret } from '../worker/hub.js';
import { nextLine } from '../worker/telegram.js';
import { BESMELE, VERSES, readVerse, sureName } from '../worker/ayet.js';
import { readEzan, readDiyanet, cleanDays, fetchDays } from '../worker/vakit.js';
import { MONTHS, dayAdd, cleanPrefs, clockAt, fromMin, zonedMs, dayAt, hmAt, cleanItem, patchOccurrence, makeSnooze } from '../web/js/core.js';
import { applyEvent } from '../web/js/store.js';
import { existsSync } from 'node:fs';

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
    const ayahs = f => Array.from({ length: n }, (_, i) => ({ numberInSurah: from + i, text: f(from + i) }));
    return Response.json({ code: 200, data: [
      { number: sure, numberOfAyahs: 300, edition: { identifier: 'quran-simple' }, ayahs: ayahs(a => (a === 1 && sure !== 1 ? BESMELE + ' ' : '') + `آية ${sure}:${a}`) },
      { number: sure, numberOfAyahs: 300, edition: { identifier: 'tr.diyanet' }, ayahs: ayahs(a => `Meal ${sure}:${a} <b>`) },
    ] });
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
  assert.ok(t.calls.some(c => c.method === 'sendMessage' && /Telegram'a bağlan/.test(c.body.text)));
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
  await press(t, btn(lastSent(t), 'Hafta içi'));
  assert.match(lastSent(t).body.text, /Hafta içi her gün/);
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
      const r = await (await t.call('/api/sync', { auth, body: { proto: 5, cursor, items: local, prefs: { timeZone: TZ, prayer: w.prayer } } })).json();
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
  assert.deepEqual(labels, ['10 dk', '20 dk', '30 dk', '1 saat', '2 saat', 'Yarın', '← Geri'], 'elle gir düğmesi yok');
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
  await press(t, btn(added, 'Geri al'), added.body.message_id);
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
  assert.deepEqual([w.last().at, w.last().text], ['2026-12-24 15:22', '🌤 <b>İkindiye 5 dakika kaldı</b>\n15:27 · Kadıköy']);
  await w.run('2026-12-24', '23:59');
  assert.deepEqual(w.times(), ['15:22', '15:27', '17:48'].map(x => '2026-12-24 ' + x));
  assert.equal(w.log[1].text, '🌤 <b>İkindi vakti girdi</b>\n15:27 · Kadıköy');
  assert.equal(w.log[2].text, '🌇 <b>Akşam vakti girdi</b>\n17:48 · Kadıköy');
  assert.equal(w.log[2].body.reply_markup, undefined);
  const gone = w.t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id);
  assert.deepEqual(gone, [w.log[0].id, w.log[1].id], 'yenisi gelince sade vakit mesajı kalkar');
  await w.run('2026-12-27', '00:00');
  assert.equal(w.log.length, 9, 'her gün üç hatırlatma');
  assert.ok(!w.t.out.some(u => u.includes('alquran')), 'ayet seçilmediyse ayet servisine gidilmez');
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
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ogle: { on: true, rem: [0] }, ikindi: { on: true, rem: [15, 5], ayet: true }, aksam: { on: true, rem: [0, 5], ayet: true } }));
  assert.equal(w.hub.s.ayet.ready.length, 6, 'bir günlük ayet önceden hazır');
  w.t.down.add('alquran'); // servis sonradan düşse de ayet gelir
  await w.run('2026-12-24', '23:00');
  const verse = w.log.map(x => x.text.includes(BESMELE));
  assert.deepEqual([w.times().map(x => x.slice(11)), verse], [['13:09', '15:12', '15:22', '17:43', '17:48'], [false, false, true, false, true]]);
  const [head, bes, ...rest] = w.log[2].text.split('\n\n');
  assert.equal(head, '🌤 <b>İkindiye 5 dakika kaldı</b>\n15:27 · Kadıköy');
  assert.equal(bes, `${BESMELE}\n<i>Rahman ve Rahim olan Allah’ın adıyla</i>`);
  assert.match(rest[0], /^آية \d+:\d+\nMeal \d+:\d+ &lt;b&gt;$/, 'önce Arapça, altında Türkçe');
  assert.match(rest.at(-1), /^📖 <i>.+ suresi.* · Diyanet meali<\/i>$/);
  assert.equal(w.log[2].text.split(BESMELE).length, 2, 'besmele bir kez');
  const gone = w.t.calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id);
  assert.ok(!gone.includes(w.log[2].id) && !gone.includes(w.log[4].id), 'ayetli mesaj okunmak için kalır');
});

timed('vakit: ayet servisi hiç yanıt vermezse hatırlatma ayetsiz ama vaktinde gelir', async () => {
  const w = await world('2026-12-24', '12:00');
  w.t.down.add('alquran');
  w.prayer = vakit({ ikindi: { on: true, rem: [0], ayet: true } });
  await w.sync();
  await w.run('2026-12-24', '16:00');
  assert.deepEqual(w.log.map(x => [x.at, x.text]), [['2026-12-24 15:27', '🌤 <b>İkindi vakti girdi</b>\n15:27 · Kadıköy']]);
  w.t.down.clear();
  await w.run('2026-12-25', '16:00');
  assert.ok(w.last().text.includes(BESMELE), 'servis dönünce ayet de döner');
});

timed('vakit: ayetler tükenene kadar tekrar etmez', async () => {
  const w = await prayerWorld('2026-12-24', '12:00', vakit({ ogle: { on: true, rem: [0], ayet: true } }));
  const seen = [];
  for (let i = 0; i < VERSES.length; i++) { const v = await w.hub.takeVerse(); seen.push(v.ref); if (w.hub.s.ayet.ready.length < 3) await w.hub.fillVerses(); }
  assert.equal(new Set(seen).size, VERSES.length);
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
  assert.ok(w.last().text.includes(BESMELE), 'düşen gönderimin ayeti kaybolmaz');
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
  assert.match(sent, /^🌤 <b>İkindi vakti girdi<\/b>\n15:27 · Kadıköy/);
  assert.match(sent, /<i>Bu bir deneme<\/i>$/);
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

test('ayet: eksik yanıt ayet sayılmaz, besmele iki kez yazılmaz, ortak meal bir kez', () => {
  const body = (sure, total, ar, tr, from = 1) => ({ data: [['quran-simple', ar], ['tr.diyanet', tr]].map(([identifier, list]) => ({ number: sure, numberOfAyahs: total, edition: { identifier }, ayahs: list.map((text, i) => ({ numberInSurah: from + i, text })) })) });
  const ihlas = readVerse('112:1-4', body(112, 4, [BESMELE + ' قُلْ', 'اللَّهُ', 'لَمْ', 'وَلَمْ'], ['De ki', 'Bir', 'İki', 'İki']));
  assert.deepEqual(ihlas, { ref: '112:1-4', label: 'İhlâs suresi', rows: [[['قُلْ'], 'De ki'], [['اللَّهُ'], 'Bir'], [['لَمْ', 'وَلَمْ'], 'İki']] });
  assert.equal(readVerse('2:153', body(2, 286, ['يَا'], ['Ey'], 153)).label, 'Bakara suresi, 153. ayet');
  assert.equal(readVerse('94:7-8', body(94, 8, ['فَ', 'وَ'], ['a', 'b'], 7)).label, 'İnşirâh suresi, 7-8. ayetler');
  assert.throws(() => readVerse('112:1-4', body(112, 4, ['قُلْ', 'ا', 'ل', 'و'], ['a', 'b', 'c', 'd'])), /besmele/);
  assert.throws(() => readVerse('2:153', body(2, 286, ['يَا'], ['Ey'], 154)), /eksik/);
  assert.throws(() => readVerse('2:153', body(2, 286, ['Not found'], ['Ey'], 153)), /eksik/);
  assert.throws(() => readVerse('2:153', {}), /eksik/);
  assert.equal(sureName(114), 'Nâs');
  assert.ok(VERSES.every(r => !r.startsWith('9:')) && new Set(VERSES).size === VERSES.length);
});

// Servisin gerçek yanıtı (İhlâs, 112). Hareke sırası elle yazılan metinden farklı olabildiği için uydurma veri yetmez.
test('ayet: gerçek yanıtta sure başındaki besmele ayrılır', () => {
  const v = readVerse('112:1-4', {"data": [{"number": 112, "numberOfAyahs": 4, "edition": {"identifier": "quran-simple"}, "ayahs": [{"numberInSurah": 1, "text": "\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0651\u064e\u0647\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0652\u0645\u064e\u0670\u0646\u0650 \u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650 \u0642\u064f\u0644\u0652 \u0647\u064f\u0648\u064e \u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0623\u064e\u062d\u064e\u062f\u064c"}, {"numberInSurah": 2, "text": "\u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0627\u0644\u0635\u0651\u064e\u0645\u064e\u062f\u064f"}, {"numberInSurah": 3, "text": "\u0644\u064e\u0645\u0652 \u064a\u064e\u0644\u0650\u062f\u0652 \u0648\u064e\u0644\u064e\u0645\u0652 \u064a\u064f\u0648\u0644\u064e\u062f\u0652"}, {"numberInSurah": 4, "text": "\u0648\u064e\u0644\u064e\u0645\u0652 \u064a\u064e\u0643\u064f\u0646\u0652 \u0644\u064e\u0647\u064f \u0643\u064f\u0641\u064f\u0648\u064b\u0627 \u0623\u064e\u062d\u064e\u062f\u064c"}]}, {"number": 112, "numberOfAyahs": 4, "edition": {"identifier": "tr.diyanet"}, "ayahs": [{"numberInSurah": 1, "text": "De ki: O Allah bir tektir."}, {"numberInSurah": 2, "text": "Allah her şeyden müstağni ve her şey O'na muhtaçtır."}, {"numberInSurah": 3, "text": "O doğurmamış ve doğmamıştır."}, {"numberInSurah": 4, "text": "Hiçbir şey O'na denk değildir."}]}]});
  assert.equal(v.rows[0][0][0], '\u0642\u064f\u0644\u0652 \u0647\u064f\u0648\u064e \u0627\u0644\u0644\u0651\u064e\u0647\u064f \u0623\u064e\u062d\u064e\u062f\u064c');
  assert.deepEqual(v.rows.map(r => r[1]), ["De ki: O Allah bir tektir.", "Allah her şeyden müstağni ve her şey O'na muhtaçtır.", "O doğurmamış ve doğmamıştır.", "Hiçbir şey O'na denk değildir."]);
});
