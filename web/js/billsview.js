// Faturalar: ödenecekler, ödenenler ve dönem düzenleyici.
import { cleanItem, uid, occurrence, openBills, billTable, MONTHS, patchOccurrence, donePatch, addMonths, monthKey, monthsBetween, daysBetween, isCycle, billSpan, firstCycle, moveDays, newBill, cycleDays, spanLabel, billLabel, periodName, paidWord, shortDate, monthSuffix, zonedMs, BILL_TYPES, BILL_GROUPS, freshBillTitle, parseAmount, moneyLabel, cycleNow } from './core.js';
import { get, commit, subscribe, putPhoto, getPhoto, dropPhoto } from './store.js';
import { viewPhoto } from './viewer.js';
import { editPhoto } from './crop.js';
import { icon } from './icons.js';
import { $, esc, haptic, toast, sheet, actions, confirmDanger } from './ui.js';
import { today, tz } from './ctx.js';
import { sync, link } from './api.js';
import { catOf } from './categories.js';
import { tile, wheelHTML, bindWheel, intervalHTML, intervalOf, stepInput } from './pickers.js';

// Dönemin durumu, kısa ve kesin
export function billState(o, t) {
  if (o.status === 'done') return { text: o.bill.auto ? 'Çekildi' : 'Ödendi', cls: 'ok' };
  if (o.status === 'cancelled') return { text: 'Atlandı', cls: '' };
  const toStart = daysBetween(t, o.date), toEnd = daysBetween(t, o.end);
  if (toStart > 0) return { text: toStart === 1 ? 'Yarın başlıyor' : toStart > 60 ? `${Math.round(toStart / 30)} ay sonra` : `${toStart} gün sonra`, cls: '' };
  if (toEnd > 0) return { text: toEnd === 1 ? 'Son gün yarın' : `Son ${toEnd} gün`, cls: 'due' };
  if (toEnd === 0) return { text: o.date === o.end ? 'Bugün' : 'Bugün son gün', cls: 'due' };
  return { text: o.bill.auto ? 'Çekim günü geçti' : `${-toEnd} gün gecikti`, cls: 'late' };
}

export async function setPaid(id, origin, status) {
  const t = today();
  const item = get().items.find(i => i.id === id);
  if (!item) return;
  await commit(s => {
    const i = s.items.findIndex(x => x.id === id);
    if (i >= 0) s.items[i] = patchOccurrence(s.items[i], origin, donePatch(s.items[i], status, t));
  });
  sync(true);
}

// Henüz ödenmemiş ilk gelecek dönem (erken ödeme için)
function upcoming(item, t) {
  const from = monthKey(item.date > t ? item.date : t);
  for (let i = 0; i <= 12 * (item.interval || 1) + 1; i++) {
    const key = addMonths(from, i);
    if (!isCycle(item, key)) continue;
    const o = occurrence(item, key);
    if (o.date > t && o.status === 'pending') return o;
  }
  return null;
}
const idsOf = o => `data-id="${esc(o.id)}" data-origin="${esc(o.origin)}"`;
const mon3 = key => MONTHS[+key.slice(5, 7) - 1].slice(0, 3);
const monthYear = key => `${periodName(key)} ${key.slice(0, 4)}`;

// Aynı satır düzeni: solda türün renkli ikonu, ortada ad ve tarih, sağda durum ve düğme
const tag = (ic, text) => `<span class="tag">${icon(ic)}${esc(text)}</span>`;
const extras = o => `${o.amount ? tag('card', moneyLabel(o.amount)) : ''}${o.photo ? `<span class="tag" aria-label="Fotoğraflı">${icon('camera')}</span>` : ''}`;
// Bekleyen (kart) ya da yaklaşan (soft: listede satır) dönem. Yaklaşanda "Ödedim" yalnız 10 günden yakınsa çıkar.
function row(o, t, soft = false) {
  const st = billState(o, t), pay = !soft || daysBetween(t, o.date) <= 10;
  const state = `<span class="bill-st ${st.cls}">${icon(st.cls === 'late' ? 'alert' : 'clock')}${esc(st.text)}</span>`;
  return `<div class="${soft ? '' : 'task '}bill-row">
    <button type="button" class="bill-open" data-b="edit" ${idsOf(o)}>${tile(catOf(o))}
      <span class="task-main"><span class="task-title">${esc(o.title)}</span><span class="tags">${tag('cal', spanLabel(o.date, o.end))}${extras(o)}</span></span>${pay ? '' : state + icon('chevR', 'chev')}</button>
    ${pay ? `<span class="bill-side">${state}<button type="button" class="pay-btn ${soft ? 'quiet' : ''}" data-b="pay" ${idsOf(o)}>${paidWord(o.bill)}</button></span>` : ''}</div>`;
}

