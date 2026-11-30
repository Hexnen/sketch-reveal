/* „Wirująca gazeta”: kadrowanie i fotograf (tryb multi). Wydzielone z newspaper.mjs (C7), bez zmian kodu. */
import { clamp } from "./newspaper-config.mjs";
import { mk } from "./newspaper-page.mjs";

/* ================================================================ kadrowanie: tylko mapa, bez tła poza sceną */
const near = (a, b, eps) => Math.abs(a - b) <= eps;
/**
 * Kadr zdjęcia: prostokąt o proporcjach `aspect` leżący w całości wewnątrz `scene`, możliwie blisko tego, co widać w `view`
 * (wszystkie prostokąty {x,y,w,h} w tych samych jednostkach — w Foundry: współrzędne świata). Nigdy nie oddala (szerokość
 * ≤ widoku), tylko przybliża i przesuwa tak, żeby tło poza sceną (padding, kolor tła) nie weszło w kadr.
 * Środek: środek widocznej części sceny (gdy jest), inaczej środek widoku — potem dociśnięty do wnętrza sceny.
 */
export function photoCrop(view, scene, aspect) {
  const w = Math.max(1e-6, Math.min(view.w, scene.w, scene.h * aspect)), h = w / aspect;
  const ix0 = Math.max(view.x, scene.x), ix1 = Math.min(view.x + view.w, scene.x + scene.w);
  const iy0 = Math.max(view.y, scene.y), iy1 = Math.min(view.y + view.h, scene.y + scene.h);
  const seen = ix1 > ix0 && iy1 > iy0;
  let cx = seen ? (ix0 + ix1) / 2 : view.x + view.w / 2, cy = seen ? (iy0 + iy1) / 2 : view.y + view.h / 2;
  cx = clamp(cx, scene.x + w / 2, scene.x + scene.w - w / 2);
  cy = clamp(cy, scene.y + h / 2, scene.y + scene.h - h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
/** Kadr pokrywa się z widokiem (z dokładnością do `eps`) — nic nie trzeba przybliżać. */
export const sameRect = (a, b, eps = 0.5) => near(a.x, b.x, eps) && near(a.y, b.y, eps) && near(a.w, b.w, eps) && near(a.h, b.h, eps);

/**
 * Widok kamery bez tła poza sceną: `view` = {x, y (środek widoku w jedn. świata), scale (px ekranu na jedn.)}, `screen` = {w, h}
 * w px. Skala rośnie do najmniejszej, przy której ekran mieści się w scenie (nigdy nie maleje), środek wraca do wnętrza.
 * `maxScale` — limit zoomu (Foundry: dimensions.scale.max); scena za mała nawet przy nim zostaje wyśrodkowana.
 */
export function coverView(view, scene, screen, maxScale = Infinity) {
  const need = Math.max(screen.w / scene.w, screen.h / scene.h);
  const scale = Math.min(Math.max(view.scale, need), Math.max(maxScale, view.scale));
  const hw = screen.w / 2 / scale, hh = screen.h / 2 / scale;
  const fit = (c, a, len, half) => (half * 2 >= len ? a + len / 2 : clamp(c, a + half, a + len - half));
  return { x: fit(view.x, scene.x, scene.w, hw), y: fit(view.y, scene.y, scene.h, hh), scale };
}

/* ================================================================ fotograf (tryb multi): grupy tokenów → kadry → miejsca na stronie */
/** Ile zdjęć grup (poza zdjęciem sceny) mieści strona danego wyglądu — tyle najwyżej renderujemy. */
export const SHOT_CAP = Object.freeze({ classic: 2, modern: 4 });
/** Miejsca na zdjęcia (poza głównym), w kolejności ważności; `aspect` = szer./wys. ramki na stronie. */
export const SHOT_SLOTS = Object.freeze({
  classic: Object.freeze([{ id: "lower", aspect: 1 / 0.62 }, { id: "side", aspect: 1 / 1.22 }]),
  modern: Object.freeze([{ id: "card0", aspect: 3.07 }, { id: "teaser0", aspect: 0.76 }, { id: "card1", aspect: 3.07 }, { id: "teaser1", aspect: 0.76 }, { id: "card2", aspect: 3.07 }]),
});
/** Odstęp między prostokątami (0, gdy nachodzą). */
const rectGap = (a, b) => Math.hypot(Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)), Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)));
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

