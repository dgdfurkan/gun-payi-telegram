// Surelerin iniş bilgisi ve kısa surelerin kısa tefsiri. İniş sırası, mushaflarda da kullanılan yaygın sıralamadır
// (tanzil.net); iniş sebepleri TDV İslâm Ansiklopedisi ve klasik tefsirlerdeki bilinen rivayetlerden özetlenmiştir.
import { esc } from './telegram.js';

// 114 sure: iniş sırası ve dönemi (K Mekke, D Medine)
const INIS = ('5K 87D 89D 92D 112D 55K 39K 88D 113D 51K 52K 53K 96D 72K 54K 70K 50K 69K 44K 45K 73K 103D 74K 102D 42K 47K 48K 49K 85K 84K 57K 75K 90D 58K 43K 41K 56K 38K ' +
  '59K 60K 61K 62K 63K 64K 65K 66K 95D 111D 106D 34K 67K 76K 23K 37K 97D 46K 94D 105D 101D 91D 109D 110D 104D 108D 99D 107D 77K 2K 78K 79K 71K 40K 3K 4K 31K 98D 33K 80K ' +
  '81K 24K 7K 82K 86K 83K 27K 36K 8K 68K 10K 35K 26K 9K 11K 12K 28K 1K 25K 100D 93D 14K 30K 16K 13K 32K 19K 29K 17K 15K 18K 114D 6K 22K 20K 21K').split(' ');
const BASKA = 'Medine’de indiğini söyleyenler de vardır.', MEKKE = 'Mekke’de indiğini söyleyenler de vardır.', ILK = 'Mekke döneminin ilk yıllarındaki surelerdendir.';