// Geçmiş: üstte aylar, solda faturalar. Aya dokununca o ayın ödemeleri altta açılır.
const shortTitle = s => s.replace(/\s+(?:faturası|aboneliği|ödemesi)(?=\s|$)/iu, '');
const MARKS = { done: ['check', 'Ödendi'], due: ['clock', 'Bekliyor'], late: ['alert', 'Gecikti'], auto: ['repeat', 'Otomatik'], skip: ['minus', 'Atlandı'], next: ['', 'Günü gelmedi'] };
const mark = st => `<i class="bt-m ${st}">${MARKS[st][0] ? icon(MARKS[st][0]) : ''}</i>`;
// "3 Aralık’ta", "2 Nisan’da", "5 Eylül’de"
const onDay = day => { const m = shortDate(day), v = m.match(/[aeıioöuü]/giu).pop(); return `${m}’${/[çfhkpsşt]$/u.test(m) ? 't' : 'd'}${/[eiöü]/u.test(v) ? 'e' : 'a'}`; };
function historyHTML(tb, month, t) {
  if (!tb || (!tb.rows.length && !tb.older && !tb.newer)) return `<div class="empty"><div class="em-ic">${icon('cal')}</div><b>Henüz ödeme yok</b>İlk ödemeni işaretleyince burada ay ay görünür.</div>`;
  const at = tb.months.indexOf(month), cur = monthKey(t), on = i => (i === at ? 'on' : '');
  const list = tb.rows.map(r => r.cells[at]).filter(c => c && c.state !== 'next').sort((a, b) => a.o.date.localeCompare(b.o.date));
  const sum = list.reduce((n, c) => n + (c.state === 'done' && c.o.amount ? c.o.amount : 0), 0);
  const say = c => (c.state === 'done' && c.o.doneOn ? `${onDay(c.o.doneOn)} ödendi` : c.state === 'next' ? MARKS.next[1] : billState(c.o, t).text);
  const seen = Object.keys(MARKS).filter(st => tb.rows.some(r => r.cells.some(c => c?.state === st)));
  const [a, b] = [tb.months[0], tb.months.at(-1)];
  return `<div class="group bt">
    <div class="bt-nav"><button type="button" data-b="older" aria-label="Önceki aylar" ${tb.older ? '' : 'disabled'}>${icon('chevL')}</button><b>${a.slice(0, 4) === b.slice(0, 4) ? periodName(a) : monthYear(a)} – ${monthYear(b)}</b><button type="button" data-b="newer" aria-label="Sonraki aylar" ${tb.newer ? '' : 'disabled'}>${icon('chevR')}</button></div>
    <div class="bt-grid" style="--n:${tb.months.length}">
      <span></span>${tb.months.map((k, i) => `<button type="button" class="bt-h ${on(i)} ${k === cur ? 'cur' : ''}" data-b="month" data-m="${k}" aria-pressed="${i === at}" aria-label="${monthYear(k)}">${mon3(k)}</button>`).join('')}
      ${tb.rows.map((r, n) => `<span class="bt-t">${tile(catOf(r.item), 'sm')}<span>${esc(shortTitle(r.item.title))}</span></span>${r.cells.map((c, i) => `<button type="button" class="bt-c ${on(i)} ${n === tb.rows.length - 1 ? 'end' : ''}" data-b="month" data-m="${tb.months[i]}" ${c ? `aria-label="${esc(`${r.item.title}, ${spanLabel(c.o.date, c.o.end)}, ${say(c)}`)}"` : 'tabindex="-1" aria-hidden="true"'}>${c ? mark(c.state) : '<i class="bt-m none"></i>'}</button>`).join('')}`).join('')}
    </div>
    <div class="bt-key">${seen.map(st => `<span>${mark(st)}${MARKS[st][1]}</span>`).join('')}</div></div>
    <div class="bt-dh"><b>${icon('cal')}${monthYear(month)}</b>${sum ? `<span>Toplam ${moneyLabel(sum)}</span>` : ''}</div>
    <div class="group">${list.length ? list.map(c => `<button type="button" class="bt-r" data-b="edit" ${idsOf(c.o)}>${tile(catOf(c.o))}<span class="task-main"><b>${esc(c.o.title)}</b><small class="${c.state}">${icon(MARKS[c.state][0])}${esc(say(c))}</small></span>${c.o.amount ? `<span class="bt-a">${moneyLabel(c.o.amount)}</span>` : ''}${icon('chevR', 'chev')}</button>`).join('') : '<p class="bt-e">Bu ay ödeme yok</p>'}</div>`;
}
const typesHTML = items => `${BILL_GROUPS.map(([g, label]) => `<div class="section-h">${label}</div>
  <div class="bill-types">${Object.entries(BILL_TYPES).filter(([, v]) => v.group === g).map(([k, v]) => {
    const n = items.filter(x => x.bill.type === k).length;
    return `<button type="button" class="ico" data-b="new" data-type="${k}">${tile(v.cat)}${n ? `<em aria-label="${n} kayıt">${n}</em>` : ''}<span>${v.label}</span></button>`;
  }).join('')}</div>`).join('')}
  <p class="section-f bt-f">Aynı türden birden fazla ekleyebilirsin: iki telefon hattı, iki ChatGPT hesabı gibi. Adı ayırt etsin.</p>`;