/**
 * Grupy tokenów do zdjęć: tokeny bliżej siebie niż `link` (odstęp krawędzi, jedn. świata) łączą się w jedną grupę (tłum =
 * jedno zdjęcie). Gdy grup jest więcej niż `max`, łączymy dalej najbliższe pary, póki odstęp ≤ 1,5 × link; resztę
 * porządkujemy wg liczby tokenów (potem pola) i bierzemy `max` pierwszych. Zwraca [{rect, count}] (od najważniejszej).
 */
export function clusterRects(rects, link, max) {
  let gs = rects.filter((r) => r && r.w > 0 && r.h > 0).map((r) => ({ rect: { ...r }, count: 1 }));
  const mergeClosest = (limit) => {
    let best = null;
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const d = rectGap(gs[i].rect, gs[j].rect);
      if (d <= limit && (!best || d < best.d)) best = { i, j, d };
    }
    if (!best) return false;
    const a = gs[best.i], b = gs[best.j];
    gs = gs.filter((_, k) => k !== best.i && k !== best.j);
    gs.push({ rect: union(a.rect, b.rect), count: a.count + b.count });
    return true;
  };
  while (mergeClosest(link));
  while (gs.length > max && mergeClosest(link * 1.5));
  return gs.sort((a, b) => b.count - a.count || b.rect.w * b.rect.h - a.rect.w * a.rect.h).slice(0, Math.max(0, max));
}

/**
 * Prostokąt o proporcjach `aspect` zawierający `r` (powiększony, nie rozciągnięty) i dociśnięty do wnętrza `scene`.
 * `safe` = wolna od UI część kadru (0…1; pasek boczny, pasek makr): `r` mieści się w niej i leży na jej środku,
 * o ile pozwala krawędź sceny — na pełnoekranowym zdjęciu grupa nie chowa się pod interfejsem.
 */
