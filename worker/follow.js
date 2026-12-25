// Akıllı Takip'in Telegram tarafı: biten işin devamını sorar, sıradaki işi kendisi ekler, düzeni öğrenir.
// ReminderHub'a eklenir; `this` sohbetin Durable Object'idir. Hesaplar brain.js, bilgiler steps.js içinde.
import { MINUTE, DAY_MS, dayAt, hmAt, dayAdd, whenAt, zonedMs, fromMin, dayLabel, durationLabel, cleanItem, statusOf, itemsOn, uid, DAY_NAMES, ALL_DAY } from '../web/js/core.js';
import { emojiOf } from '../web/js/categories.js';
import { parse, parseUntil } from '../web/js/parse.js';
import { tg, send, buttons, esc } from './telegram.js';
import { aiNext } from './ai.js';
import { fold, sameWords, reported, yesNo, stepById, stepCount } from './steps.js';
import { newBrain, seed, trim, keyOf, logAdd, logDone, sawAwake, timing, awake, linkOf, touchLink, learnDelay, sequenceOf, habitsOf, habitsDue, habitWhen, atClock } from './brain.js';

const DAY_ASKS = 10, DAY_AI = 60;       // günlük sınırlar: çok soru sorma, ücretsiz AI payını tüketme
const ASK_LIVES = 20 * 60 * MINUTE;     // yanıtsız soru sohbetten kalkar
const SILENT = 3;                       // üst üste bu kadar yanıtsız kalan soru bir daha sorulmaz
const LATE_DONE = 12 * 60 * MINUTE;     // çok önce bitmiş (geç eşitlenmiş) işin devamı sorulmaz

const icon = title => { const e = emojiOf({ title }); return e === '•' ? '🧠' : e; };
const plain = t => t.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n');
// "Bugün 21:00", "Yarın 10:30", "Cumartesi 10:30"
const niceWhen = (ms, tz, now) => { const d = dayAt(ms, tz), t = dayAt(now, tz); return `${dayLabel(d, t)} ${hmAt(ms, tz)}`; };