// Bütün olarak gelen kısa sureler: [ne zaman, neden indi; ne anlatıyor]
export const KISA = {
  1: ['Bütün olarak inen ilk sure kabul edilir.', 'Kur’an’ın özeti gibidir. Önce Allah’ı över, sonra yalnız O’na kulluk etmeyi, yalnız O’ndan yardım istemeyi ve doğru yolu dilemeyi öğretir.'],
  93: ['Vahiy bir süre kesilince müşrikler “Rabbi onu terk etti” demişti. Sure, üzülen Peygamberimizi teselli etmek için indi.', 'Allah’ın kulunu bırakmadığını, sonrasının öncesinden hayırlı olacağını müjdeler. Yetimi ezmemeyi, isteyeni azarlamamayı ve nimeti anlatmayı öğütler.'],
  94: ['Duhâ suresinin hemen ardından, onun devamı gibi indi.', 'Her zorluğun yanında bir kolaylık olduğunu iki kez söyler. Bir iş bitince ötekine koyulmayı ve yalnız Allah’a yönelmeyi öğütler.'],
  95: ['Suredeki “güvenli belde” Mekke’dir.', 'İnsanın en güzel biçimde yaratıldığını anlatır. Onu yüce kılan da alçaltan da imanı ve yaptıklarıdır.'],
  97: [BASKA, 'Kur’an’ın indirildiği Kadir Gecesi’ni anlatır. O gece bin aydan hayırlıdır; melekler iner, tan ağarana kadar esenlik sürer.'],
  98: [MEKKE, 'Beyyine “apaçık delil” demektir: Peygamberimiz ve okuduğu Kur’an. Dinin özünün samimi kulluk, namaz ve zekât olduğunu söyler.'],
  99: [MEKKE, 'Kıyametteki büyük sarsıntıyı anlatır. O gün zerre kadar iyilik de zerre kadar kötülük de karşılığını bulur.'],
  100: [BASKA, 'Tozu dumana katıp koşan atlara yemin ederek başlar. İnsanın Rabbine nankörlüğünü ve mal sevgisini, kalplerde saklananların ortaya döküleceği günle birlikte hatırlatır.'],
  101: [ILK, 'Kâria “kapıyı çalan” demektir ve kıyametin adlarındandır. O gün iyilikleri ağır gelen mutlu olur, hafif gelen kızgın ateşe düşer.'],
  102: ['Kureyş’in iki kolunun, ölülerini bile sayarak birbirine üstünlük taslaması üzerine indiği rivayet edilir.', 'Çoklukla övünmenin insanı mezara kadar oyaladığını söyler. O gün her nimetin hesabı sorulacaktır.'],
  103: [ILK, 'İnsanı ziyandan kurtaran dört şeyi sayar: iman, iyi işler, birbirine hakkı ve sabrı tavsiye etmek.'],
  104: ['Peygamberimizi ve müminleri çekiştiren, malına güvenen Mekkeli zenginler hakkında indiği rivayet edilir.', 'İnsanlarla alay edeni ve malının kendisini ölümsüz kılacağını sananı uyarır.'],
  105: ['Peygamberimizin doğduğu yıl yaşanan Fil Olayı’nı anlatır.', 'Ebrehe, Kâbe’yi yıkmak için fillerin de bulunduğu bir orduyla gelmişti. Allah evini korudu ve orduyu sürü sürü kuşlarla dağıttı.'],
  106: ['Konusu bakımından Fîl suresinin devamı gibidir.', 'Kureyş’e kışın ve yazın güvenle yaptığı ticaret yolculuklarını hatırlatır. Doyurulmanın ve güvende olmanın şükrü, Kâbe’nin Rabbine kulluktur.'],
  107: ['Son dört ayetinin Medine’de indiğini söyleyenler de vardır.', 'Dini yalanlayanı tarif eder: yetimi iter, yoksulu doyurmaya özendirmez. Gösteriş için namaz kılanı ve küçük bir yardımı bile esirgeyeni uyarır.'],
  108: ['Peygamberimizin oğlu vefat edince müşrikler ona “soyu kesik” demişti. Sure onu teselli etmek için indi.', 'Kevser “çok hayır” demektir; cennetteki Kevser ırmağı da bunlardandır. Bu nimetin şükrü namaz ve kurbandır.'],
  109: ['Müşriklerin “Bir yıl sen bizim tanrılarımıza tap, bir yıl biz seninkine tapalım” teklifi üzerine indiği rivayet edilir.', 'İnançta pazarlık olmayacağını açıkça bildirir: Herkesin dini kendinedir.'],
  110: ['Bütün olarak inen son suredir.', 'Yardım ve zafer gelince övünmeyi değil, Allah’ı hamt ile anmayı ve bağışlanma dilemeyi öğretir. Sahabe, Peygamberimizin vefatının yaklaştığını da bu sureden anlamıştı.'],
  111: ['Peygamberimiz Safâ tepesinde yakınlarını İslam’a çağırınca amcası Ebû Leheb ona ağır sözler söylemişti. Sure bunun üzerine indi.', 'Hakka düşmanlık edene ne malının ne de kazandığının fayda vereceğini anlatır.'],
  112: ['Müşriklerin “Bize Rabbinin soyunu anlat” demesi üzerine indiği rivayet edilir.', 'Allah’ın bir olduğunu, hiçbir şeye muhtaç olmadığını ve hiçbir benzerinin bulunmadığını söyler. Peygamberimiz bu surenin Kur’an’ın üçte birine denk olduğunu bildirmiştir.'],
  113: [`Nâs suresiyle birlikte inmiştir. ${BASKA}`, 'Yaratılanların, karanlığın, büyünün ve hasedin kötülüğünden sabahın Rabbine sığınmayı öğretir.'],
  114: [`Felak suresiyle birlikte inmiştir. ${BASKA}`, 'Kalbe gizlice fısıldayan vesveseden Allah’a sığınmayı öğretir. Vesvese veren cin de olabilir, insan da.'],
};

export function nuzul(sure) {
  const [, sira, d] = INIS[sure - 1].match(/^(\d+)(.)$/);
  return `${d === 'K' ? 'Mekke' : 'Medine'} döneminde indi. İniş sırasına göre ${sira}. suredir.`;
}
// v: { ref, ayet: [{ no, tef }] }. Bütün gelen kısa surede hazır özet, ötekilerde ayetlerin Muhtasar tefsiri yazılır.
export function tefsirBlock(v, sure, whole) {
  const kisa = whole && KISA[sure], list = v.ayet.filter(a => a.tef);
  const lines = kisa ? [esc(kisa[1])] : list.map(a => (v.ayet.length > 1 ? `<b>${a.no}.</b> ` : '') + esc(a.tef));
  return `<blockquote><b>🕊 Ne Zaman İndi?</b>\n${esc(nuzul(sure) + (kisa ? ` ${kisa[0]}` : ''))}${lines.length ? `\n\n<b>💡 Kısa Tefsir</b>\n${lines.join('\n')}` : ''}</blockquote>`;
}
