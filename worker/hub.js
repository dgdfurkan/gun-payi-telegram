// Durable Object. 'meta' örneği bağlantı kodlarını ve bot ayarını, 'chat:<id>' örnekleri
// her kullanıcının plan aynasını, olay kuyruğunu ve hatırlatma alarmını tutar.
import { DurableObject } from 'cloudflare:workers';
import { jobsFor, cleanItem, cleanNag, cleanReminders, cleanPrefs, dayAt, dayAdd, hmAt, whenAt, zonedMs, patchOccurrence, occurrence, statusOf, activeOn, isBill, makeSnooze, snoozeOf, movedTo, readRem, monthRem, MINUTE, MAX_MINUTES, uid, weekday, toMin, fromMin, PRAYER_TZ, prayerPlace, prayerJobs, wantsVerse, dayVakits, nowVakit, daysAhead, sureOf } from '../web/js/core.js';
import { parse, toItem, parseDurations, parseClock, parseNag, parseSpan, parseUntil, surpriseNote } from '../web/js/parse.js';
import { tg, send, buttons, esc, HELP, reminderMessage, nextLine, snoozedMessage, snoozeMenuMessage, reminderButtons, addedMessage, dayList, inboxList, digestMessage, draftView, prayerMessage } from './telegram.js';
import { fetchDays } from './vakit.js';
import { fetchVerse, fetchChunk, shuffled, verseBlock, verseTitle, packMessages, readRef, VERSES, SHORTS } from './ayet.js';
import { Follow } from './follow.js';
import { transcribe, aiParse } from './ai.js';

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const randomCode = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => ABC[x % ABC.length]).join('');
// Eski önbellekten açılan uygulama tanımadığı alanı aynadan silerdi. Senkron 1 (5.6 öncesi) ertelemeyi
// ve yeni tekrar türlerini, senkron 4 (5.x) namaz vakti ayarını tanımaz. Senkron 5 (6.0) ayet görünüşünü ve
// Akıllı Takip'i, senkron 6 (6.1) kısa tefsiri ve ayet kaynağını tanımaz; onların sunucudaki hâli korunur.
const SYNC_PROTO = 5;
const isNewKind = i => Boolean(i.snooze || i.monthDay || i.interval > 1 || i.repeat === 'yearly'
  || i.reminders?.some(v => monthRem(v) || v > 40320) || i.reminders?.length > 6
  || (i.nag && (i.nag.every > 1440 || i.nag.times > 20))
  || Object.values(i.exceptions || {}).some(ex => ex.snooze));
const AWAIT_MS = 15 * MINUTE, LIVE_MS = 48 * 60 * MINUTE;
export const webhookSecret = async env => (await sha('gp-hook:' + env.BOT_TOKEN)).slice(0, 48);

const KEYS = ['auth', 'profile', 'cal', 'events', 'seq', 'sent', 'snooze', 'paused', 'updates', 'lastList', 'digestDay', 'stat', 'tries', 'drafts', 'msgs', 'snoozeAwait', 'vakit', 'ayet', 'brain'];
const EMPTY = () => ({ auth: [], profile: null, cal: { items: [], prefs: cleanPrefs() }, events: [], seq: 0, sent: {}, snooze: [], paused: false, updates: [], lastList: [], digestDay: '', stat: {}, tries: {}, drafts: {}, msgs: {}, snoozeAwait: null, vakit: null, ayet: { left: [], ready: [] }, brain: null });