const TABS = [['due', 'bill', 'Ödenecek'], ['past', 'cal', 'Geçmiş'], ['add', 'plus', 'Ekle']];
export function openBillList() {
  let tab = 'due', page = 0, month = '';
  const dueHTML = (items, t) => {
    const due = openBills(items, t), waiting = new Set(due.map(o => o.id));
    // Her fatura tek yerde: bekleyen dönemi olan yalnız Ödenecekler'de, ötekiler Yaklaşanlar'da
    const next = items.filter(i => !waiting.has(i.id)).map(i => upcoming(i, t)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
    return `<div class="bill-sum">${icon(due.length ? 'bill' : 'check')}<div><b>${due.length ? `${due.length} Ödeme Bekliyor` : 'Bekleyen Ödeme Yok'}</b><span>${due.length || !next.length ? 'Ödedim dediğin dönem susar, sonraki dönemde yeniden başlar.' : `Sıradaki: ${esc(next[0].title)}, ${shortDate(next[0].date)}`}</span></div></div>
      ${due.length ? `<div class="section-h">Şimdi ödenecek</div><div class="tasks">${due.map(o => row(o, t)).join('')}</div>` : ''}
      ${next.length ? `<div class="section-h">Yaklaşan</div><div class="group">${next.map(o => row(o, t, true)).join('')}</div>` : ''}`;
  };
  const body = () => {
    const t = today(), items = get().items.filter(i => i.bill);
    if (!items.length) return `<div class="form"><div class="empty"><div class="em-ic">${icon('bill')}</div><b>Faturalarını bir kez gir</b>Net gün ya da aralık seç. Ödeyene kadar Telegram’dan hatırlatırım.</div>${typesHTML(items)}</div>`;
    const table = tab === 'past' ? billTable(items, t, page) : null;
    if (table && !table.months.includes(month)) month = table.month;
    return `<div class="form"><div class="seg bill-tabs" style="--i:${TABS.findIndex(x => x[0] === tab)}" role="group" aria-label="Faturalar">${TABS.map(([k, ic, label]) => `<button type="button" data-b="tab" data-view="${k}" aria-pressed="${k === tab}">${icon(ic)}${label}</button>`).join('')}</div>
      ${tab === 'due' ? dueHTML(items, t) : tab === 'past' ? historyHTML(table, month, t) : typesHTML(items)}</div>`;
  };
  const sh = sheet({ title: 'Faturalar', left: 'Kapat', body: body(), onClose: () => off() });
  const paint = (top = false) => {
    const y = top ? 0 : sh.body.scrollTop;
    sh.body.innerHTML = body();
    sh.body.scrollTop = y;
  };
  const show = to => { tab = to; page = 0; month = ''; paint(true); };
  const off = subscribe(() => paint());
  sh.body.addEventListener('click', async e => {
    const b = e.target.closest('[data-b]');
    if (!b) return;
    const { id, origin, type } = b.dataset;
    if (b.dataset.b === 'tab') { haptic(); return show(b.dataset.view); }
    if (b.dataset.b === 'month') { month = b.dataset.m; haptic(); return paint(); }
    if (b.dataset.b === 'older' || b.dataset.b === 'newer') { page += b.dataset.b === 'older' ? 1 : -1; month = ''; haptic(); return paint(); }
    if (b.dataset.b === 'new') { haptic(); openBill({ type, onSaved: () => show('due') }); }
    if (b.dataset.b === 'edit') { haptic(); openBill({ id, origin }); }
    if (b.dataset.b === 'pay') {
      haptic('success');
      await setPaid(id, origin, 'done');
      toast(`${periodName(origin)} dönemi tamam`, { label: 'Geri al', run: () => setPaid(id, origin, 'pending') });
    }
  });
  return sh;
}

const BEFORE = [1, 2, 3, 7], AFTER = [1, 2, 3, 5, 7];
const sameHint = type => (type === 'telefon' ? '“İş hattı”, “Annemin hattı”' : BILL_TYPES[type].group === 'dijital' ? '“İş hesabı”, “Annemin hesabı”' : BILL_TYPES[type].group === 'ev' ? '“Yazlık”, “Annemin evi”' : '“İkinci kart”, “Arabanın kaskosu”');

// id: düzenle · type: yeni · draft: ekleme panelinde söylenen fatura
export function openBill({ id = '', origin = '', type = 'diger', draft = null, onSaved = null } = {}) {
  const saved = id ? get().items.find(i => i.id === id) : null;
  if (id && !saved?.bill) return null;
  const t = today();
  let d = saved ? structuredClone(saved) : {
    id: uid(), title: draft?.title || freshBillTitle(type, get().items), icon: draft?.icon || '', time: draft?.time || '', note: '',
    interval: draft?.interval || 1, bill: draft?.bill ? structuredClone(draft.bill) : newBill(type, 10, BILL_TYPES[type].auto ? 10 : 15),
  };
  let range = d.bill.from !== d.bill.to, anchor = null, open = '';
  // Aynı türden ikinci kayıt: adı ayırt edici olsun diye ipucu
  const same = saved ? 0 : get().items.filter(i => i.bill?.type === d.bill.type).length;
  // Kullanıcı hatırlatma günlerine dokunmadıkça varsayılanlar seçime göre değişir.
  let ownDays = Boolean(saved || draft);
  // Günler değişirse kayıtlı dönemler de taşınır (moveDays); ekran hep kaydedilecek hâli gösterir.
  const sameDays = b => b && b.from === d.bill.from && b.to === d.bill.to;
  const live = (from = saved) => {
    const m = from ? moveDays(from, d.bill, t) : { shift: 0, exceptions: {}, date: draft?.date && sameDays(draft.bill) ? draft.date : billSpan(d.bill, firstCycle(d.bill, t)).start };
    return { shift: m.shift, item: { ...d, date: m.date, exceptions: m.exceptions, repeat: 'monthly', status: 'pending' } };
  };
  const period = saved && origin && isCycle(saved, origin) ? occurrence(saved, origin) : null;
  const at = () => d.time || get().prefs.allDayTime;
  // Bu dönemin tutarı ve fotoğrafı (isteğe bağlı). Listeden açılan dönem, yoksa bugünün ya da sıradaki dönem.
  const cycleIn = ({ item, shift }) => {
    const own = period ? addMonths(origin, shift) : '';
    return own && isCycle(item, own) ? own : cycleNow(item, t);
  };
  const cycleOf = () => cycleIn(live());
  const key0 = cycleOf(), ex0 = saved?.exceptions?.[key0] || {};
  // src: bu oturumda çekilen fotoğrafın kırpılmamış hâli; yeniden kırpınca kesilen yerler geri gelir.
  const per = { amount: ex0.amount ? moneyLabel(ex0.amount).slice(1) : '', photo: ex0.photo || '', first: ex0.photo || '', added: [], src: null };
  // Kırpılan fotoğraf yeni kimlik alır (sunucu ve Telegram eskisini yeniden kullanmasın)
  async function keepPhoto(res, source) {
    const pid = uid();
    await putPhoto(pid, res.blob);
    per.added.push(pid);
    per.photo = pid;
    per.src = { id: pid, blob: source, state: res.state };
  }
  let thumb = { id: '', url: '' }, stored = false;
  function perHTML() {
    const key = cycleOf();
    if (!key) return '';
    const { start, end } = billSpan(d.bill, key), tgOn = d.bill.tgPhoto !== false;
    return `<div class="section-h">${esc(periodName(key))} faturası · ${esc(spanLabel(start, end))}</div>
    <div class="group pad bill-per">
      <label class="amount-in"><span class="cell-ic soft">${icon('card')}</span><input data-f="amount" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="Tutar" aria-label="Tutar" value="${esc(per.amount)}"><b>₺</b></label>
      ${per.photo
        ? `<div class="ph-row"><button type="button" class="ph-thumb" data-x="ph-view" aria-label="Fotoğrafı büyüt"><img alt="" data-thumb></button><div class="ph-acts"><button type="button" class="chip" data-x="ph-crop">${icon('crop')}Kırp</button><button type="button" class="chip" data-x="ph-pick">${icon('camera')}Değiştir</button><button type="button" class="chip" data-x="ph-del">${icon('trash')}Kaldır</button></div></div>`
        : `<button type="button" class="ph-add" data-x="ph-pick">${icon('camera')}<span><b>Fotoğraf ekle</b><small>Faturayı çek ya da galeriden seç, sonra kenarlarını kırp</small></span></button>`}
      <p class="pk-note">İkisi de isteğe bağlı; girmezsen hatırlatma her zamanki gibi gelir.${per.photo && tgOn ? (link() ? ' Fotoğraf Telegram hatırlatmasında görünür.' : ' Telegram’a bağlanınca fotoğraf hatırlatmayla gelir.') : ''}</p>
      <input type="file" accept="image/*" data-file hidden>
    </div>`;
  }
  async function paintThumb() {
    const img = $('[data-thumb]', sh.body);
    if (!img || !per.photo) return;
    if (thumb.id !== per.photo) {
      if (thumb.url) URL.revokeObjectURL(thumb.url);
      const blob = await getPhoto(per.photo);
      thumb = { id: per.photo, url: blob ? URL.createObjectURL(blob) : '' };
    }
    if (thumb.url) img.src = thumb.url; else img.closest('.ph-thumb')?.classList.add('missing');
  }

  function nextReminders() {
    const temp = live().item;
    for (let i = -1; i <= 12 * d.interval + 1; i++) {
      const key = addMonths(monthKey(t), i);
      if (monthsBetween(temp.date, key) < 0 || !isCycle(temp, key) || occurrence(temp, key).status !== 'pending') continue;
      const { start, end } = billSpan(d.bill, key);
      const days = cycleDays(d.bill, key).filter(x => zonedMs(x, at(), tz()) > Date.now());
      if (!days.length) continue;
      const inside = days.filter(x => x >= start && x <= end), outside = days.filter(x => x < start || x > end);
      const parts = [...outside.filter(x => x < start).map(shortDate), ...(inside.length > 1 ? [`${spanLabel(inside[0], inside.at(-1))} her gün`] : inside.map(shortDate)), ...outside.filter(x => x > end).map(shortDate)];
      return `<b>${esc(periodName(key))} dönemi: ${esc(spanLabel(start, end))}</b><span>${esc(parts.join(' · '))} · saat ${at()}</span>`;
    }
    return '';
  }
  // Aralık bir sonraki ayda bitebilir (28 → 5): ikinci bölüm o ayın günleridir.
  function dayGrid() {
    const { from, to } = d.bill, wrap = to < from;
    const grid = (count, cls, next) => `<div class="bd-grid">${Array.from({ length: count }, (_, i) => `<button type="button" class="bd ${cls(i + 1).filter(Boolean).join(' ')}" data-day="${i + 1}"${next ? ` data-next aria-label="Sonraki ayın ${i + 1}'${monthSuffix(i + 1)}"${i + 1 >= from ? ' disabled' : ''}` : ''}>${i + 1}</button>`).join('')}</div>`;
    const first = grid(31, n => [n >= from && (wrap || n <= to) && 'in-range', n === from && 'edge start', n === to && !wrap && 'edge end', n === anchor && 'anchor']);
    if (!range) return `${first}<p class="pk-note">Faturanın günü. 31 seçersen kısa aylarda ayın son günü olur.</p>`;
    const second = grid(wrap ? Math.max(14, Math.ceil(to / 7) * 7) : 14, n => [wrap && n <= to && 'in-range', wrap && n === to && 'edge end'], true);
    return `<div class="bd-h">Ayın günleri</div>${first}<div class="bd-h">Bir sonraki ayın günleri</div>${second}
      <p class="pk-note">${anchor ? `Başlangıç ayın ${anchor}'${monthSuffix(anchor)}. Şimdi bitiş gününe dokun; sonraki aya geçiyorsa alttakilerden seç.` : `<b>${esc(billLabel(d))}.</b> Değiştirmek için önce ilk güne, sonra son güne dokun.`}</p>`;
  }
  function dayChips(key, presets) {
    const list = d.bill[key], all = [...new Set([...presets, ...list])].sort((a, b) => a - b);
    return `<div class="picker-row">${all.map(n => `<button type="button" class="chip ${list.includes(n) ? 'on' : ''}" data-list="${key}" data-n="${n}">${n} gün</button>`).join('')}<button type="button" class="chip ${list.length ? '' : 'on'}" data-list="${key}" data-n="0">Yok</button></div>
      <div class="rem-custom"><span class="rc-l">Özel</span><button type="button" class="rc-b" data-step="-1" aria-label="Azalt">${icon('minus')}</button><input type="number" inputmode="numeric" min="1" max="3650" value="10" data-dn aria-label="Gün"><button type="button" class="rc-b" data-step="1" aria-label="Artır">${icon('plus')}</button><span class="rc-l">gün</span><button type="button" class="rc-add" data-add="${key}">Ekle</button></div>`;
  }
  const liveSpan = () => { const { start, end } = billSpan(d.bill, cycleOf()); return spanLabel(start, end); };
  const body = () => `<div class="form">
    <div class="ed-head">${tile(catOf(d), 'lg')}<input class="title-input" value="${esc(d.title)}" data-f="title" aria-label="Fatura adı" enterkeyhint="done"></div>
    ${same ? `<p class="section-f same-f">Zaten ${same} ${esc(BILL_TYPES[d.bill.type].label)} kaydın var. Adı ayırt etsin: ${sameHint(d.bill.type)} gibi.</p>` : ''}
    ${perHTML()}
    ${period ? `<button type="button" class="big-btn ${period.status === 'done' ? 'soft' : ''}" data-x="paid">${icon(period.status === 'done' ? 'undo' : 'check')}${esc(liveSpan())} · ${period.status === 'done' ? 'Geri al' : paidWord(period.bill)}</button>` : ''}
    <div class="section-h">Ödeme günleri</div>
    <div class="group pad">
      <div class="seg bill-kind" style="--i:${range ? 0 : 1};--n:2"><button type="button" data-x="range" aria-pressed="${range}">Tarih aralığı</button><button type="button" data-x="single" aria-pressed="${!range}">Net gün</button></div>
      ${dayGrid()}
      ${intervalHTML(d.interval, 'ayda')}
    </div>
    <div class="group">
      <label class="cell"><span class="cell-ic soft">${icon('sub')}</span><span class="cell-label">Otomatik çekiliyor<small>Süresi geçince gecikmiş sayılmaz</small></span><span class="switch"><input type="checkbox" data-auto ${d.bill.auto ? 'checked' : ''}><span></span></span></label>
      <label class="cell"><span class="cell-ic soft">${icon('camera')}</span><span class="cell-label">Fotoğrafı Telegram’da gönder<small>Fotoğraf eklediğin dönemde hatırlatma fotoğrafla gelir</small></span><span class="switch"><input type="checkbox" data-tgphoto ${d.bill.tgPhoto !== false ? 'checked' : ''}><span></span></span></label>
      <button type="button" class="cell ${open === 'time' ? 'opened' : ''}" data-x="time"><span class="cell-ic soft">${icon('clock')}</span><span class="cell-label">Hatırlatma saati</span><span class="cell-value">${at()}</span>${icon('chevD', 'chev rot')}</button>
      ${open === 'time' ? `<div class="exp in">${wheelHTML(at())}</div>` : ''}
    </div>
    <div class="section-h">Başlamadan önce de haber ver</div>
    <div class="group pad">${dayChips('before', BEFORE)}</div>
    <div class="section-h">${d.bill.auto ? 'İşaretlemezsem, günü geçince' : 'Ödemezsem, süre bitince'}</div>
    <div class="group pad">${dayChips('after', AFTER)}</div>
    <div class="bill-next">${icon('bell')}<div>${nextReminders()}</div></div>
    ${saved ? `<div class="group">
      ${period?.status === 'pending' ? `<button type="button" class="cell" data-x="skip"><span class="cell-ic gray">${icon('skip')}</span><span class="cell-label">Bu dönem fatura yok</span></button>` : ''}
      <button type="button" class="cell danger" data-x="delete">Faturayı sil</button></div>` : ''}
  </div>`;

  const sh = sheet({
    title: saved ? 'Fatura' : 'Yeni fatura', right: saved ? 'Bitti' : 'Ekle', body: body(), onRight: () => save(),
    onClose: () => {
      if (!stored) for (const pid of per.added) dropPhoto(pid);
      setTimeout(() => { if (thumb.url) URL.revokeObjectURL(thumb.url); }, 400);
    },
  });
  const read = () => {
    d.title = $('[data-f=title]', sh.body).value;
    const a = $('[data-f=amount]', sh.body);
    if (a) per.amount = a.value;
  };
  paintThumb();
  const rerender = () => {
    read();
    const y = sh.body.scrollTop;
    sh.body.innerHTML = body();
    sh.body.scrollTop = y;
    paintThumb();
    if (open === 'time') bindWheel($('.exp', sh.body), v => {
      d.time = v;
      $('[data-x=time] .cell-value', sh.body).textContent = v;
      $('.bill-next div', sh.body).innerHTML = nextReminders();
    });
  };
  const setDays = (from, to) => {
    const { type: kind, auto, before, after, tgPhoto } = d.bill;
    d.bill = ownDays ? { type: kind, auto, before, after, from, to, tgPhoto } : { ...newBill(kind, from, to, auto), tgPhoto };
  };

  sh.body.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.day) {
      const n = +b.dataset.day;
      if (!range) setDays(n, n);
      else if ('next' in b.dataset) { setDays(anchor ?? d.bill.from, n); anchor = null; }
      else if (anchor === null) { anchor = n; setDays(n, n); }
      else { setDays(anchor, n); range = anchor !== n; anchor = null; }
      haptic(); return rerender();
    }
    if (b.dataset.list) {
      const key = b.dataset.list, n = +b.dataset.n, cur = d.bill[key];
      d.bill[key] = !n ? [] : cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n].sort((x, y) => x - y);
      ownDays = true; haptic(); return rerender();
    }
    if (b.dataset.step) { stepInput($('[data-dn]', b.closest('.rem-custom')), +b.dataset.step); return; }
    if (b.dataset.add) {
      const n = parseInt($('[data-dn]', b.closest('.rem-custom')).value, 10);
      if (!(n >= 1 && n <= 3650)) { toast('Geçerli bir gün sayısı yaz.'); return; }
      d.bill[b.dataset.add] = [...new Set([...d.bill[b.dataset.add], n])].sort((x, y) => x - y);
      ownDays = true; haptic('success'); return rerender();
    }
    if (b.dataset.int) { d.interval = intervalOf($('[data-intv]', sh.body).value, b.dataset.int); haptic(); return rerender(); }
    const x = b.dataset.x;
    if (x === 'ph-pick') { $('[data-file]', sh.body)?.click(); return; }
    if (x === 'ph-view') { if (thumb.url) viewPhoto(thumb.url); return; }
    if (x === 'ph-del') { per.photo = ''; haptic(); return rerender(); }
    if (x === 'ph-crop') {
      const fresh = per.src?.id === per.photo;
      const source = fresh ? per.src.blob : await getPhoto(per.photo);
      if (!source) { toast('Bu fotoğraf bu telefonda yok.'); return; }
      try {
        const res = await editPhoto(source, fresh ? per.src.state : null);
        if (res) { await keepPhoto(res, source); rerender(); }
      } catch (err) { toast(err.message || 'Fotoğraf kırpılamadı.'); }
      return;
    }
    if (x === 'range') {
      if (range) return;
      range = true; anchor = d.bill.from;
      haptic(); return rerender();
    }
    if (x === 'single') { range = false; anchor = null; setDays(d.bill.from, d.bill.from); haptic(); return rerender(); }
    if (x === 'time') { open = open ? '' : 'time'; haptic(); return rerender(); }
    if (x === 'paid') {
      const next = period.status === 'done' ? 'pending' : 'done';
      haptic('success');
      const key = await save({ quiet: true });
      if (!key) return;
      await setPaid(id, key, next);
      toast(next === 'done' ? `${periodName(key)} dönemi tamam` : 'Geri alındı');
    }
    if (x === 'skip') {
      await setPaid(id, origin, 'cancelled');
      haptic(); sh.close();
      toast('Bu dönem atlandı', { label: 'Geri al', run: () => setPaid(id, origin, 'pending') });
    }
    if (x === 'delete') {
      if (!(await confirmDanger(`“${saved.title}” bütün dönemleriyle silinsin mi?`, 'Faturayı sil'))) return;
      const before = structuredClone(get().items.find(i => i.id === id) || saved);
      await commit(s => { s.items = s.items.filter(i => i.id !== id); });
      haptic(); sh.close(); sync(true);
      toast('Fatura silindi', { label: 'Geri al', run: () => commit(s => { s.items = s.items.filter(i => i.id !== id).concat(before); }).then(() => sync()) });
    }
  });
  sh.body.addEventListener('change', async e => {
    if (e.target.dataset.intv !== undefined) { d.interval = intervalOf(e.target.value); rerender(); }
    if (e.target.dataset.auto !== undefined) {
      d.bill.auto = e.target.checked;
      if (!ownDays) d.bill = { ...newBill(d.bill.type, d.bill.from, d.bill.to, d.bill.auto), tgPhoto: d.bill.tgPhoto };
      haptic(); rerender();
    }
    if (e.target.dataset.tgphoto !== undefined) { d.bill.tgPhoto = e.target.checked; haptic(); rerender(); }
    if (e.target.dataset.file !== undefined) {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const res = await editPhoto(file);
        if (!res) return;
        await keepPhoto(res, file);
        rerender();
      } catch (err) { toast(err.message || 'Fotoğraf eklenemedi.'); }
    }
  });

  async function save({ quiet = false } = {}) {
    read();
    if (!d.title.trim()) { toast('Fatura adı boş olamaz.'); return; }
    if (range && anchor !== null) { toast('Aralığın son gününe de dokun.'); return; }
    const amount = parseAmount(per.amount);
    if (Number.isNaN(amount)) { toast('Tutarı anlayamadım. Örnek: 452,30'); return; }
    // Ödeme bilgisi bu sayfa açıkken Telegram'dan değişmiş olabilir; güncel hâli korunur.
    const cur = saved ? get().items.find(i => i.id === id) : null;
    if (saved && !cur) { sh.close(); return; }
    let item, key = '';
    try {
      const now = live(cur);
      item = cleanItem({ ...now.item, updatedAt: new Date().toISOString() });
      key = cycleIn({ item, shift: now.shift });
      if (key) {
        const exceptions = { ...item.exceptions };
        const put = (k, extra) => {
          const { amount: _a, photo: _p, ...ex } = { ...exceptions[k] };
          Object.assign(ex, extra);
          if (Object.keys(ex).length) exceptions[k] = ex; else delete exceptions[k];
        };
        // Günler değişince ekrandaki dönem başka bir aya geçtiyse tutar ve fotoğraf onunla gider, eskisinde kalmaz
        if (key0) put(addMonths(key0, now.shift), {});
        put(key, { ...(amount && { amount }), ...(per.photo && { photo: per.photo }) });
        item = cleanItem({ ...item, exceptions });
      }
    } catch (err) { toast(err.message); return; }
    await commit(s => {
      const i = s.items.findIndex(z => z.id === item.id);
      if (i >= 0) s.items[i] = item; else s.items.push(item);
    });
    stored = true;
    // Değişen ya da kaldırılan fotoğrafın eski kopyası telefondan silinir
    for (const pid of [per.first, ...per.added]) if (pid && pid !== per.photo) dropPhoto(pid);
    per.first = per.photo; per.added = [];
    haptic('success');
    sh.close();
    onSaved?.(item);
    if (!saved && !quiet) toast(`Eklendi · ${billLabel(item)}`);
    sync(true);
    return key;
  }
  return sh;
}

// Listeden silme: yalnız bu dönem mi, faturanın tamamı mı?
export const askDeleteBill = (item, origin) => actions(`“${item.title}” dönemsel bir fatura`, [
  { label: origin ? `${periodName(origin)} dönemi yok` : 'Bu dönem yok', value: 'one' },
  { label: 'Faturayı tamamen sil', value: 'all', danger: true },
]);
