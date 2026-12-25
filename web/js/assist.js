// Akıllı Takip ayarı: açık mı, gün gün çalışma saatleri ve ayakta olunan saatler. Uygulama ve Worker ortak kullanır.
// Öğrenilenler burada değil, sunucudaki sohbet kaydında durur.
import { isTime } from './dates.js';

const range = v => (isTime(v?.from) && isTime(v?.to) && v.from !== v.to ? { from: v.from, to: v.to } : null);
// Varsayılan açıktır. work ve awake boşsa plandan ve kullanım saatlerinden öğrenilir.
export function cleanAssist(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  // work: { 1: {from, to}, 5: {from, to} }; anahtar haftanın günü (0 pazar). Olmayan gün izin günüdür.
  const work = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, range(a.work?.[d])]).filter(([, h]) => h));
  return { on: a.on !== false, work: Object.keys(work).length ? work : null, awake: range(a.awake) };
}
