// Cloudflare Workers AI: ses → metin (Whisper) ve kuralların anlamadığı cümleler için yedek çözümleme.
import { clockAt, weekday, DAY_NAMES, isDate, isTime, fromMin, MAX_MINUTES } from '../web/js/core.js';
import { parse } from '../web/js/parse.js';
import { fold, sameWords } from './steps.js';

const TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
// Kısa karar için küçük ve ucuz model: bir soru yaklaşık 6 birim, günlük ücretsiz sınır 10.000 birim.
const NEXT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const VOICE_MODEL = '@cf/openai/whisper-large-v3-turbo';

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function transcribe(env, audio) {
  if (!env.AI) throw Error('Ses çözümleme bağlı değil.');
  const out = await env.AI.run(env.AI_VOICE_MODEL || VOICE_MODEL, {
    audio: toBase64(audio), task: 'transcribe', language: 'tr', vad_filter: true,
    initial_prompt: "Her cuma saat 12'de babaannemi ara. Yarın 09:30'da toplantı, 10 dakika önce hatırlat.",
  });
  return String(out?.text || '').trim();
}

const SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['task', 'event', 'note'] },
    title: { type: 'string' },
    date: { type: 'string' },
    time: { type: 'string' },
    endTime: { type: 'string' },
    repeat: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly', 'yearly'] },
    weekdays: { type: 'array', items: { type: 'integer' } },
    reminders: { type: 'array', items: { type: 'integer' } },
  },
  required: ['kind', 'title', 'date', 'time', 'repeat', 'weekdays', 'reminders'],
};

// Kural tabanlı sonucu (fallback) bozmadan, yalnız geçerli alanları alır.
export async function aiParse(env, text, { now = Date.now(), tz = 'Europe/Istanbul', fallback } = {}) {
  if (!env.AI) return null;
  const { day, minutes } = clockAt(now, tz);
  const system = [
    'Sen Türkçe bir ajanda asistanısın. Kullanıcının cümlesini tek bir plan kaydına çevir. Sadece JSON döndür.',
    `Bugün ${day} (${DAY_NAMES[weekday(day)]}), saat ${fromMin(minutes)}, saat dilimi ${tz}.`,
    'Alanlar: kind (task: saatsiz iş, event: saatli plan, note: not), title (kısa, emir kipinde, zaman ifadeleri ve "ekle/hatırlat" gibi komutlar olmadan, ilk harf büyük),',
    'date (YYYY-MM-DD; tekrarlarda ilk gerçekleşme; tarih yoksa ""), time ("HH:MM" 24 saat; yoksa ""), endTime (yoksa ""),',
    'repeat (none|daily|weekly|monthly|yearly), weekdays (weekly için; 0=Pazar,1=Pazartesi,...,6=Cumartesi), reminders (başlangıçtan kaç dakika önce; söylenmediyse []).',
    'Saat 1-6 arası ve sabah denmediyse öğleden sonra kabul et (3 → 15:00). "Akşam 8" → 20:00.',
  ].join('\n');
  try {
    const res = await env.AI.run(env.AI_TEXT_MODEL || TEXT_MODEL, {
      messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
      response_format: { type: 'json_schema', json_schema: SCHEMA },
      max_tokens: 300, temperature: 0,
    });
    let r = res?.response ?? res;
    if (typeof r === 'string') r = JSON.parse(r.slice(r.indexOf('{'), r.lastIndexOf('}') + 1));
    if (!r || typeof r.title !== 'string' || !r.title.trim()) return null;
    const out = { ...(fallback || {}), ai: true };
    out.kind = ['task', 'event', 'note'].includes(r.kind) ? r.kind : 'task';
    const raw = r.title.trim().slice(0, 300);
    out.title = out.kind === 'note' ? raw : (parse(raw, { now, tz }).title || raw);
    out.date = isDate(r.date) ? r.date : '';
    out.time = isTime(r.time) ? r.time : '';
    out.endTime = out.time && isTime(r.endTime) ? r.endTime : '';
    out.repeat = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(r.repeat) ? r.repeat : 'none';
    out.weekdays = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    if (out.repeat === 'weekly' && !out.weekdays.length) out.repeat = 'none';
    if (out.repeat !== 'none' && !out.date) out.date = day;
    const rem = Array.isArray(r.reminders) ? [...new Set(r.reminders.filter(n => Number.isInteger(n) && n >= 0 && n <= MAX_MINUTES))] : [];
    // Kuralların bulduğu hatırlatma ("1 ay önce" takvim ayıdır) AI'ın dakika tahmininden önce gelir.
    out.reminders = fallback?.reminders ?? (rem.length ? rem : null);
    out.doubt = [];
    return out;
  } catch {
    return null;
  }
}