export const Follow = {
  get following() { return Boolean(this.s.cal.prefs.assist?.on); },
  // Kayıt yoksa eldeki planlardan başlar; ilk günden geçmişini bilir.
  brain() {
    const s = this.s;
    if (!s.brain) s.brain = seed(s.cal.items, s.cal.prefs, Date.now());
    return s.brain;
  },
  clock(now) { return timing(this.brain(), this.s.cal.items, this.s.cal.prefs, now); },
  async sawUser(now = Date.now()) {
    if (this.following && sawAwake(this.brain(), now, this.tz)) await this.save('brain');
  },
  later(job) { if (this.ctx?.waitUntil) this.ctx.waitUntil(job); else return job; },

  // ---------- Öğrenme ----------
  learnAdd(item, now = Date.now(), own = false) {
    if (!this.following) return;
    const b = this.brain();
    logAdd(b, item, this.s.cal.prefs, now, { own });
    if (own || item.repeat !== 'none') return;
    // Devamını kullanıcı kendisi eklediyse ayrıca sorulmaz.
    const k = keyOf(b, item.title), f = fold(item.title);
    for (const a of b.asks.filter(x => x.state === 'wait' && x.kind === 'step' && (x.to === k || sameWords(fold(x.title), f)))) this.dropAsk(a);
  },
  learnRemove(id) {
    const b = this.s.brain;
    if (!b || !this.following) return;
    for (const h of Object.values(b.habits)) if (h.plan === id) { h.plan = ''; h.no = (h.no || 0) + 1; }
    const e = b.log.find(x => x.id === id);
    if (!e || e.d) return;
    b.log = b.log.filter(x => x !== e);
    // Kendim eklediğim iş silindiyse bu adım istenmiyor demektir; iki kezden sonra önerilmez.
    if (e.x && e.from) touchLink(b, e.from, l => { l.no++; if (l.no >= 2 && l.no > l.yes) l.off = true; });
  },
  // Bir iş bitti. trail: aynı zincirde daha önce geçen adımlar (sonsuz döngü olmasın)
  // → { plan } hemen eklenen iş, { ask } bekleyen soru ya da null
  async learnDone({ id = '', title, key = '', at = Date.now(), repeating = false, own = false, origin = '' }, trail = []) {
    if (!this.following || !title) return null;
    const b = this.brain(), now = Date.now(), e = id ? b.log.find(x => x.id === id && x.x) : null;
    const k = logDone(b, { id, title, key, at, repeating, own }), f = fold(title);
    if (e?.from) touchLink(b, e.from, l => { l.yes++; l.no = 0; });
    // Bu iş zaten soruluyorsa yanıtı belli oldu.
    for (const a of b.asks.filter(x => x.kind === 'step' && (x.to === k || sameWords(fold(x.title), f)))) {
      touchLink(b, a.from, l => { l.yes++; l.no = 0; l.skip = 0; });
      trail = [...trail, ...a.trail];
      await this.dropAsk(a);
    }
    if (at < now - LATE_DONE || trail.includes(k) || trail.length > 5) return null;
    const source = { id, origin, title };
    const link = linkOf(b, k);
    if (link) return this.follow(k, link, at, trail, source);
    if (b.links[k]?.off || k[0] === '#') return this.offerNext(k, at, source);
    if (this.offerNext(k, at, source)) return { ask: b.asks.at(-1) };
    if (!b.none[k] && this.env.AI) await this.later(this.think(k, title, at, trail, source));
    return null;
  },
  // Listede olmayan iş: devamı AI'a bir kez sorulur, yanıt saklanır.
  async think(k, title, at, trail, source) {
    const b = this.brain(), day = dayAt(Date.now(), this.tz);
    if (b.count.day !== day) b.count = { day, asks: 0, ai: 0 };
    if (b.count.ai >= DAY_AI) return;
    b.count.ai++;
    const next = await aiNext(this.env, title);
    if (!this.s || this.s.brain !== b || !this.following) return;
    if (next === false) b.none[k] = Date.now();
    else if (next && !b.links[k]) {
      b.links[k] = { to: keyOf(b, next.title), title: next.title, ask: next.ask, after: next.after, base: next.after, mode: 'ask', src: 'ai', yes: 0, no: 0, skip: 0 };
      this.follow(k, linkOf(b, k), at, trail, source);
    }
    await this.save('brain');
    await this.schedule();
  },
  follow(k, link, at, trail, source) {
    const b = this.brain(), now = Date.now(), when = this.clock(now);
    if (trail.includes(link.to)) return null;
    if (link.mode === 'plan') return this.addOwn(link.title, when.plan(Math.max(at + link.after * MINUTE, now + 10 * MINUTE), link.after >= 1440), k, link.why);
    const due = when.ask(Math.max(at + link.after * MINUTE, now + MINUTE), link.urgent);
    if (!due) return null;
    const a = { id: uid(), kind: 'step', state: 'wait', from: k, to: link.to, title: link.title, ask: link.ask, hint: link.hint || '', src: link.src, urgent: Boolean(link.urgent), at, due, no: 0, trail: [...trail, k], source, mid: 0 };
    b.asks.push(a);
    if (b.asks.length > 60) b.asks.shift();
    return { ask: a };
  },
  // Kullanıcının kendi sırası: "A bitince genelde B'yi ekliyorsun". Üçüncü onaydan sonra sormadan eklenir.
  offerNext(k, at, source) {
    const b = this.brain(), now = Date.now(), seq = sequenceOf(b, k, at);
    if (!seq || this.planned(seq.to, now)) return null;
    const due = this.clock(now).plan(Math.max(at + seq.after * MINUTE, now + 10 * MINUTE));
    if (seq.yes >= 3) return this.addOwn(seq.title, due, '', '');
    b.asks.push({ id: uid(), kind: 'seq', state: 'wait', from: k, to: seq.to, title: seq.title, plan: due, due: now, at, no: 0, trail: [k], source, mid: 0 });
    return { ask: b.asks.at(-1) };
  },
  // Aynı iş yakın günlerde zaten planlı mı?
  planned(key, now, days = 3) {
    const b = this.brain(), items = this.s.cal.items, today = dayAt(now, this.tz);
    if (items.some(i => !i.date && i.status === 'pending' && keyOf(b, i.title) === key)) return true;
    for (let i = 0; i <= days; i++) if (itemsOn(items, dayAdd(today, i)).some(o => o.status !== 'done' && keyOf(b, o.title) === key)) return true;
    return false;
  },
  // Kendi eklediğim iş gerçek plandır: uygulamada görünür, ertelenir, geri alınır.
  addOwn(title, ms, from, why = '') {
    const s = this.s, b = this.brain(), tz = this.tz, now = Date.now(), key = keyOf(b, title);
    if (this.planned(key, now)) return null;
    const item = cleanItem({ id: uid(), title, date: dayAt(ms, tz), time: hmAt(ms, tz), repeat: 'none', reminders: [0] });
    s.cal.items.push(item);
    this.pushEvent({ type: 'add', item });
    logAdd(b, item, s.cal.prefs, now, { own: true });
    const e = b.log.find(x => x.id === item.id);
    if (e) { e.k = key; if (from) e.from = from; }
    return { plan: item, at: ms, why };
  },
  ownText(p) {
    const at = niceWhen(p.at, this.tz, Date.now());
    return `${icon(p.plan.title)} <b>${esc(p.plan.title)}</b>\n${at}\n\n<i>${p.why ? `${esc(p.why)}. ` : ''}Senin için ekledim.</i>`;
  },
  ownButtons: p => buttons([[['↩︎ Ekleme', `u:${p.plan.id}`]]]),
  // İş, soru mesajı olmadan bittiyse (hatırlatmadan ya da uygulamadan) eklenen plan sessizce bildirilir.
  async tellOwn(out) {
    if (!out?.plan) return;
    const m = await tg(this.env, 'sendMessage', { chat_id: this.chatId, text: this.ownText(out), parse_mode: 'HTML', disable_notification: true, reply_markup: this.ownButtons(out) }).catch(() => null);
    this.track(out.plan.id, m?.message_id);
    await this.save('msgs');
  },
  // Uygulamada yapılan değişiklikler: yeni planlar, bitenler, geri alınanlar, silinenler
  async learnSync(before, after) {
    if (!this.following) return;
    // Yeni bağlanan telefonun eldeki planları geçmiş sayılır.
    if (!before.length && !this.s.brain?.log.length) this.s.brain = seed(after, this.s.cal.prefs, Date.now());
    const now = Date.now(), b = this.brain(), old = new Map(before.map(i => [i.id, i])), ids = new Set(after.map(i => i.id));
    const doneAt = i => Math.min(now, Math.max(now - 7 * DAY_MS, Date.parse(i.updatedAt) || now));
    const finished = [];
    for (const i of after) {
      const was = old.get(i.id);
      if (!was) {
        if (Date.parse(i.createdAt) > now - DAY_MS) { this.learnAdd(i, Date.parse(i.createdAt) || now); if (i.repeat === 'none' && i.status === 'done') finished.push({ id: i.id, title: i.title, at: doneAt(i) }); }
        continue;
      }
      if (i.repeat === 'none') {
        if (was.status !== 'done' && i.status === 'done') finished.push({ id: i.id, title: i.title, at: doneAt(i), origin: i.date });
        else if (was.status === 'done' && i.status === 'pending') await this.undone(i.id, '');
        else if (was.title !== i.title || was.date !== i.date || was.time !== i.time) this.learnEdit(i);
        continue;
      }
      for (const [o, ex] of Object.entries(i.exceptions || {})) {
        const prev = was.repeat === 'none' ? 'pending' : statusOf(was, o);
        if (ex.status === 'done' && prev !== 'done') finished.push({ id: i.id, title: i.title, at: doneAt(i), origin: o, repeating: true });
        else if (prev === 'done' && (ex.status || 'pending') === 'pending') await this.undone(i.id, o);
      }
    }
    for (const i of before) if (!ids.has(i.id)) this.learnRemove(i.id);
    for (const f of finished.slice(-10)) await this.tellOwn(await this.learnDone(f));
    trim(b, now);
    await this.save('brain', 'cal', 'events', 'seq');
  },
  learnEdit(item) {
    const e = this.brain().log.find(x => x.id === item.id);
    if (!e) return;
    const fresh = newBrain();
    logAdd(fresh, item, this.s.cal.prefs, e.a);
    e.t = item.title; e.k = keyOf(this.brain(), item.title); e.p = fresh.log[0]?.p || 0;
  },
  // "Tamamlandı" geri alındı: devamı da sorulmaz.
  async undone(id, origin) {
    const b = this.brain();
    for (const a of b.asks.filter(x => x.source?.id === id && (!origin || x.source.origin === origin))) await this.dropAsk(a);
    const e = b.log.findLast(x => x.id === id && x.d);
    if (e) { e.d = 0; if (e.r) b.log = b.log.filter(x => x !== e); }
  },

  // ---------- Sorular ----------
  async dropAsk(a) {
    const b = this.brain();
    b.asks = b.asks.filter(x => x !== a);
    if (a.mid) await this.dropMessage(a.mid, 'soru:' + a.id);
    delete this.s.msgs['soru:' + a.id];
  },
  askView(a) {
    const tz = this.tz, now = Date.now(), k = a.id;
    if (a.kind === 'habit') {
      const at = hmAt(a.plan, tz), step = a.key[0] === '#' ? stepById(a.key.slice(1))?.habit : '';
      const text = `${icon(a.title)} <b>${esc(a.title)}</b>\n${a.when} ${step ? `${step}` : 'bu saatlerde yapıyorsun'}. ${dayAt(a.plan, tz) === dayAt(now, tz) ? 'Bugün de' : 'Yine'} ${atClock(at)} hatırlatayım mı?`;
      return { text, markup: buttons([[['✅ Evet', `q:${k}:y`], ['Bugün Yok', `q:${k}:n`]], [[`🔁 ${a.every}`, `q:${k}:w`], ['Bir Daha Sorma', `q:${k}:m`]]]) };
    }
    if (a.kind === 'seq') {
      const text = `${icon(a.title)} <b>${esc(a.title)}</b>\n“${esc(a.source.title)}” bitince genelde bunu da yapıyorsun. ${niceWhen(a.plan, tz, now)} için ekleyeyim mi?`;
      return { text, markup: buttons([[['✅ Evet', `q:${k}:y`], ['Bu Sefer Değil', `q:${k}:n`]], [['Bir Daha Sorma', `q:${k}:m`]]]) };
    }
    const link = this.brain().links[a.from] || {};
    const note = a.hint || (a.src === 'ai' && !link.yes ? '✨ Bunu ben tahmin ettim. İlgisizse Hayır’a, sonra “Bir Daha Sorma”ya dokun.' : '');
    return { text: `${icon(a.title)} <b>${esc(a.ask)}</b>${note ? `\n<i>${esc(note)}</i>` : ''}`, markup: buttons([[['✅ Evet', `q:${k}:y`], ['❌ Hayır', `q:${k}:n`]]]) };
  },
  laterView(a) {
    const k = a.id, long = a.at < Date.now() - 20 * 60 * MINUTE;
    const opts = long ? [['3 Saat', 180], ['Yarın', 1440], ['3 Gün', 4320]] : [['15 dk', 15], ['30 dk', 30], ['1 Saat', 60]];
    return {
      text: `${icon(a.title)} <b>${esc(a.title)}</b>\nTamam. Ne zaman tekrar sorayım?\n<i>Süreye dokun ya da sohbete yaz: 45 dk, 3 saat</i>`,
      markup: buttons([opts.map(([l, m]) => [l, `q:${k}:l:${m}`]), ...(long ? [] : [[['3 Saat', `q:${k}:l:180`], ['Yarın', `q:${k}:l:1440`]]]), [['Gerek Yok', `q:${k}:s`], ['Bir Daha Sorma', `q:${k}:m`]]]),
    };
  },
  // Alarm: zamanı gelen sorular ve düzenli işler
  async sendAsks(now, deliver) {
    if (!this.following) return;
    const s = this.s, b = this.brain(), day = dayAt(now, this.tz);
    if (b.count.day !== day) b.count = { day, asks: 0, ai: 0 };
    // Yanıtsız kalanlar kalkar; hep yanıtsız kalan soru bir daha sorulmaz.
    for (const a of b.asks.filter(x => x.state === 'sent' && x.sent < now - ASK_LIVES)) {
      if (a.kind === 'step') touchLink(b, a.from, l => { l.skip++; if (l.skip >= SILENT) l.off = true; });
      if (a.kind === 'habit') { const h = b.habits[a.habit] ??= {}; h.skip = (h.skip || 0) + 1; if (h.skip >= SILENT) h.off = true; }
      await this.dropAsk(a);
    }
    for (const h of habitsDue(b, s.cal.items, s.cal.prefs, now, 1).filter(x => x.askAt <= now + 5000).slice(0, 2)) {
      (b.habits[h.id] ??= {}).asked = h.day;
      const every = h.wd !== undefined ? `Her ${DAY_NAMES[h.wd]}` : h.every === 1 ? 'Her Gün' : habitWhen(h).replace(/(^|\s)\p{Ll}/gu, c => c.toLocaleUpperCase('tr'));
      b.asks.push({ id: uid(), kind: 'habit', state: 'wait', habit: h.id, key: h.k, to: h.k, title: h.title, when: habitWhen(h), every, wd: h.wd, step: h.every, lead: h.lead, plan: h.at, at: now, due: now, no: 0, trail: [], mid: 0 });
    }
    for (const a of b.asks.filter(x => x.state === 'wait' && x.due <= now + 5000).sort((x, y) => x.due - y.due)) {
      if (!b.asks.includes(a)) continue;
      // Kullanıcı bu arada kendisi planladıysa ya da gün çok dolduysa sorma.
      if ((a.kind !== 'step' && this.planned(a.to, now, 1)) || (!a.urgent && !a.no && b.count.asks >= DAY_ASKS)) { await this.dropAsk(a); continue; }
      const v = this.askView(a), id = `q:${a.id}:${a.due}`;
      const mid = await deliver(id, v.text, v.markup, 'soru:' + a.id, '', 'q');
      if (mid) { a.state = 'sent'; a.mid = mid; a.sent = now; b.count.asks++; }
      else if (s.sent[id]) await this.dropAsk(a); // üç denemede de gitmedi
    }
    await this.save('brain');
  },
  nextAsk(now) {
    if (!this.following) return Infinity;
    const b = this.brain(), list = b.asks.map(a => (a.state === 'wait' ? a.due : a.sent + ASK_LIVES + 1000));
    const h = habitsDue(b, this.s.cal.items, this.s.cal.prefs, now)[0];
    if (h) list.push(h.askAt);
    return Math.min(Infinity, ...list);
  },
  // q:<soru>:<işlem>[:<dakika>]  y evet, n hayır, l sonra sor, s gerek yok, m bir daha sorma, w düzenli ekle
  async askAction(cb, id, op, arg) {
    const answer = text => tg(this.env, 'answerCallbackQuery', { callback_query_id: cb.id, text }).catch(() => {});
    const a = this.brain().asks.find(x => x.id === id), mid = cb.message.message_id;
    if (!a) { await answer('Bu sorunun süresi doldu'); return this.dropMessage(mid); }
    a.mid = mid;
    const r = await this.answerAsk(a, op, Number(arg) || 0);
    await answer(r.toast || '');
    if (r.view) await tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: mid, text: r.view.text, parse_mode: 'HTML', reply_markup: r.view.markup }).catch(() => {});
    else await this.dropMessage(mid, 'soru:' + a.id);
    await this.save('brain', 'cal', 'events', 'seq', 'msgs');
    await this.schedule();
  },
  // → { toast, view?, text }. view yoksa soru mesajı silinir; view varsa mesaj onunla değişir.
  async answerAsk(a, op, min = 0) {
    const b = this.brain(), now = Date.now(), tz = this.tz, mid = a.mid;
    // Mesaj yerinde değişecek ya da çağıran silecek; dropAsk ikinci kez silmesin.
    const close = async () => { a.mid = 0; await this.dropAsk(a); };
    const keep = item => { if (mid) this.track(item.id, mid); };
    if (op === 'l' && min > 0 && min <= 20160) {
      Object.assign(a, { state: 'wait', later: 0, due: a.urgent || min < 180 ? now + min * MINUTE : this.clock(now).ask(now + min * MINUTE) || now + min * MINUTE, mid: 0 });
      return { toast: `Tamam, ${whenAt(a.due, tz, dayAt(now, tz))}`, text: `Tamam, ${whenAt(a.due, tz, dayAt(now, tz))} gibi tekrar sorarım.` };
    }
    if (a.kind === 'habit') {
      const h = b.habits[a.habit] ??= {};
      h.skip = 0;
      if (op === 'n') { h.no = (h.no || 0) + 1; if (h.no >= 3) h.off = true; await close(); return { toast: h.off ? 'Bundan sonra sormam' : 'Tamam, bugün yok', text: 'Tamam, bugün yok.' }; }
      if (op === 'm') { h.off = true; await close(); return { toast: 'Bir daha sormam', text: 'Tamam, bir daha sormam.' }; }
      if (op !== 'y' && op !== 'w') return { toast: '', view: this.askView(a) };
      // "1 saat sonra hatırlat" diye eklenen işte süre, Evet'e basılan andan sayılır.
      const at = Math.max(a.plan, now + (a.lead && now > a.plan - a.lead * MINUTE + 10 * MINUTE ? a.lead : 5) * MINUTE);
      const base = { id: uid(), title: a.title, date: dayAt(at, tz), time: hmAt(at, tz), reminders: [0], repeat: 'none' };
      if (op === 'w') Object.assign(base, { time: hmAt(a.plan, tz), date: dayAt(a.plan, tz) }, a.wd !== undefined ? { repeat: 'weekly', weekdays: [a.wd] } : { repeat: 'daily', interval: a.step });
      const item = cleanItem(base);
      this.s.cal.items.push(item);
      this.pushEvent({ type: 'add', item });
      h.no = 0;
      if (op === 'w') h.plan = item.id; else logAdd(b, item, this.s.cal.prefs, now);
      await close();
      keep(item);
      const line = op === 'w' ? `${a.every} ${hmAt(a.plan, tz)}` : niceWhen(at, tz, now);
      return { toast: op === 'w' ? 'Düzenli plana eklendi' : 'Tamam, hatırlatacağım', text: `✅ ${a.title}\n${line}`, view: { text: `✅ ${icon(a.title)} <b>${esc(a.title)}</b>\n${line}`, markup: buttons([[['↩︎ Geri Al', `u:${item.id}`]]]) } };
    }
    if (a.kind === 'seq') {
      const q = b.seqs[`${a.from}>${a.to}`] ??= { yes: 0, no: 0 };
      if (op === 'y') {
        const own = this.addOwn(a.title, Math.max(a.plan, now + 5 * MINUTE), '');
        q.yes++; q.no = 0;
        await close();
        if (own) keep(own.plan);
        return { toast: 'Eklendi', text: `✅ ${a.title}`, ...(own ? { view: { text: `✅ ${icon(a.title)} <b>${esc(a.title)}</b>\n${niceWhen(own.at, tz, now)}`, markup: buttons([[['↩︎ Geri Al', `u:${own.plan.id}`]]]) } } : {}) };
      }
      q.no++;
      if (op === 'm' || q.no >= 2) q.off = true;
      await close();
      return { toast: q.off ? 'Bir daha sormam' : 'Tamam', text: 'Tamam.' };
    }
    if (op === 'n') {
      a.no++;
      a.later = now;
      return { toast: '', view: this.laterView(a), text: 'Tamam. Ne zaman tekrar sorayım?' };
    }
    if (op === 'm') { touchLink(b, a.from, l => { l.off = true; }); await close(); return { toast: 'Bir daha sormam', text: 'Tamam, bir daha sormam.' }; }
    if (op === 's') { touchLink(b, a.from, l => { l.no++; if (l.no >= 3 && l.no > l.yes) l.off = true; }); await close(); return { toast: 'Tamam', text: 'Tamam.' }; }
    if (op !== 'y') return { toast: '', view: this.askView(a) };
    touchLink(b, a.from, l => { l.yes++; l.no = 0; l.skip = 0; });
    if (a.no) learnDelay(b, a.from, Math.round((now - a.at) / MINUTE));
    await close();
    const out = await this.learnDone({ title: a.title, key: a.to, at: now, own: true, id: '' }, a.trail);
    if (out?.plan) { keep(out.plan); return { toast: 'Harika 👍', text: `👍 Harika. ${out.plan.title}: ${niceWhen(out.at, tz, now)}`, view: { text: `👍 <b>Harika.</b> Sıradakini ben hatırlatırım:\n\n${this.ownText(out)}`, markup: this.ownButtons(out) } }; }
    return { toast: 'Harika 👍', text: '👍 Harika.' };
  },

  // ---------- Sohbete yazılan ----------
  openAsk(now, mid = 0) {
    if (!this.following) return null;
    const list = this.brain().asks.filter(a => a.state === 'sent' && a.sent > now - ASK_LIVES);
    return (mid && list.find(a => a.mid === mid)) || (mid ? null : list.sort((x, y) => y.sent - x.sent)[0]) || null;
  },
  // "Evet", "Hayır", "Astım" ya da "Çamaşırları astım" → yapılan iş anlaşılır. Döndürülen metin yanıttır; null: benim işim değil.
  async understood(text, replyTo = 0, draftAt = 0) {
    if (!this.following) return null;
    const now = Date.now(), b = this.brain(), seen = this.openAsk(now, replyTo), open = seen && seen.sent >= draftAt ? seen : null;
    const did = reported(text), f = fold(did);
    // "Hayır"dan sonra ya da soruyu yanıtlayarak yazılan süre: "45 dk"
    if (open && (replyTo || open.later > Math.max(now - 15 * MINUTE, this.s.snoozeAwait?.at || 0))) {
      const until = parseUntil(text, { now, tz: this.tz, bare: true });
      if (until > now) { const mid = open.mid; return this.closeTyped(await this.answerAsk(open, 'l', Math.max(1, Math.round((until - now) / MINUTE))), mid, open); }
    }
    // "Yaptım", "Aldım": sorudan sonra gelen son hatırlatma tamamlanır.
    const live = (replyTo && this.reminderByMessage(replyTo)) || (replyTo ? null : this.latestReminder(now));
    const isLive = live && live.sentAt >= Math.max(draftAt, now - 12 * 60 * MINUTE) && (replyTo || !open || live.sentAt > open.sent);
    if (isLive && (/^(yaptim|hallettim|bitti|bitirdim|tamamladim|tamamlandi)$/.test(fold(text)) || (did && !did.includes(' ') && fold(live.o.title).split(' ').at(-1) === f))) return this.finishTyped(live);
    let hit = open, op = open ? yesNo(text) : '';
    if (!op && did) {
      const all = b.asks.filter(a => a.kind === 'step');
      hit = all.find(a => a.to === keyOf(b, did) || sameWords(fold(a.title), f)) || (open?.kind === 'step' && !did.includes(' ') && fold(open.title).split(' ').at(-1) === f ? open : null);
      if (hit) op = 'y';
    }
    if (hit && op) {
      const mid = hit.mid, r = await this.answerAsk(hit, op);
      return this.closeTyped(r, mid, hit);
    }
    if (!did || !did.includes(' ')) return null;
    const p = parse(did, { now, tz: this.tz });
    if (p.found?.date || p.found?.time || p.found?.repeat || p.found?.reminders) return null;
    // Bekleyen plan: bugün, son iki gün, yarın ya da tarihsiz
    const today = dayAt(now, this.tz), items = this.s.cal.items;
    let plan = null;
    for (const d of [0, -1, -2, 1]) if ((plan = itemsOn(items, dayAdd(today, d)).find(o => o.status !== 'done' && sameWords(fold(o.title), f)))) break;
    plan ||= items.find(i => !i.date && i.status === 'pending' && sameWords(fold(i.title), f));
    let out = null;
    if (plan) {
      const c = this.pick(plan.id, plan.origin || plan.date || '');
      return c ? this.finishTyped(c) : null;
    } else {
      // Plan yok ama iş tanıdık: kayda geçer, devamı varsa sorulur.
      const k = keyOf(b, did);
      if (!(k[0] === '#' && linkOf(b, k)) && !b.log.some(e => e.k === k) && !b.links[k]) return null;
      out = await this.learnDone({ title: did, key: k, at: now });
      await this.save('brain', 'cal', 'events', 'seq');
      await this.schedule();
    }
    return this.closeTyped({ text: `✓ ${did}`, ...this.nextText(out) }, 0, null);
  },
  async finishTyped(c) {
    const next = (await this.complete(c.item.id, c.origin, { tell: false }))?.next;
    await this.purge(c.item.id, c.item.repeat === 'none' ? null : c.origin);
    return this.closeTyped({ text: `✓ ${c.o.title}`, ...this.nextText(next) }, 0, null);
  },
  nextText(out) {
    if (out?.plan) return { view: { text: `👍 <b>Harika.</b> Sıradakini ben hatırlatırım:\n\n${this.ownText(out)}`, markup: this.ownButtons(out) }, item: out.plan.id };
    if (out?.ask?.kind === 'step' && out.ask.due > Date.now() + MINUTE) return { more: `“${out.ask.ask}” diye ${whenAt(out.ask.due, this.tz, dayAt(Date.now(), this.tz))} gibi soracağım.` };
    return {};
  },
  async closeTyped(r, mid, a) {
    if (mid && !r.view) await this.dropMessage(mid, a ? 'soru:' + a.id : '');
    await this.save('brain', 'cal', 'events', 'seq', 'msgs');
    await this.schedule();
    return { ...r, mid };
  },
  // Sohbetten yazılan ya da Siri'ye söylenen. Sohbet güncellenir; dönen metin Kısayol'un yanıtıdır, null: benim işim değil.
  async typedAnswer(text, { userMid = 0, replyTo = 0, draftAt = 0, quiet = false } = {}) {
    const r = await this.understood(text, replyTo, draftAt);
    if (!r) return null;
    if (r.view && r.mid) await tg(this.env, 'editMessageText', { chat_id: this.chatId, message_id: r.mid, text: r.view.text, parse_mode: 'HTML', reply_markup: r.view.markup }).catch(() => {});
    else if (r.view) { const m = await send(this.env, this.chatId, r.view.text, r.view.markup); if (r.item) this.track(r.item, m?.message_id); }
    else if (!quiet) await tg(this.env, 'sendMessage', { chat_id: this.chatId, text: `${esc(r.text)}${r.more ? `\n<i>${esc(r.more)}</i>` : ''}`, parse_mode: 'HTML', disable_notification: true }).catch(() => {});
    await this.dropMessage(userMid);
    await this.save('msgs');
    return [r.view ? plain(r.view.text) : r.text, r.more].filter(Boolean).join('\n');
  },

  // ---------- Uygulamadaki sayfa ----------
  assistView() {
    const now = Date.now(), tz = this.tz, prefs = this.s.cal.prefs, b = this.brain(), hours = awake(b, this.s.cal.items, prefs, now);
    const label = (k, t) => t || b.log.findLast(e => e.k === k)?.t || k;
    const next = habitsDue(b, this.s.cal.items, prefs, now);
    return {
      on: this.following, known: stepCount, seen: b.log.length, ai: Boolean(this.env.AI),
      awake: { from: fromMin(hours.wake), to: fromMin(hours.sleep), auto: hours.auto },
      waiting: [
        ...b.asks.filter(a => a.state === 'wait' && a.kind === 'step').map(a => ({ id: a.id, title: a.ask, icon: a.title, at: a.due })),
        ...this.s.cal.items.filter(i => i.repeat === 'none' && i.status === 'pending' && b.log.some(e => e.id === i.id && e.x)).map(i => ({ plan: i.id, title: i.title, icon: i.title, at: i.date ? zonedMs(i.date, i.time || prefs.allDayTime || ALL_DAY, tz) : now })),
      ].filter(x => x.at > now - DAY_MS).sort((x, y) => x.at - y.at).slice(0, 20),
      habits: habitsOf(b, now, tz).map(h => ({ key: h.id, title: h.title, when: habitWhen(h), time: fromMin(h.min), n: h.n, off: Boolean(b.habits[h.id]?.off), plan: Boolean(b.habits[h.id]?.plan), next: next.find(x => x.id === h.id)?.askAt || 0 })).slice(0, 40),
      links: Object.keys(b.links).map(k => {
        const l = linkOf(b, k) || { ...stepNext(k), ...b.links[k] };
        return { key: k, from: label(k), title: l.mode === 'plan' ? l.title : l.ask || l.title, icon: l.title, after: durationLabel(l.after || 0), mode: l.mode || 'ask', src: l.src, yes: l.yes || 0, off: Boolean(b.links[k].off), own: Boolean(b.links[k].after && l.src === 'bilgi') };
      }).filter(l => l.title).slice(-60).reverse(),
      seqs: Object.entries(b.seqs).filter(([, q]) => q.yes || q.off).map(([k, q]) => { const [x, y] = k.split('>'); return { key: k, from: label(x), title: label(y), yes: q.yes, off: Boolean(q.off) }; }).slice(-40).reverse(),
    };
  },
  async assist(body) {
    const b = this.brain(), off = Boolean(body.off), key = String(body.key || '');
    if (body.do === 'link' && b.links[key]) { b.links[key].off = off; if (!off) Object.assign(b.links[key], { no: 0, skip: 0 }); }
    else if (body.do === 'habit' && habitsOf(b, Date.now(), this.tz).some(h => h.id === key)) Object.assign(b.habits[key] ??= {}, { off, ...(off ? {} : { no: 0, skip: 0 }) });
    else if (body.do === 'seq' && b.seqs[key]) { b.seqs[key].off = off; if (!off) b.seqs[key].no = 0; }
    else if (body.do === 'drop') { const a = b.asks.find(x => x.id === key); if (a) await this.dropAsk(a); }
    else if (body.do === 'forget') { for (const a of [...b.asks]) await this.dropAsk(a); this.s.brain = newBrain(); }
    if (body.do) { await this.save('brain', 'msgs'); await this.schedule(); }
    return this.assistView();
  },
};
const stepNext = k => (k[0] === '#' ? stepById(k.slice(1))?.next : null) || {};