export function fitFrame(r, scene, aspect, minW = 0, safe = { x: 0, y: 0, w: 1, h: 1 }) {
  const sw = clamp(safe.w, 0.3, 1), sh = clamp(safe.h, 0.3, 1);
  let w = Math.max(r.w / sw, (r.h * aspect) / sh, minW);
  w = Math.min(w, scene.w, scene.h * aspect);
  const h = w / aspect;
  const ox = w * (0.5 - (safe.x + sw / 2)), oy = h * (0.5 - (safe.y + sh / 2));
  const cx = clamp(r.x + r.w / 2 + ox, scene.x + w / 2, scene.x + scene.w - w / 2), cy = clamp(r.y + r.h / 2 + oy, scene.y + h / 2, scene.y + scene.h - h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/**
 * Kadr zdjęcia grupy w świecie: prostokąt grupy z marginesem (≥ `pad` i 30 % rozmiaru), szerokość ≥ `minW` (samotny token to
 * plan średni, nie portret z bliska), proporcje ekranu, w całości wewnątrz sceny (nigdy tło poza sceną). Zwraca
 * {frame, focus} — `focus` to prostokąt grupy z marginesem we współrzędnych 0…1 kadru (do wycinania miejsc o innych proporcjach).
 */
export function shotFrame(group, scene, aspect, { pad = 0, minW = 0, safe } = {}) {
  const p = Math.max(pad, 0.3 * Math.max(group.w, group.h) / 2);
  const g = { x: group.x - p, y: group.y - p, w: group.w + 2 * p, h: group.h + 2 * p };
  const frame = fitFrame(g, scene, aspect, minW, safe);
  const fx0 = clamp((g.x - frame.x) / frame.w, 0, 1), fy0 = clamp((g.y - frame.y) / frame.h, 0, 1);
  const fx1 = clamp((g.x + g.w - frame.x) / frame.w, 0, 1), fy1 = clamp((g.y + g.h - frame.y) / frame.h, 0, 1);
  return { frame, focus: { x: fx0, y: fy0, w: Math.max(0.05, fx1 - fx0), h: Math.max(0.05, fy1 - fy0) } };
}

/**
 * Wycinek obrazu `iw`×`ih` o proporcjach `aspect` dla miejsca na stronie: obejmuje `focus` (0…1), gdy się da — inaczej
 * największy możliwy wycinek wyśrodkowany na nim. Zwraca {sx, sy, sw, sh} w px obrazu.
 */
export function focusCrop(iw, ih, focus, aspect) {
  const f = focus ?? { x: 0, y: 0, w: 1, h: 1 };
  const fr = fitFrame({ x: f.x * iw, y: f.y * ih, w: f.w * iw, h: f.h * ih }, { x: 0, y: 0, w: iw, h: ih }, aspect);
  return { sx: fr.x, sy: fr.y, sw: fr.w, sh: fr.h };
}

/**
 * Miejsca z największą ilością szczegółów na zdjęciu (gdy nie ma tokenów do sfotografowania): energia krawędzi na
 * zmniejszonej kopii, okno `size` (ułamek szerokości) o proporcjach obrazu, kolejne okna nie nachodzą na siebie bardziej
 * niż w 25 %. Zwraca znormalizowane prostokąty (0…1).
 */
export function detailSpots(img, n = 2, size = 0.42) {
  const sw = 64, sh = Math.max(8, Math.round((64 * img.height) / img.width));
  const c = mk(sw, sh), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, sw, sh);
  const px = g.getImageData(0, 0, sw, sh).data, L = new Float32Array(sw * sh);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.2126 * px[j] + 0.7152 * px[j + 1] + 0.0722 * px[j + 2];
  // energia: |∇L| (różnice sąsiadów), sumy prefiksowe do szybkiego okna
  const S = new Float64Array((sw + 1) * (sh + 1));
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const i = y * sw + x, e = Math.abs(L[i] - L[y * sw + Math.min(sw - 1, x + 1)]) + Math.abs(L[i] - L[Math.min(sh - 1, y + 1) * sw + x]);
    S[(y + 1) * (sw + 1) + x + 1] = e + S[y * (sw + 1) + x + 1] + S[(y + 1) * (sw + 1) + x] - S[y * (sw + 1) + x];
  }
  const ww = Math.max(4, Math.round(sw * size)), wh = Math.max(3, Math.round(sh * size));
  const box = (x, y) => S[(y + wh) * (sw + 1) + x + ww] - S[y * (sw + 1) + x + ww] - S[(y + wh) * (sw + 1) + x] + S[y * (sw + 1) + x];
  const out = [];
  for (let k = 0; k < n; k++) {
    let best = null;
    for (let y = 0; y + wh <= sh; y++) for (let x = 0; x + ww <= sw; x++) {
      const overlap = out.some((o) => {
        const ix = Math.max(0, Math.min(x + ww, o.x + ww) - Math.max(x, o.x)), iy = Math.max(0, Math.min(y + wh, o.y + wh) - Math.max(y, o.y));
        return ix * iy > 0.25 * ww * wh;
      });
      if (overlap) continue;
      const v = box(x, y);
      if (!best || v > best.v) best = { x, y, v };
    }
    if (!best) break;
    out.push(best);
  }
  return out.map((o) => ({ x: o.x / sw, y: o.y / sh, w: ww / sw, h: wh / sh }));
}

/**
 * Które zdjęcie trafia w które miejsce strony: miejsca po kolei wg ważności, do każdego najważniejsze z pozostałych zdjęć —
 * chyba że drugie w kolejce ma wyraźnie lepsze proporcje (szeroka grupa → szerokie miejsce, zwarta → wąskie).
 * `shots` = [{aspect, …}] od najważniejszego. Zwraca {idMiejsca: shot}.
 */
export function assignShots(shots, style) {
  const slots = SHOT_SLOTS[style] ?? SHOT_SLOTS.classic, left = [...(shots ?? [])], out = {};
  const miss = (s, a) => Math.abs(Math.log((s.aspect || 1) / a));
  for (const slot of slots) {
    if (!left.length) break;
    let k = 0;
    if (left.length > 1 && miss(left[1], slot.aspect) + 0.35 < miss(left[0], slot.aspect)) k = 1;
    out[slot.id] = left.splice(k, 1)[0];
  }
  return out;
}

/** Fragment obrazu (`focus` w miejscu o proporcjach `aspect`) jako osobne płótno w natywnej rozdzielczości. */
function cropCanvas(img, focus, aspect) {
  const c = focusCrop(img.width, img.height, focus, aspect);
  const out = mk(c.sw, c.sh);
  out.getContext("2d").drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, out.width, out.height);
  return out;
}

export { cropCanvas };