// --- Akıllı Takip: listede olmayan bir işin devamı var mı? ---
const NEXT_SCHEMA = {
  type: 'object',
  properties: { devam: { type: 'boolean' }, is: { type: 'string' }, soru: { type: 'string' }, dakika: { type: 'integer' }, emin: { type: 'integer' } },
  required: ['devam', 'is', 'soru', 'dakika', 'emin'],
};
const NEXT_SYSTEM = [
  'Sen Türkçe bir hatırlatma asistanısın. Kullanıcı az önce bir işi bitirdi. Bu işin yarım kalan, unutulursa gerçekten sorun çıkaran tek bir sonraki adımı var mı?',
  'Yalnız işin kendisi bitmemiş bir süreç başlattıysa devamı vardır: makine çalışıyor, bir şey pişiyor, kuruyor, bekliyor, birine teslim edildi ve geri alınacak, bir sonuç bekleniyor.',
  'İşin kendisi biten bir şeyse devamı yoktur. Temizlik, kontrol, not alma, paylaşma, dinlenme, sağlık öğüdü gibi iyi olur denilen şeyleri ASLA yazma. İşlerin çoğunda cevap devam: false olmalı.',
  'Alanlar:',
  'devam: true ya da false.',
  'is: sonraki adım, emir kipinde, en çok 6 kelime. Kullanıcının yapacağı bir iş olmalı.',
  'soru: o adımın yapılıp yapılmadığını soran kısa soru, "sen" diliyle, geçmiş zamanlı.',
  'dakika: iş bittikten kaç dakika sonra sorulmalı. Gerçekçi ol: makine 90-150, fırın 40, tamir ve terzi 2880, tahlil 1440.',
  'emin: 1-5. Sonraki adım kesinse 5, akla yatkınsa 3.',
  'Örnekler:',
  'Çamaşırları makineden al → {"devam":true,"is":"Çamaşırları as","soru":"Çamaşırları astın mı?","dakika":30,"emin":5}',
  'Keki fırına koy → {"devam":true,"is":"Keki fırından çıkar","soru":"Keki fırından çıkardın mı?","dakika":40,"emin":5}',
  'Montu kuru temizlemeye ver → {"devam":true,"is":"Montu kuru temizlemeden al","soru":"Montu kuru temizlemeden aldın mı?","dakika":4320,"emin":5}',
  'Kan tahlili ver → {"devam":true,"is":"Tahlil sonuçlarına bak","soru":"Tahlil sonuçların çıktı mı?","dakika":1440,"emin":5}',
  'Kediye mama ver → {"devam":false,"is":"","soru":"","dakika":0,"emin":5}',
  'Babaannemi ara → {"devam":false,"is":"","soru":"","dakika":0,"emin":5}',
  'Mutfağı temizle → {"devam":false,"is":"","soru":"","dakika":0,"emin":5}',
  'Toplantıya katıl → {"devam":false,"is":"","soru":"","dakika":0,"emin":5}',
].join('\n');
// → { title, ask, after } devamı var, false: yok, null: yanıt alınamadı (sonra yeniden sorulabilir)
export async function aiNext(env, title) {
  if (!env.AI) return null;
  try {
    const res = await env.AI.run(env.AI_NEXT_MODEL || NEXT_MODEL, {
      messages: [{ role: 'system', content: NEXT_SYSTEM }, { role: 'user', content: String(title).slice(0, 200) }],
      response_format: { type: 'json_schema', json_schema: NEXT_SCHEMA },
      chat_template_kwargs: { enable_thinking: false }, max_tokens: 300, temperature: 0,
    });
    let r = res?.response ?? res?.choices?.[0]?.message?.content ?? res;
    if (typeof r === 'string') r = JSON.parse(r.slice(r.indexOf('{'), r.lastIndexOf('}') + 1));
    if (typeof r?.devam !== 'boolean') return null;
    return readNext(title, r);
  } catch (e) {
    console.log('devam', e?.message);
    return null;
  }
}
// AI'ın önerisi soruya dönüşmeden önce biçimi ve anlamı denetlenir.
export function readNext(title, r) {
  const line = (v, max) => { const t = String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim(); return t && t.length <= max ? t[0].toLocaleUpperCase('tr') + t.slice(1) : ''; };
  const is = line(r.is, 70).replace(/[.!]+$/, ''), soru = line(r.soru, 90), dk = Math.round(Number(r.dakika));
  if (!r.devam || !(r.emin >= 3) || !is || !/ m[ıiuü](?:sın|sin|yım|yim|ydı|ydi)?\?$/u.test(soru) || !(dk >= 5)) return false;
  if (sameWords(fold(is), fold(title))) return false; // aynı işi yeniden önermek
  return { title: is, ask: soru, after: Math.min(dk, 20160) };
}
