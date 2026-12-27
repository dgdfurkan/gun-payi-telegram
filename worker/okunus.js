// Bilimsel çeviriyazıyı Türkçede alışılmış okunuşa çevirir:
// "velem yekül lehû küfüven eḥad." → "Ve lem yekün lehû küfüven ehad."
// Kaynak, okurken kaynaşan sesleri kaynaşmış yazar (yekül lehû, mir rahmeti). Türkçe okunuşlarda bu yazılmaz;
// hangi harfin düştüğü, kelime kelime hizalanan Arapça metinden okunur.
const PLAIN = { ḥ: 'h', ḫ: 'h', ḳ: 'k', ṣ: 's', ŝ: 's', ṭ: 't', ẕ: 'z', ż: 'z', ḍ: 'd', '`': "'" };
const SES = 'aeıioöuüâîû';
// Kökü v olan kelimeler: bunlarda baştaki "ve" bağlaç değildir (veylün, vechehû, vekîl …).
const KOK = /^ve(râ([eiü']|$)|raŝ|raḳ|rde|dd|ch|cd|ced|cî|led(?!ey|âr)|si`|sîl|seṭ|heb|hen|liyy|lî|kîl|kkel|kez|`ad(?!d)|`d|yl|yke|cil|zin|zen|zîr|zer|zn|fd|ḳif|ḳab|ḳa`(?!ad)|ḳâr|ḳûd|bîl|bâl|ḥd|ḥîd|ḥy|ṣiyy|ṣî|ŝâḳ|tîn)/;
// Kaynaşan son ses → Arapçada yazan harf
const SON = { ل: 'l', ت: 't', ذ: 'ẕ', ب: 'b', د: 'd' };
const HARFLER = /^(elif|ḥâ|ṭâ|yâ|kâf|`ayn)(-(lâm|mîm|râ|ṣâd|sîn|hâ|yâ|ḳâf|`ayn))+/;
// Kaynağın kendi yazım hataları (yanlış>doğru, "_" boşluk). Liste, 6236 ayetin okunuşu Arapça harf ve harekeyle
// tek tek karşılaştırılarak çıkarıldı.
const DUZELT = `
  şiḳâḳum>şiḳâḳim mesâfiḥât>müsâfiḥât sübḥâneh_ey>sübḥânehû_ey müṣîbtü>müṣîbetü ḳavmüh_>ḳavmühû_ evliyâh>evliyâeh -tteḳaytüm>-lteḳaytüm
  lildîni>liddîni felnâru>fennâru eşüddeh_>eşüddehû_ veraclike>veracilike belegae>belega beşer_miŝl>beşerum_miŝl biemrih_>biemrihî_ \`an_emrih_>\`an_emrihî_
  mevtih_>mevtihî_ baṭnih_>baṭnihî_ cüŝeŝen>cüẕâẕen ehentüküm>âẕentüküm yünâzi\`anneke>yünâzi\`unneke lilzekâti>lizzekâti venkiḥü>veenkiḥü rasûâ>rasûlâ
  eŝḳâlem_me\`a_eŝḳâleküm>veeŝḳâlem_me\`a_eŝḳâlihim veme'vâküm-nnâr>veme'vâkümü-nnâr ẕürriyyetehü-nn>ẕürriyyetihi-nn veercü-l>vercü-l l\`nkebût>l\`ankebût
  veileyhâ_veilâhüküm>veilâhünâ_veilâhüküm lecâehüm-l>lecâehümü-l arḍî_vâsi\`aten>arḍî_vâsi\`atün min_ḥavlehüm>min_ḥavlihim şüf\`âü>şüfe\`âü ravḍatey>ravḍatiy iẕâ_entüm_tuḫracûn>iẕâ_entüm_taḫrucûn
  -lbâṭili_vee>-lbâṭilü_vee liḳâehi>liḳâihî veeṭa\`ne-rrasûl.>veeṭa\`ne-rrasûlâ. feeḍallûne-ssebîl.>feeḍallûne-ssebîlâ. lcennehi>lcenneti nûrum_mir>nûrim_mir
  żannâ_vemâ>żannev_vemâ sekratü-lmevt_>sekratü-lmevti_ kelramîm>kerramîm keldihân>keddihân müẕâmmetân>müdhâmmetân vebagḍâü>velbagḍâü râbiyetâ>râbiyeh vâḥidetâ>vâḥideh
  ḳavârîrae>ḳavârîra âyetüh_leyü'minünne>âyetül_leyü'minünne keŝîâ>keŝîrâ müṭahherâtü>müṭahheratü seyyietü_mâ>seyyiâtü_mâ evev>âvev _ellâhü>_âllâhü ḥulûme>ḥulüme
  ibâdîye>ibâdiye binaâ>binââ rameḍane>rameḍâne ṣṣalâvâti>ṣṣalevâti ḥâccâke>ḥâcceke l'emenâti>l'emânâti velissâyyâ>velisseyyâ birisâletî>birisâlâtî ḫatiâti>ḫaṭîâti
  yüżahirû>yüżâhirû demin_kâẕib>demin_keẕib veserabîle>veserâbîle nebetin>nebâtin fenesî.>fenesiy. \`avrati>\`avrâti yugnîhimü>yugnihimü etâniye>âtâniye âŝeri>âŝâri leetevhâ>leâtevhâ
  \`ammetike>\`ammâtike ḫâletike>ḫâlâtike nücezî>nücâzî vecennâtü_n>vecennetü_n ṣṣâletü>ṣṣalâtü bişehâdetihim>bişehâdâtihim
  veibrâhime>veibrâhîme veüḫarâ>veüḫara vel'eṣâl>vel'âṣâl _fi_ḳulûbihim>_fî_ḳulûbihim _fi_zevcihâ>_fî_zevcihâ veyete\`addâ>veyete\`adde ûẕîne_min>ûẕînâ_min
  veve\`adnâküm>vevâ\`adnâküm feebeynâ_ey>feebeyne_ey veeṣarru_v>veeṣarrû_v cimâlâtün>cimâletün lemestümü>lâmestümü esâü_bimâ>esâû_bimâ`.trim().split(/\s+/).map(x => x.replace(/_/g, ' ').split('>'));
const bare = s => s.replace(/[\u064b-\u0652\u0670\u06d6-\u06ed]/g, '');

const words = s => s.split(/\s+/).filter(x => /[\u0621-\u064a]/.test(x));
const pieces = s => s.split(/(?=[\s-])/).map(x => x.trim()).filter(x => /\p{L}/u.test(x));
function align(raw, ar) {
  let w = pieces(raw), a = words(ar);
  if (a.length && a.length !== w.length) { // iki metin birkaç bileşik kelimeyi farklı ayırır
    w = pieces(raw.replace(/hâentüm/, 'hâ entüm').replace(/(ba`de|eyne|enne) mâ/, '$1mâ'));
    a = words(ar.replace(/(كُل[\u064b-\u0652]*|فِي) مَا/g, '$1مَا').replace(/مِنْ مَا/g, 'مِمَّا').replace('يَا ابْنَ أُم', 'يَبْنَأُم').replace('إِلْ ي', 'إِلْي'));
  }
  return w.map((x, i) => { const [, dash, t, end] = x.match(/^(-?)(.*?)([.,]*)$/); return { dash, t, end, ar: a.length === w.length ? a[i] : '' }; });
}

export function okunus(raw, ar = '') {
  let text = String(raw || '').normalize('NFC').trim();
  for (const [from, to] of DUZELT) text = text.replaceAll(from, to);
  text = text.replace(/^yâ-sîn/, 'yâsîn').replace(/^ṭâ-hâ/, 'ṭâhâ').replace(HARFLER, m => m.replace(/-/g, '·'));
  const list = align(text, String(ar));
  list.forEach((o, i) => {
    const next = list[i + 1], b = bare(o.ar), tt = o.t.lastIndexOf('tt');
    if (/د\u0652ت/.test(o.ar) && tt >= 0) o.t = o.t.slice(0, tt) + 'dt' + o.t.slice(tt + 2); // vecettüm → vecedtüm
    if (/ات[\u064b-\u0652]*$/.test(o.ar)) o.t = o.t.replace(/âh$/, 'ât');
    o.t = o.t.replace(/ââ$/, /ء[\u064b\u0651]+$/.test(o.ar) ? 'âen' : 'â').replace(/ââ/g, 'â');
    if (!next) { // ayet sonunda durulur: son kısa ses okunmaz
      if (/[^\u0629][\u064c\u064d]$/.test(o.ar)) o.t = o.t.replace(/[uüıi]n$/, '');
      else if (/[^\u0629وي][\u064e-\u0650]$/.test(o.ar)) o.t = o.t.replace(/[aeıiuü]$/, '');
    }
    const last = o.t.at(-1);
    if (next && !o.end) {
      if (/(ن\u0652?|[\u064b-\u064d][اى]?|[اى]\u064b)$/.test(o.ar)) {
        if ('lrmvy'.includes(last) && (last === next.t[0] || (last === 'm' && next.t[0] === 'b'))) o.t = o.t.slice(0, -1) + 'n';
      } else if (SON[b.at(-1)] && last !== SON[b.at(-1)] && last === next.t[0] && !SES.includes(last)) o.t = o.t.slice(0, -1) + SON[b.at(-1)];
    }
    if (/\u0650ي\u064e$/.test(o.ar)) o.t = o.t.replace(/îye$/, 'iye');
    if (/\u0650ي(\u064e\u0651|\u0651\u064e)$/.test(o.ar)) o.t = o.t.replace(/îye$/, 'iyye');
    if (/نب/.test(b) && !/مب/.test(b)) o.t = o.t.replace(/mb/, 'nb');
    if (/^ve/.test(o.t) && b && !/^و(ا|$)/.test(b) && !KOK.test(o.t) && new RegExp(`^ve([^${SES}]?['\`]?)[${SES}]`).test(o.t)) o.t = 've ' + o.t.slice(2);
    else if (/^[وفبك]?\u064e?\u0650?ا?ل/.test(o.ar)) o.t = o.t.replace(/^(vel|fel|bil|kel|lil)(?=[`'ḥḫḳbcfghkmvy])/, '$1 ');
  });
  let s = '';
  list.forEach(({ dash, t, end, ar: A }, i) => {
    // rabbi-l`âlemîn → rabbil âlemîn, ama hüve-llâhü → hüvellâhü ve rabbene-ftaḥ → rabbeneftah
    const article = !/^ll/.test(t) && (A ? /^ال/.test(bare(A)) : /^(l[^aeıioöuüâîû]|(.)\2)/.test(t));
    if (!dash) s += (s ? ' ' : '') + t;
    else s += article ? `${t[0]} ${t.slice(1)}` : t;
    if (end && i < list.length - 1) s += ',';
  });
  s = s.replace(/·/g, ' ').replace(/([ṣḍṭżḳ])i/g, '$1ı')
    .replace(new RegExp(`e(?=ḳ([^${SES}ḳ]|$))`, 'g'), 'a').replace(/ḫaleḳa/g, 'ḫalaḳa')
    .replace(/(?<=[\p{L}'`])g/gu, 'ğ').replace(/[ḥḫḳṣŝṭẕżḍ`]/g, c => PLAIN[c])
    .replace(/'+/g, "'").replace(/(^|\s)'/g, '$1').replace(/'(?=[\s,]|$)/g, '')
    .replace(/llâhu/g, 'llâhü').replace(/(^|\s)allâh/g, '$1Allâh').replace(/udvâv/, 'udvâni').replace(/led dâl/, 'leddâl').replace(/\s+/g, ' ').trim();
  return s && s.replace(/\p{L}/u, c => c.toLocaleUpperCase('tr')) + '.';
}
