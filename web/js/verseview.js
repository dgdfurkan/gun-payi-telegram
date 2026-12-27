// "Ayet Ayarları" sayfası: ayetin yazılışı, düzeni ve seçilen sureler. Namaz Vakitleri'nden açılır.
import { get, commit } from './store.js';
import * as api from './api.js';
import { icon } from './icons.js';
import { sheet, toast, haptic, esc, $ } from './ui.js';
import { SURELER, sureOf, cleanPrayer, VERSE_COUNTS, SURE_MAX } from './core.js';

// Önizleme: Kevser suresi, Telegram'a gelen mesajla aynı. Gerçek mesajda metinler servisten okunur.
const BESMELE = { ar: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', oku: 'Bismillâhirrahmânirrahîm', tr: 'Rahman ve Rahim olan Allah’ın adıyla' };
const SAMPLE = [
  { ar: 'إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ', oku: 'İnnâ a’taynâkel kevser.', tr: 'Şüphesiz biz sana Kevser’i verdik.' },
  { ar: 'فَصَلِّ لِرَبِّكَ وَانْحَرْ', oku: 'Fesalli lirabbike venhar.', tr: 'Öyleyse sen de Rabbin için namaz kıl ve kurban kes!' },
  { ar: 'إِنَّ شَانِئَكَ هُوَ الْأَبْتَرُ', oku: 'İnne şânieke hüvel ebter.', tr: 'Şüphesiz asıl sana kin besleyenin soyu kesiktir.' },
];
const SAMPLE_TEFSIR = [
  ['Ne Zaman İndi?', 'Mekke döneminde indi. İniş sırasına göre 15. suredir. Peygamberimizin oğlu vefat edince müşrikler ona “soyu kesik” demişti. Sure onu teselli etmek için indi.'],
  ['Kısa Tefsir', 'Kevser “çok hayır” demektir; cennetteki Kevser ırmağı da bunlardandır. Bu nimetin şükrü namaz ve kurbandır.'],
];
const POPULAR = [36, 67, 55, 56, 78, 1, 112, 108];
const TEXTS = [['okunus', 'mic', 'Okunuşu', 'Bismillâhirrahmânirrahîm'], ['meal', 'book', 'Türkçesi', 'Ayetin meali'], ['arapca', 'moon', 'Arap Harfleriyle', 'بِسْمِ اللَّهِ']];

// Sureler boşsa kaynak geçerlidir: kısa sureler ya da seçme ayetler.
const SOURCES = [['kisa', 'Kısa Sureler'], ['secme', 'Seçme Ayetler'], ['own', 'Kendi Seçtiğim']];

const verse = () => get().prefs.prayer.verse;
const count = v => [v.okunus, v.meal, v.arapca].filter(Boolean).length;
export function verseSummary(v = verse()) {
  if (!v.sureler.length) return SOURCES.find(x => x[0] === v.kaynak)[1];
  const first = sureOf(v.sureler[0]).ad;
  return v.sureler.length > 1 ? `${first} +${v.sureler.length - 1}` : `${first} Suresi`;
}
export const verseLook = (v = verse()) => [v.okunus && 'Okunuşu', v.meal && 'Türkçesi', v.arapca && 'Arapçası', v.tefsir && 'Tefsiri'].filter(Boolean).join(', ');

let sh = null, picking = false, next = null, done = null;

async function save(fn) {
  await commit(s => { const p = structuredClone(s.prefs.prayer); fn(p.verse); s.prefs.prayer = cleanPrayer(p); });
  done?.();
}
function previewHTML() {
  const v = verse(), line = (cls, t) => `<p class="${cls}">${t}</p>`;
  const num = i => `<b>${i + 1}.</b> `;
  let out = '';
  if (v.duzen === 'toplu' && count(v) > 1) {
    const part = (title, cls, key) => `<div class="vp-part"><h4>${title}</h4>${line(`${cls} bes`, BESMELE[key])}${SAMPLE.map((a, i) => line(cls, num(i) + a[key])).join('')}</div>`;
    out = (v.arapca ? part('Arapçası', 'ar', 'ar') : '') + (v.okunus ? part('Okunuşu', '', 'oku') : '') + (v.meal ? part('Türkçesi', 'tr', 'tr') : '');
  } else {
    const block = (a, i) => {
      const rows = [v.arapca && ['ar', a.ar], v.okunus && ['', a.oku], v.meal && ['tr', a.tr]].filter(Boolean);
      return `<div class="vp-part">${rows.map(([c, t], k) => line(c, (i >= 0 && !k ? num(i) : '') + t)).join('')}</div>`;
    };
    out = block(BESMELE, -1) + SAMPLE.map(block).join('');
  }
  if (v.tefsir) out += `<div class="vp-tefsir">${SAMPLE_TEFSIR.map(([h, t]) => `<h4>${h}</h4>${line('', t)}`).join('')}</div>`;
  return `<div class="vp"><span class="vp-h">${icon('book')}Kevser Suresi</span>${out}</div>`;
}
function nextHTML() {
  if (!api.link() || !verse().sureler.length) return '';
  const label = next === null ? 'Bakılıyor…' : next || 'Bir vakitte “Ayet de Gelsin”i açınca başlar';
  return `<div class="cell"><span class="cell-ic">${icon('skip')}</span><span class="cell-label">Sıradaki<small>${esc(label)}</small></span>${next ? `<button type="button" class="chip" data-vs="restart">${icon('undo')}Baştan Başla</button>` : ''}</div>`;
}
function sureHTML(v) {
  const left = SURELER.filter(s => !v.sureler.includes(s.no)), full = v.sureler.length >= SURE_MAX;
  const list = v.sureler.map((no, i) => { const s = sureOf(no); return `<div class="cell vs-row"><span class="vs-n">${i + 1}</span><span class="cell-label">${esc(s.ad)} Suresi<small>${s.ayet} ayet</small></span><button type="button" class="vs-x" data-vs="del" data-no="${no}" aria-label="${esc(s.ad)} suresini çıkar">${icon('x')}</button></div>`; }).join('');
  const add = full ? '' : `<label class="cell vk-pick"><span class="cell-ic">${icon('plus')}</span><span class="cell-label">Sure Ekle</span><span class="cell-value ask">Seç</span>${icon('chevD', 'chev')}
    <select data-vs="add" aria-label="Sure ekle"><option value="" selected disabled>Sure Seç</option>${left.map(s => `<option value="${s.no}">${s.no}. ${esc(s.ad)} (${s.ayet} ayet)</option>`).join('')}</select></label>`;
  const quick = v.sureler.length ? '' : `<div class="group pad"><div class="picker-row">${POPULAR.map(no => `<button type="button" class="chip" data-vs="quick" data-no="${no}">${esc(sureOf(no).ad)}</button>`).join('')}</div></div>`;
  return `<div class="group">${list}${add}</div>${quick}
    <div class="section-h">Her Vakitte Kaç Ayet?</div>
    <div class="group pad"><div class="picker-row">${VERSE_COUNTS.map(n => `<button type="button" class="chip ${v.adet === n ? 'on' : ''}" data-vs="adet" data-n="${n}" aria-pressed="${v.adet === n}">${n} Ayet</button>`).join('')}</div></div>
    <p class="section-f">Kısa sureler bölünmeden gelir. Uzun surelerde her vakitte kaldığı yerden sürer, bitince sıradaki sureye geçer.</p>
    ${nextHTML() ? `<div class="group" id="vs-next">${nextHTML()}</div>` : ''}`;
}
function bodyHTML() {
  const v = verse(), src = picking || v.sureler.length ? 'own' : v.kaynak;
  return `<div class="form">
    <div id="vp">${previewHTML()}</div>
    <div class="section-h">Nasıl Yazılsın?</div>
    <div class="group">${TEXTS.map(([k, ic, label, sub]) => `<label class="cell"><span class="cell-ic">${icon(ic)}</span><span class="cell-label">${label}<small>${sub}</small></span><span class="switch"><input type="checkbox" data-vs="${k}" ${v[k] ? 'checked' : ''}><span></span></span></label>`).join('')}</div>
    <div id="vs-order" ${count(v) > 1 ? '' : 'hidden'}><div class="seg vs-seg" style="--n:2;--i:${v.duzen === 'toplu' ? 1 : 0}"><button type="button" data-vs="duzen" data-v="ayet" aria-pressed="${v.duzen === 'ayet'}">Ayet Ayet</button><button type="button" data-vs="duzen" data-v="toplu" aria-pressed="${v.duzen === 'toplu'}">Bölüm Bölüm</button></div></div>
    <div class="group"><label class="cell"><span class="cell-ic">${icon('sparkle')}</span><span class="cell-label">Kısa Tefsir<small>Ne zaman indi, ne anlatıyor?</small></span><span class="switch"><input type="checkbox" data-vs="tefsir" ${v.tefsir ? 'checked' : ''}><span></span></span></label></div>
    <div class="section-h">Hangi Ayetler Gelsin?</div>
    <div class="seg vs-seg" style="--n:3;--i:${SOURCES.findIndex(x => x[0] === src)}" id="vs-src">${SOURCES.map(([k, label]) => `<button type="button" data-vs="src" data-v="${k}" aria-pressed="${k === src}">${label}</button>`).join('')}</div>
    ${src === 'own' ? sureHTML(v) : `<p class="section-f vk-f">${src === 'kisa' ? 'Fatiha ve Duhâ’dan Nâs’a kısa sureler, birinci ayetten başlayıp bütün gelir.' : 'Kur’an’ın her yerinden, anlamı tek başına anlaşılan ayetler gelir. Kaçıncı ayet olduğu başlıkta yazar.'} Hepsi gelmeden aynısı tekrar etmez.</p>`}
    <p class="section-f vs-src">Meal: Ruvvâd Tercüme Merkezi. Tefsir: Muhtasar Tefsir. Kaynak: QuranEnc.com</p>
  </div>`;
}
function paint() {
  if (!sh || sh.closed) return;
  const y = sh.body.scrollTop;
  sh.body.innerHTML = bodyHTML();
  sh.body.scrollTop = y;
}
// Anahtarın ve düğmenin hareketi kesilmesin diye yalnız değişen parça yenilenir.
function paintLook() {
  $('#vp', sh.body).innerHTML = previewHTML();
  const v = verse(), box = $('#vs-order', sh.body), seg = $('.seg', box);
  box.hidden = count(v) < 2;
  seg.style.setProperty('--i', v.duzen === 'toplu' ? 1 : 0);
  for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.v === v.duzen));
}
async function loadNext(restart = false) {
  if (!api.link() || !verse().sureler.length) return;
  try { await api.sync(true); next = (await api.ayet(restart ? { do: 'restart' } : {})).next; } catch { next = next ?? ''; }
  const el = sh && !sh.closed && $('#vs-next', sh.body);
  if (el) el.innerHTML = nextHTML();
}
async function setSureler(list) {
  next = null;
  await save(v => { v.sureler = list; });
  picking = true;
  paint();
  loadNext();
}

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const v = verse(), no = Number(b.dataset.no);
  switch (b.dataset.vs) {
    case 'duzen': haptic(); await save(x => { x.duzen = b.dataset.v; }); return paintLook();
    case 'src': {
      haptic();
      const to = b.dataset.v, before = v.sureler;
      if (to === 'own') { picking = true; return paint(); }
      picking = false;
      if (before.length || v.kaynak !== to) await save(x => { x.sureler = []; x.kaynak = to; });
      if (before.length) toast(to === 'kisa' ? 'Artık kısa sureler gelecek' : 'Artık seçme ayetler gelecek', { label: 'Geri Al', run: () => setSureler(before) });
      return paint();
    }
    case 'quick': haptic('success'); return setSureler([...v.sureler, no]);
    case 'del': haptic(); return setSureler(v.sureler.filter(x => x !== no));
    case 'adet': haptic(); next = null; await save(x => { x.adet = Number(b.dataset.n); }); paint(); return loadNext();
    case 'restart': haptic('success'); next = null; $('#vs-next', sh.body).innerHTML = nextHTML(); await loadNext(true); return toast('Sureler baştan başlayacak');
  }
}
async function onChange(e) {
  const el = e.target, k = el.dataset.vs, v = verse();
  if (k === 'add') { haptic('success'); return setSureler([...v.sureler, Number(el.value)]); }
  if (k !== 'tefsir' && !TEXTS.some(t => t[0] === k)) return;
  if (k !== 'tefsir' && !el.checked && count(v) === 1) { el.checked = true; return toast('En az biri açık kalmalı.'); }
  haptic();
  await save(x => { x[k] = el.checked; });
  paintLook();
}

export function openVerse(onDone) {
  picking = false; next = null; done = onDone;
  sh = sheet({
    title: 'Ayet Ayarları', left: 'Geri', body: '',
    onMount: s => { s.body.addEventListener('click', onClick); s.body.addEventListener('change', onChange); },
    onClose: () => { api.sync(true); },
  });
  paint();
  loadNext();
}
