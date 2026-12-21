// Fatura fotoğrafı: okuma, döndürme, kırpma (eğik çekilen belge düzeltilir), kâğıdın kenarını bulma, küçültme.
// Köşe sırası hep: sol üst, sağ üst, sağ alt, sol alt (ekran koordinatı, y aşağı).
const LIMIT = 600_000, WORK = 2048, OUT = 1600;

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const img = new Image();
    const url = URL.createObjectURL(file);
    try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}
const toBlob = (c, q) => new Promise(resolve => c.toBlob(resolve, 'image/jpeg', q));

// Kamera fotoğrafını (iPhone'da 3024×4032) en uzun kenarı 2048 olan çalışma tuvaline çizer.
export async function loadPhoto(file, max = WORK) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw Error('Bu dosya bir fotoğraf değil.');
  const img = await decode(file);
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  if (!w || !h) throw Error('Fotoğraf okunamadı.');
  const k = Math.min(1, max / Math.max(w, h));
  const c = canvas(Math.round(w * k), Math.round(h * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  return c;
}

// Saat yönünde çeyrek tur döndürür.
export function rotateCanvas(src, turns) {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return src;
  const c = canvas(t % 2 ? src.height : src.width, t % 2 ? src.width : src.height);
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((t * Math.PI) / 2);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
// Döndürülen resimde aynı köşeler: (x, y) → (eskiYükseklik − y, x); sol üst artık eski sol alttır.
export const rotateQuad = (q, h) => [q[3], q[0], q[1], q[2]].map(([x, y]) => [h - y, x]);

// JPEG, ≤ ~600 KB; büyükse kademeli küçülür.
export async function encodePhoto(src) {
  let out = null;
  for (const [side, q] of [[OUT, 0.8], [1280, 0.72], [1024, 0.64], [800, 0.56]]) {
    const k = Math.min(1, side / Math.max(src.width, src.height));
    let c = src;
    if (k < 1) { c = canvas(Math.round(src.width * k), Math.round(src.height * k)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); }
    out = await toBlob(c, q);
    if (out && out.size <= LIMIT) break;
  }
  if (!out) throw Error('Fotoğraf hazırlanamadı.');
  return out;
}
export const shrinkPhoto = async file => encodePhoto(await loadPhoto(file));

// ---------- Dört köşe ----------
export const fullQuad = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
// Köşeler saat yönünde, dışbükey ve kenarlar en az `min` uzunlukta mı
export function convex(q, min = 1) {
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false;
    if (dist(a, b) < min) return false;
  }
  return true;
}
export const sameQuad = (a, b, eps = 0.5) => Boolean(a && b) && a.every((p, i) => Math.abs(p[0] - b[i][0]) <= eps && Math.abs(p[1] - b[i][1]) <= eps);
const isRect = q => Math.abs(q[0][1] - q[1][1]) < 0.5 && Math.abs(q[3][1] - q[2][1]) < 0.5 && Math.abs(q[0][0] - q[3][0]) < 0.5 && Math.abs(q[1][0] - q[2][0]) < 0.5;
// Kırpılmış belgenin boyutu: karşılıklı kenarların uzunu
export function quadSize(q, max = OUT) {
  const w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

// Birim kareyi dörtgene götüren dönüşüm (Heckbert): x = (a·u + b·v + c) / (g·u + h·v + 1)
export function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}
// Dörtgeni W×H dikdörtgene açar (çift doğrusal örnekleme).
export function warpData({ data, width, height }, q, W, H) {
  const [a, b, c, d, e, f, g, h] = squareToQuad(q);
  const out = new Uint8ClampedArray(W * H * 4), mx = width - 1, my = height - 1;
  let o = 0;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, den = g * u + h * v + 1;
      const sx = clamp((a * u + b * v + c) / den - 0.5, 0, mx), sy = clamp((d * u + e * v + f) / den - 0.5, 0, my);
      const x0 = sx | 0, y0 = sy | 0, x1 = x0 < mx ? x0 + 1 : x0, y1 = y0 < my ? y0 + 1 : y0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * width + x0) * 4, i10 = (y0 * width + x1) * 4, i01 = (y1 * width + x0) * 4, i11 = (y1 * width + x1) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * fx;
        const bot = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * fx;
        out[o + ch] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
      o += 4;
    }
  }
  return out;
}
export function warpPhoto(src, q, max = OUT) {
  const [W, H] = quadSize(q, max);
  const out = canvas(W, H), g = out.getContext('2d');
  if (isRect(q)) { g.drawImage(src, q[0][0], q[0][1], q[2][0] - q[0][0], q[2][1] - q[0][1], 0, 0, W, H); return out; }
  const img = src.getContext('2d').getImageData(0, 0, src.width, src.height);
  g.putImageData(new ImageData(warpData(img, q, W, H), W, H), 0, 0);
  return out;
}

