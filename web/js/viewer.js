// Tam ekran fotoğraf: ekrana sığar, iki parmakla yakınlaşır/uzaklaşır, tek parmakla kaydırılır.
// Çift dokunuş 2,5 kat yakınlaştırır ya da geri alır. Normal boyutta tek dokunuş ya da aşağı kaydırma kapatır.
import { icon } from './icons.js';

const MAX = 5, DOUBLE = 2.5, TAP_MS = 280, TAP_PX = 12;
const ease = 'transform .28s cubic-bezier(.2, .8, .2, 1)';

// Sığdırma ve sınırlar: ekran (vw×vh) içinde resim (iw×ih); s ölçekte kaydırma ne kadar olabilir
export function fitRect(iw, ih, vw, vh, pad = 0) {
  const k = Math.min((vw - pad * 2) / iw, (vh - pad * 2) / ih);
  const w = iw * k, h = ih * k;
  return { w, h, x: (vw - w) / 2, y: (vh - h) / 2 };
}
// Ekrandan küçük eksende ortalanır; büyük eksende kenar ekranın içine giremez.
export function clampPan(fit, s, tx, ty, vw, vh) {
  const axis = (size, base, view, t) => {
    const scaled = size * s;
    if (scaled <= view) return (view - scaled) / 2 - base;
    return Math.min(-base, Math.max(view - scaled - base, t));
  };
  return [axis(fit.w, fit.x, vw, tx), axis(fit.h, fit.y, vh, ty)];
}
// f noktasının altındaki yer yerinde kalacak şekilde s0 → s1
export const zoomAt = (fit, s0, t0, s1, f) => [f[0] - fit.x - (f[0] - fit.x - t0[0]) * (s1 / s0), f[1] - fit.y - (f[1] - fit.y - t0[1]) * (s1 / s0)];
// Sınır dışına esneyerek gider (iOS gibi), bırakınca geri döner
const rubber = (v, lo, hi) => (v < lo ? lo - (lo - v) * 0.35 : v > hi ? hi + (v - hi) * 0.35 : v);