export class ReminderHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = ctx.storage;
    this.env = env;
    this.s = null;
  }

  // ---------- meta: bağlantı kodları ----------
  async linkStart() {
    const now = Date.now();
    const links = (await this.store.get('links')) || {};
    for (const [c, l] of Object.entries(links)) if (l.exp < now) delete links[c];
    if (Object.keys(links).length > 300) throw Error('Çok fazla bekleyen bağlantı var, biraz sonra dene.');
    const code = randomCode(12);
    const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    links[code] = { h: await sha(secret), exp: now + 15 * 60000 };
    await this.store.put('links', links);
    return { code, secret };
  }
  async linkClaim(code, chat) {
    const links = (await this.store.get('links')) || {};
    const l = links[code];
    if (!l || l.exp < Date.now() || (l.chatId && l.chatId !== chat.id)) return null;
    l.chatId = chat.id;
    l.name = chat.first_name || '';
    await this.store.put('links', links);
    return { h: l.h };
  }
  async linkCheck(code, secret) {
    const links = (await this.store.get('links')) || {};
    const l = links[code];
    if (!l || l.h !== (await sha(secret))) return { status: 'expired' };
    if (!l.chatId) {
      if (l.exp < Date.now()) { delete links[code]; await this.store.put('links', links); return { status: 'expired' }; }
      return { status: 'pending' };
    }
    delete links[code];
    await this.store.put('links', links);
    return { status: 'linked', chatId: l.chatId, name: l.name };
  }
  async ensureBot(origin) {
    const th = (await sha('t:' + this.env.BOT_TOKEN)).slice(0, 16);
    let bot = await this.store.get('bot');
    if (!bot || bot.th !== th) {
      const me = await tg(this.env, 'getMe', {});
      bot = { th, username: me.username, name: me.first_name };
    }
    const want = `${th}|${origin}`;
    if (bot.hook !== want) {
      await tg(this.env, 'setWebhook', { url: origin + '/telegram/webhook', secret_token: await webhookSecret(this.env), allowed_updates: ['message', 'callback_query'], max_connections: 10 });
      await tg(this.env, 'setMyCommands', { commands: [
        { command: 'bugun', description: 'Bugünün planı' },
        { command: 'yarin', description: 'Yarının planı' },
        { command: 'hafta', description: 'Bu haftanın planı' },
        { command: 'yardim', description: 'Nasıl kullanılır' },
      ] });
      bot.hook = want;
    }
    await this.store.put('bot', bot);
    return { username: bot.username, name: bot.name };
  }

  // ---------- kullanıcı durumu ----------
  async load() {
    if (this.s) return this.s;
    const got = await this.store.get(KEYS);
    const s = EMPTY();
    for (const k of KEYS) if (got.get(k) !== undefined) s[k] = got.get(k);
    s.cal.prefs = cleanPrefs(s.cal.prefs); // eski sürümün kaydında yeni ayarlar eksik olabilir
    this.s = s;
    if (s.ayet.ready.some(v => v.ayet?.[0]?.tef === undefined)) this.rewindVerses(); // 6.1 ve öncesinin meali ve okunuşu
    if (s.snooze.some(z => z.itemId)) await this.migrateSnoozes();
    if (s.cal.items.some(isBill) || Object.values(s.drafts).some(d => isBill(d.item)) || s.events.some(e => isBill(e.item))) await this.retireBills();
    return s;
  }
  // 5.6'nın bekleyen ertelemeleri planın kendisine taşınır.
  async migrateSnoozes() {
    const s = this.s, now = Date.now();
    for (const z of s.snooze.filter(x => x.itemId)) {
      const c = this.pick(z.itemId, z.origin);
      if (c && statusOf(c.item, c.origin) === 'pending') this.patchPlan(c, { snooze: makeSnooze(c.o, z.due, now) });
    }
    s.snooze = s.snooze.filter(x => !x.itemId);
    await this.save('cal', 'events', 'seq', 'snooze');
  }
  // 5.x'in faturaları Cep Payı'na taşındı: aynadaki kayıtları, fotoğrafları, taslakları ve sohbetteki mesajları kalkar.
  async retireBills() {
    const s = this.s, gone = new Set(s.cal.items.filter(isBill).map(i => i.id));
    const drafts = Object.values(s.drafts).filter(d => isBill(d.item)).map(d => d.id);
    for (const e of s.events) if (isBill(e.item)) gone.add(e.item.id);
    s.cal.items = s.cal.items.filter(i => !isBill(i));
    s.events = s.events.filter(e => !gone.has(e.item?.id) && !gone.has(e.id));
    for (const id of drafts) delete s.drafts[id];
    if (gone.has(s.snoozeAwait?.itemId)) s.snoozeAwait = null;
    await this.save('cal', 'events', 'drafts', 'snoozeAwait');
    const photos = await this.store.list({ prefix: 'ph:' });
    for (let k = [...photos.keys()]; k.length; k = k.slice(100)) await this.store.delete(k.slice(0, 100));
    await this.store.delete('photos');
    const job = (async () => { for (const id of [...gone, ...drafts.map(d => 'draft:' + d)]) await this.purge(id); })();
    if (this.ctx?.waitUntil) this.ctx.waitUntil(job); else await job;
  }
  async save(...keys) {
    const s = this.s;
    await this.store.put(Object.fromEntries((keys.length ? keys : KEYS).map(k => [k, s[k]])));
  }
  get tz() { return this.s.cal.prefs.timeZone; }
  get chatId() { return this.s.profile?.chatId; }

  async link(h, chat) {
    const s = await this.load();
    s.auth = [...s.auth.filter(k => k.h !== h), { h, at: Date.now() }].slice(-5);
    s.profile = { chatId: chat.id, name: chat.first_name || '', username: chat.username || '' };
    await this.save('auth', 'profile');
    await send(this.env, chat.id, `✅ <b>Bağlandı!</b> Gün Payı'na dönebilirsin.\n\n${HELP}`);
    await this.schedule();
  }

  async api(secret, op, body = {}) {
    const s = await this.load();
    const h = await sha(String(secret));
    if (!s.auth.some(k => k.h === h)) throw Error('AUTH');
    switch (op) {
      case 'sync': return this.sync(body);
      case 'status': return this.status();
      case 'test': return this.test(Number(body.delay) || 0);
      case 'quick': return this.quick(String(body.text || ''));
      case 'parse': return this.aiOnly(String(body.text || ''), Number(body.now) || Date.now(), body.tz);
      case 'akil': return this.assist(body);
      case 'ayet': return this.verseState(body);
      case 'vakit-test': return this.testPrayer(String(body.key || ''));
      case 'pause': s.paused = Boolean(body.paused); await this.save('paused'); await this.schedule(); return this.status();
      case 'unlink': return this.unlink(h);
      default: throw Error('Bilinmeyen işlem.');
    }
  }

  pushEvent(e) {
    const s = this.s;
    s.seq += 1;
    s.events.push({ ...e, seq: s.seq });
    if (s.events.length > 500) s.events = s.events.slice(-500);
    return s.seq;
  }

  async sync(body) {
    const s = this.s;
    const cursor = Math.min(Number(body.cursor) || 0, s.seq);
    const pending = s.events.filter(e => e.seq > cursor);
    if (!(body.proto >= SYNC_PROTO)) {
      const old = !(body.proto >= 2) && (s.cal.items.some(isNewKind) || pending.some(e => (e.type === 'add' && isNewKind(e.item)) || (e.type === 'patch' && 'snooze' in e.patch)));
      if (old || s.cal.prefs.prayer.on) throw Error('Gün Payı güncellendi. Uygulamayı kapatıp yeniden aç.');
    }
    if (pending.length) return { events: pending, cursor: s.seq };
    if (!Array.isArray(body.items) || body.items.length > 20000) throw Error('Plan listesi geçersiz.');
    const items = [];
    for (const raw of body.items) { try { items.push(cleanItem(raw)); } catch { /* geçersiz kayıt aynaya alınmaz */ } }
    const cleanup = this.finishedPlans(s.cal.items, items);
    const restyle = this.snoozeChanges(s.cal.items, items);
    const was = s.cal.prefs.prayer, wasDays = s.vakit, before = s.cal.items, wasOn = this.following;
    const prefs = cleanPrefs(body.prefs || s.cal.prefs);
    if (!(body.proto >= 6)) { prefs.assist = s.cal.prefs.assist; prefs.prayer.verse = was.verse; }
    if (!(body.proto >= 7)) Object.assign(prefs.prayer.verse, { tefsir: was.verse.tefsir, kaynak: was.verse.kaynak });
    if (wasOn) this.brain(); // geçmiş, yeni liste gelmeden önceki planlardan okunur
    s.cal = { items, prefs };
    s.events = [];
    s.stat.sync = Date.now();
    await this.save('cal', 'events', 'stat');
    const seen = s.seq;
    if (this.following) { await this.sawUser(); await this.learnSync(before, items); }
    else if (wasOn && s.brain) { for (const a of [...s.brain.asks]) await this.dropAsk(a); await this.save('brain', 'msgs'); }
    const quiet = await this.prayerChanged(was, wasDays);
    await this.schedule();
    if (cleanup.length || restyle.length || quiet || this.versesMissing()) {
      const job = (async () => {
        if (quiet) await this.clearPrayers();
        await this.fillVerses();
        for (const [id, origin] of cleanup) await this.purge(id, origin);
        for (const [id, origin] of restyle) await this.refreshReminder(id, origin);
      })();
      if (this.ctx?.waitUntil) this.ctx.waitUntil(job); else await job;
    }
    // Biten işin devamını hemen eklediysem uygulama da aynı turda alır.
    const fresh = s.events.filter(e => e.seq > seen);
    if (fresh.length) return { events: fresh, cursor: s.seq };
    return { ok: true, cursor: s.seq, ...this.statusBody() };
  }

  // ---------- Namaz vakitleri ----------
  // Yer başına ortak önbellek ('vakit:<numara>' örneği): aynı ilçe için kaynağa haftada bir gidilir.
  async vakitler(id) {
    this.fetching ??= this.readVakitler(id).finally(() => { this.fetching = null; });
    return this.fetching;
  }
  async readVakitler(id) {
    const now = Date.now(), today = dayAt(now, PRAYER_TZ);
    const had = await this.store.get('days'), ahead = daysAhead(had?.days, now);
    if (ahead >= 10 && had.at > now - 7 * 86400000) return had;
    if (had?.tried > now - (had?.days[today] ? 10 : 1) * MINUTE) { if (had.days[today]) return had; throw Error('Namaz vakitleri şu an alınamadı. Biraz sonra yeniden dene.'); }
    try {
      const got = { days: await fetchDays(id, now), at: now, tried: now };
      await this.store.put('days', got);
      return got;
    } catch (e) {
      await this.store.put('days', { days: {}, at: 0, ...had, tried: now });
      if (!had?.days[today]) throw e;
      return had;
    }
  }
  // Sohbetin kendi kopyası: alarm vakti geldiğinde ağa bağlı kalmaz.
  async ensureVakit(now = Date.now()) {
    const s = this.s, place = prayerPlace(s.cal.prefs.prayer);
    if (!place) { if (s.vakit) { s.vakit = null; await this.save('vakit'); } return; }
    const mine = s.vakit?.place === place.id ? s.vakit : null, ahead = daysAhead(mine?.days, now);
    if (ahead >= 7 && mine.at > now - 3 * 86400000) return;
    if (mine && mine.tried > now - (ahead >= 2 ? 60 : 5) * MINUTE) return;
    try {
      const { days } = await this.env.HUB.get(this.env.HUB.idFromName('vakit:' + place.id)).vakitler(place.id);
      s.vakit = { place: place.id, days, at: now, tried: now };
    } catch (e) {
      console.log('vakit', e?.message);
      s.vakit = { place: place.id, days: mine?.days || {}, at: mine?.at || 0, tried: now };
    }
    await this.save('vakit');
  }
  // Ayar değişince: geçmişte kalan anlar için hemen mesaj gitmez. true: kapatıldı, vakit mesajları kalksın.
  async prayerChanged(was, wasDays) {
    const s = this.s, now = Date.now(), p = s.cal.prefs.prayer;
    await this.ensureVakit(now);
    if (!prayerPlace(p)) return Boolean(s.msgs.vakit);
    if (JSON.stringify(was) !== JSON.stringify(p) || wasDays?.place !== s.vakit.place) {
      const before = new Set(prayerJobs(was, wasDays?.days, now, 0).map(j => j.id));
      for (const j of prayerJobs(p, s.vakit.days, now, 0)) if (j.due <= now && !before.has(j.id)) s.sent[j.id] ??= now;
      await this.save('sent');
    }
    return false;
  }
  // Ayetli mesaj okunmak için sohbette kalır; sade vakit mesajını yenisi siler.
  async clearPrayers(keep = 0) {
    for (const [mid, , , kind] of [...(this.s.msgs.vakit || [])]) if (kind === 'v' && mid !== keep) await this.dropMessage(mid, 'vakit');
    await this.save('msgs');
  }
  versesMissing() {
    const p = this.s.cal.prefs.prayer, a = this.s.ayet;
    if (!wantsVerse(p)) return false;
    this.verseOrder();
    return a.ready.length < 6;
  }
  // Bir günlük ayet önceden hazır durur; servis o an yanıt vermese de vakit mesajı ayetsiz kalmaz.
  fillVerses(force = false) {
    if (!this.versesMissing() || (!force && this.s.ayet.tried > Date.now() - 5 * MINUTE)) return this.filling;
    this.filling ??= this.refill().finally(() => { this.filling = null; });
    return this.filling;
  }
  // Yükleme sürerken ayar değişirse eskisi atılır ve yeni ayarla baştan yüklenir; bekleyen mesaj ayetsiz kalmaz.
  async refill() {
    for (let i = 0; i < 4; i++) {
      const key = this.verseKey();
      await this.readVerses();
      if (!this.s || this.verseKey() === key || !this.versesMissing()) return;
    }
  }
  verseKey() { const p = this.s.cal.prefs.prayer, v = p?.verse; return v ? [v.sureler.join(), v.adet, v.kaynak].join('|') : ''; }
  // Seçilen sureler sırayla: her surede kalınan ayet `marks` içinde durur; hazır bekleyenler okunmuş sayılmaz.
  rewindVerses() {
    const a = this.s.ayet, first = a.ready[0];
    if (a.list) for (const v of [...a.ready].reverse()) { const r = readRef(v.ref); a.marks[r.sure] = r.from; }
    if (a.list && first) a.cur = readRef(first.ref).sure;
    if (!a.list) a.left.unshift(...a.ready.map(v => v.ref));
    a.ready = [];
  }
  verseOrder() {
    const a = this.s.ayet, { sureler, adet, kaynak } = this.s.cal.prefs.prayer.verse, list = sureler.join();
    a.marks ||= {};
    if ((a.list || '') !== list || (list ? a.adet !== adet : a.kaynak !== kaynak)) this.rewindVerses();
    Object.assign(a, { list, adet, kaynak });
    if (list && !sureler.includes(a.cur)) a.cur = sureler[0];
    return sureler;
  }
  async nextChunk(sureler) {
    const a = this.s.ayet, sure = a.cur, from = a.marks[sure] || 1, key = this.verseKey();
    const v = await fetchChunk(sure, from, a.adet), to = readRef(v.ref).to;
    if (this.s?.ayet !== a || this.verseKey() !== key || a.cur !== sure || (a.marks[sure] || 1) !== from) return; // bu arada ayar değişti
    a.ready.push(v);
    a.marks[sure] = to >= sureOf(sure).ayet ? 1 : to + 1;
    if (to >= sureOf(sure).ayet) a.cur = sureler[(sureler.indexOf(sure) + 1) % sureler.length];
  }
  async verseState(body) {
    if (body.do === 'restart') {
      this.verseOrder();
      Object.assign(this.s.ayet, { ready: [], marks: {}, cur: this.s.cal.prefs.prayer.verse.sureler[0] });
      await this.save('ayet');
    }
    await this.fillVerses(true);
    const first = this.s.ayet.list ? this.s.ayet.ready[0] : null;
    return { next: first ? verseTitle(first.ref) : '' };
  }
  async readVerses() {
    const a = this.s.ayet, sureler = this.verseOrder();
    if (sureler.length) {
      const key = this.verseKey();
      a.tried = 0;
      try { while (a.ready.length < 6 && this.s?.ayet === a && this.verseKey() === key) await this.nextChunk(sureler); }
      catch (e) { a.tried = Date.now(); console.log('ayet', e?.message); }
      return this.s?.ayet === a ? this.save('ayet') : undefined;
    }
    const { kaynak } = a, pool = kaynak === 'secme' ? VERSES : SHORTS, need = 6 - a.ready.length;
    a.left = [...new Set(a.left)].filter(r => pool.includes(r));
    if (a.left.length < need) a.left.push(...shuffled(pool.filter(r => !a.left.includes(r) && !a.ready.some(v => v.ref === r))));
    const refs = a.left.splice(0, need);
    const got = await Promise.allSettled(refs.map(fetchVerse));
    a.tried = 0;
    if (this.s?.ayet !== a) return;
    if (a.list || this.s.cal.prefs.prayer?.verse?.kaynak !== kaynak || a.kaynak !== kaynak) { a.left.unshift(...refs); return this.save('ayet'); } // bu arada ayar değişti
    got.forEach((g, i) => { if (g.status === 'fulfilled') a.ready.push(g.value); else { a.left.push(refs[i]); a.tried = Date.now(); console.log('ayet', g.reason?.message); } });
    await this.save('ayet');
  }
  async takeVerse() {
    if (!this.s.ayet.ready.length) await this.fillVerses(true);
    return this.s.ayet.ready.shift() || null;
  }
  prayersAt(now, span = 2) {
    const s = this.s, p = s.cal.prefs.prayer, place = prayerPlace(p);
    if (!place || s.vakit?.place !== place.id) return [];
    return prayerJobs(p, s.vakit.days, now, span).filter(j => !s.sent[j.id]);
  }
  async sendPrayers(now, deliver) {
    const s = this.s, latest = new Map();
    // Alarm geciktiyse aynı vaktin yalnız son hatırlatması gider.
    for (const j of this.prayersAt(now, 0).filter(x => x.due <= now + 5000)) {
      const k = `${j.day}:${j.key}`, prev = latest.get(k);
      if (prev) s.sent[prev.id] = now;
      latest.set(k, j);
    }
    for (const [k, j] of latest) {
      const verse = j.ayet ? await this.takeVerse() : null;
      const [text, ...rest] = this.prayerText(j, Math.round((j.at - now) / MINUTE), verse);
      const mid = await deliver(j.id, text, undefined, 'vakit', k, verse ? 'va' : 'v');
      if (mid) { await this.sendRest(rest, k); await this.clearPrayers(mid); }
      else if (verse && !s.sent[j.id]) s.ayet.ready.unshift(verse); // yeniden denenecek
    }
    if (latest.size) await this.save('ayet');
  }
  // Uzun ayet tek mesaja sığmazsa devamı ardından gider.
  prayerText(j, left, verse, note = '') {
    const p = this.s.cal.prefs.prayer;
    return packMessages([prayerMessage(j, left, prayerPlace(p)), ...(verse ? verseBlock(verse, p.verse) : []), ...(note ? [note] : [])]);
  }
  async sendRest(rest, k) {
    for (const text of rest) {
      const m = await tg(this.env, 'sendMessage', { chat_id: this.chatId, text, parse_mode: 'HTML', disable_notification: true }).catch(() => null);
      this.track('vakit', m?.message_id, k, 'va');
    }
  }
  async testPrayer(key) {
    const s = this.s, now = Date.now(), p = s.cal.prefs.prayer, place = prayerPlace(p);
    if (!place) throw Error('Önce ilini ve ilçeni seç.');
    await this.ensureVakit(now);
    const next = nowVakit(s.vakit.days, now).next;
    const v = dayVakits(s.vakit.days, dayAt(now, PRAYER_TZ)).find(x => x.key === key) || next;
    if (!v) throw Error('Namaz vakitleri şu an alınamadı. Biraz sonra yeniden dene.');
    const verse = p.vakits[v.key].ayet ? await this.takeVerse() : null;
    if (verse && s.ayet.list) s.ayet.ready.unshift(verse); // deneme, sıradaki ayeti harcamaz
    const [text, ...rest] = this.prayerText({ ...v, rem: 0 }, 0, verse, '<i>Bu bir deneme.</i>');
    const m = await send(this.env, this.chatId, text);
    this.track('vakit', m?.message_id, 'deneme', 'v');
    await this.sendRest(rest, 'deneme');
    await this.save('msgs', 'ayet');
    const job = this.fillVerses();
    if (this.ctx?.waitUntil) this.ctx.waitUntil(job); else await job;
    return { ok: true, verse: Boolean(verse) };
  }

  // ---------- Sohbet temizliği ----------
  // msgs: { [planId | 'draft:<id>']: [[mesajId, zaman, origin]] }. Plan bitince/silinince mesajları silinir.
  track(key, mid, origin = '', kind = '') {
    if (!mid) return;
    const list = this.s.msgs[key] || (this.s.msgs[key] = []);
    if (!list.some(m => m[0] === mid)) list.push([mid, Date.now(), origin, kind]);
    const old = Date.now() - 7 * 86400000;
    for (const [k, v] of Object.entries(this.s.msgs)) { const keep = v.filter(m => m[1] > old); if (keep.length) this.s.msgs[k] = keep; else delete this.s.msgs[k]; }
  }
  // Telegram yalnız 48 saatten yeni mesajları sildirir; eskiyse düğmeleri kaldırır.
  async dropMessage(mid, key = '') {
    if (!mid || !this.chatId) return;
    if (key && this.s.msgs[key]) this.s.msgs[key] = this.s.msgs[key].filter(m => m[0] !== mid);
    try { await tg(this.env, 'deleteMessage', { chat_id: this.chatId, message_id: mid }); }
    catch { await tg(this.env, 'editMessageReplyMarkup', { chat_id: this.chatId, message_id: mid, reply_markup: { inline_keyboard: [] } }).catch(() => {}); }
  }
  // Aynı gerçekleşmenin önceki hatırlatmalarını kaldır: sohbette hep yalnız sonuncusu durur.
  async dropReminders(itemId, tro, keep) {
    const list = this.s.msgs[itemId] || [];
    const isOld = m => m[3] === 'r' && m[2] === tro && m[0] !== keep;
    const old = list.filter(isOld);
    if (!old.length) return;
    this.s.msgs[itemId] = list.filter(m => !isOld(m));
    for (const [mid] of old) await this.dropMessage(mid);
  }

  // ---------- Gerçekleşme ve erteleme ----------
  // origin: tek seferlik planda kendi tarihi; tro: mesaj takibindeki anahtarı ('' = planın tamamı)
  pick(itemId, origin = '', items = this.s.cal.items) {
    const item = items.find(x => x.id === itemId);
    if (!item) return null;
    const once = item.repeat === 'none', key = once ? item.date || '' : origin;
    // Plan sonradan tekrarlı olduysa eski mesajın anahtarı geçersizdir; istisna olarak yazılırsa planı bozar.
    if (!once && !activeOn(item, key)) return null;
    return { item, origin: key, tro: once ? '' : key, o: occurrence(item, key) };
  }
  pending(c) { return Boolean(c) && statusOf(c.item, c.origin) === 'pending'; }
  patchPlan(c, patch) {
    const i = this.s.cal.items.findIndex(x => x.id === c.item.id);
    this.s.cal.items[i] = patchOccurrence(this.s.cal.items[i], c.origin, patch);
    this.pushEvent({ type: 'patch', id: c.item.id, origin: c.origin, patch });
  }
  // Hatırlatma kartının o anki hâli: normal, menü açık ya da ertelenmiş
  // Aynı gerçekleşme için şu andan sonra gelecek hatırlatmalar (gönderilmiş olanlar hariç)
  upcoming(c, now, skip = 0) {
    const dues = jobsFor([c.item], this.s.cal.prefs, now, 60)
      .filter(j => j.origin === c.origin && j.due > now + 5000 && j.due !== skip && !this.s.sent[j.id])
      .map(j => j.due);
    return nextLine(dues, this.tz, dayAt(now, this.tz));
  }
  reminderView(c, mode = '') {
    const prefs = this.s.cal.prefs, tz = this.tz, now = Date.now(), today = dayAt(now, tz), { o } = c;
    const z = snoozeOf(o), moved = movedTo(o, prefs);
    const waiting = !mode && z && z.until > now;
    const job = { title: o.title, icon: o.icon, date: o.date, time: o.time };
    if (moved && !waiting) { job.date = dayAt(moved, tz); job.time = hmAt(moved, tz); }
    // Ertelenen an zaten üstte yazıyor; listede tekrar edilmez
    const next = this.upcoming(c, now, z && z.until > now ? z.until : 0);
    const text = waiting ? snoozedMessage(job, z.until, today, tz) + next : mode === 'snooze' ? snoozeMenuMessage(job, today, next) : reminderMessage(job, today) + next;
    return { text, markup: reminderButtons(c.item.id, c.origin, { mode: waiting ? 'snoozed' : mode }) };
  }
  async paintReminder(c, mid, mode = '') {
    const v = this.reminderView(c, mode);
    await tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: mid, text: v.text, parse_mode: 'HTML', reply_markup: v.markup }).catch(() => {});
  }
  async refreshReminder(itemId, origin) {
    const c = this.pick(itemId, origin);
    if (!this.pending(c)) return;
    for (const m of this.s.msgs[itemId] || []) if (m[3] === 'r' && m[2] === c.tro) await this.paintReminder(c, m[0]);
  }
  // Uygulamadan yapılan erteleme Telegram'daki karta da yansır.
  snoozeChanges(before, after) {
    const out = new Map();
    const shape = o => JSON.stringify([o.date, o.time, cleanReminders(o.reminders ?? null), cleanNag(o.nag), snoozeOf(o)?.until || 0]);
    for (const [id, list] of Object.entries(this.s.msgs)) {
      for (const m of list) {
        if (m[3] !== 'r') continue;
        const was = this.pick(id, m[2], before), now = this.pick(id, m[2], after);
        if (was && now && shape(was.o) !== shape(now.o)) out.set(`${id}:${now.origin}`, [id, now.origin]);
      }
    }
    return [...out.values()];
  }
  // Erteleme hep basılan/yazılan andan sayılır (until çağırandan o ana göre gelir).
  async snoozeUntil(c, until, at) {
    if (this.s.snoozeAwait?.itemId === c.item.id) this.s.snoozeAwait = null;
    this.patchPlan(c, { snooze: makeSnooze(c.o, until, at) });
    await this.save('cal', 'events', 'seq', 'snoozeAwait', 'msgs');
    await this.schedule();
    await this.refreshReminder(c.item.id, c.origin);
    return whenAt(until, this.tz, dayAt(at, this.tz));
  }
  reminderByMessage(mid) {
    if (!mid) return null;
    for (const [id, list] of Object.entries(this.s.msgs)) {
      for (const m of list) {
        if (m[0] !== mid || m[3] !== 'r') continue;
        const c = this.pick(id, m[2]);
        return this.pending(c) ? { ...c, sentAt: m[1] } : null;
      }
    }
    return null;
  }
  latestReminder(now) {
    let best = null;
    for (const [id, list] of Object.entries(this.s.msgs)) {
      for (const [, sentAt, tro, kind] of list) {
        if (kind !== 'r' || sentAt < now - LIVE_MS || (best && sentAt < best.sentAt)) continue;
        const c = this.pick(id, tro);
        if (this.pending(c)) best = { ...c, sentAt };
      }
    }
    return best;
  }
  // Sohbete yazılan ya da söylenen süre. true: mesaj erteleme olarak işlendi.
  async typedSnooze(text, userMid, replyTo, draftAt, editing) {
    const s = this.s, now = Date.now(), tz = this.tz;
    const replied = this.reminderByMessage(replyTo);
    const w = s.snoozeAwait;
    const opened = w && w.at > now - AWAIT_MS && w.at >= (editing ? draftAt : 0) ? this.pick(w.itemId, w.origin) : null;
    const asked = replied || (this.pending(opened) ? opened : null);
    const hint = async (msg, c) => {
      const m = await send(this.env, this.chatId, msg);
      if (c) {
        this.track(c.item.id, m?.message_id, c.tro, 'x');
        this.track(c.item.id, userMid, c.tro, 'x');
        await this.save('msgs');
      }
      return true;
    };
    let target = asked, until = null;
    if (asked) {
      until = parseUntil(text, { now, tz, bare: true });
      if (!until) {
        const r = parse(text, { now, tz }), words = text.trim().split(/\s+/).length;
        const unclear = replied || words === 1 || (!r.title && r.kind !== 'note') || (words <= 4 && /(?<!\p{L})(?:dakika|dk|saat|ertele)/iu.test(text) && !r.found.time && !r.found.date);
        if (unclear) return hint('Süreyi anlayamadım. Örnek: <i>42 dk</i>, <i>1 gün 5 saat</i>, <i>21:30</i>', asked);
        // Açıkça yeni bir plan yazıldı: erteleme beklemesi biter.
        s.snoozeAwait = null;
        await this.save('snoozeAwait');
        return false;
      }
    } else {
      if (editing) return false;
      const live = this.latestReminder(now);
      // Hatırlatmanın ardından yazılan çıplak sayı dakikadır ("15"), dört hane saattir ("2130").
      const bare = Boolean(live) && !draftAt && /^\s*\d{1,4}\.?\s*$/.test(text);
      const span = parseSpan(text, { bare });
      const editsDraft = draftAt && (!live || draftAt > live.sentAt);
      if (span && !editsDraft && live) target = live;
      else if (span && !editsDraft) return hint('Ertelenecek bir hatırlatma yok. Plan eklemek için ne yapılacağını da yaz: <i>20 dakika sonra çayı demle</i>');
      else if (span) {
        const f = parse(text, { now, tz }).found;
        return f.date || f.time || f.reminders ? false : hint('Taslaktaki hatırlatma için <i>1 saat önce</i> gibi yaz.');
      } else if (!draftAt && live) target = live;
      else return false;
      until = parseUntil(text, { now, tz, bare });
      if (!until) return false;
    }
    await this.snoozeUntil(target, until, now);
    await this.dropMessage(userMid);
    const asides = (s.msgs[target.item.id] || []).filter(m => m[3] === 'x' && m[2] === target.tro);
    for (const [mid] of asides) await this.dropMessage(mid, target.item.id);
    await this.save('msgs');
    return true;
  }

  async purge(key, origin = null) {
    const list = this.s.msgs[key] || [];
    const hit = origin == null ? list : list.filter(m => m[2] === origin);
    if (!hit.length) return;
    const rest = origin == null ? [] : list.filter(m => m[2] !== origin);
    if (rest.length) this.s.msgs[key] = rest; else delete this.s.msgs[key];
    await this.save('msgs');
    for (const [mid] of hit) await this.dropMessage(mid);
  }
  // Eski ve yeni plan listesini karşılaştırır: silinen, tamamlanan ya da atlanan gün → [id, origin|null]
  finishedPlans(before, after) {
    const out = [], next = new Map(after.map(i => [i.id, i]));
    for (const old of before) {
      if (!this.s.msgs[old.id]) continue;
      const now = next.get(old.id);
      if (!now) { out.push([old.id, null]); continue; }
      if (now.repeat === 'none') {
        if (now.status !== 'pending' && old.status === 'pending') out.push([old.id, null]);
        continue;
      }
      for (const [o, ex] of Object.entries(now.exceptions || {})) {
        if (ex.status && ex.status !== 'pending' && (old.exceptions?.[o]?.status || 'pending') === 'pending') out.push([old.id, o]);
      }
    }
    return out;
  }

  statusBody() {
    const s = this.s;
    return { name: s.profile?.name || '', paused: s.paused, next: s.stat.next || null, lastSend: s.stat.send || null, lastError: s.stat.error || '', ai: Boolean(this.env.AI) };
  }
  async status() { return { linked: true, ...this.statusBody() }; }

  async test(delay) {
    if (delay > 0) {
      this.s.snooze.push({ id: uid(), title: 'Deneme Hatırlatması', time: '', due: Date.now() + Math.min(delay, 600) * 1000, test: true });
      await this.save('snooze');
      await this.schedule();
      return { ok: true, at: Date.now() + delay * 1000 };
    }
    await send(this.env, this.chatId, '🔔 Deneme mesajı. Hatırlatmaların buraya gelecek.');
    return { ok: true };
  }

  async unlink(h) {
    const s = this.s;
    s.auth = s.auth.filter(k => k.h !== h);
    if (!s.auth.length) {
      await this.store.deleteAlarm();
      await this.store.deleteAll();
      this.s = null;
      return { ok: true };
    }
    await this.save('auth');
    return { ok: true };
  }

  // Serbest metni plana çevirir: önce kurallar, şüphe kalırsa AI.
  async understand(text) {
    const now = Date.now(), tz = this.tz;
    let r = parse(text, { now, tz, items: this.s.cal.items });
    let ai = false;
    if ((r.doubt.length || !r.title) && this.env.AI) {
      const a = await aiParse(this.env, text, { now, tz, fallback: r });
      if (a?.title) { r = { ...a, nag: a.nag ?? r.nag }; ai = true; }
    }
    return { r, ai };
  }
  async aiOnly(text, now, tz) {
    if (!this.env.AI) return { result: null };
    return { result: await aiParse(this.env, text.slice(0, 4000), { now, tz: tz || this.tz }) };
  }

  async addText(text) {
    const s = this.s;
    const { r, ai } = await this.understand(text);
    if (r.kind === 'note') {
      const note = { id: uid(), text: (r.title || text).slice(0, 4000), createdAt: new Date().toISOString() };
      this.pushEvent({ type: 'note', note });
      await this.save('events', 'seq');
      return { note };
    }
    if (!r.title) throw Error('Ne ekleyeceğimi anlayamadım.');
    const item = cleanItem(toItem(r));
    s.cal.items.push(item);
    this.pushEvent({ type: 'add', item });
    this.learnAdd(item);
    const noted = r.surprise ? this.noteSurprise(item) : null;
    await this.save('cal', 'events', 'seq', 'brain');
    await this.schedule();
    return { item, ai, noted };
  }
  // "Bu hafta hatırlat": zamanı ben seçtiysem iş ayrıca notlara yazılır
  noteSurprise(item) {
    const note = { id: uid(), text: surpriseNote(item.title, item.date, item.time).slice(0, 4000), createdAt: new Date().toISOString() };
    this.pushEvent({ type: 'note', note });
    return note;
  }

  async quick(text) {
    text = text.trim().slice(0, 4000);
    if (!text) throw Error('Boş metin.');
    const now = Date.now(), today = dayAt(now, this.tz);
    // Kısayola yalnız süre söylendiyse ("20 dakika ertele") son hatırlatma ertelenir.
    if (parseSpan(text)) {
      const live = this.latestReminder(now);
      if (!live) throw Error('Ertelenecek bir hatırlatma yok.');
      const label = await this.snoozeUntil(live, parseUntil(text, { now, tz: this.tz }), now);
      return { text: `⏰ ${live.o.title}\nErtelendi: ${label}` };
    }
    const did = await this.typedAnswer(text, { quiet: true });
    if (did) return { text: did };
    const res = await this.addText(text);
    if (res.note) return { text: `📝 Not eklendi: ${res.note.text}` };
    const plain = addedMessage(res.item, today, res.ai, this.s.cal.prefs).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return { text: plain + (res.noted ? '\n📝 Notlara da yazıldı' : '') };
  }

  // ---------- Telegram ----------
  async telegram(update) {
    const s = await this.load();
    if (s.updates.includes(update.update_id)) return;
    s.updates = [...s.updates, update.update_id].slice(-60);
    await this.save('updates');
    if (s.auth.length) await this.sawUser();
    const msg = update.message, cb = update.callback_query;
    const chatId = msg?.chat?.id ?? cb?.message?.chat?.id;
    if (!s.auth.length) {
      if (cb) await tg(this.env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Bağlantı yok.' }).catch(() => {});
      await send(this.env, chatId, "Önce Gün Payı uygulamasında <b>Ayarlar → Telegram'a Bağlan</b>'a dokun.");
      return;
    }
    if (cb) return this.callback(cb);
    if (msg.voice || msg.audio) return this.voice(msg);
    const text = (msg.text || '').trim();
    if (!text) return;
    if (text.startsWith('/')) return this.command(text, msg.message_id);
    return this.reply(text, false, msg.message_id, msg.reply_to_message?.message_id);
  }

  // Serbest metin/ses: hemen eklemez, düğmeli taslak gösterir. Notlar doğrudan kaydedilir.
  async reply(text, voice, userMid = 0, replyTo = 0) {
    const s = this.s, now = Date.now();
    const head = voice ? `🎙 <i>“${esc(text)}”</i>\n\n` : '';
    for (const [id, d] of Object.entries(s.drafts)) if (d.at < now - 86400000) { delete s.drafts[id]; await this.purge('draft:' + id); }
    const drafts = Object.values(s.drafts).filter(d => d.at > now - 30 * MINUTE).sort((a, b) => b.at - a.at);
    const awaiting = drafts.find(d => d.await), open = drafts[0];
    if (!awaiting && (await this.typedAnswer(text, { userMid, replyTo, draftAt: open?.at || 0 })) !== null) return;
    if (await this.typedSnooze(text, userMid, replyTo, (awaiting || open)?.at || 0, Boolean(awaiting))) return;
    // Taslakta bir menü açıksa (Yazı, Gün, Saat, Hatırlat) yazılan metin o alana gider.
    if (awaiting) return this.applyTyped(awaiting, text, voice, userMid);
    // Açık taslak varken yalnız zaman bilgisi yazılırsa ("yarın 10'da") taslağı düzelt.
    const rule = parse(text, { now, tz: this.tz });
    const f = rule.found || {};
    if (open && !rule.title && (f.date || f.time || f.repeat || f.reminders)) {
      const it = open.item;
      if (f.repeat) { it.repeat = rule.repeat; it.interval = rule.interval; it.weekdays = rule.weekdays; it.date = rule.date || it.date || dayAt(now, this.tz); }
      else if (f.date) { it.date = rule.date; it.repeat = 'none'; it.weekdays = []; }
      if (f.time) { it.time = rule.time; it.endTime = rule.endTime; if (!it.date) it.date = rule.date || dayAt(now, this.tz); }
      if (f.reminders) it.reminders = rule.reminders;
      open.item = cleanItem(it);
      this.track('draft:' + open.id, userMid);
      await this.dropMessage(open.mid, 'draft:' + open.id);
      open.voice = voice ? text : open.voice;
      return this.showDraft(open, 'main', true);
    }
    try {
      const { r, ai } = await this.understand(text);
      if (r.kind === 'note') {
        const note = { id: uid(), text: (r.title || text).slice(0, 4000), createdAt: new Date().toISOString() };
        this.pushEvent({ type: 'note', note });
        await this.save('events', 'seq');
        await send(this.env, this.chatId, `${head}📝 <b>Not Eklendi</b>\n${esc(note.text)}`, buttons([[['↩︎ Geri Al', `un:${note.id}`]]]));
        return;
      }
      if (!r.title) throw Error('Ne ekleyeceğimi anlayamadım.');
      const draft = { id: uid(), item: cleanItem(toItem(r)), at: now, voice: voice ? text : '', ai, mid: 0, surprise: r.surprise ? (r.surprise.day ? 'day' : 'time') : '' };
      s.drafts[draft.id] = draft;
      this.track('draft:' + draft.id, userMid);
      await this.showDraft(draft, 'main', true);
    } catch (e) {
      await send(this.env, this.chatId, `${head}${esc(e.message)}\n\nÖrnek: <i>Yarın 9'da spor</i>`);
    }
  }

  async applyTyped(d, text, voice, userMid = 0) {
    const it = { ...d.item }, now = Date.now(), tz = this.tz, today = dayAt(now, tz);
    this.track('draft:' + d.id, userMid);
    let err = '';
    if (d.await === 'title') {
      const t = text.trim().replace(/\s+/g, ' ').slice(0, 300);
      if (t) it.title = t[0].toLocaleUpperCase('tr') + t.slice(1); else err = 'Başlık boş olamaz.';
    } else if (d.await === 'rem' && parseNag(text) !== null) {
      const v = parseNag(text);
      it.nag = v || null;
      if (v && !it.date) err = 'Tekrar hatırlatma için önce gün seç.';
    } else if (d.await === 'rem') {
      const v = parseDurations(text);
      if (v === null) err = 'Süreyi anlayamadım. Örnek: <i>30 dk</i>, <i>1 sa 15 dk</i>, <i>10 ve 15 dk</i>';
      else if (v.length && !it.date) err = 'Hatırlatma için önce gün seç.';
      else it.reminders = v;
    } else if (d.await === 'time') {
      const c = parseClock(text, { now, tz });
      if (!c) err = 'Saati anlayamadım. Örnek: <i>17:34</i>';
      else { it.time = c; it.endTime = ''; if (!it.date) it.date = today; }
    } else if (d.await === 'day') {
      const r = parse(text, { now, tz });
      if (r.found?.repeat) { it.repeat = r.repeat; it.interval = r.interval; it.weekdays = r.weekdays; it.date = r.date || it.date || today; }
      else if (r.found?.date) { it.date = r.date; it.repeat = 'none'; it.weekdays = []; }
      else err = 'Tarihi anlayamadım. Örnek: <i>20 Aralık</i>, <i>20 Aralık 2027</i>, <i>haftaya cuma</i>';
      if (!err && r.found?.time) { it.time = r.time; it.endTime = r.endTime; }
    }
    if (err) {
      d.at = now;
      const m = await send(this.env, this.chatId, `${err}\n<i>Menüden çıkmak için taslaktaki ← Geri.</i>`);
      this.track('draft:' + d.id, m?.message_id);
      await this.save('drafts', 'msgs');
      return;
    }
    try { d.item = cleanItem(it); } catch (e) { return send(this.env, this.chatId, esc(e.message)); }
    d.await = null;
    d.at = now;
    if (voice) d.voice = text;
    await this.dropMessage(d.mid, 'draft:' + d.id);
    return this.showDraft(d, 'main', true);
  }

  async showDraft(draft, mode = 'main', fresh = false) {
    const view = draftView(draft, dayAt(Date.now(), this.tz), mode, this.s.cal.prefs);
    if (fresh || !draft.mid) {
      const m = await send(this.env, this.chatId, view.text, view.markup);
      draft.mid = m?.message_id || 0;
      this.track('draft:' + draft.id, draft.mid);
    } else {
      await tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: draft.mid, text: view.text, parse_mode: 'HTML', reply_markup: view.markup }).catch(() => {});
    }
    await this.save('drafts', 'msgs');
  }

  // Taslak düğmeleri: x:<id>:<işlem>:<değer>
  async draftAction(cb, id, op, arg) {
    const s = this.s, now = Date.now(), today = dayAt(now, this.tz);
    const answer = text => tg(this.env, 'answerCallbackQuery', { callback_query_id: cb.id, text }).catch(() => {});
    const d = s.drafts[id];
    if (!d) {
      await answer('Bu taslağın süresi doldu');
      return this.dropMessage(cb.message.message_id);
    }
    d.mid = cb.message.message_id;
    d.at = now;
    const it = d.item;
    if (op === 'ok') {
      const item = cleanItem({ ...it, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      s.cal.items.push(item);
      this.pushEvent({ type: 'add', item });
      this.learnAdd(item);
      const noted = d.surprise ? this.noteSurprise(item) : null;
      delete s.drafts[id];
      // Sohbet sade kalsın: senin mesajın, düzeltmeler ve ara cevaplar silinir; plan başına tek kart kalır.
      const extra = (s.msgs['draft:' + id] || []).filter(m => m[0] !== d.mid);
      delete s.msgs['draft:' + id];
      this.track(item.id, d.mid);
      await this.save('cal', 'events', 'seq', 'drafts', 'msgs', 'brain');
      await this.schedule();
      await answer('Eklendi ✓');
      await tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: d.mid, text: addedMessage(item, today, false, s.cal.prefs) + (noted ? '\n📝 Notlara da yazıldı' : ''), parse_mode: 'HTML', reply_markup: buttons([[['↩︎ Geri Al', noted ? `u:${item.id}:${noted.id}` : `u:${item.id}`]]]) }).catch(() => {});
      for (const [mid] of extra) await this.dropMessage(mid);
      return;
    }
    if (op === 'no') {
      delete s.drafts[id];
      this.track('draft:' + id, d.mid);
      await this.save('drafts');
      await answer('Vazgeçildi');
      return this.purge('draft:' + id);
    }
    let mode = 'main';
    d.await = null;
    if (['day', 'time', 'rem', 'rep', 'txt'].includes(op)) { mode = op; d.await = { day: 'day', time: 'time', rem: 'rem', txt: 'title' }[op] || null; }
    else if (op === 'd') {
      it.date = arg || ''; it.repeat = 'none'; it.weekdays = [];
      if (!it.date) { it.time = ''; it.endTime = ''; }
    } else if (op === 't') {
      if (arg === 'none') { it.time = ''; it.endTime = ''; }
      else { it.time = `${arg.slice(0, 2)}:${arg.slice(2, 4)}`; if (!it.date) it.date = today; }
    } else if (op === 's') {
      const base = it.time ? toMin(it.time) : 9 * 60;
      it.time = fromMin(base + Number(arg)); it.endTime = '';
      if (!it.date) it.date = today;
      mode = 'time'; d.await = 'time';
    } else if (op === 'g') {
      if (arg === 'none') it.nag = null;
      else { const [every, times] = arg.split('x').map(Number); it.nag = { every, times }; }
      mode = 'rem'; d.await = 'rem';
    } else if (op === 'r') {
      if (arg === 'none') it.reminders = [];
      else {
        const v = readRem(arg), cur = it.reminders ?? (it.time ? s.cal.prefs.reminderDefaults : []);
        if (v === null) return answer('Süre geçersiz');
        it.reminders = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
      }
      mode = 'rem'; d.await = 'rem';
    } else if (op === 'p') {
      const start = it.date || today;
      it.date = start;
      it.interval = 1;
      if (arg === 'none') { it.repeat = 'none'; it.weekdays = []; }
      else if (arg === 'daily') { it.repeat = 'daily'; it.weekdays = []; }
      else if (arg === 'monthly' || arg === 'yearly') { it.repeat = arg; it.weekdays = []; }
      else if (arg === 'weekdays') { it.repeat = 'weekly'; it.weekdays = [1, 2, 3, 4, 5]; }
      else if (arg === 'weekend') { it.repeat = 'weekly'; it.weekdays = [6, 0]; }
      else { it.repeat = 'weekly'; it.weekdays = [weekday(start)]; }
    }
    try { d.item = cleanItem(it); } catch (e) { return answer(e.message); }
    await answer('');
    return this.showDraft(d, mode);
  }

  async voice(msg) {
    const v = msg.voice || msg.audio;
    if (!this.env.AI) return send(this.env, this.chatId, 'Sesli mesajları şu an çözemiyorum, yazarak gönderebilirsin.');
    if (v.duration > 120 || v.file_size > 5e6) return send(this.env, this.chatId, 'Sesli mesaj en fazla 2 dakika olsun.');
    try {
      const file = await tg(this.env, 'getFile', { file_id: v.file_id });
      const res = await fetch(`https://api.telegram.org/file/bot${this.env.BOT_TOKEN}/${file.file_path}`);
      if (!res.ok) throw Error('Ses dosyası alınamadı.');
      const text = await transcribe(this.env, await res.arrayBuffer());
      if (!text) return send(this.env, this.chatId, 'Sesi anlayamadım, tekrar dener misin?');
      return this.reply(text, true, msg.message_id, msg.reply_to_message?.message_id);
    } catch (e) {
      return send(this.env, this.chatId, `Sesli mesaj çözülemedi: ${esc(e.message)}`);
    }
  }

  async command(text, userMid = 0) {
    const s = this.s, now = Date.now(), today = dayAt(now, this.tz);
    const [raw, ...rest] = text.split(/\s+/);
    const cmd = raw.split('@')[0].toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
    const arg = rest.join(' ').trim();
    const items = s.cal.items;
    if (cmd === '/bugun' || cmd === '/yarin') {
      const day = cmd === '/yarin' ? dayAdd(today, 1) : today;
      const { text: body, list } = dayList(items, day, today, 0, s.cal.prefs);
      s.lastList = list.map(o => [o.id, o.origin]);
      await this.save('lastList');
      const inbox = cmd === '/bugun' ? inboxList(items) : '';
      return send(this.env, this.chatId, body + (inbox ? '\n\n' + inbox : '') + (list.some(o => o.status !== 'done') ? '\n\n<i>/tamam 1 ile işaretle</i>' : ''));
    }
    if (cmd === '/hafta') {
      const parts = [];
      s.lastList = [];
      for (let i = 0; i < 7; i++) {
        const { text: body, list } = dayList(items, dayAdd(today, i), today, s.lastList.length, s.cal.prefs);
        if (list.length) { parts.push(body); s.lastList.push(...list.map(o => [o.id, o.origin])); }
      }
      await this.save('lastList');
      return send(this.env, this.chatId, parts.length ? parts.join('\n\n') : 'Önümüzdeki 7 gün boş.');
    }
    if (cmd === '/tamam') {
      const n = parseInt(arg, 10);
      const ref = s.lastList[n - 1];
      if (!ref) return send(this.env, this.chatId, 'Önce /bugun yaz, sonra /tamam 1 gibi numara ver.');
      const item = s.cal.items.find(x => x.id === ref[0]);
      const title = (await this.complete(ref[0], ref[1]))?.title;
      if (!title) return send(this.env, this.chatId, 'Plan bulunamadı.');
      await this.dropMessage(userMid);
      await this.purge(ref[0], item?.repeat === 'none' ? null : ref[1]);
      return tg(this.env, 'sendMessage', { chat_id: this.chatId, text: `✓ <s>${esc(title)}</s>`, parse_mode: 'HTML', disable_notification: true }).catch(() => {});
    }
    if (cmd === '/not') return arg ? this.reply('not: ' + arg, false) : send(this.env, this.chatId, '/not ile birlikte notunu yaz.');
    if (cmd === '/duraklat') { s.paused = true; await this.save('paused'); await this.schedule(); return send(this.env, this.chatId, 'Hatırlatmalar durdu. Açmak için /devam'); }
    if (cmd === '/devam') { s.paused = false; await this.save('paused'); await this.schedule(); return send(this.env, this.chatId, 'Hatırlatmalar yeniden açık.'); }
    return send(this.env, this.chatId, HELP);
  }

  // Plan bitti: işaretle, öğren, gerekiyorsa sıradaki işi ekle. tell: eklenen iş sohbete sessizce yazılır.
  async complete(itemId, origin, { tell = true } = {}) {
    const s = this.s, c = this.pick(itemId, origin);
    if (!c) return null;
    if (s.snoozeAwait?.itemId === itemId) s.snoozeAwait = null;
    this.patchPlan(c, { status: 'done' });
    const next = await this.learnDone({ id: itemId, title: c.item.title, origin: c.origin, repeating: c.item.repeat !== 'none' });
    await this.save('cal', 'events', 'seq', 'snoozeAwait', 'brain');
    await this.schedule();
    if (tell) await this.tellOwn(next);
    return { title: c.item.title, next };
  }

  async callback(cb) {
    const s = this.s;
    const [k, a, b, c] = String(cb.data || '').split(':');
    if (k === 'x') return this.draftAction(cb, a, b, c || '');
    if (k === 'q') return this.askAction(cb, a, b, c);
    const answer = text => tg(this.env, 'answerCallbackQuery', { callback_query_id: cb.id, text }).catch(() => {});
    const edit = text => tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: cb.message.message_id, text, parse_mode: 'HTML' }).catch(() => {});
    if (k === 'd') {
      const item = s.cal.items.find(x => x.id === a);
      if (!item || !this.pick(a, b)) { await answer('Bu plan artık yok'); return this.dropMessage(cb.message.message_id); }
      const already = statusOf(item, b) === 'done';
      await answer(already ? 'Zaten tamamlanmış' : 'Tamamlandı ✓');
      if (!already) await this.complete(a, b);
      const origin = item.repeat === 'none' ? '' : b;
      this.track(a, cb.message.message_id, origin);
      return this.purge(a, item.repeat === 'none' ? null : b);
    }
    // e: Ertele menüsü (w: eski mesajlardaki "Süre yaz"), z: hazır süre, b: geri
    if (k === 'e' || k === 'w' || k === 'b' || k === 'z') {
      const now = Date.now(), mid = cb.message.message_id, plan = this.pick(a, b);
      if (!this.pending(plan)) { await answer(plan ? 'Zaten tamamlanmış' : 'Bu plan artık yok'); return this.dropMessage(mid, a); }
      this.track(a, mid, plan.tro, 'r');
      if (k === 'z') {
        const min = Number(c);
        if (!(min > 0 && min <= MAX_MINUTES)) return answer('Süre geçersiz');
        const label = await this.snoozeUntil(plan, now + min * MINUTE, now);
        return answer(`⏰ Ertelendi: ${label}`);
      }
      const menu = k !== 'b';
      // Menü açıldığı anda sohbet süre bekler; ayrıca bir düğmeye basmak gerekmez.
      if (menu) s.snoozeAwait = { itemId: a, origin: plan.origin, at: now };
      else if (s.snoozeAwait?.itemId === a) s.snoozeAwait = null;
      await this.save('snoozeAwait', 'msgs');
      await answer(menu ? 'Süreye dokun ya da sohbete yaz' : '');
      return this.paintReminder(plan, mid, menu ? 'snooze' : '');
    }
    if (k === 'u') {
      this.learnRemove(a);
      s.cal.items = s.cal.items.filter(x => x.id !== a);
      this.pushEvent({ type: 'remove', id: a });
      if (b) this.pushEvent({ type: 'removeNote', id: b }); // sürpriz zamanla birlikte düşen not
      await this.save('cal', 'events', 'seq', 'brain');
      await this.schedule();
      await answer('Geri alındı');
      this.track(a, cb.message.message_id);
      return this.purge(a);
    }
    if (k === 'un') {
      this.pushEvent({ type: 'removeNote', id: a });
      await this.save('events', 'seq');
      await answer('Geri alındı');
      return edit('↩︎ Not geri alındı');
    }
    if (k === 'n') {
      const item = s.cal.items.find(x => x.id === a);
      if (!item) return answer('Plan bulunamadı');
      this.learnRemove(a);
      s.cal.items = s.cal.items.filter(x => x.id !== a);
      const note = { id: uid(), text: item.title, createdAt: new Date().toISOString() };
      this.pushEvent({ type: 'remove', id: a });
      this.pushEvent({ type: 'note', note });
      await this.save('cal', 'events', 'seq');
      await this.schedule();
      await answer('Nota çevrildi');
      return edit(`📝 <b>Not</b>\n${esc(note.text)}`);
    }
    return answer('');
  }

  // ---------- alarm ----------
  nextDigest(now) {
    const p = this.s.cal.prefs;
    if (!p.digest?.on) return null;
    const today = dayAt(now, p.timeZone);
    const t = zonedMs(today, p.digest.time, p.timeZone);
    if (this.s.digestDay !== today && t >= now - 30 * 60000) return t;
    return zonedMs(dayAdd(today, 1), p.digest.time, p.timeZone);
  }

  async schedule(minDelay = 1000) {
    const s = await this.load();
    const now = Date.now();
    if (s.paused || !s.auth.length || !s.profile) {
      await this.store.deleteAlarm();
      s.stat.next = null;
      await this.save('stat');
      return;
    }
    const jobs = jobsFor(s.cal.items, s.cal.prefs, now, 8).filter(j => !s.sent[j.id]);
    let next = jobs.length ? jobs[0].due : Infinity;
    for (const z of s.snooze) next = Math.min(next, z.due);
    const dg = this.nextDigest(now);
    if (dg) next = Math.min(next, dg);
    for (const j of this.prayersAt(now)) next = Math.min(next, j.due);
    next = Math.min(next, this.nextAsk(now));
    // Vakitler henüz alınamadıysa kısa aralıkla yeniden dene
    if (prayerPlace(s.cal.prefs.prayer) && daysAhead(s.vakit?.days, now) < 2) next = Math.min(next, now + 5 * MINUTE + 1000);
    next = Math.min(next, now + 6 * 86400000);
    await this.store.setAlarm(Math.max(next, now + minDelay));
    s.stat.next = jobs.length ? jobs[0].due : null; // sıradaki hatırlatmanın gönderileceği an
    await this.save('stat');
  }

  async alarm() {
    const s = await this.load();
    const now = Date.now();
    if (s.paused || !s.profile) return;
    const chat = s.profile.chatId;
    let failed = false;
    const deliver = async (key, text, markup, itemId = '', origin = '', kind = '') => {
      try {
        const m = await send(this.env, chat, text, markup);
        if (itemId) this.track(itemId, m?.message_id, origin, kind);
        s.sent[key] = now;
        s.stat.send = now;
        s.stat.error = '';
        delete s.tries[key];
        // Yenisi ulaştıktan sonra eskisi silinir; gönderim düşerse sohbet boş kalmaz.
        if (itemId && kind === 'r') await this.dropReminders(itemId, origin, m?.message_id);
        return m?.message_id || 0;
      } catch (e) {
        failed = true;
        s.stat.error = String(e.message).slice(0, 200);
        s.tries[key] = (s.tries[key] || 0) + 1;
        if (s.tries[key] >= 3 || /403|blocked|chat not found/i.test(e.message)) { s.sent[key] = now; delete s.tries[key]; }
        return 0;
      }
    };
    const today = dayAt(now, this.tz);
    // Geç kalınmış birden fazla iş varsa (ör. tekrar hatırlatmalar) her gerçekleşme için yalnız sonuncusu gider.
    const due = jobsFor(s.cal.items, s.cal.prefs, now, 1).filter(j => j.due <= now + 5000 && !s.sent[j.id]);
    const latest = new Map();
    for (const j of due) {
      const k = `${j.itemId}:${j.origin}`, prev = latest.get(k);
      if (!prev || j.due >= prev.due) { if (prev) s.sent[prev.id] = now; latest.set(k, j); } else s.sent[j.id] = now;
    }
    for (const j of [...latest.values()].slice(0, 20)) {
      // Önceki gönderim sırasında tamamlanmış ya da ertelenmiş olabilir.
      const c = this.pick(j.itemId, j.origin);
      if (!this.pending(c)) { s.sent[j.id] = now; continue; }
      if ((snoozeOf(c.o)?.until || 0) > now + 5000) continue;
      await deliver(j.id, reminderMessage(j, today) + this.upcoming(c, now), reminderButtons(j.itemId, j.origin), j.itemId, c.tro, 'r');
    }
    // Saat bilgisi elde varsa ağ beklenmez; tazeleme gönderimlerden sonraya kalır.
    if (!s.vakit?.days[dayAt(now, PRAYER_TZ)]) await this.ensureVakit(now);
    await this.sendPrayers(now, deliver);
    await this.sendAsks(now, deliver);
    for (const z of s.snooze.filter(x => x.test && x.due <= now + 5000)) {
      await deliver('z:' + z.id, '🔔 <b>Deneme Hatırlatması</b>\nUygulama kapalıyken de buraya gelir.');
      if (s.sent['z:' + z.id]) s.snooze = s.snooze.filter(x => x.id !== z.id);
    }
    const dg = this.nextDigest(now);
    if (dg && dg <= now + 5000) {
      const today = dayAt(now, this.tz);
      await deliver('digest:' + today, digestMessage(s.cal.items, s.cal.prefs, now));
      if (s.sent['digest:' + today]) s.digestDay = today;
    }
    for (const [k, t] of Object.entries(s.sent)) if (t < now - 3 * 86400000) delete s.sent[k];
    await this.save('sent', 'snooze', 'digestDay', 'stat', 'tries', 'msgs', 'brain');
    await this.ensureVakit(now);
    await this.schedule(failed ? 60000 : 1000);
    await this.fillVerses();
  }
}
// Akıllı Takip aynı sınıfın parçasıdır; dosyası ayrı durur.
Object.defineProperties(ReminderHub.prototype, Object.getOwnPropertyDescriptors(Follow));