// ---------- Kâğıdı bulma ----------
// Koyu zemindeki açık renkli fatura: Otsu eşiği, en büyük açık bölge, uç noktalardan dört köşe.
// Emin değilse null (zemin de açıksa, bölge dörtgene benzemiyorsa, çok küçük ya da her yeri kaplıyorsa).
function otsu(L) {
  const hist = new Float64Array(256);
  for (const v of L) hist[v]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = L.length - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}
export function findPaper({ data, width: w, height: h }) {
  const n = w * h, L = new Uint8Array(n);
  for (let i = 0; i < n; i++) L[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
  const t = otsu(L);
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  let best = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || L[s] <= t) continue;
    let top = 0, count = 0, sum = 0;
    const ext = { a: [Infinity, 0, 0], b: [-Infinity, 0, 0], c: [Infinity, 0, 0], d: [-Infinity, 0, 0] };
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      count++; sum += L[p];
      if (x + y < ext.a[0]) ext.a = [x + y, x, y];
      if (x + y > ext.b[0]) ext.b = [x + y, x, y];
      if (x - y < ext.c[0]) ext.c = [x - y, x, y];
      if (x - y > ext.d[0]) ext.d = [x - y, x, y];
      if (x > 0 && !seen[p - 1] && L[p - 1] > t) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && L[p + 1] > t) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && L[p - w] > t) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && L[p + w] > t) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (!best || count > best.count) best = { count, sum, ext };
  }
  if (!best) return null;
  const { a, b, c, d } = best.ext;
  // sol üst: en küçük x+y, sağ üst: en büyük x−y, sağ alt: en büyük x+y, sol alt: en küçük x−y
  let q = [[a[1], a[2]], [d[1], d[2]], [b[1], b[2]], [c[1], c[2]]].map(([x, y]) => [x + 0.5, y + 0.5]);
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  // Köşeyi bir piksel içeri al: kâğıttan kıl payı gitsin, masa görünmesin
  q = q.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1; return [clamp(x - ((x - cx) / l) * 1.2, 0, w), clamp(y - ((y - cy) / l) * 1.2, 0, h)]; });
  const area = Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
  const outside = n - best.count, inMean = best.sum / best.count;
  const outMean = outside ? (L.reduce((s, v) => s + v, 0) - best.sum) / outside : 0;
  const ok = convex(q, Math.min(w, h) * 0.12)
    && area >= n * 0.12 && area <= n * 0.93
    && best.count / area >= 0.6
    && inMean - outMean >= 35;
  return ok ? q : null;
}
// Çalışma tuvalinde kâğıdın köşeleri (küçük kopyada aranır)
export function detectPaper(src) {
  const k = Math.min(1, 320 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, w, h);
  const q = findPaper(g.getImageData(0, 0, w, h));
  return q && q.map(([x, y]) => [clamp(x / k, 0, src.width), clamp(y / k, 0, src.height)]);
}

// Tam ekran bakış: dokununca kapanır
export function viewPhoto(url) {
  const el = document.createElement('div');
  el.className = 'ph-view';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Fatura fotoğrafı');
  el.innerHTML = `<img src="${url}" alt="Fatura fotoğrafı">`;
  el.addEventListener('click', () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); });
  document.body.append(el);
}
