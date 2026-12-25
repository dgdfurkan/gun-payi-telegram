// "Namaz vakitleri" sayfası: yer seçimi, günün vakitleri ve vakit başına hatırlatma.
// Plan listelerinden ayrıdır; Ayarlar'dan, açıkken Plan'ın üstündeki simgeden açılır.
import { get, commit } from './store.js';
import * as api from './api.js';
import { ctx } from './ctx.js';
import { icon } from './icons.js';
import { sheet, toast, haptic, esc, $ } from './ui.js';
import { handleCustom } from './pickers.js';
import { VAKITS, vakitOf, PRAYER_TZ, PRAYER_REMS, PRAYER_REM_MAX, PRAYER_REM_COUNT, cleanPrayer, cleanPrayerRems, prayerRemLabel, prayerRemsLabel, minutesLabel, dayVakits, nowVakit, daysAhead, dayAt } from './core.js';
import { PLACES, findPlace } from './places.js';
import { openVerse, verseSummary, verseLook } from './verseview.js';

// Son alınan vakitler telefonda durur: sayfa çevrimdışı da dolu açılır.
const CACHE = 'gp-vakit';
let cache = null;
function cached(id) {
  if (!cache) { try { cache = JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { cache = {}; } }
  return cache.place === id && cache.days?.[dayAt(Date.now(), PRAYER_TZ)] ? cache : null;
}
async function fetchTimes(id) {
  const { days } = await api.vakitler(id);
  cache = { place: id, days, at: Date.now() };
  try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch { /* özel mod */ }
}

export function prayerSummary(p = get().prefs.prayer) {
  if (!p.on) return 'Kapalı';
  return findPlace(p.il, p.ilce)?.label || 'Yer seç';
}

let sh = null, opened = '', il = '', err = '', loading = 0, timer = null, shown = '';
const prayer = () => get().prefs.prayer;
const place = () => findPlace(prayer().il, prayer().ilce);

async function save(fn) {
  await commit(s => { const p = structuredClone(s.prefs.prayer); fn(p); s.prefs.prayer = cleanPrayer(p); });
  api.sync();
}
async function loadTimes(force = false) {
  const pl = prayer().on && place();
  if (!pl) return;
  const c = cached(pl.id);
  if (!force && c && c.at > Date.now() - 86400000 && daysAhead(c.days, Date.now()) >= 2) return;
  const run = ++loading;
  err = '';
  paintNow();
  try { await fetchTimes(pl.id); } catch (e) { if (run === loading) err = e.status ? e.message : 'İnternet bağlantısı yok.'; }
  if (run !== loading) return;
  loading = 0;
  paintNow();
  paintTimes();
}

function untilText(ms) {
  const n = Math.max(1, Math.ceil(ms / 60000));
  return `${minutesLabel(n)} sonra`;
}
function nowHTML() {
  const pl = place(), now = Date.now();
  if (!pl) return '';
  const days = cached(pl.id)?.days;
  if (!days) {
    return err ? `<div class="vk-now off"><p>${esc(err)}</p><button type="button" class="chip" data-vk="retry">${icon('again')}Yeniden Dene</button></div>`
      : '<div class="vk-now off"><p>Vakitler alınıyor…</p></div>';
  }
  const today = dayAt(now, PRAYER_TZ), { current, next } = nowVakit(days, now);
  const v = next || vakitOf('imsak');
  return `<div class="vk-now" style="--c:${v.color}">
    <div class="vk-top"><span class="vk-big">${icon(v.glyph)}</span>
      <div class="vk-t"><small>Sıradaki vakit · ${esc(pl.label)}</small><b>${v.name}</b></div>
      ${next ? `<div class="vk-c"><b>${next.time}</b><small>${untilText(next.at - now)}</small></div>` : ''}</div>
    <div class="vk-strip">${dayVakits(days, today).map(x => `<div class="${x.key === current?.key && current.day === today ? 'on' : x.at <= now ? 'past' : ''}" style="--c:${x.color}">${icon(x.glyph)}<small>${x.name}</small><b>${x.time}</b></div>`).join('')}</div>
  </div>`;
}
const subText = (v, set) => (set.on ? `${prayerRemsLabel(set.rem, v.key)}${set.ayet ? ' · Ayetle' : ''}` : 'Kapalı');
const ayetText = () => `${verseSummary()} · ${verseLook()}`;
const timeOf = key => { const pl = place(); return (pl && dayVakits(cached(pl.id)?.days, dayAt(Date.now(), PRAYER_TZ)).find(v => v.key === key)?.time) || ''; };

function chipsHTML(v, set) {
  const all = [...new Set([...PRAYER_REMS, ...set.rem])].sort((a, b) => a - b);
  return all.map(n => `<button type="button" class="chip ${set.on && set.rem.includes(n) ? 'on' : ''}" data-vk="rem" data-n="${n}" aria-pressed="${set.on && set.rem.includes(n)}">${n ? minutesLabel(n) + ' önce' : prayerRemLabel(0, v.key)}</button>`).join('');
}
function rowHTML(v) {
  const set = prayer().vakits[v.key], open = opened === v.key;
  return `<div class="vk-row ${set.on ? '' : 'dim'} ${open ? 'open' : ''}" data-key="${v.key}">
    <div class="vk-line">
      <button type="button" class="vk-open" data-vk="open" aria-expanded="${open}"><span class="tile" style="--c:${v.color}">${icon(v.glyph)}</span>
        <span class="cell-label"><span class="vk-n">${v.name}<em data-time>${timeOf(v.key)}</em></span><small data-sub>${esc(subText(v, set))}</small></span>${icon('chevD', 'chev')}</button>
      <label class="switch"><input type="checkbox" data-vk="on" aria-label="${v.name} hatırlatması" ${set.on ? 'checked' : ''}><span></span></label>
    </div>
    ${open ? `<div class="vk-exp in">
      <div class="picker-row" data-chips>${chipsHTML(v, set)}</div>
      <div class="rem-custom" data-u="dk"><span class="rc-l">Özel</span>
        <button type="button" class="rc-b" data-rc="-" aria-label="Azalt">${icon('minus')}</button>
        <input type="number" inputmode="numeric" min="1" max="${PRAYER_REM_MAX}" value="20" data-rcv aria-label="Kaç dakika önce">
        <button type="button" class="rc-b" data-rc="+" aria-label="Artır">${icon('plus')}</button>
        <span class="rc-l">dk önce</span><button type="button" class="rc-add" data-rc="add">Ekle</button></div>
      <label class="vk-ayet"><span class="cell-ic">${icon('book')}</span><span class="cell-label">Ayet de Gelsin<small data-look>${esc(ayetText())}</small></span>
        <span class="switch"><input type="checkbox" data-vk="ayet" ${set.ayet ? 'checked' : ''}><span></span></span></label>
      <div class="vk-acts"><button type="button" class="chip" data-vk="all">${icon('copy')}Hepsine Uygula</button>${api.link() ? `<button type="button" class="chip" data-vk="test">${icon('tg')}Şimdi Dene</button>` : ''}</div>
    </div>` : ''}
  </div>`;
}
function pickHTML(kind, ic, label, value, options, disabled = false) {
  return `<label class="cell vk-pick ${disabled ? 'dis' : ''}"><span class="cell-ic">${icon(ic)}</span><span class="cell-label">${label}</span><span class="cell-value ${value ? '' : 'ask'}">${esc(value || 'Seç')}</span>${icon('chevD', 'chev')}
    <select data-vk="${kind}" aria-label="${label}" ${disabled ? 'disabled' : ''}><option value="" ${value ? '' : 'selected'} disabled>${label} Seç</option>${options.map(o => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
}
function bodyHTML() {
  const p = prayer(), pl = place(), changing = il && il !== p.il;
  const top = `<div class="group"><label class="cell"><span class="cell-ic">${icon('mosque')}</span><span class="cell-label">Vakitleri Hatırlat<small>Telegram’dan, istediğin vakitlerde</small></span><span class="switch"><input type="checkbox" data-vk="main" ${p.on ? 'checked' : ''}><span></span></span></label></div>`;
  if (!p.on) {
    return `<div class="form">${top}<div class="vk-intro"><div>${VAKITS.map(v => `<span class="tile" style="--c:${v.color}">${icon(v.glyph)}</span>`).join('')}</div>
      <p>Açınca ilini ve ilçeni seçersin. Her vakit için girince mi, kaç dakika önce mi hatırlatacağını ve yanında ayet gelip gelmeyeceğini sen belirlersin.</p></div></div>`;
  }
  const ilceler = PLACES.find(x => x.il === (il || p.il))?.ilceler.map(x => x.ad) || [];
  const where = `<div class="group">${pickHTML('il', 'pin', 'İl', il || p.il, PLACES.map(x => x.il))}${pickHTML('ilce', 'home', 'İlçe', changing ? '' : p.ilce, ilceler, !ilceler.length)}</div>`;
  if (!pl || changing) return `<div class="form">${top}${where}<p class="section-f vk-f">${ilceler.length ? 'Şimdi ilçeni seç.' : 'Vakitler ilçeye göre değişir. Önce ilini seç.'}</p></div>`;
  return `<div class="form">${top}
    ${api.link() ? '' : `<button type="button" class="cell vk-tg" data-vk="tg"><span class="cell-ic tg">${icon('tg')}</span><span class="cell-label">Önce Telegram’a Bağlan<small>Hatırlatmalar oradan gelir</small></span>${icon('chevR', 'chev')}</button>`}
    <div id="vk-now">${nowHTML()}</div>
    <div class="section-h">Hatırlatmalar</div>
    <div class="group" id="vk-rows">${VAKITS.map(rowHTML).join('')}</div>
    <p class="section-f">Süre ve ayet seçmek için vakte dokun. Bir vakitte birden fazla hatırlatma varsa ayet sonuncusuyla gelir.</p>
    <div class="group"><button type="button" class="cell" data-vk="verse"><span class="cell-ic">${icon('book')}</span><span class="cell-label">Ayet Ayarları<small data-look>${esc(ayetText())}</small></span>${icon('chevR', 'chev')}</button></div>
    <div class="section-h">Bulunduğun Yer</div>${where}
    <p class="section-f">Vakitler Diyanet’ten alınır.${pl.own ? '' : ` Diyanet ${esc(pl.label)} için ayrı vakit vermiyor, ${esc(pl.il)} vakti geçerli.`}</p></div>`;
}

function paint() {
  if (!sh || sh.closed) return;
  const y = sh.body.scrollTop;
  sh.body.innerHTML = bodyHTML();
  sh.body.scrollTop = y;
}
function paintNow() {
  const el = sh && $('#vk-now', sh.body);
  if (!el) return;
  const html = nowHTML();
  if (html !== shown || !el.innerHTML) { shown = html; el.innerHTML = html; }
}
function paintTimes() { for (const el of sh?.body.querySelectorAll('.vk-row') || []) $('[data-time]', el).textContent = timeOf(el.dataset.key); }
// Satırı yerinde günceller; anahtarın kayma hareketi yarıda kesilmez.
function touchRow(row) {
  const v = vakitOf(row.dataset.key), set = prayer().vakits[v.key];
  row.classList.toggle('dim', !set.on);
  $('[data-vk=on]', row).checked = set.on;
  $('[data-sub]', row).textContent = subText(v, set);
  const chips = $('[data-chips]', row);
  if (chips) chips.innerHTML = chipsHTML(v, set);
}
async function setRems(row, rem) {
  const key = row.dataset.key;
  await save(p => { p.vakits[key].rem = cleanPrayerRems(rem); p.vakits[key].on = true; });
  touchRow(row);
}

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const row = b.closest('.vk-row'), key = row?.dataset.key, set = key && prayer().vakits[key];
  if (b.dataset.rc) {
    const v = handleCustom(b);
    if (v === null) return;
    if (v > PRAYER_REM_MAX) return toast('En çok 180 dakika önce olabilir.');
    if (set.on && set.rem.includes(v)) return toast('Bu süre zaten seçili.');
    if (set.on && set.rem.length >= PRAYER_REM_COUNT) return toast(`Bir vakitte en çok ${PRAYER_REM_COUNT} hatırlatma olur.`);
    haptic('success');
    return setRems(row, set.on ? [...set.rem, v] : [v]);
  }
  switch (b.dataset.vk) {
    case 'open': {
      haptic();
      const was = opened;
      opened = was === key ? '' : key;
      for (const k of new Set([was, key])) { const el = k && sh.body.querySelector(`.vk-row[data-key="${k}"]`); if (el) el.outerHTML = rowHTML(vakitOf(k)); }
      if (opened) sh.body.querySelector('.vk-row.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    case 'rem': {
      const n = +b.dataset.n;
      if (!set.on) { haptic(); return setRems(row, [n]); }
      if (set.rem.includes(n)) {
        if (set.rem.length === 1) return toast('Bu vakti kapatmak için sağdaki anahtarı kullan.');
        haptic();
        return setRems(row, set.rem.filter(x => x !== n));
      }
      if (set.rem.length >= PRAYER_REM_COUNT) return toast(`Bir vakitte en çok ${PRAYER_REM_COUNT} hatırlatma olur.`);
      haptic();
      return setRems(row, [...set.rem, n]);
    }
    case 'all': {
      const before = structuredClone(prayer().vakits);
      haptic('success');
      await save(p => { for (const v of VAKITS) Object.assign(p.vakits[v.key], { rem: [...set.rem], ayet: set.ayet }); });
      paint();
      return toast('Süre ve ayet seçimi bütün vakitlere uygulandı', { label: 'Geri Al', run: async () => { await save(p => { p.vakits = before; }); paint(); } });
    }
    case 'test': {
      haptic();
      b.disabled = true;
      try {
        await api.sync(true);
        const r = await api.testVakit(key);
        toast(set.ayet && !r.verse ? 'Gönderildi ama ayet şu an alınamadı' : 'Gönderildi, Telegram’a bak');
      } catch (e2) { toast(e2.message); }
      b.disabled = false;
      return;
    }
    case 'retry': haptic(); return loadTimes(true);
    case 'verse': haptic(); return openVerse(() => { for (const el of sh.body.querySelectorAll('[data-look]')) el.textContent = ayetText(); });
    case 'tg': haptic(); sh.close(); return ctx.go('settings');
  }
}
async function onChange(e) {
  const el = e.target, row = el.closest('.vk-row'), key = row?.dataset.key;
  switch (el.dataset.vk) {
    case 'main':
      haptic();
      await save(p => { p.on = el.checked; });
      il = ''; opened = '';
      setTimeout(() => { paint(); loadTimes(); }, 220); // anahtar yerine otursun
      return;
    case 'on': haptic(); await save(p => { p.vakits[key].on = el.checked; }); return touchRow(row);
    case 'ayet': haptic(); await save(p => { p.vakits[key].ayet = el.checked; if (el.checked) p.vakits[key].on = true; }); return touchRow(row);
    case 'il': haptic(); il = el.value; return paint();
    case 'ilce': {
      const next = findPlace(il || prayer().il, el.value);
      if (!next) return;
      haptic('success');
      await save(p => { p.il = next.il; p.ilce = next.ilce; });
      il = ''; err = '';
      paint();
      sh.body.scrollTo({ top: 0, behavior: 'smooth' });
      return loadTimes();
    }
  }
}

export function openPrayer() {
  il = ''; opened = ''; err = ''; shown = '';
  sh = sheet({
    title: 'Namaz Vakitleri', left: 'Kapat', body: '',
    onMount: s => { s.body.addEventListener('click', onClick); s.body.addEventListener('change', onChange); },
    onClose: () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); api.flush(); },
  });
  paint();
  loadTimes();
  clearInterval(timer);
  timer = setInterval(paintNow, 10000);
  document.addEventListener('visibilitychange', onShow);
}
const onShow = () => { if (!document.hidden) { paintNow(); loadTimes(); } };
