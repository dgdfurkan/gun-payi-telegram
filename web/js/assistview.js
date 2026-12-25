// "Akıllı Takip" sayfası: sıradaki sorular, öğrenilen düzen, çalışma ve uyku saatleri.
import { get, commit } from './store.js';
import * as api from './api.js';
import { ctx } from './ctx.js';
import { icon } from './icons.js';
import { sheet, toast, haptic, esc, $, confirmDanger } from './ui.js';
import { cleanAssist, dayAt, hmAt, dayLabel, DAY_SHORT, DAY_NAMES } from './core.js';
import { detectCat } from './categories.js';
import { tile, wheelHTML, bindWheel } from './pickers.js';

const assistPrefs = () => get().prefs.assist;
export const assistSummary = () => (assistPrefs().on ? 'Açık' : 'Kapalı');
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const FLOW = [['laundry', 'Çamaşırları makineden al', 'Sen eklersin'], ['laundry', 'Çamaşırları astın mı?', 'Yarım saat sonra sorar'], ['clean', 'Topla, katla, dolaba diz', 'Kuruyunca, evde olduğun saatte']];

let sh = null, view = null, err = '', all = false;

async function save(fn) {
  await commit(s => { const a = structuredClone(s.prefs.assist); fn(a); s.prefs.assist = cleanAssist(a); });
}
async function load(body) {
  err = '';
  try { if (!body) await api.sync(true); view = await api.akil(body); } catch (e) { err = e.status ? e.message : 'İnternet bağlantısı yok.'; }
  paint();
}
const pic = title => tile(detectCat(title));
const at = ms => { const tz = get().prefs.timeZone, d = dayAt(ms, tz); return `${dayLabel(d, dayAt(Date.now(), tz))} ${hmAt(ms, tz)}`; };

