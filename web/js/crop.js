// Kırpma ekranı: iPhone'un belge tarayıcısındaki gibi sarı çerçeve.
// Köşeler serbest sürüklenir (eğik çekilen fatura düz belgeye açılır), kenarın ortasındaki tutamaç kenarı paralel kaydırır.
// Köşe tutulurken büyüteç parmağın altını gösterir. Kâğıdın kenarı bulunursa çerçeve oraya oturur.
import { icon } from './icons.js';
import { haptic } from './ui.js';
import { loadPhoto, rotateCanvas, rotateQuad, fullQuad, convex, sameQuad, detectPaper, warpPhoto, encodePhoto, release } from './photo.js';

const YELLOW = '#FFD60A', PAD = 26, LOUPE = 112, ZOOM = 2.4;
const hint = auto => (auto ? 'Faturanın kenarlarını buldum. Gerekirse köşeleri sürükle.' : 'Köşeleri ve kenarları sürükle.');

// source: dosya ya da kayıtlı fotoğraf. prev: bu oturumdaki önceki kırpma ({rot, quad}).
// Sonuç: { blob, state } ya da Vazgeç'te null.
export function editPhoto(source, prev = null) {
  return new Promise(resolve => {
    document.activeElement?.blur?.();
    const root = document.createElement('div');
    root.className = 'dc';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Fotoğrafı kırp');
    root.innerHTML = `<header class="dc-bar"><button type="button" data-c="cancel">Vazgeç</button><h2>Kırp</h2><button type="button" class="strong" data-c="done" disabled>Bitti</button></header>
      <div class="dc-stage"><p class="dc-wait">Fotoğraf hazırlanıyor…</p></div>
      <p class="dc-hint"></p>
      <footer class="dc-tools">
        <button type="button" data-c="rotate">${icon('rotate')}<span>Döndür</span></button>
        <button type="button" data-c="auto" hidden>${icon('scan')}<span>Kenarları bul</span></button>
        <button type="button" data-c="all">${icon('frame')}<span>Tamamı</span></button>
      </footer>`;
    document.body.append(root);
    document.documentElement.classList.add('dc-open');
    const $ = s => root.querySelector(s);
    const stage = $('.dc-stage'), hintEl = $('.dc-hint'), done = $('[data-c=done]');

    let base = null, img = null, rot = 0, quad = null, found = null, lay = null, drag = null, loupe = null, closed = false;
    const finish = result => {
      if (closed) return;
      closed = true;
      removeEventListener('resize', layout);
      document.documentElement.classList.remove('dc-open');
      root.classList.add('out');
      setTimeout(() => { root.remove(); release(img, base, loupe); }, 180);
      resolve(result);
    };

    function setImage(next) {
      if (img && img !== base && img !== next) release(img);
      img = next;
      stage.innerHTML = '';
      img.className = 'dc-img';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'dc-svg');
      loupe = document.createElement('canvas');
      loupe.className = 'dc-loupe';
      stage.append(img, svg, loupe);
      layout();
    }
    function layout() {
      if (!img) return;
      const sw = stage.clientWidth, sh = stage.clientHeight;
      const k = Math.min((sw - PAD * 2) / img.width, (sh - PAD * 2) / img.height);
      lay = { k, ox: (sw - img.width * k) / 2, oy: (sh - img.height * k) / 2, sw, sh };
      Object.assign(img.style, { left: lay.ox + 'px', top: lay.oy + 'px', width: img.width * k + 'px', height: img.height * k + 'px' });
      const dpr = Math.min(3, devicePixelRatio || 1);
      loupe.width = loupe.height = LOUPE * dpr;
      draw();
    }
    const scr = ([x, y]) => [lay.ox + x * lay.k, lay.oy + y * lay.k];
    const f = n => n.toFixed(1);

    function draw() {
      if (!lay) return;
      const s = quad.map(scr), { sw, sh } = lay;
      const poly = s.map(p => p.map(f).join(',')).join(' ');
      const mids = s.map((p, i) => {
        const q = s[(i + 1) % 4], ang = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
        return `<rect x="-15" y="-4" width="30" height="8" rx="4" transform="translate(${f((p[0] + q[0]) / 2)} ${f((p[1] + q[1]) / 2)}) rotate(${f(ang)})" class="${drag?.edge === i ? 'act' : ''}"/>`;
      }).join('');
      const corners = s.map((p, i) => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${drag?.corner === i ? 15 : 11}"/>`).join('');
      $('.dc-svg').innerHTML = `<path class="dim" fill-rule="evenodd" d="M0 0H${sw}V${sh}H0Z M${s.map(p => p.map(f).join(' ')).join('L')}Z"/>
        <polygon class="frame" points="${poly}"/><g class="mid">${mids}</g><g class="corner">${corners}</g>`;
      const onFound = Boolean(found) && sameQuad(quad, found);
      root.querySelector('[data-c=auto]').classList.toggle('on', onFound);
      hintEl.textContent = hint(onFound);
      root.querySelector('[data-c=all]').classList.toggle('on', sameQuad(quad, fullQuad(img.width, img.height)));
    }

    function paintLoupe(i, at) {
      const g = loupe.getContext('2d'), size = loupe.width, z = lay.k * ZOOM * (size / LOUPE), c = quad[i];
      g.save();
      g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
      g.drawImage(img, c[0] - size / 2 / z, c[1] - size / 2 / z, size / z, size / z, 0, 0, size, size);
      // Komşu kenarlar ve köşenin tam yeri
      const m = p => [(p[0] - c[0]) * z + size / 2, (p[1] - c[1]) * z + size / 2];
      g.strokeStyle = YELLOW; g.lineWidth = 2 * (size / LOUPE);
      g.beginPath();
      const a = m(quad[(i + 3) % 4]), b = m(quad[(i + 1) % 4]);
      g.moveTo(a[0], a[1]); g.lineTo(size / 2, size / 2); g.lineTo(b[0], b[1]); g.stroke();
      g.beginPath(); g.arc(size / 2, size / 2, 7 * (size / LOUPE), 0, Math.PI * 2); g.stroke();
      g.restore();
      // Parmağın üstünde; yer yoksa yanında (altında kalırsa el kapatır)
      let top = at[1] - LOUPE - 46, left = at[0] - LOUPE / 2;
      if (top < 4) { top = at[1] - LOUPE / 2; left = at[0] < lay.sw / 2 ? at[0] + 56 : at[0] - 56 - LOUPE; }
      Object.assign(loupe.style, { left: Math.min(Math.max(4, left), lay.sw - LOUPE - 4) + 'px', top: Math.min(Math.max(4, top), lay.sh - LOUPE - 4) + 'px' });
      loupe.classList.add('on');
    }

    const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    function pick(p) {
      const s = quad.map(scr), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let best = null;
      s.forEach((c, i) => { const r = d(p, c); if (r < 40 && (!best || r < best.r)) best = { corner: i, r }; });
      if (best) return best;
      s.forEach((a, i) => {
        const b = s[(i + 1) % 4], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const len = d(a, b) || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len ** 2));
        const line = d(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        const r = Math.min(d(p, mid) * 0.75, line);
        if (r < 26 && (!best || r < best.r)) best = { edge: i, r };
      });
      return best;
    }
    const inside = ([x, y]) => [Math.max(0, Math.min(img.width, x)), Math.max(0, Math.min(img.height, y))];

    stage.addEventListener('pointerdown', e => {
      if (!lay || drag) return;
      const p = local(e), hit = pick(p);
      if (!hit) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch { /* yakalama olmadan da sürer */ }
      drag = { ...hit, id: e.pointerId, start: p, q0: quad.map(x => [...x]) };
      haptic();
      draw();
      if ('corner' in hit) paintLoupe(hit.corner, scr(quad[hit.corner]));
    });
    stage.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      const p = local(e), dx = (p[0] - drag.start[0]) / lay.k, dy = (p[1] - drag.start[1]) / lay.k, next = drag.q0.map(x => [...x]);
      if ('corner' in drag) next[drag.corner] = inside([next[drag.corner][0] + dx, next[drag.corner][1] + dy]);
      else {
        // Kenar kendi doğrultusunda kaymaz, yalnız içe/dışa gider
        const i = drag.edge, j = (i + 1) % 4, a = drag.q0[i], b = drag.q0[j];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, s = dx * nx + dy * ny;
        next[i] = inside([a[0] + nx * s, a[1] + ny * s]);
        next[j] = inside([b[0] + nx * s, b[1] + ny * s]);
      }
      if (!convex(next, 36 / lay.k)) return;
      quad = next;
      draw();
      if ('corner' in drag) paintLoupe(drag.corner, scr(quad[drag.corner]));
    });
    const letGo = e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      loupe?.classList.remove('on');
      draw();
    };
    stage.addEventListener('pointerup', letGo);
    stage.addEventListener('pointercancel', letGo);
    addEventListener('resize', layout);

    root.addEventListener('click', async e => {
      const c = e.target.closest('[data-c]')?.dataset.c;
      if (!c || closed) return;
      if (c === 'cancel') return finish(null);
      if (!img) return;
      if (c === 'rotate') {
        quad = rotateQuad(quad, img.height);
        if (found) found = rotateQuad(found, img.height);
        rot = (rot + 1) % 4;
        setImage(rotateCanvas(base, rot));
        haptic();
      }
      if (c === 'all') { quad = fullQuad(img.width, img.height); haptic(); draw(); }
      if (c === 'auto' && found) { quad = found.map(p => [...p]); haptic(); draw(); }
      if (c === 'done') {
        done.disabled = true;
        done.textContent = 'Hazırlanıyor…';
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
        try {
          const out = warpPhoto(img, quad);
          const blob = await encodePhoto(out).finally(() => release(out));
          haptic('success');
          finish({ blob, state: { rot, quad } });
        } catch (err) {
          done.disabled = false;
          done.textContent = 'Bitti';
          hintEl.textContent = err.message || 'Fotoğraf hazırlanamadı.';
        }
      }
    });

    (async () => {
      try {
        base = await loadPhoto(source);
        if (closed) return;
        rot = prev?.rot || 0;
        const start = rotateCanvas(base, rot);
        found = detectPaper(start);
        quad = prev?.quad && convex(prev.quad) ? prev.quad.map(p => [...p]) : found ? found.map(p => [...p]) : fullQuad(start.width, start.height);
        $('[data-c=auto]').hidden = !found;
        setImage(start);
        done.disabled = false;
      } catch (err) {
        const p = document.createElement('p');
        p.className = 'dc-wait';
        p.textContent = err.message || 'Fotoğraf açılamadı.';
        stage.replaceChildren(p);
      }
    })();
  });
}
