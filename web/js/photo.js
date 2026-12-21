// Fatura fotoğrafı: kamera ya da galeriden gelen resmi küçültür (JPEG, en uzun kenar ≤ 1600 px, ≤ ~600 KB).
// Telegram'a gönderilecekse sunucuya da bu küçük kopya gider.
const LIMIT = 600_000;

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const img = new Image();
    const url = URL.createObjectURL(file);
    try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}
const toBlob = (canvas, q) => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', q));

export async function shrinkPhoto(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw Error('Bu dosya bir fotoğraf değil.');
  const img = await decode(file);
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  if (!w || !h) throw Error('Fotoğraf okunamadı.');
  let out = null;
  for (const [side, q] of [[1600, 0.78], [1280, 0.7], [1024, 0.62], [800, 0.55]]) {
    const k = Math.min(1, side / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    out = await toBlob(canvas, q);
    if (out && out.size <= LIMIT) break;
  }
  img.close?.();
  if (!out) throw Error('Fotoğraf hazırlanamadı.');
  return out;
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