function flowHTML() {
  return `<div class="as-flow">${FLOW.map(([c, t, s]) => `<div>${tile(c)}<span><b>${t}</b><small>${s}</small></span></div>`).join('')}
    <p>Son ikisini sen eklemezsin. Bir işin ardından ne geldiğini bilir, bilmediğini zamanla senden öğrenir.</p></div>`;
}
function waitingHTML() {
  if (!view.waiting.length) return '';
  return `<div class="section-h">Sırada</div><div class="group">${view.waiting.map(x => `<div class="cell as-row">${pic(x.icon)}<span class="cell-label">${esc(x.title)}<small>${esc(at(x.at))}${x.plan ? ' · planına ekledi' : ' · soracak'}</small></span>${x.id ? `<button type="button" class="vs-x" data-as="drop" data-key="${esc(x.id)}" aria-label="Sorma">${icon('x')}</button>` : ''}</div>`).join('')}</div>`;
}
const toggle = (kind, key, on, label) => `<span class="switch"><input type="checkbox" data-as="${kind}" data-key="${esc(key)}" aria-label="${esc(label)}" ${on ? 'checked' : ''}><span></span></span>`;
function learnedHTML() {
  const rows = [
    ...view.habits.map(h => [h.title, `${h.when} ${h.time}${h.plan ? ' · düzenli planında' : ` · ${h.n} kez yaptın`}`, h.plan ? '' : toggle('habit', h.key, !h.off, h.title)]),
    ...view.seqs.map(q => [q.title, `“${q.from}” bitince`, toggle('seq', q.key, !q.off, q.title)]),
    ...view.links.map(l => [l.title, `“${l.from}” bitince, ${l.after} sonra${l.src === 'ai' && !l.yes ? ' · tahmin' : ''}`, toggle('link', l.key, !l.off, l.title)]),
  ];
  if (!rows.length) return `<div class="section-h">Öğrendiklerim</div><div class="group"><div class="as-empty">${icon('brain')}<b>Henüz Başındayım</b><p>Bir işi iki ayrı haftada aynı gün ve saatte yaparsan burada görünür. İşlerin ardından yaptıkların da öyle.</p></div></div>`;
  const shown = all ? rows : rows.slice(0, 6);
  return `<div class="section-h">Öğrendiklerim</div><div class="group">${shown.map(([t, s, sw]) => `<label class="cell as-row">${pic(t)}<span class="cell-label">${esc(t)}<small>${esc(s)}</small></span>${sw}</label>`).join('')}
    ${rows.length > shown.length ? `<button type="button" class="cell as-more" data-as="more">${rows.length - shown.length} Tane Daha Göster</button>` : ''}</div>
    <p class="section-f">Kapattığını bir daha sormaz.</p>`;
}
const nextDay = h => h.to < h.from;
const shiftIcon = h => (h.from < '12:00' && h.from >= '05:00' ? ['sun', 'orange'] : nextDay(h) || h.from >= '17:00' || h.from < '05:00' ? ['moon', ''] : ['work', '']);
function shiftRow(d, h) {
  const [ic, cls] = shiftIcon(h);
  return `<button type="button" class="cell" data-as="shift" data-d="${d}"><span class="cell-ic ${cls}">${icon(ic)}</span><span class="cell-label">${DAY_NAMES[d]}${nextDay(h) ? '<small>Ertesi gün biter</small>' : ''}</span><span class="cell-value">${h.from} – ${h.to}</span>${icon('chevR', 'chev')}</button>`;
}
function hoursHTML() {
  const { work, awake } = assistPrefs(), auto = view?.awake;
  return `<div class="section-h">Çalışma Saatlerin</div>
    <div class="group"><div class="pad"><div class="wdays">${WEEK.map(d => `<button type="button" data-as="day" data-d="${d}" aria-label="${DAY_NAMES[d]}" aria-pressed="${Boolean(work?.[d])}">${DAY_SHORT[d]}</button>`).join('')}</div></div>
      ${work ? WEEK.filter(d => work[d]).map(d => shiftRow(d, work[d])).join('') : ''}</div>
    <p class="section-f">${work ? 'Saati farklı olan güne dokunup değiştir. Bu saatlerde soru sormaz, eve ait işleri de koymaz.' : 'Çalıştığın günlere dokun. İşteyken soru sormaz, eve ait işleri evde olduğun saate koyar.'}</p>
    <div class="section-h">Ayakta Olduğun Saatler</div>
    <div class="group">
      <label class="cell"><span class="cell-ic">${icon('moon')}</span><span class="cell-label">Kendisi Bulsun<small>${awake ? 'Saatleri sen yazdın' : auto ? `Şu an ${auto.from} – ${auto.to} sanıyor` : 'İşinden ve kullandığın saatlerden'}</small></span><span class="switch"><input type="checkbox" data-as="auto" ${awake ? '' : 'checked'}><span></span></span></label>
      ${awake ? `<button type="button" class="cell" data-as="time" data-f="from"><span class="cell-ic orange">${icon('sun')}</span><span class="cell-label">Uyanış</span><span class="cell-value">${awake.from}</span>${icon('chevR', 'chev')}</button>
      <button type="button" class="cell" data-as="time" data-f="to"><span class="cell-ic">${icon('moon')}</span><span class="cell-label">Uyku</span><span class="cell-value">${awake.to}</span>${icon('chevR', 'chev')}</button>` : ''}
    </div>`;
}
function bodyHTML() {
  const on = assistPrefs().on;
  const top = `<div class="group"><label class="cell"><span class="cell-ic">${icon('brain')}</span><span class="cell-label">Akıllı Takip<small>İşin devamını sorar, düzenini öğrenir</small></span><span class="switch"><input type="checkbox" data-as="main" ${on ? 'checked' : ''}><span></span></span></label></div>`;
  if (!on) return `<div class="form">${top}${flowHTML()}</div>`;
  if (!api.link()) return `<div class="form">${top}<button type="button" class="cell vk-tg" data-as="tg"><span class="cell-ic tg">${icon('tg')}</span><span class="cell-label">Önce Telegram’a Bağlan<small>Sorular oradan gelir</small></span>${icon('chevR', 'chev')}</button>${flowHTML()}${hoursHTML()}</div>`;
  const state = view ? '' : err ? `<div class="vk-now off"><p>${esc(err)}</p><button type="button" class="chip" data-as="retry">${icon('again')}Yeniden Dene</button></div>` : '<div class="vk-now off as-load"><p>Bakılıyor…</p></div>';
  const fresh = view && !view.waiting.length && !view.habits.length && !view.links.length && !view.seqs.length;
  return `<div class="form">${top}${state}${fresh ? flowHTML() : ''}${view ? waitingHTML() + learnedHTML() : ''}${hoursHTML()}
    ${view ? `<div class="section-h">Veri</div><div class="group"><button type="button" class="cell danger" data-as="forget">Öğrendiklerini Unut</button></div>
    <p class="section-f">Öğrendikleri yalnız sana ait sohbet kaydında durur.${view.ai ? ' Tanımadığı bir işin yalnız başlığını Cloudflare’in ücretsiz yapay zekâsına sorar.' : ''}</p>` : ''}</div>`;
}
function paint() {
  if (!sh || sh.closed) return;
  const y = sh.body.scrollTop;
  sh.body.innerHTML = bodyHTML();
  sh.body.scrollTop = y;
}
function timeSheet(title, value, set) {
  let picked = value;
  sheet({
    title, right: 'Bitti', body: `<div class="form"><div class="group pad">${wheelHTML(value)}</div></div>`,
    onMount: s => bindWheel(s.body, v => { picked = v; }),
    onRight: async s => { await save(a => set(a, picked)); haptic('success'); s.close(); load(); },
  });
}
const NAMES = { from: 'Uyanış', to: 'Uyku' };
// Bir günün çalışma saati: başlama ve çıkış aynı çarkta; aynı saatler başka günlere de yazılabilir.
function shiftSheet(d) {
  const h = { ...assistPrefs().work[d] }, also = new Set();
  let f = 'from';
  const part = k => `<button type="button" data-f="${k}" aria-pressed="${f === k}"><small>${k === 'from' ? 'İşe Başlama' : 'İşten Çıkış'}</small><b>${h[k]}</b><i>${k === 'to' && nextDay(h) ? 'Ertesi gün' : ''}</i></button>`;
  sheet({
    title: DAY_NAMES[d], right: 'Bitti',
    body: `<div class="form"><div class="group"><div class="as-two"></div><div class="as-wheel"></div></div>
      <div class="section-h">Aynı Saatler Şu Günlerde de</div>
      <div class="group"><div class="pad"><div class="wdays">${WEEK.map(x => `<button type="button" data-also="${x}" aria-label="${DAY_NAMES[x]}" aria-pressed="${x === d}" ${x === d ? 'disabled' : ''}>${DAY_SHORT[x]}</button>`).join('')}</div></div></div>
      <p class="section-f">İstersen dokun, bu saatler o günlere de yazılsın. Dokunmadığın günler değişmez.</p></div>`,
    onMount: s => {
      const two = $('.as-two', s.body), box = $('.as-wheel', s.body);
      const top = () => { two.innerHTML = part('from') + part('to'); };
      const wheel = () => {
        const mine = f;
        box.innerHTML = wheelHTML(h[f]);
        bindWheel(box, v => { if (mine === f && !s.closed) { h[f] = v; top(); } });
      };
      s.read = () => { h[f] = [...box.querySelectorAll('.witem.on')].map(x => x.textContent).join(':'); };
      top(); wheel();
      s.body.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.f && b.dataset.f !== f) { haptic(); s.read(); f = b.dataset.f; top(); wheel(); }
        if (b.dataset.also) {
          haptic();
          const x = Number(b.dataset.also);
          also.has(x) ? also.delete(x) : also.add(x);
          b.setAttribute('aria-pressed', also.has(x));
        }
      });
    },
    onRight: async s => {
      s.read();
      if (h.from === h.to) return toast('Başlama ve çıkış saati aynı olamaz');
      lastWork = { ...h };
      await save(a => { for (const x of [d, ...also]) a.work = { ...a.work, [x]: { ...h } }; });
      haptic('success'); s.close(); paint();
      return api.link() ? load() : undefined;
    },
  });
}

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  switch (b.dataset.as) {
    case 'day': {
      haptic();
      const d = Number(b.dataset.d), was = assistPrefs().work || {};
      // Yanlışlıkla kapatılan gün geri açılınca saati aynı kalsın; yeni gün son girilen saatle açılsın.
      if (was[d]) dayWork[d] = was[d];
      const hours = dayWork[d] || lastWork || Object.values(was).at(-1) || { from: '09:00', to: '18:00' };
      await save(a => { a.work = { ...a.work, [d]: was[d] ? null : { ...hours } }; });
      paint();
      return api.sync();
    }
    case 'shift': haptic(); return shiftSheet(Number(b.dataset.d));
    case 'time': {
      haptic();
      const f = b.dataset.f, awake = assistPrefs().awake, other = awake[f === 'from' ? 'to' : 'from'];
      return timeSheet(NAMES[f], awake[f], (a, v) => { if (v === other) toast('Uyanış ve uyku saati aynı olamaz'); else a.awake[f] = v; });
    }
    case 'drop': haptic(); toast('Bu sefer sormayacak'); return load({ do: 'drop', key: b.dataset.key });
    case 'more': haptic(); all = true; return paint();
    case 'retry': haptic(); view = null; paint(); return load();
    case 'tg': haptic(); sh.close(); return ctx.go('settings');
    case 'forget':
      if (!(await confirmDanger('Öğrendiği her şey silinsin mi? Planların kalır, düzenini baştan öğrenir.', 'Hepsini Unut'))) return;
      haptic('success');
      await load({ do: 'forget' });
      return toast('Unuttu, baştan öğrenecek');
  }
}
let lastWork = null;
const dayWork = {};
async function onChange(e) {
  const el = e.target, k = el.dataset.as;
  haptic();
  if (k === 'main') {
    await save(a => { a.on = el.checked; });
    setTimeout(() => { paint(); if (el.checked) load(); else api.sync(true); }, 220); // anahtar yerine otursun
    return;
  }
  if (k === 'auto') {
    const w = view?.awake || { from: '09:00', to: '00:00' };
    await save(a => { a.awake = el.checked ? null : { from: w.from, to: w.to }; });
    setTimeout(() => load(), 220);
    return;
  }
  // Anahtar yerinde kalır; liste yeniden çizilmez.
  try { view = await api.akil({ do: k, key: el.dataset.key, off: !el.checked }); } catch (e2) { el.checked = !el.checked; toast(e2.message); }
}

export function openAssist() {
  view = null; err = ''; all = false;
  sh = sheet({
    title: 'Akıllı Takip', left: 'Kapat', body: '',
    onMount: s => { s.body.addEventListener('click', onClick); s.body.addEventListener('change', onChange); },
    onClose: () => { api.sync(true); if (ctx.tab === 'settings') ctx.render(); },
  });
  paint();
  if (assistPrefs().on && api.link()) load();
}