export function viewPhoto(url) {
  const root = document.createElement('div');
  root.className = 'pv';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Fatura fotoğrafı');
  root.innerHTML = `<img alt="Fatura fotoğrafı" draggable="false"><button type="button" class="pv-x" aria-label="Kapat">${icon('x')}</button>`;
  document.body.append(root);
  document.documentElement.classList.add('pv-open');
  const img = root.querySelector('img');
  let fit = null, s = 1, tx = 0, ty = 0, closed = false;
  const pts = new Map();
  let gesture = null, lastTap = null, tapTimer = 0;

  const vw = () => root.clientWidth, vh = () => root.clientHeight;
  function apply(animate = false) {
    img.style.transition = animate ? ease : 'none';
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  }
  function layout() {
    if (!img.naturalWidth) return;
    fit = fitRect(img.naturalWidth, img.naturalHeight, vw(), vh(), 12);
    Object.assign(img.style, { left: fit.x + 'px', top: fit.y + 'px', width: fit.w + 'px', height: fit.h + 'px' });
    settle(false);
  }
  // Ölçeği 1–5'e, kaydırmayı sınırlara çek
  function settle(animate = true) {
    const ns = Math.min(MAX, Math.max(1, s));
    if (ns !== s) {
      const c = [vw() / 2, vh() / 2];
      [tx, ty] = zoomAt(fit, s, [tx, ty], ns, gesture?.focus || c);
      s = ns;
    }
    [tx, ty] = clampPan(fit, s, tx, ty, vw(), vh());
    root.style.setProperty('--dim', 1);
    apply(animate);
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(tapTimer);
    removeEventListener('resize', layout);
    removeEventListener('keydown', onKey);
    document.documentElement.classList.remove('pv-open');
    root.classList.add('out');
    setTimeout(() => root.remove(), 220);
  }
  const onKey = e => { if (e.key === 'Escape') close(); };

  function zoomTo(ns, f) {
    [tx, ty] = zoomAt(fit, s, [tx, ty], ns, f);
    s = ns;
    [tx, ty] = clampPan(fit, s, tx, ty, vw(), vh());
    apply(true);
  }
  function tap(p) {
    const now = performance.now();
    if (lastTap && now - lastTap.t < TAP_MS && Math.hypot(p[0] - lastTap.p[0], p[1] - lastTap.p[1]) < 40) {
      clearTimeout(tapTimer);
      lastTap = null;
      zoomTo(s > 1.05 ? 1 : DOUBLE, p);
      return;
    }
    lastTap = { t: now, p };
    // Normal boyutta tek dokunuş kapatır (çift dokunuş değilse)
    if (s <= 1.05) tapTimer = setTimeout(() => { if (lastTap && performance.now() - lastTap.t >= TAP_MS - 20) close(); }, TAP_MS);
  }

  const local = e => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // afterPinch: iki parmaktan biri kalktı; kalan parmak yalnız kaydırır (dokunuş ya da kapatma sayılmaz)
  function begin(afterPinch = false) {
    const list = [...pts.values()];
    if (list.length >= 2) {
      const [a, b] = list;
      gesture = { kind: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s0: s, t0: [tx, ty] };
    } else if (list.length === 1) {
      gesture = { kind: afterPinch || s > 1.05 ? 'pan' : 'swipe', p0: list[0], t0: [tx, ty], at: performance.now(), moved: afterPinch };
    }
  }
  root.addEventListener('pointerdown', e => {
    if (e.target.closest('.pv-x') || !fit) return;
    e.preventDefault();
    try { root.setPointerCapture(e.pointerId); } catch { /* yakalama olmadan da sürer */ }
    pts.set(e.pointerId, local(e));
    if (pts.size > 2) return;
    begin();
  });
  root.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !gesture) return;
    e.preventDefault();
    pts.set(e.pointerId, local(e));
    const list = [...pts.values()];
    if (gesture.kind === 'pinch' && list.length >= 2) {
      const [a, b] = list, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const raw = gesture.s0 * (Math.hypot(a[0] - b[0], a[1] - b[1]) / gesture.d0);
      const ns = raw < 1 ? 1 - (1 - raw) * 0.4 : raw > MAX ? MAX + (raw - MAX) * 0.3 : raw;
      // Başlangıçta iki parmağın ortasındaki yer şimdi parmakların ortasında
      tx = m[0] - fit.x - (gesture.m0[0] - fit.x - gesture.t0[0]) * (ns / gesture.s0);
      ty = m[1] - fit.y - (gesture.m0[1] - fit.y - gesture.t0[1]) * (ns / gesture.s0);
      s = ns;
      gesture.focus = m;
      apply();
      return;
    }
    const p = list[0], dx = p[0] - gesture.p0[0], dy = p[1] - gesture.p0[1];
    if (!gesture.moved && Math.hypot(dx, dy) < TAP_PX) return;
    gesture.moved = true;
    if (gesture.kind === 'pan') {
      const [lx, ly] = clampPan(fit, s, -1e9, -1e9, vw(), vh()), [hx, hy] = clampPan(fit, s, 1e9, 1e9, vw(), vh());
      tx = rubber(gesture.t0[0] + dx, lx, hx);
      ty = rubber(gesture.t0[1] + dy, ly, hy);
      apply();
    } else {
      // Normal boyutta aşağı (ya da yukarı) çekince kapanmaya hazırlanır
      ty = gesture.t0[1] + dy;
      tx = gesture.t0[0] + dx * 0.25;
      root.style.setProperty('--dim', Math.max(0.25, 1 - Math.abs(dy) / (vh() * 0.6)));
      apply();
    }
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    const g = gesture;
    if (pts.size) { begin(true); return; }
    gesture = null;
    if (!g) return;
    if (g.kind === 'swipe') {
      const dy = p[1] - g.p0[1], fast = Math.abs(dy) / Math.max(1, performance.now() - g.at) > 0.6;
      if (g.moved && (Math.abs(dy) > 110 || (fast && Math.abs(dy) > 40))) return close();
      if (!g.moved) { tap(p); return; }
    } else if (g.kind === 'pan' && !g.moved) { tap(p); return; }
    gesture = g; // settle odak noktası için
    settle(true);
    gesture = null;
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  // Masaüstü: tekerlek/iz dörtgeni ile yakınlaştır
  root.addEventListener('wheel', e => {
    if (!fit) return;
    e.preventDefault();
    const ns = Math.min(MAX, Math.max(1, s * Math.exp(-e.deltaY * 0.004)));
    [tx, ty] = zoomAt(fit, s, [tx, ty], ns, local(e));
    s = ns;
    [tx, ty] = clampPan(fit, s, tx, ty, vw(), vh());
    apply();
  }, { passive: false });
  // iOS Safari'nin kendi sayfa yakınlaştırması devreye girmesin
  for (const t of ['gesturestart', 'gesturechange']) root.addEventListener(t, e => e.preventDefault());
  root.querySelector('.pv-x').addEventListener('click', close);
  addEventListener('resize', layout);
  addEventListener('keydown', onKey);
  img.onload = layout;
  img.src = url;
  if (img.complete) layout();
  return { close };
}
